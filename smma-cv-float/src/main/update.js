/**
 * 版本检查 + 升级提醒（不是 AI 自改代码）。
 *
 * 更新清单是一个 JSON（可放在任意静态地址 / GitHub Releases 的 raw 文件）：
 * {
 *   "version": "1.1.0",
 *   "url": "https://example.com/huashu-1.1.0.exe",
 *   "notes": "新增…；修复…",
 *   "critical": true,
 *   "publishedAt": "2026-12-01"
 * }
 *
 * 规则：
 * - 启动 10 秒后检查；距上次检查不足 30 天则跳过（每月一次）。
 * - 有新版：托盘通知，控制台显示；重点版本（critical）直接弹窗。
 * - 只有你点「去下载」才会打开浏览器，不静默安装。
 */
const { app, dialog, shell, Notification } = require('electron')
const store = require('./store')

const MONTH = 30 * 24 * 60 * 60 * 1000
const TIMEOUT = 9000

function parseVersion(v) {
  return String(v || '')
    .replace(/^v/i, '')
    .split(/[.\-+]/)
    .map(function (n) { return parseInt(n, 10) || 0 })
}

function compareVersion(a, b) {
  const pa = parseVersion(a)
  const pb = parseVersion(b)
  const len = Math.max(pa.length, pb.length)
  for (let i = 0; i < len; i++) {
    const x = pa[i] || 0
    const y = pb[i] || 0
    if (x > y) return 1
    if (x < y) return -1
  }
  return 0
}

function fetchJson(url, redirects) {
  return new Promise(function (resolve, reject) {
    let target
    try { target = new URL(url) } catch (e) { return reject(new Error('更新地址不是合法 URL')) }
    const mod = target.protocol === 'http:' ? require('node:http') : require('node:https')
    const req = mod.get(target, { headers: { 'user-agent': 'smma-cv-float', accept: 'application/json' } }, function (res) {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && (redirects || 0) < 3) {
        res.resume()
        return resolve(fetchJson(new URL(res.headers.location, target).toString(), (redirects || 0) + 1))
      }
      if (res.statusCode !== 200) {
        res.resume()
        return reject(new Error('HTTP ' + res.statusCode))
      }
      let data = ''
      res.setEncoding('utf8')
      res.on('data', function (chunk) {
        data += chunk
        if (data.length > 512 * 1024) {
          req.destroy()
          reject(new Error('更新清单过大'))
        }
      })
      res.on('end', function () {
        try { resolve(JSON.parse(data)) } catch (e) { reject(new Error('更新清单不是合法 JSON')) }
      })
    })
    req.on('error', reject)
    req.setTimeout(TIMEOUT, function () { req.destroy(new Error('连接超时')) })
  })
}

function currentVersion() { return app.getVersion() }

async function checkOnce(opts) {
  const options = opts || {}
  const cfg = store.getConfig()
  const url = String((cfg.update && cfg.update.manifestUrl) || '').trim()
  const current = currentVersion()

  if (!url) {
    if (options.manual) return { ok: false, manual: true, current: current, error: '还没配置更新地址（控制台 → 版本与更新）' }
    return { ok: false, manual: false, current: current, skipped: true, error: '未配置更新地址' }
  }

  const remote = await fetchJson(url)
  const latest = String(remote.version || '').replace(/^v/i, '')
  if (!latest) throw new Error('更新清单缺少 version 字段')

  const hasUpdate = compareVersion(latest, current) > 0
  const result = {
    ok: true,
    manual: !!options.manual,
    current: current,
    latest: latest,
    hasUpdate: hasUpdate,
    critical: !!remote.critical,
    notes: String(remote.notes || ''),
    url: String(remote.url || ''),
    publishedAt: String(remote.publishedAt || ''),
    at: Date.now()
  }

  const patch = {
    update: {
      lastCheck: result.at,
      lastRemote: latest,
      lastNotes: result.notes,
      lastUrl: result.url
    }
  }
  if (result.hasUpdate) {
    patch.update.lastSeenVersion = latest
    patch.update.lastSeenCritical = result.critical
  }
  store.patchConfig(patch)
  return result
}

function notify(result) {
  if (!result || !result.hasUpdate) return
  const title = (result.critical ? '重要更新 ' : '有新版本 ') + result.latest
  try {
    if (Notification.isSupported()) {
      const n = new Notification({ title: title, body: result.notes || '点击控制台查看更新说明' })
      n.on('click', function () {
        if (result.url) shell.openExternal(result.url)
      })
      n.show()
    }
  } catch (e) { /* 系统通知不可用时忽略，控制台仍会显示 */ }
}

async function prompt(result) {
  if (!result || !result.hasUpdate) return { opened: false }
  const detail = (result.notes ? result.notes + '\n\n' : '') +
    '当前版本 ' + result.current + ' → 新版本 ' + result.latest +
    (result.url ? '\n下载地址：' + result.url : '\n（更新清单里还没有下载地址）')
  const res = await dialog.showMessageBox({
    type: result.critical ? 'warning' : 'info',
    title: result.critical ? '重要更新 ' + result.latest : '发现新版本 ' + result.latest,
    message: result.critical ? '建议尽快升级到 ' + result.latest : '有新版本 ' + result.latest,
    detail: detail,
    buttons: ['去下载', '稍后'],
    defaultId: 0,
    cancelId: 1,
    noLink: true
  })
  if (res.response === 0 && result.url) {
    await shell.openExternal(result.url)
    return { opened: true }
  }
  return { opened: false }
}

function info() {
  const cfg = store.getConfig()
  const u = cfg.update || {}
  return {
    current: currentVersion(),
    auto: u.auto !== false,
    manifestUrl: u.manifestUrl || '',
    lastCheck: u.lastCheck || 0,
    lastRemote: u.lastRemote || '',
    lastNotes: u.lastNotes || ''
  }
}

function isDue(cfg) {
  const u = cfg.update || {}
  if (u.auto === false) return false
  if (!String(u.manifestUrl || '').trim()) return false
  if (!u.lastCheck) return true
  return Date.now() - Number(u.lastCheck) > MONTH
}

function start() {
  setTimeout(async function () {
    try {
      const cfg = store.getConfig()
      if (!isDue(cfg)) return
      const result = await checkOnce({ manual: false })
      if (!result.ok) return
      if (result.hasUpdate) notify(result)
    } catch (e) {
      console.log('[update] 检查失败：' + e.message)
    }
  }, 10000)
}

module.exports = { checkOnce, prompt, notify, info, start, compareVersion, currentVersion, isDue }
