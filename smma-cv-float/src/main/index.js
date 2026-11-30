const fs = require('node:fs')
const path = require('node:path')
const {
  app, BrowserWindow, ipcMain, clipboard, screen, Tray, Menu, nativeImage, dialog, shell
} = require('electron')

const Engine = require('../shared/engine')
const store = require('./store')
const { recognize, resolveProvider } = require('./ocr')
const { selectRegion, captureRegion } = require('./capture')
const llm = require('./llm')
const updater = require('./update')

let overlayWin = null
let controlWin = null
let tray = null
let timer = null

const session = {
  running: false,
  busy: false,
  provider: store.getConfig().ocr.provider,
  error: '',
  messages: [],
  analysis: null,
  source: 'rule',
  at: 0
}

/* ---------------- 工具 ---------------- */

function log(level, message) {
  const entry = { level: level || 'info', message: String(message || ''), at: Date.now() }
  if (overlayWin && !overlayWin.isDestroyed()) overlayWin.webContents.send('log', entry)
  if (controlWin && !controlWin.isDestroyed()) controlWin.webContents.send('log', entry)
  console.log('[' + entry.level + '] ' + entry.message)
}

function pushState() {
  const payload = {
    running: session.running,
    provider: session.provider,
    error: session.error,
    messages: session.messages,
    analysis: session.analysis,
    source: session.source,
    last: store.getConfig().last,
    at: session.at
  }
  if (overlayWin && !overlayWin.isDestroyed()) overlayWin.webContents.send('state', payload)
  if (controlWin && !controlWin.isDestroyed()) controlWin.webContents.send('state', payload)
}

// OCR 原始行（带坐标）→ 提取真实对话消息 + 展示用文本
function extractOcr(ocr, dims) {
  const ext = Engine.extractConversation(ocr && ocr.lines, dims || {})
  const lines = ext.messages.map(function (m) {
    return (m.role === 'me' ? '我：' : '对方：') + m.text
  })
  return {
    provider: (ocr && ocr.provider) || 'off',
    messages: ext.messages,
    lines: lines,
    text: lines.join('\n'),
    layout: ext.layout,
    dropped: ext.dropped
  }
}

function analyze(opts) {
  const options = opts || {}
  const cfg = store.getConfig()
  const identity = options.identity != null ? options.identity : cfg.last.identity
  const scenario = options.scenario != null ? options.scenario : cfg.last.scenario
  const draft = options.draft != null ? options.draft : cfg.last.draft

  if (options.messages || options.text) {
    store.patchConfig({ last: { identity: identity, scenario: scenario, draft: draft } })
  }

  const result = Engine.recommend({
    messages: options.messages,
    text: options.text,
    draft: draft,
    identity: identity,
    scenario: scenario || undefined,
    contextText: options.contextText || '',
    modelReplies: options.modelReplies
  })

  session.messages = options.messages || session.messages
  session.analysis = result
  session.source = result.source
  session.at = Date.now()
  session.error = ''
  pushState()
  return result
}

/* ---------------- 抓屏 + 识别 ---------------- */

async function captureForOcr(region) {
  const cfg = store.getConfig()
  let hidden = false
  if (overlayWin && !overlayWin.isDestroyed() && overlayWin.isVisible()) {
    try {
      overlayWin.setOpacity(0)
      hidden = true
      await new Promise(function (r) { setTimeout(r, 60) })
    } catch (e) {}
  }
  let file = ''
  try {
    const cap = await captureRegion(region)
    file = cap.file
    const ocr = await recognize(file, cfg.ocr)
    return Object.assign({}, ocr, { width: cap.width, height: cap.height })
  } finally {
    if (file) { try { fs.unlinkSync(file) } catch (e) {} }
    if (hidden) {
      try { overlayWin.setOpacity(Number(cfg.overlay.opacity) || 1) } catch (e) {}
    }
  }
}

async function tick() {
  if (!session.running || session.busy) return
  session.busy = true
  try {
    const cfg = store.getConfig()
    if (!cfg.capture.region) throw new Error('尚未选择识别区域')
    const ocr = await captureForOcr(cfg.capture.region)
    session.provider = ocr.provider
    if (ocr.provider === 'off') throw new Error('OCR 不可用：请安装 tesseract，或使用 Windows 自带 OCR')
    const ext = extractOcr(ocr, { width: ocr.width, height: ocr.height })
    if (!ext.messages.length) throw new Error('区域里没识别到对话，调整框选范围后重试')
    session.messages = ext.messages

    let modelReplies = null
    const model = cfg.model
    if (model && model.provider && model.provider !== 'rule' && model.baseUrl && model.apiKey) {
      try {
        modelReplies = await llm.generate(model, {
          messages: ext.messages,
          identity: cfg.last.identity,
          scenario: cfg.last.scenario,
          draft: cfg.last.draft
        })
      } catch (e) { log('warn', '模型调用失败，回退规则：' + e.message) }
    }

    analyze({
      messages: ext.messages,
      draft: cfg.last.draft,
      identity: cfg.last.identity,
      scenario: cfg.last.scenario,
      modelReplies: modelReplies
    })
    log('info', '识别 ' + ext.messages.length + ' 条对话（' + ext.layout +
      '，丢弃' + ext.dropped + ' 行噪音）· ' + session.analysis.scenario.name +
      ' · 情绪' + session.analysis.context.emotion.name)
  } catch (e) {
    session.error = e.message
    session.at = Date.now()
    pushState()
    log('error', e.message)
  } finally {
    session.busy = false
  }
}

