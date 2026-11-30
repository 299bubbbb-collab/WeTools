const fs = require('node:fs')
const path = require('node:path')

const DEFAULT_CONFIG = {
  ocr: {
    provider: 'auto', // auto | windows | tesseract | off
    intervalMs: 1500,
    lang: 'zh-Hans'
  },
  capture: {
    region: null // {x,y,width,height} 物理像素
  },
  model: {
    provider: 'rule', // rule | openai
    baseUrl: '',
    model: '',
    apiKeyEnc: '',
    temperature: 0.6,
    timeoutMs: 20000
  },
  vars: {
    name: '',
    industry: ''
  },
  overlay: {
    pos: null,
    opacity: 1,
    clickThrough: false
  },
  permissions: {
    readMode: 'ask', // ask | auto
    autoPaste: false
  },
  last: {
    identity: 'peer',
    scenario: '',
    draft: ''
  },
  customIdentities: [], // 用户自建身份 [{id,name,color}]
  customScenarios: []   // 用户自建类别
}

function deepMerge(base, patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return patch === undefined ? base : patch
  const out = Array.isArray(base) ? base.slice() : Object.assign({}, base)
  Object.keys(patch).forEach(function (k) {
    out[k] = deepMerge(base ? base[k] : undefined, patch[k])
  })
  return out
}

class Store {
  constructor(baseDir) {
    this.dir = baseDir
    this.configPath = path.join(baseDir, 'config.json')
    this.kbPath = path.join(baseDir, 'kb.json')
    this.config = Object.assign({}, DEFAULT_CONFIG)
    this.kb = null
    this.ensure()
  }

  ensure() {
    if (!fs.existsSync(this.dir)) fs.mkdirSync(this.dir, { recursive: true })
    this.config = deepMerge(DEFAULT_CONFIG, this.readJson(this.configPath, {}))
    let kb = this.readJson(this.kbPath, null)
    if (!kb) {
      kb = this.readJson(path.join(__dirname, 'kb.default.json'), { stages: [], objections: [], global: {} })
      this.writeJson(this.kbPath, kb)
    }
    this.kb = kb
  }

  readJson(file, fallback) {
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8'))
    } catch (e) {
      return fallback
    }
  }

  writeJson(file, data) {
    fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf8')
  }

  getConfig() {
    return this.config
  }

  patchConfig(patch) {
    this.config = deepMerge(this.config, patch || {})
    this.writeJson(this.configPath, this.config)
    return this.config
  }

  getKb() {
    return this.kb
  }

  setKb(kb) {
    if (!kb || !Array.isArray(kb.stages)) throw new Error('知识库格式不正确：缺少 stages 数组')
    this.kb = kb
    this.writeJson(this.kbPath, kb)
    return this.kb
  }

  resetKb() {
    const kb = this.readJson(path.join(__dirname, 'kb.default.json'), { stages: [], objections: [], global: {} })
    this.writeJson(this.kbPath, kb)
    this.kb = kb
    return kb
  }
}

module.exports = { Store, DEFAULT_CONFIG, deepMerge }
