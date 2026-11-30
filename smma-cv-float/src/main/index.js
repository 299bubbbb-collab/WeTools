const path = require('node:path')
const fs = require('node:fs')
const {
  app, BrowserWindow, ipcMain, globalShortcut, screen, clipboard, shell, safeStorage
} = require('electron')

const { Store } = require('./store')
const { selectRegion, captureRegion } = require('./capture')
const { recognize, resolveProvider } = require('./ocr')
const Engine = require('../shared/engine')
const { generate, testConnection } = require('./llm')

const store = new Store(path.join(app.getPath('userData'), 'smma-cv-float'))

const RING_SIZE = 72
const HOVER_SIZE = { width: 384, height: 288 }
const EDITOR_SIZE = { width: 380, height: 568 }

let overlayWin = null
let controlWin = null
let savePosTimer = null
let overlaySide = 'right'

const session = {
  running: false,
  busy: false,
  timer: null,
  messages: [],
  context: null,
  replies: [],
  analysis: null,
  prevStage: null,
  error: '',
  provider: 'off',
  source: 'rule',
  at: 0
}

/* ---------------- 密钥 ---------------- */

function sealKey(plain) {
  if (!plain) return ''
  try {
    if (safeStorage.isEncryptionAvailable()) {
      return 'enc:' + safeStorage.encryptString(String(plain)).toString('base64')
    }
  } catch (e) {}
  return 'b64:' + Buffer.from(String(plain), 'utf8').toString('base64')
}

function openKey(enc) {
  if (!enc) return ''
  try {
    if (String(enc).indexOf('enc:') === 0) {
      return safeStorage.decryptString(Buffer.from(String(enc).slice(4), 'base64'))
    }
    if (String(enc).indexOf('b64:') === 0) {
      return Buffer.from(String(enc).slice(4), 'base64').toString('utf8')
    }
  } catch (e) {}
  return ''
}

function publicConfig() {
  const cfg = JSON.parse(JSON.stringify(store.getConfig()))
  cfg.model.hasKey = !!cfg.model.apiKeyEnc
  delete cfg.model.apiKeyEnc
  cfg.model.apiKey = ''
  return cfg
}

function modelConfig() {
  const cfg = store.getConfig()
  return Object.assign({}, cfg.model, { apiKey: openKey(cfg.model.apiKeyEnc) })
}

/* ---------------- 窗口 ---------------- */

function iconPath() {
  const p = path.join(__dirname, '../../build/icon.png')
  return fs.existsSync(p) ? p : undefined
}

function createControlWindow() {
  if (controlWin && !controlWin.isDestroyed()) {
    controlWin.show()
    controlWin.focus()
    return controlWin
  }
  controlWin = new BrowserWindow({
    width: 1020,
    height: 760,
    minWidth: 900,
    minHeight: 640,
    title: 'SMMA 话术顾问 · 控制台',
    backgroundColor: '#fbfbf9',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      additionalArguments: ['--smma-window=control']
    }
  })
  controlWin.loadFile(path.join(__dirname, '../renderer/control/index.html'))
  controlWin.on('closed', function () {
    controlWin = null
    if (!session.running) app.quit()
  })
  controlWin.webContents.setWindowOpenHandler(function (details) {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })
  return controlWin
}

function workAreaFor(bounds) {
  const display = screen.getDisplayMatching(bounds || { x: 0, y: 0, width: 1, height: 1 })
  return display.workArea
}

function clampPosition(x, y, width, height) {
  const area = workAreaFor({ x: x, y: y, width: width, height: height })
  return {
    x: Math.max(area.x, Math.min(x, area.x + area.width - width)),
    y: Math.max(area.y, Math.min(y, area.y + area.height - height))
  }
}

function createOverlayWindow(show) {
  if (overlayWin && !overlayWin.isDestroyed()) {
    if (show) overlayWin.showInactive()
    return overlayWin
  }
  const cfg = store.getConfig()
  const area = screen.getPrimaryDisplay().workArea
  const saved = cfg.overlay.pos || {
    x: area.x + area.width - RING_SIZE - 40,
    y: area.y + Math.round(area.height * 0.45)
  }
  const pos = clampPosition(saved.x, saved.y, RING_SIZE, RING_SIZE)
  overlayWin = new BrowserWindow({
    x: pos.x,
    y: pos.y,
    width: RING_SIZE,
    height: RING_SIZE,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      additionalArguments: ['--smma-window=overlay']
    }
  })
  overlayWin.setAlwaysOnTop(true, 'screen-saver')
  overlayWin.setOpacity(Number(cfg.overlay.opacity) || 1)
  if (cfg.overlay.clickThrough) overlayWin.setIgnoreMouseEvents(true, { forward: true })
  overlayWin.loadFile(path.join(__dirname, '../renderer/overlay/index.html'))
  overlayWin.once('ready-to-show', function () {
    if (show) overlayWin.showInactive()
    pushState()
  })
  const persist = function () {
    clearTimeout(savePosTimer)
    savePosTimer = setTimeout(function () {
      if (!overlayWin || overlayWin.isDestroyed()) return
      const b = overlayWin.getBounds()
      store.patchConfig({ overlay: { pos: { x: b.x, y: b.y } } })
    }, 500)
  }
  overlayWin.on('moved', persist)
  overlayWin.on('closed', function () { overlayWin = null })
  return overlayWin
}

