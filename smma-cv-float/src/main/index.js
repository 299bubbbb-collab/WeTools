const path = require('node:path')
const fs = require('node:fs')
const {
  app, BrowserWindow, ipcMain, globalShortcut, screen, clipboard, shell
} = require('electron')

const { Store } = require('./store')
const { selectRegion, captureRegion } = require('./capture')
const { recognize, resolveProvider } = require('./ocr')
const Engine = require('../shared/engine')
const { callLlm } = require('./llm')

const store = new Store(path.join(app.getPath('userData'), 'smma-cv-float'))
let overlayWin = null
let controlWin = null
let session = {
  running: false,
  timer: null,
  busy: false,
  transcript: [],
  analysis: null,
  prevStage: null,
  error: '',
  provider: 'off',
  at: 0
}
let saveBoundsTimer = null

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
    width: 1000,
    height: 740,
    minWidth: 860,
    minHeight: 620,
    title: 'SMMA 话术顾问 · 控制台',
    backgroundColor: '#0f1117',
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

function createOverlayWindow(show) {
  if (overlayWin && !overlayWin.isDestroyed()) {
    if (show) overlayWin.show()
    return overlayWin
  }
  const cfg = store.getConfig()
  const area = screen.getPrimaryDisplay().workArea
  const saved = cfg.overlay.bounds
  const bounds = saved || {
    x: area.x + area.width - 452,
    y: area.y + 64,
    width: 424,
    height: 640
  }
  overlayWin = new BrowserWindow({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    minWidth: 340,
    minHeight: 460,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: true,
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
  overlayWin.setOpacity(Number(cfg.overlay.opacity) || 0.94)
  if (cfg.overlay.clickThrough) overlayWin.setIgnoreMouseEvents(true, { forward: true })
  overlayWin.loadFile(path.join(__dirname, '../renderer/overlay/index.html'))
  overlayWin.once('ready-to-show', function () {
    if (show) overlayWin.showInactive()
    pushState()
  })
  const persist = function () {
    clearTimeout(saveBoundsTimer)
    saveBoundsTimer = setTimeout(function () {
      if (!overlayWin || overlayWin.isDestroyed()) return
      store.patchConfig({ overlay: { bounds: overlayWin.getBounds() } })
    }, 400)
  }
  overlayWin.on('moved', persist)
  overlayWin.on('resized', persist)
  overlayWin.on('closed', function () { overlayWin = null })
  return overlayWin
}

function broadcast(channel, payload) {
  ;[overlayWin, controlWin].forEach(function (w) {
    if (w && !w.isDestroyed()) w.webContents.send(channel, payload)
  })
}

function stateSnapshot() {
  return {
    running: session.running,
    provider: session.provider,
    error: session.error,
    transcript: session.transcript.slice(-6),
    analysis: session.analysis,
    region: store.getConfig().capture.region,
    overlay: store.getConfig().overlay,
    at: session.at
  }
}

function pushState() {
  broadcast('state', stateSnapshot())
}

function log(level, message, extra) {
  broadcast('log', {
    level: level,
    message: message,
    extra: extra || null,
    at: Date.now()
  })
}

async function buildAnalysis(transcript) {
  const cfg = store.getConfig()
  const rule = Engine.recommend({
    messages: transcript,
    kb: store.getKb(),
    vars: cfg.vars,
    prevStageId: session.prevStage
  })
  rule.source = 'rule'

  if (cfg.llm && cfg.llm.enabled && cfg.llm.apiKey) {
    const ai = await callLlm({
      llm: cfg.llm,
      kb: store.getKb(),
      messages: transcript,
      vars: cfg.vars,
      onError: function (e) { log('warn', 'AI 生成失败，已回退规则话术：' + e.message) }
    })
    if (ai && ai.suggestions && ai.suggestions.length) {
      const seen = {}
      const merged = []
      ai.suggestions.concat(rule.suggestions).forEach(function (s) {
        if (!s || !s.text || seen[s.text]) return
        seen[s.text] = true
        merged.push(s)
      })
      let stage = rule.stage
      if (ai.stage) {
        const found = (store.getKb().stages || []).find(function (s) { return s.id === ai.stage })
        if (found) stage = Object.assign({}, rule.stage, { id: found.id, name: found.name, goal: found.goal })
      }
      return {
        stage: stage,
        objection: ai.objection ? { id: '', name: ai.objection } : rule.objection,
        suggestions: merged.slice(0, 3),
        next: rule.next,
        source: 'llm',
        at: Date.now()
      }
    }
  }
  return rule
}

async function tick() {
  if (!session.running || session.busy) return
  session.busy = true
  try {
    const cfg = store.getConfig()
    if (!cfg.capture.region) throw new Error('尚未选择识别区域')
    const file = await captureRegion(cfg.capture.region)
    const ocr = await recognize(file, cfg.ocr)
    session.provider = ocr.provider
    if (ocr.provider === 'off') throw new Error('OCR 不可用：请在设置里选择识别引擎')
    const lines = Engine.cleanTranscript(ocr.lines, 40)
    session.transcript = lines
    const analysis = await buildAnalysis(lines)
    session.analysis = analysis
    if (lines.length) session.prevStage = analysis.stage && analysis.stage.id
    session.error = ''
    session.at = Date.now()
    pushState()
    log('info', '识别到 ' + lines.length + ' 行 · 阶段：' + (analysis.stage ? analysis.stage.name : '-') +
      (analysis.objection ? ' · 异议：' + analysis.objection.name : ''))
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
  if (!cfg.capture.region) throw new Error('请先点击“选择识别区域”框选聊天窗口')
  const provider = resolveProvider(cfg.ocr)
  session.provider = provider
  if (provider === 'off') throw new Error('OCR 不可用：Windows 自带 OCR 或安装 tesseract 后重试')
  session.running = true
  session.error = ''
  createOverlayWindow(true)
  clearInterval(session.timer)
  session.timer = setInterval(tick, Math.max(600, Number(cfg.ocr.intervalMs) || 1500))
  tick()
  pushState()
  log('info', '已开始实时识别（' + provider + '）')
  return stateSnapshot()
}

function stopSession() {
  session.running = false
  clearInterval(session.timer)
  session.timer = null
  pushState()
  log('info', '已暂停实时识别')
  return stateSnapshot()
}

function registerIpc() {
  ipcMain.handle('config:get', function () { return store.getConfig() })
  ipcMain.handle('state:get', function () { return stateSnapshot() })
  ipcMain.handle('app:info', function () {
    return { version: app.getVersion(), dataPath: path.join(app.getPath('userData'), 'smma-cv-float') }
  })
  ipcMain.handle('config:patch', function (_e, patch) {
    const cfg = store.patchConfig(patch)
    if (overlayWin && !overlayWin.isDestroyed()) {
      if (patch.overlay && patch.overlay.opacity != null) overlayWin.setOpacity(Number(patch.overlay.opacity) || 0.94)
      if (patch.overlay && patch.overlay.clickThrough != null) {
        overlayWin.setIgnoreMouseEvents(!!patch.overlay.clickThrough, { forward: true })
      }
    }
    if (patch.ocr && patch.ocr.intervalMs && session.running) {
      clearInterval(session.timer)
      session.timer = setInterval(tick, Math.max(600, Number(patch.ocr.intervalMs) || 1500))
    }
    pushState()
    return cfg
  })
  ipcMain.handle('kb:get', function () { return store.getKb() })
  ipcMain.handle('kb:set', function (_e, kb) {
    const saved = store.setKb(kb)
    log('info', '知识库已保存：' + (saved.stages || []).length + ' 个阶段 / ' + (saved.objections || []).length + ' 类异议')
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
  ipcMain.handle('session:analyze', async function (_e, text) {
    const cfg = store.getConfig()
    const lines = Engine.cleanTranscript(String(text || '').split(/\r?\n|。/), 40)
    session.transcript = lines
    const analysis = await buildAnalysis(lines)
    session.analysis = analysis
    if (lines.length) session.prevStage = analysis.stage && analysis.stage.id
    session.error = ''
    session.at = Date.now()
    pushState()
    return analysis
  })
  ipcMain.handle('clipboard:write', function (_e, text) {
    clipboard.writeText(String(text || ''))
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
    ['CommandOrControl+Alt+S', function () { session.running ? stopSession() : startSession() }],
    ['CommandOrControl+Alt+H', function () {
      const w = createOverlayWindow(true)
      if (w.isVisible()) w.hide()
      else w.showInactive()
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
      setTimeout(function () {
        console.log('[smoke] windows=' + BrowserWindow.getAllWindows().length +
          ' stages=' + (store.getKb().stages || []).length +
          ' userData=' + app.getPath('userData'))
        app.quit()
      }, 2500)
    }
  })
  app.on('will-quit', function () { globalShortcut.unregisterAll() })
  app.on('window-all-closed', function () { app.quit() })
}