/* ---------------- 窗口 ---------------- */

function createOverlayWindow() {
  if (overlayWin && !overlayWin.isDestroyed()) { overlayWin.show(); return overlayWin }
  const cfg = store.getConfig()
  const pos = cfg.overlay.pos || null
  overlayWin = new BrowserWindow({
    width: 400,
    height: 150,
    x: pos ? pos.x : undefined,
    y: pos ? pos.y : undefined,
    frame: false,
    transparent: true,
    resizable: false,
    movable: true,
    skipTaskbar: true,
    alwaysOnTop: true,
    hasShadow: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  })
  overlayWin.setAlwaysOnTop(true, 'screen-saver')
  overlayWin.loadFile(path.join(__dirname, '../renderer/overlay/index.html'))
  return overlayWin
}

function createControlWindow() {
  if (controlWin && !controlWin.isDestroyed()) { controlWin.show(); controlWin.focus(); return controlWin }
  controlWin = new BrowserWindow({
    width: 820,
    height: 620,
    title: 'SMMA 悬浮话术顾问 · 控制台',
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  })
  controlWin.loadFile(path.join(__dirname, '../renderer/control/index.html'))
  controlWin.on('closed', function () { controlWin = null })
  return controlWin
}

function createTray() {
  const iconPath = path.join(__dirname, '../../resources/tray.png')
  const image = fs.existsSync(iconPath) ? nativeImage.createFromPath(iconPath) : nativeImage.createEmpty()
  try {
    tray = new Tray(image)
    tray.setToolTip('SMMA 悬浮话术顾问')
    const menu = Menu.buildFromTemplate([
      { label: '打开控制台', click: function () { createControlWindow() } },
      { label: '显示浮窗', click: function () { createOverlayWindow().show() } },
      { type: 'separator' },
      { label: '退出', click: function () { app.quit() } }
    ])
    tray.setContextMenu(menu)
  } catch (e) { /* 无图标时忽略托盘 */ }
}

/* ---------------- IPC ---------------- */

ipcMain.handle('config:get', function () { return store.getConfig() })
ipcMain.handle('config:patch', function (_, patch) { return store.patchConfig(patch) })
ipcMain.handle('state:get', function () {
  return {
    running: session.running,
    provider: session.provider,
    error: session.error,
    messages: session.messages,
    analysis: session.analysis,
    source: session.source,
    last: store.getConfig().last,
    at: session.at
  }
})
ipcMain.handle('app:info', function () {
  return {
    version: app.getVersion(),
    platform: process.platform,
    dataPath: app.getPath('userData'),
    ocr: resolveProvider(store.getConfig().ocr),
    safeStorage: false
  }
})

ipcMain.handle('capture:select-region', async function () {
  const region = await selectRegion(controlWin)
  if (region) store.patchConfig({ capture: { region: region } })
  pushState()
  return region
})

ipcMain.handle('session:start', function () {
  const cfg = store.getConfig()
  if (!cfg.capture.region) throw new Error('请先在控制台框选聊天区域')
  const provider = resolveProvider(cfg.ocr)
  if (provider === 'off') throw new Error('OCR 不可用：请安装 tesseract 或使用 Windows')
  session.running = true
  session.error = ''
  createOverlayWindow().show()
  if (timer) clearInterval(timer)
  timer = setInterval(tick, Math.max(800, Number(cfg.ocr.intervalMs) || 1500))
  tick()
  pushState()
  return { running: true }
})

ipcMain.handle('session:stop', function () {
  session.running = false
  if (timer) { clearInterval(timer); timer = null }
  pushState()
  return { running: false }
})

ipcMain.handle('analyze', function (_, payload) { return analyze(payload) })

