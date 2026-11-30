const { spawn } = require('node:child_process')
const { spawnSync } = require('node:child_process')
const path = require('node:path')

function commandExists(cmd) {
  const checker = process.platform === 'win32' ? 'where' : 'which'
  const r = spawnSync(checker, [cmd], { stdio: 'ignore' })
  return r.status === 0
}

function resolveProvider(config) {
  const want = (config && config.provider) || 'auto'
  if (want === 'off') return 'off'
  if (want === 'windows') return 'windows'
  if (want === 'tesseract') return 'tesseract'
  // auto
  if (process.platform === 'win32' && commandExists('powershell')) return 'windows'
  if (commandExists('tesseract')) return 'tesseract'
  return 'off'
}

function run(cmd, args, opts) {
  return new Promise(function (resolve, reject) {
    const child = spawn(cmd, args, Object.assign({ windowsHide: true }, opts))
    let out = ''
    let err = ''
    const timer = setTimeout(function () {
      try { child.kill() } catch (e) {}
      reject(new Error('OCR 超时'))
    }, 20000)
    child.stdout.on('data', function (d) { out += d.toString('utf8') })
    child.stderr.on('data', function (d) { err += d.toString('utf8') })
    child.on('error', function (e) { clearTimeout(timer); reject(e) })
    child.on('close', function (code) {
      clearTimeout(timer)
      if (code === 0) resolve(out)
      else reject(new Error('OCR 失败(' + code + '): ' + err.slice(0, 300)))
    })
  })
}

async function runWindows(imagePath, lang) {
  const script = path.join(__dirname, 'windows-ocr.ps1')
  return run('powershell.exe', [
    '-NoProfile',
    '-NonInteractive',
    '-ExecutionPolicy', 'Bypass',
    '-File', script,
    '-Path', imagePath,
    '-Lang', lang || 'zh-Hans'
  ])
}

async function runTesseractTsv(imagePath) {
  return run('tesseract', [imagePath, 'stdout', '-l', 'chi_sim+eng', '--psm', '6', 'tsv'], {
    env: Object.assign({}, process.env, { OMP_THREAD_LIMIT: '1' })
  })
}

// 解析 Windows OCR 输出的 JSON：[{t,x,y,w,h}, ...]
// 解析失败时回退为纯文本行（无坐标）。
function parseWindows(raw) {
  var str = String(raw || '').trim()
  if (!str) return []
  try {
    var parsed = JSON.parse(str)
    var arr = Array.isArray(parsed) ? parsed : (parsed ? [parsed] : [])
    var blocks = []
    arr.forEach(function (r) {
      if (!r || typeof r.t !== 'string' || !r.t.trim()) return
      blocks.push({
        text: r.t.trim(),
        x: Number(r.x) || 0,
        y: Number(r.y) || 0,
        w: Number(r.w) || 1,
        h: Number(r.h) || 1
      })
    })
    return blocks
  } catch (e) {
    // 回退：按行切分，无坐标
    return str.split(/\r?\n/).map(function (s) { return s.trim() }).filter(Boolean)
  }
}

// 解析 Tesseract TSV：列为 level page_num block_num par_num line_num word_num left top width height conf text
// 按 (block,par,line) 分组，合并包围盒与文本。
function parseTsv(raw) {
  var str = String(raw || '')
  var lines = str.split(/\r?\n/)
  var groups = {}
  var order = []
  for (var i = 0; i < lines.length; i++) {
    var cols = lines[i].split('\t')
    if (cols.length < 12) continue
    if (cols[0] === 'level') continue // 表头
    var text = (cols[11] || '').trim()
    if (!text) continue
    var key = cols[2] + '-' + cols[3] + '-' + cols[4]
    var left = parseInt(cols[6], 10)
    var top = parseInt(cols[7], 10)
    var w = parseInt(cols[8], 10)
    var h = parseInt(cols[9], 10)
    if (!groups[key]) {
      groups[key] = { x: left, y: top, x2: left + w, y2: top + h, words: [text] }
      order.push(key)
    } else {
      var g = groups[key]
      g.x = Math.min(g.x, left)
      g.y = Math.min(g.y, top)
      g.x2 = Math.max(g.x2, left + w)
      g.y2 = Math.max(g.y2, top + h)
      g.words.push(text)
    }
  }
  return order.map(function (k) {
    var g = groups[k]
    return {
      text: g.words.join(''),
      x: g.x,
      y: g.y,
      w: Math.max(1, g.x2 - g.x),
      h: Math.max(1, g.y2 - g.y)
    }
  })
}

/**
 * @returns {Promise<{provider:string,text:string,lines:Array}>}
 *   lines 的元素是带坐标的块 {text,x,y,w,h}；回退时是纯字符串。
 */
async function recognize(imagePath, config) {
  const provider = resolveProvider(config)
  if (provider === 'off') return { provider: 'off', text: '', lines: [] }
  let blocks = []
  if (provider === 'windows') {
    const raw = await runWindows(imagePath, config && config.lang)
    blocks = parseWindows(raw)
  } else {
    const raw = await runTesseractTsv(imagePath)
    blocks = parseTsv(raw)
  }
  const text = blocks.map(function (b) { return typeof b === 'object' ? b.text : String(b) }).join('\n')
  return { provider: provider, text: text, lines: blocks }
}

module.exports = { recognize, resolveProvider, commandExists, parseWindows, parseTsv }