function setOverlaySize(width, height) {
  const win = createOverlayWindow(true)
  const b = win.getBounds()
  let x = b.x
  let y = b.y
  if (width > RING_SIZE) {
    const area = workAreaFor({ x: b.x, y: b.y, width: width, height: height })
    const need = width - RING_SIZE
    const rightSpace = area.x + area.width - (b.x + RING_SIZE)
    const leftSpace = b.x - area.x
    if (rightSpace < need && leftSpace >= need) {
      overlaySide = 'left'
      x = b.x - need
    } else {
      overlaySide = 'right'
    }
  }
  const pos = clampPosition(x, y, width, height)
  if (overlayWin && !overlayWin.isDestroyed()) overlayWin.webContents.send('overlay:side', overlaySide)
  win.setBounds({ x: pos.x, y: pos.y, width: width, height: height })
  return { x: pos.x, y: pos.y, width: width, height: height }
}

function broadcast(channel, payload) {
  ;[overlayWin, controlWin].forEach(function (w) {
    if (w && !w.isDestroyed()) w.webContents.send(channel, payload)
  })
}

function stateSnapshot() {
  const cfg = store.getConfig()
  return {
    running: session.running,
    busy: session.busy,
    provider: session.provider,
    error: session.error,
    source: session.source,
    messages: session.messages.slice(-10),
    context: session.context,
    replies: session.replies,
    analysis: session.analysis,
    region: cfg.capture.region,
    overlay: cfg.overlay,
    last: cfg.last,
    at: session.at
  }
}

function pushState() { broadcast('state', stateSnapshot()) }

function log(level, message, extra) {
  broadcast('log', { level: level, message: message, extra: extra || null, at: Date.now() })
}

/* ---------------- 分析 ---------------- */

function ruleAnalysis(opts) {
  const cfg = store.getConfig()
  return Engine.recommend({
    messages: opts.messages || [],
    kb: store.getKb(),
    vars: cfg.vars,
    prevStageId: session.prevStage,
    draft: opts.draft,
    identity: opts.identity || cfg.last.identity,
    scenario: opts.scenario || undefined,
    contextText: opts.contextText
  })
}

async function analyze(opts) {
  const cfg = store.getConfig()
  const options = opts || {}
  const analysis = ruleAnalysis(options)
  let source = 'rule'
  let replies = analysis.replies
  let context = analysis.context

  const model = modelConfig()
  const wantsModel = options.useModel === true || (options.useModel !== false && options.autoModel === true)
  if (wantsModel && model.provider === 'openai' && model.apiKey && model.baseUrl) {
    try {
      const ai = await generate({
        model: model,
        messages: options.messages || session.messages,
        context: context,
        draft: options.draft,
        identityName: analysis.identity.name,
        scenarioName: analysis.scenario.name
      })
      if (ai && ai.replies) {
        const merged = Engine.recommend({
          messages: options.messages || session.messages,
          kb: store.getKb(),
          vars: cfg.vars,
          prevStageId: session.prevStage,
          draft: options.draft,
          identity: options.identity || cfg.last.identity,
          scenario: options.scenario || undefined,
          contextText: options.contextText,
          modelReplies: ai.replies
        })
        if (merged.source === 'model') {
          replies = merged.replies
          source = 'model'
          if (ai.summary && ai.summary.core) {
            context = Object.assign({}, context, {
              modelSummary: ai.summary,
              summary: context.overridden ? context.summary : buildModelSummary(context, ai.summary)
            })
          }
        }
      }
    } catch (e) {
      log('warn', '模型生成失败，已回退离线规则：' + e.message)
    }
  }

  const result = Object.assign({}, analysis, {
    context: context,
    replies: replies,
    source: source,
    at: Date.now()
  })
  session.analysis = result
  session.context = context
  session.replies = replies
  session.source = source
  session.error = ''
  session.at = Date.now()
  if (options.messages && options.messages.length) session.prevStage = result.stage && result.stage.id
  return result
}

