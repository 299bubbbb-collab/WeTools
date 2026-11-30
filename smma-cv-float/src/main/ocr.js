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
  const out = await run('powershell.exe', [
    '-NoProfile',
    '-NonInteractive',
    '-ExecutionPolicy', 'Bypass',
    '-File', script,
    '-Path', imagePath,
    '-Lang', lang || 'zh-Hans'
  ])
  return out
}

async function runTesseract(imagePath) {
  return run('tesseract', [imagePath, 'stdout', '-l', 'chi_sim+eng', '--psm', '6'], {
    env: Object.assign({}, process.env, { OMP_THREAD_LIMIT: '1' })
  })
}

/**
 * @returns {Promise<{provider:string,text:string,lines:string[]}>}
 */
async function recognize(imagePath, config) {
  const provider = resolveProvider(config)
  if (provider === 'off') return { provider: 'off', text: '', lines: [] }
  const raw = provider === 'windows'
    ? await runWindows(imagePath, config && config.lang)
    : await runTesseract(imagePath)
  const lines = String(raw || '')
    .split(/\r?\n/)
    .map(function (s) { return s.trim() })
    .filter(Boolean)
  return { provider: provider, text: lines.join('\n'), lines: lines }
}

module.exports = { recognize, resolveProvider, commandExists }
