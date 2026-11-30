/**
 * 浏览器预览用的假宿主：没有 Electron preload 注入的 window.smma 时才生效。
 * 让悬浮窗的同一套 UI 代码可以在网页里跑起来，行为与主进程保持一致。
 */
;(function () {
  if (window.smma) return
  var Engine = window.SmmaEngine
  var LS_CFG = 'smma.preview.config.v2'

  var defaultConfig = {
    ocr: { provider: 'auto', intervalMs: 1500, lang: 'zh-Hans' },
    capture: { region: { displayId: 1, x: 120, y: 160, width: 420, height: 620, scaleFactor: 1 } },
    model: { provider: 'rule', baseUrl: '', model: '', apiKey: '', temperature: 0.6, timeoutMs: 20000 },
    vars: { name: '王医生', industry: '牙科诊所' },
    overlay: { pos: null, opacity: 1, clickThrough: false },
    permissions: { readMode: 'ask', autoPaste: false },
    last: { identity: 'client', scenario: '', draft: '' },
    customIdentities: [],
    customScenarios: [],
    update: { auto: true, manifestUrl: '', lastCheck: 0, lastRemote: '', lastNotes: '', lastUrl: '' }
  }

  var demoText = [
    '我：你好，我是做本地牙科诊所获客的',
    '对方：你好，看到你在做牙科，冒昧问下现在主要靠什么渠道来客户？',
    '我：主要靠老客户介绍，偶尔投点广告，但最近越来越贵了',
    '对方：太贵了，而且我最近也特别忙，没时间弄这些',
    '对方：你们这个怎么保证效果？会不会是骗子',
    '对方：我再考虑一下吧'
  ].join('\n')

  function load(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key)) || fallback } catch (e) { return fallback }
  }
  function save(key, value) { try { localStorage.setItem(key, JSON.stringify(value)) } catch (e) {} }
  function clone(v) { return JSON.parse(JSON.stringify(v)) }
  function merge(base, patch) {
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return patch === undefined ? base : patch
    var out = Object.assign({}, base)
    Object.keys(patch).forEach(function (k) { out[k] = merge(base ? base[k] : undefined, patch[k]) })
    return out
  }

  var config = merge(defaultConfig, load(LS_CFG, {}))
  var messages = Engine.parseConversation(demoText)
  var state = {
    running: true,
    provider: 'demo',
    error: '',
    messages: messages,
    context: null,
    replies: [],
    analysis: null,
    source: 'rule',
    last: clone(config.last),
    at: 0
  }
  var stateListeners = []
  var modeListeners = []

  function emit() {
    var payload = clone(state)
    stateListeners.forEach(function (cb) { try { cb(payload) } catch (e) {} })
  }
  function emitMode(m) {
    modeListeners.forEach(function (cb) { try { cb(m) } catch (e) {} })
  }

  function analyze(payload) {
    var p = payload || {}
    var msgs = p.text ? Engine.parseConversation(p.text) : (p.messages || messages)
    if (p.text) messages = msgs
    var identity = p.identity || config.last.identity
    var scenario = p.scenario != null ? p.scenario : config.last.scenario
    var draft = p.draft != null ? p.draft : config.last.draft
    if (p.identity || p.scenario != null || p.draft != null) {
      config.last = { identity: identity, scenario: scenario, draft: draft }
      save(LS_CFG, config)
    }
    var analysis = Engine.recommend({
      messages: msgs,
      draft: draft,
      identity: identity,
      scenario: scenario || undefined,
      contextText: p.contextText || ''
    })
    state.messages = msgs
    state.context = analysis.context
    state.replies = analysis.replies
    state.analysis = analysis
    state.source = 'rule'
    state.last = clone(config.last)
    state.at = Date.now()
    emit()
    return clone(state)
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).catch(function () {})
    }
  }

  window.smma = {
    windowType: 'preview',
    version: '1.0.0 preview',
    getConfig: function () { return Promise.resolve(clone(config)) },
    patchConfig: function (patch) {
      config = merge(config, patch || {})
      save(LS_CFG, config)
      state.last = clone(config.last)
      emit()
      return Promise.resolve(clone(config))
    },
    getState: function () { return Promise.resolve(clone(state)) },
    getAppInfo: function () {
      return Promise.resolve({ version: '1.0.0 preview', platform: 'browser', dataPath: '（预览模式，不落盘）', ocr: 'demo', safeStorage: false })
    },
    getKb: function () { return Promise.resolve({}) },
    setKb: function () { return Promise.resolve(true) },
    resetKb: function () { return Promise.resolve(true) },
    selectRegion: function () { return Promise.resolve(config.capture.region) },
    start: function () { state.running = true; emit(); return Promise.resolve({ running: true }) },
    stop: function () { state.running = false; emit(); return Promise.resolve({ running: false }) },
    analyze: function (payload) { return new Promise(function (r) { setTimeout(function () { r(analyze(payload)) }, 220) }) },
    readClipboardImage: function () {
      return new Promise(function (r) {
        setTimeout(function () { r({ provider: 'demo', lines: demoText.split('\n'), text: demoText, dropped: 0 }) }, 260)
      })
    },
    readScreenOnce: function () {
      return new Promise(function (r) {
        setTimeout(function () { r({ provider: 'demo', lines: demoText.split('\n'), text: demoText, dropped: 0 }) }, 260)
      })
    },
    testModel: function () {
      return new Promise(function (r) {
        setTimeout(function () {
          if (config.model.baseUrl && config.model.apiKey) r({ ok: true, latencyMs: 620, message: '连通正常（演示）' })
          else r({ ok: false, message: '预览模式：请填写 baseUrl 和 apiKey' })
        }, 500)
      })
    },
    copy: copyText,
    checkUpdate: function () {
      return new Promise(function (r) {
        setTimeout(function () {
          r({
            ok: true, manual: true, current: '1.0.0', latest: '1.1.0', hasUpdate: true,
            critical: true, notes: '新增 WeLink 深色模式识别；优化长对话切分。',
            url: '', at: Date.now()
          })
        }, 480)
      })
    },
    updateInfo: function () {
      return Promise.resolve({
        current: '1.0.0', auto: true,
        manifestUrl: (config.update && config.update.manifestUrl) || '',
        lastCheck: (config.update && config.update.lastCheck) || 0,
        lastRemote: '1.1.0', lastNotes: '新增 WeLink 深色模式识别'
      })
    },
    openUpdate: function () { return Promise.resolve(true) },
    resizeOverlay: function () { return Promise.resolve(true) },
    moveOverlay: function () { return Promise.resolve(true) },
    getOverlayPos: function () { return Promise.resolve({ x: 0, y: 0 }) },
    collapseOverlay: function () { return Promise.resolve(true) },
    openEditor: function () { emitMode('editor'); return Promise.resolve(true) },
    backToRing: function () { emitMode('ring'); return Promise.resolve(true) },
    setClickThrough: function () { return Promise.resolve(false) },
    openControl: function () {},
    openOverlay: function () {},
    hideOverlay: function () {},
    quit: function () {},
    onState: function (cb) { stateListeners.push(cb) },
    onLog: function () {},
    onMode: function (cb) { modeListeners.push(cb) }
  }

  analyze({})
})()
