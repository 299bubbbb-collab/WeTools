/**
 * 浏览器预览用的假宿主：只有在没有 Electron preload 注入的 window.smma 时才生效。
 * 让控制台 / 悬浮窗的同一套 UI 代码可以直接在网页里跑起来。
 */
;(function () {
  if (window.smma) return
  const Engine = window.SmmaEngine
  const LS_CFG = 'smma.preview.config'
  const LS_KB = 'smma.preview.kb'

  const defaultConfig = {
    ocr: { provider: 'auto', intervalMs: 1500, lang: 'zh-Hans' },
    capture: { region: { displayId: 1, x: 120, y: 160, width: 420, height: 620, scaleFactor: 1 } },
    llm: { enabled: false, baseUrl: 'https://api.openai.com/v1', apiKey: '', model: 'gpt-4o-mini' },
    vars: { name: '王医生', industry: '牙科诊所' },
    overlay: { bounds: null, opacity: 0.94, clickThrough: false }
  }

  const demoLines = [
    '你好，在吗？我是做本地牙科诊所的',
    '你好呀，看到你在做牙科，冒昧问下：现在主要靠什么渠道来客户？',
    '主要靠老客户介绍，偶尔投点广告，但最近越来越贵了',
    '太贵了，而且我最近也特别忙，没时间弄这些',
    '你们这个怎么保证效果？会不会是骗子',
    '我再考虑一下吧'
  ]

  function load(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key)) || fallback } catch (e) { return fallback }
  }
  function save(key, value) { try { localStorage.setItem(key, JSON.stringify(value)) } catch (e) {} }
  function merge(base, patch) {
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return patch === undefined ? base : patch
    const out = Object.assign({}, base)
    Object.keys(patch).forEach(function (k) { out[k] = merge(base ? base[k] : undefined, patch[k]) })
    return out
  }

  let config = merge(defaultConfig, load(LS_CFG, {}))
  let kb = load(LS_KB, null)
  const kbReady = fetch('../../main/kb.default.json')
    .then(function (r) { return r.json() })
    .then(function (data) { if (!kb) kb = data; return kb })
    .catch(function () { if (!kb) kb = { stages: [], objections: [], global: {} }; return kb })
  const state = { running: false, provider: 'demo', error: '', transcript: [], analysis: null, region: config.capture.region, overlay: config.overlay, at: 0 }
  const stateListeners = []
  const logListeners = []
  const logs = []
  let idx = 0
  let timer = null

  function emit() {
    state.config = config
    stateListeners.forEach(function (cb) { try { cb(JSON.parse(JSON.stringify(state))) } catch (e) {} })
  }
  function log(level, message) {
    const entry = { level: level, message: message, at: Date.now() }
    logs.push(entry)
    if (logs.length > 100) logs.shift()
    logListeners.forEach(function (cb) { try { cb(entry) } catch (e) {} })
  }

  function analyze(text) {
    const messages = Array.isArray(text)
      ? text
      : Engine.cleanTranscript(String(text || '').split(/\r?\n|。/), 40)
    const analysis = Engine.recommend({ messages: messages, kb: kb || { stages: [], objections: [] }, vars: config.vars })
    state.transcript = messages
    state.analysis = analysis
    state.at = Date.now()
    return analysis
  }

  function step() {
    if (!state.running) return
    idx = Math.min(idx + 1, demoLines.length)
    const messages = demoLines.slice(0, idx)
    const analysis = analyze(messages)
    emit()
    log('info', '识别到 ' + messages.length + ' 行 · 阶段：' + analysis.stage.name + (analysis.objection ? ' · 异议：' + analysis.objection.name : ''))
    if (idx >= demoLines.length) {
      idx = 0
    }
  }

  window.smma = {
    windowType: 'preview',
    getConfig: async function () { return JSON.parse(JSON.stringify(config)) },
    patchConfig: async function (patch) {
      config = merge(config, patch)
      save(LS_CFG, config)
      state.overlay = config.overlay
      state.region = config.capture.region
      emit()
      return JSON.parse(JSON.stringify(config))
    },
    getKb: async function () { await kbReady; return JSON.parse(JSON.stringify(kb || {})) },
    setKb: async function (next) {
      await kbReady
      kb = next
      save(LS_KB, kb)
      log('info', '知识库已保存（预览模式仅存浏览器）')
      return kb
    },
    resetKb: async function () {
      await kbReady
      const res = await fetch('../../main/kb.default.json')
      kb = await res.json()
      save(LS_KB, kb)
      return kb
    },
    getState: async function () { return JSON.parse(JSON.stringify(state)) },
    getAppInfo: async function () { return { version: '0.1.0 preview', dataPath: '（浏览器预览模式，不落盘）' } },
    selectRegion: async function () {
      await new Promise(function (r) { setTimeout(r, 500) })
      const rect = { displayId: 1, x: 120, y: 160, width: 420, height: 620, scaleFactor: 1 }
      config = merge(config, { capture: { region: rect } })
      save(LS_CFG, config)
      state.region = rect
      log('info', '（预览）已设置识别区域 420×620')
      emit()
      return rect
    },
    start: async function () {
      await kbReady
      state.running = true
      idx = 0
      state.provider = 'demo'
      clearInterval(timer)
      timer = setInterval(step, 2200)
      step()
      log('info', '（预览）已开始模拟实时识别')
      emit()
      return JSON.parse(JSON.stringify(state))
    },
    stop: async function () {
      state.running = false
      clearInterval(timer)
      log('info', '（预览）已暂停')
      emit()
      return JSON.parse(JSON.stringify(state))
    },
    analyze: async function (text, isLines) {
      const a = isLines ? analyze(text) : analyze(String(text || ''))
      emit()
      return JSON.parse(JSON.stringify(a))
    },
    copy: async function (text) { if (navigator.clipboard) navigator.clipboard.writeText(text) },
    setClickThrough: async function (v) {
      config = merge(config, { overlay: { clickThrough: !!v } })
      save(LS_CFG, config)
      emit()
      return !!v
    },
    openControl: function () {},
    openOverlay: function () {},
    hideOverlay: function () {},
    quit: function () {},
    onState: function (cb) { stateListeners.push(cb); if (state.at) cb(JSON.parse(JSON.stringify(state))) },
    onLog: function (cb) { logListeners.push(cb); logs.slice(-30).forEach(function (l) { cb(l) }) }
  }

  kbReady.then(function () { window.smma.start() })
})()