function buildModelSummary(base, summary) {
  const emo = summary.emotion || base.emotion.name
  const needs = Array.isArray(summary.needs) && summary.needs.length ? summary.needs.join(' + ') : base.core
  const core = summary.core || base.core
  return '情绪偏' + emo + '；核心诉求是「' + needs + '」。' + (core && core !== needs ? ' ' + core : '')
}

async function buildFromText(text, extra) {
  const messages = Engine.parseConversation(text)
  session.messages = messages
  return analyze(Object.assign({ messages: messages }, extra || {}))
}

function intersects(a, b) {
  return !(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y)
}

function regionGlobalRect(region) {
  const display = screen.getAllDisplays().find(function (d) { return d.id === region.displayId }) || screen.getPrimaryDisplay()
  return {
    x: display.bounds.x + region.x,
    y: display.bounds.y + region.y,
    width: region.width,
    height: region.height
  }
}

async function captureForOcr(region) {
  const cfg = store.getConfig()
  let hidden = false
  if (overlayWin && !overlayWin.isDestroyed() && overlayWin.isVisible()) {
    try {
      if (intersects(overlayWin.getBounds(), regionGlobalRect(region))) {
        overlayWin.setOpacity(0)
        hidden = true
        await new Promise(function (r) { setTimeout(r, 60) })
      }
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

/* ---------------- 自动识别 ---------------- */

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
    await analyze({
      messages: ext.messages,
      draft: cfg.last.draft,
      identity: cfg.last.identity,
      useModel: false
    })
    pushState()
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

function startSession() {
  const cfg = store.getConfig()
  if (!cfg.capture.region) throw new Error('请先在控制台框选聊天区域')
  const provider = resolveProvider(cfg.ocr)
  if (provider === 'off') throw new Error('OCR 不可用：请安装 tesseract 或使用 Windows')
  session.running = true
  session.error = ''
  createOverlayWindow(true)
  clearInterval(session.timer)
  session.timer = setInterval(tick, Math.max(700, Number(cfg.ocr.intervalMs) || 1500))
  tick()
  pushState()
  log('info', '自动识别已开启（' + provider + '）')
  return stateSnapshot()
}

function stopSession() {
  session.running = false
  clearInterval(session.timer)
  session.timer = null
  pushState()
  log('info', '自动识别已暂停')
  return stateSnapshot()
}

/* ---------------- IPC ---------------- */

function registerIpc() {
  ipcMain.handle('config:get', function () { return publicConfig() })
  ipcMain.handle('state:get', function () { return stateSnapshot() })
  ipcMain.handle('app:info', function () {
    return {
      version: app.getVersion(),
      platform: process.platform,
      dataPath: path.join(app.getPath('userData'), 'smma-cv-float'),
      ocr: resolveProvider(store.getConfig().ocr),
      safeStorage: (function () { try { return safeStorage.isEncryptionAvailable() } catch (e) { return false } })()
    }
  })

  ipcMain.handle('config:patch', function (_e, patch) {
    const next = JSON.parse(JSON.stringify(patch || {}))
    if (next.model && Object.prototype.hasOwnProperty.call(next.model, 'apiKey')) {
      const plain = String(next.model.apiKey || '')
      next.model.apiKeyEnc = plain ? sealKey(plain) : ''
      delete next.model.apiKey
    }
    const cfg = store.patchConfig(next)
    if (overlayWin && !overlayWin.isDestroyed()) {
      if (next.overlay && next.overlay.opacity != null) overlayWin.setOpacity(Number(next.overlay.opacity) || 1)
      if (next.overlay && next.overlay.clickThrough != null) {
        overlayWin.setIgnoreMouseEvents(!!next.overlay.clickThrough, { forward: true })
      }
    }
    if (next.ocr && next.ocr.intervalMs && session.running) {
      clearInterval(session.timer)
      session.timer = setInterval(tick, Math.max(700, Number(next.ocr.intervalMs) || 1500))
    }
    pushState()
    return publicConfig()
  })

  ipcMain.handle('kb:get', function () { return store.getKb() })
  ipcMain.handle('kb:set', function (_e, kb) {
    const saved = store.setKb(kb)
    log('info', '知识库已保存')
    return saved
  })
  ipcMain.handle('kb:reset', function () {
    const kb = store.resetKb()
    log('info', '知识库已恢复默认')
    return kb
  })

  ipcMain.handle('region:select', async function () {
    if (session.running) stopSession()
    const rect = await selectRegion(controlWin)
    if (rect) {
      store.patchConfig({ capture: { region: rect } })
      log('info', '已设置识别区域 ' + rect.width + '×' + rect.height)
      pushState()
    }
    return rect
  })

  ipcMain.handle('session:start', function () { return startSession() })
  ipcMain.handle('session:stop', function () { return stopSession() })

  ipcMain.handle('session:analyze', async function (_e, payload) {
    const opts = typeof payload === 'string' ? { text: payload } : (payload || {})
    let messages = opts.messages
    if (!messages) {
      if (opts.text != null) messages = Engine.parseConversation(opts.text)
      else messages = session.messages
    }
    session.messages = messages || []
    if (opts.identity || opts.draft != null) {
      // 渲染层可能传 {id,name,color} 对象，配置里只存 id
      var lid = opts.identity && typeof opts.identity === 'object' ? opts.identity.id : opts.identity
      store.patchConfig({ last: {
        identity: lid || store.getConfig().last.identity,
        draft: opts.draft != null ? opts.draft : store.getConfig().last.draft
      } })
    }
    const result = await analyze({
      messages: session.messages,
      contextText: opts.contextText,
      draft: opts.draft,
      identity: opts.identity,
      scenario: opts.scenario,
      useModel: opts.useModel
    })
    pushState()
    return result
  })

  // 粘贴截图 → OCR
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

  // 重读当前框选区域
  ipcMain.handle('capture:once', async function () {
    const cfg = store.getConfig()
    if (!cfg.capture.region) throw new Error('还没框选识别区域')
    const provider = resolveProvider(cfg.ocr)
    if (provider === 'off') throw new Error('OCR 不可用：请安装 tesseract 或使用 Windows')
    const ocr = await captureForOcr(cfg.capture.region)
    return extractOcr(ocr, { width: ocr.width, height: ocr.height })
  })

  ipcMain.handle('model:test', async function () {
    const model = modelConfig()
    try {
      const r = await testConnection(model)
      return r
    } catch (e) {
      return { ok: false, message: e.message }
    }
  })

  ipcMain.handle('clipboard:write', function (_e, text) {
    clipboard.writeText(String(text || ''))
    return true
  })

  ipcMain.handle('overlay:resize', function (_e, size) {
    const w = Math.max(56, Math.round((size && size.width) || RING_SIZE))
    const h = Math.max(56, Math.round((size && size.height) || RING_SIZE))
    return setOverlaySize(w, h)
  })
  ipcMain.handle('overlay:move', function (_e, delta) {
    const win = createOverlayWindow(true)
    const b = win.getBounds()
    const dx = Math.round((delta && delta.dx) || 0)
    const dy = Math.round((delta && delta.dy) || 0)
    const pos = clampPosition(b.x + dx, b.y + dy, b.width, b.height)
    win.setPosition(pos.x, pos.y)
    return pos
  })
  ipcMain.handle('overlay:collapse', function () {
    const win = createOverlayWindow(true)
    const b = win.getBounds()
    const x = overlaySide === 'left' ? b.x + (b.width - RING_SIZE) : b.x
    win.setBounds({ x: x, y: b.y, width: RING_SIZE, height: RING_SIZE })
    overlaySide = 'right'
    if (overlayWin && !overlayWin.isDestroyed()) overlayWin.webContents.send('overlay:side', 'right')
    return true
  })
  ipcMain.handle('overlay:editor', function () {
    setOverlaySize(EDITOR_SIZE.width, EDITOR_SIZE.height)
    if (overlayWin) overlayWin.webContents.send('overlay:mode', 'editor')
    return true
  })
  ipcMain.handle('overlay:ring', function () {
    if (overlayWin) overlayWin.webContents.send('overlay:mode', 'ring')
    return true
  })

  ipcMain.handle('overlay:clickThrough', function (_e, v) {
    const cfg = store.getConfig()
    const next = v == null ? !cfg.overlay.clickThrough : !!v
    store.patchConfig({ overlay: { clickThrough: next } })
    if (overlayWin && !overlayWin.isDestroyed()) overlayWin.setIgnoreMouseEvents(next, { forward: true })
    pushState()
    return next
  })

  ipcMain.handle('window:openControl', function () { createControlWindow(); return true })
  ipcMain.handle('window:openOverlay', function () { createOverlayWindow(true); return true })
  ipcMain.handle('window:hideOverlay', function () {
    if (overlayWin && !overlayWin.isDestroyed()) overlayWin.hide()
    return true
  })
  ipcMain.handle('app:quit', function () { app.quit() })
}

function registerShortcuts() {
  const map = [
    ['CommandOrControl+Alt+Space', function () {
      const w = createOverlayWindow(true)
      if (w.isVisible()) w.hide()
      else w.showInactive()
    }],
    ['CommandOrControl+Alt+S', function () { session.running ? stopSession() : startSession() }],
    ['CommandOrControl+Alt+H', function () {
      createOverlayWindow(true)
      setOverlaySize(EDITOR_SIZE.width, EDITOR_SIZE.height)
      if (overlayWin) overlayWin.webContents.send('overlay:mode', 'editor')
    }],
    ['CommandOrControl+Alt+T', function () {
      const cfg = store.getConfig()
      const next = !cfg.overlay.clickThrough
      store.patchConfig({ overlay: { clickThrough: next } })
      if (overlayWin && !overlayWin.isDestroyed()) overlayWin.setIgnoreMouseEvents(next, { forward: true })
      pushState()
    }]
  ]
  map.forEach(function (item) {
    try { globalShortcut.register(item[0], item[1]) } catch (e) {}
  })
}

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', function () { createControlWindow() })
  app.whenReady().then(function () {
    process.env.SMMA_VERSION = app.getVersion()
    registerIpc()
    createControlWindow()
    registerShortcuts()
    app.on('activate', function () { if (!controlWin) createControlWindow() })
    if (process.env.SMMA_SMOKE === '1') {
      setTimeout(async function () {
        try {
          const w = createOverlayWindow(true)
          await new Promise(function (resolve) {
            if (!w.webContents.isLoading()) resolve()
            else w.webContents.once('did-finish-load', resolve)
          })
          await new Promise(function (r) { setTimeout(r, 700) })
          const ringShot = await w.capturePage()
          fs.writeFileSync('/tmp/smma-overlay-ring.png', ringShot.toPNG())

          const info = await w.webContents.executeJavaScript(
            "({ ring: !!document.querySelector('#ring'), dots: document.querySelectorAll('.idot').length," +
            " scenes: document.querySelectorAll('.sdot').length, api: !!window.smma," +
            " editorHidden: document.querySelector('#editor').hidden })"
          )

          setOverlaySize(EDITOR_SIZE.width, EDITOR_SIZE.height)
          w.webContents.send('overlay:mode', 'editor')
          await new Promise(function (r) { setTimeout(r, 800) })
          const edShot = await w.capturePage()
          fs.writeFileSync('/tmp/smma-overlay-editor.png', edShot.toPNG())
          const info2 = await w.webContents.executeJavaScript(
            "({ editorHidden: document.querySelector('#editor').hidden, replies: document.querySelectorAll('.rrow').length })"
          )

          const analyzed = await w.webContents.executeJavaScript(
            "window.smma.analyze({ text: '对方：你们这个怎么收费？\\n我：基础套餐 3000 一个月\\n对方：太贵了，而且我最近特别忙\\n对方：我再考虑一下吧', identity: 'client', draft: '推进到十分钟沟通' }).then(function (r) { return { source: r.source, tones: r.replies.map(function (x) { return x.tone }), first: r.replies[0].text } })"
          )
          await new Promise(function (r) { setTimeout(r, 500) })
          const edShot2 = await w.capturePage()
          fs.writeFileSync('/tmp/smma-overlay-filled.png', edShot2.toPNG())

          await w.webContents.executeJavaScript("window.smma.copy('smoke-copy-test')")
          await new Promise(function (r) { setTimeout(r, 150) })
          const copied = clipboard.readText()

          if (controlWin) {
            await new Promise(function (resolve) {
              if (!controlWin.webContents.isLoading()) resolve()
              else controlWin.webContents.once('did-finish-load', resolve)
            })
            await new Promise(function (r) { setTimeout(r, 500) })
            const cShot = await controlWin.capturePage()
            fs.writeFileSync('/tmp/smma-control.png', cShot.toPNG())
          }

          console.log('[smoke] windows=' + BrowserWindow.getAllWindows().length +
            ' engine=' + (Engine.TONES || []).length + ' tones' +
            ' dots=' + info.dots + ' scenes=' + info.scenes + ' api=' + info.api +
            ' ring=' + info.ring + ' editorHidden=' + info.editorHidden +
            ' editorOpen=' + !info2.editorHidden + ' replies=' + info2.replies +
            ' analyzed=' + JSON.stringify(analyzed) + ' copied=' + copied +
            ' userData=' + app.getPath('userData'))
        } catch (e) {
          console.log('[smoke] ERROR ' + e.message)
        }
        app.quit()
      }, 1200)
    }
  })
  app.on('will-quit', function () { globalShortcut.unregisterAll() })
  app.on('window-all-closed', function () { app.quit() })
}
