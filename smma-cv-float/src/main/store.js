const fs = require('node:fs')
const path = require('node:path')
const { app } = require('electron')

const DEFAULTS = {
  ocr: { provider: 'auto', intervalMs: 1500, lang: 'zh-Hans' },
  capture: { region: null },
  model: { provider: 'rule', baseUrl: '', model: '', apiKey: '', temperature: 0.6, timeoutMs: 20000 },
  vars: { name: '', industry: '' },
  overlay: { pos: null, opacity: 1, clickThrough: false },
  permissions: { readMode: 'ask', autoPaste: false },
  last: { identity: 'client', scenario: '', draft: '' },
  customIdentities: [],
  customScenarios: [],
  update: { auto: true, manifestUrl: '', lastCheck: 0, lastRemote: '', lastNotes: '', lastUrl: '' }
}

let cached = null

function dataFile() {
  const dir = app.getPath('userData')
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
  return path.join(dir, 'smma-config.json')
}

function merge(base, patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
    return patch === undefined ? base : patch
  }
  const out = Object.assign({}, base)
  Object.keys(patch).forEach(function (k) {
    out[k] = merge(base ? base[k] : undefined, patch[k])
  })
  return out
}

function clone(v) { return JSON.parse(JSON.stringify(v)) }

function load() {
  if (cached) return cached
  let disk = {}
  try {
    if (fs.existsSync(dataFile())) disk = JSON.parse(fs.readFileSync(dataFile(), 'utf8')) || {}
  } catch (e) { disk = {} }
  cached = merge(clone(DEFAULTS), disk)
  return cached
}

function persist() {
  try { fs.writeFileSync(dataFile(), JSON.stringify(cached, null, 2), 'utf8') } catch (e) {}
}

function getConfig() { return clone(load()) }

function patchConfig(patch) {
  cached = merge(load(), patch || {})
  persist()
  return clone(cached)
}

function get(key) { return key == null ? getConfig() : clone(load()[key]) }

function set(key, value) {
  if (key == null) return getConfig()
  if (typeof key === 'object') return patchConfig(key)
  const p = {}
  p[key] = value
  return patchConfig(p)
}

module.exports = { DEFAULTS, getConfig, patchConfig, get, set }