ipcMain.handle('ocr:clipboard', async function () {
  const cfg = store.getConfig()
  const image = clipboard.readImage()
  if (!image || image.isEmpty()) throw new Error('剪贴板里没有图片')
  const dir = path.join(app.getPath('temp'), 'smma-cv-float')
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
  const file = path.join(dir, 'paste-' + Date.now() + '.png')
  fs.writeFileSync(file, image.toPNG())
  const provider = resolveProvider(cfg.ocr)
  if (provider === 'off') throw new Error('OCR 不可用：请安装 tesseract 或使用 Windows')
  const size = image.getSize()
  try {
    const ocr = await recognize(file, cfg.ocr)
    return extractOcr(ocr, { width: size.width, height: size.height })
  } finally {
    try { fs.unlinkSync(file) } catch (e) {}
  }
})

ipcMain.handle('capture:once', async function () {
  const cfg = store.getConfig()
  if (!cfg.capture.region) throw new Error('还没框选识别区域')
  const provider = resolveProvider(cfg.ocr)
  if (provider === 'off') throw new Error('OCR 不可用：请安装 tesseract 或使用 Windows')
  const ocr = await captureForOcr(cfg.capture.region)
  return extractOcr(ocr, { width: ocr.width, height: ocr.height })
})

ipcMain.handle('model:test', async function () {
  try { return await llm.testConnection(store.getConfig().model) } catch (e) { return { ok: false, message: e.message } }
})

ipcMain.handle('update:check', async function () {
  try {
    const result = await updater.checkOnce({ manual: true })
    if (result.ok && result.hasUpdate) await updater.prompt(result)
    return result
  } catch (e) {
    return { ok: false, manual: true, current: app.getVersion(), error: e.message }
  }
})
ipcMain.handle('update:info', function () { return updater.info() })
ipcMain.handle('update:open', function (_, url) {
  if (url) shell.openExternal(String(url)).catch(function () {})
  return true
})

ipcMain.handle('clipboard:write', function (_, text) {
  clipboard.writeText(String(text || ''))
  return true
})

ipcMain.handle('overlay:resize', function (_, size) {
  if (!overlayWin || overlayWin.isDestroyed()) return false
  const s = size || {}
  const width = Math.round(s.width || 400)
  const height = Math.round(s.height || 150)
  const bounds = overlayWin.getBounds()
  const area = screen.getDisplayMatching(bounds).workArea
  let x = bounds.x
  let y = bounds.y
  if (x + width > area.x + area.width) x = area.x + area.width - width
  if (y + height > area.y + area.height) y = area.y + area.height - height
  x = Math.max(area.x, x)
  y = Math.max(area.y, y)
  overlayWin.setBounds({ x: x, y: y, width: width, height: height })
  store.patchConfig({ overlay: { pos: { x: x, y: y } } })
  return true
})

ipcMain.handle('overlay:get-pos', function () {
  if (!overlayWin || overlayWin.isDestroyed()) return { x: 0, y: 0 }
  const b = overlayWin.getBounds()
  return { x: b.x, y: b.y }
})

ipcMain.handle('overlay:move', function (_, pos) {
  if (!overlayWin || overlayWin.isDestroyed() || !pos) return false
  overlayWin.setPosition(Math.round(pos.x), Math.round(pos.y))
  store.patchConfig({ overlay: { pos: { x: Math.round(pos.x), y: Math.round(pos.y) } } })
  return true
})

ipcMain.handle('overlay:collapse', function () { return true })
ipcMain.handle('overlay:click-through', function (_, on) {
  if (overlayWin && !overlayWin.isDestroyed()) overlayWin.setIgnoreMouseEvents(!!on, { forward: true })
  store.patchConfig({ overlay: { clickThrough: !!on } })
  return !!on
})
ipcMain.handle('overlay:mode', function (_, mode) {
  if (overlayWin && !overlayWin.isDestroyed()) overlayWin.webContents.send('mode', mode)
  return true
})

ipcMain.on('control:open', function () { createControlWindow() })
ipcMain.on('overlay:open', function () { createOverlayWindow().show() })
ipcMain.on('overlay:hide', function () { if (overlayWin && !overlayWin.isDestroyed()) overlayWin.hide() })
ipcMain.on('app:quit', function () { app.quit() })

ipcMain.handle('kb:get', function () { return store.get('kb') || {} })
ipcMain.handle('kb:set', function (_, kb) { store.patchConfig({ kb: kb || {} }); return true })
ipcMain.handle('kb:reset', function () { store.patchConfig({ kb: {} }); return true })

/* ---------------- 生命周期 ---------------- */

app.whenReady().then(function () {
  createOverlayWindow()
  createControlWindow()
  createTray()
  pushState()
  updater.start()
})

app.on('window-all-closed', function () {
  // 保持后台常驻：不退出
})

app.on('before-quit', function () {
  if (timer) clearInterval(timer)
})

app.on('activate', function () {
  createOverlayWindow().show()
})
