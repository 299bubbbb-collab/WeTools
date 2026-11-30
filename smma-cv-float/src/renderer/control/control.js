;(function () {
  var smma = window.smma
  if (!smma) return

  var $ = function (id) { return document.getElementById(id) }
  var config = null

  function setStatus(text, cls) {
    var el = $('statusPill')
    el.textContent = text
    el.className = 'status' + (cls ? ' ' + cls : '')
  }

  function fmtRegion(r) {
    if (!r) return '未选择'
    return r.width + '×' + r.height + ' @ (' + r.x + ',' + r.y + ')'
  }

  function renderConfig(c) {
    config = c
    $('regionText').textContent = fmtRegion(c.capture && c.capture.region)
    $('baseUrl').value = (c.model && c.model.baseUrl) || ''
    $('modelName').value = (c.model && c.model.model) || ''
    $('apiKey').value = (c.model && c.model.apiKey) || ''
    $('varsName').value = (c.vars && c.vars.name) || ''
    $('varsIndustry').value = (c.vars && c.vars.industry) || ''
    $('updUrl').value = (c.update && c.update.manifestUrl) || ''
  }

  function fmtTime(ts) {
    if (!ts) return '还没检查过'
    var d = new Date(ts)
    function p(n) { return String(n).padStart(2, '0') }
    return '上次检查 ' + (d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes())
  }

  function renderUpdate(info) {
    if (!info) return
    $('updCurrent').textContent = 'v' + info.current
    $('updLast').textContent = fmtTime(info.lastCheck)
    if (info.lastRemote) $('updLast').textContent += ' · 远端 v' + info.lastRemote
  }

  function pushLog(level, message) {
    var box = $('logs')
    var line = document.createElement('div')
    if (level === 'error') line.className = 'err'
    else if (level === 'warn') line.className = 'warn'
    var t = new Date()
    var hh = String(t.getHours()).padStart(2, '0')
    var mm = String(t.getMinutes()).padStart(2, '0')
    var ss = String(t.getSeconds()).padStart(2, '0')
    line.textContent = '[' + hh + ':' + mm + ':' + ss + '] ' + message
    box.appendChild(line)
    box.scrollTop = box.scrollHeight
  }

  $('btnRegion').addEventListener('click', function () {
    smma.selectRegion().then(function (r) {
      if (r) {
        $('regionText').textContent = fmtRegion(r)
        pushLog('info', '已框选区域：' + fmtRegion(r))
      } else {
        pushLog('warn', '已取消框选')
      }
    }).catch(function (e) { pushLog('error', e.message) })
  })

  $('btnStart').addEventListener('click', function () {
    smma.start().then(function () {
      setStatus('识别中', 'on')
      pushLog('info', '开始识别')
    }).catch(function (e) {
      setStatus('启动失败', 'err')
      pushLog('error', e.message)
    })
  })

  $('btnStop').addEventListener('click', function () {
    smma.stop().then(function () {
      setStatus('已停止')
      pushLog('info', '已停止识别')
    })
  })

  $('btnOverlay').addEventListener('click', function () { smma.openOverlay() })

  $('btnTestModel').addEventListener('click', function () {
    var patch = {
      model: {
        baseUrl: $('baseUrl').value.trim(),
        model: $('modelName').value.trim(),
        apiKey: $('apiKey').value.trim(),
        provider: 'openai'
      }
    }
    $('modelResult').textContent = '测试中…'
    smma.patchConfig(patch).then(function () { return smma.testModel() }).then(function (r) {
      $('modelResult').textContent = r.ok ? ('连通正常 ' + (r.latencyMs || '') + 'ms') : ('失败：' + r.message)
    }).catch(function (e) { $('modelResult').textContent = '失败：' + e.message })
  })

  $('btnSaveVars').addEventListener('click', function () {
    smma.patchConfig({ vars: { name: $('varsName').value.trim(), industry: $('varsIndustry').value.trim() } })
      .then(function (c) { renderConfig(c); pushLog('info', '已保存个性化设置') })
  })

  $('btnCheckUpdate').addEventListener('click', function () {
    var btn = $('btnCheckUpdate')
    var url = $('updUrl').value.trim()
    $('updResult').textContent = '检查中…'
    btn.disabled = true
    smma.patchConfig({ update: { manifestUrl: url } })
      .then(function () { return smma.checkUpdate() })
      .then(function (r) {
        if (!r) return
        if (!r.ok) { $('updResult').textContent = '失败：' + (r.error || '未知错误'); return }
        if (r.hasUpdate) {
          $('updResult').textContent = '发现 v' + r.latest + (r.critical ? '（重要）' : '') + '，已弹窗提示'
          pushLog('info', '发现新版本 v' + r.latest + '：' + (r.notes || ''))
        } else {
          $('updResult').textContent = '已是最新 v' + r.current
        }
        if (r.at) $('updLast').textContent = fmtTime(r.at)
        if (r.latest) $('updLast').textContent += ' · 远端 v' + r.latest
      })
      .catch(function (e) { $('updResult').textContent = '失败：' + e.message })
      .then(function () { btn.disabled = false })
  })

  smma.getConfig().then(renderConfig)
  if (smma.updateInfo) smma.updateInfo().then(renderUpdate).catch(function () {})
  smma.getAppInfo().then(function (info) {
    $('ver').textContent = 'v' + info.version
    $('ocrProvider').textContent = info.ocr === 'off' ? '不可用（请装 tesseract 或用 Windows）' : info.ocr
    if (info.ocr === 'off') pushLog('warn', 'OCR 不可用：Windows 上应自动用系统 OCR；否则安装 tesseract')
  })
  smma.getState().then(function (s) {
    setStatus(s.running ? '识别中' : '未启动', s.running ? 'on' : (s.error ? 'err' : ''))
  })

  smma.onState(function (s) {
    setStatus(s.running ? '识别中' : (s.error ? '出错' : '已停止'), s.running ? 'on' : (s.error ? 'err' : ''))
    if (s.error) pushLog('error', s.error)
  })
  smma.onLog(function (l) {
    pushLog(l.level, l.message)
  })
})()
