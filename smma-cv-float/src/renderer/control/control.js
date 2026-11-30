;(function () {
  'use strict'
  var smma = window.smma
  var Engine = window.SmmaEngine
  var cfg = null
  var state = null

  var $ = function (id) { return document.getElementById(id) }

  function toast(msg) {
    var el = $('modelTest')
    if (el) { el.textContent = msg; setTimeout(function () { if (el.textContent === msg) el.textContent = '' }, 2600) }
  }

  /* ---------------- 导航 ---------------- */
  document.querySelectorAll('.nav-item').forEach(function (btn) {
    btn.addEventListener('click', function () {
      document.querySelectorAll('.nav-item').forEach(function (b) { b.classList.remove('active') })
      btn.classList.add('active')
      var tab = btn.getAttribute('data-tab')
      document.querySelectorAll('.view').forEach(function (v) {
        v.classList.toggle('active', v.getAttribute('data-view') === tab)
      })
    })
  })

  /* ---------------- 渲染 ---------------- */
  function toneDot(color) {
    return '<span class="rd" style="background:' + color + '"></span>'
  }

  function renderReplies(host, list, emptyText) {
    if (!list || !list.length) {
      host.innerHTML = '<div class="empty">' + (emptyText || '还没有结果。') + '</div>'
      return
    }
    host.innerHTML = list.map(function (r) {
      var meta = []
      if (r.reason) meta.push(r.reason)
      if (r.risk) meta.push('风险：' + r.risk)
      if (r.cost) meta.push(r.cost)
      return '<div class="reply" data-text="' + escapeAttr(r.text) + '">' +
        toneDot(r.color) +
        '<div><p>' + escapeHtml(r.text) + '</p>' + (meta.length ? '<div class="meta">' + escapeHtml(meta.join(' ')) + '</div>' : '') + '</div>' +
        '<span class="copy">复制</span>' +
        '</div>'
    }).join('')
    host.querySelectorAll('.reply').forEach(function (row) {
      row.addEventListener('click', function () {
        var text = row.getAttribute('data-text')
        if (smma.copy) smma.copy(text)
        var copy = row.querySelector('.copy')
        if (copy) { copy.textContent = '已复制'; setTimeout(function () { copy.textContent = '复制' }, 1200) }
      })
    })
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  }
  function escapeAttr(s) {
    return escapeHtml(s).replace(/"/g, '&quot;')
  }

  function applyState(s) {
    if (!s) return
    state = s
    var on = !!s.running
    $('dot').classList.toggle('on', on)
    $('statusText').textContent = on ? '自动识别中' : '待机'
    $('btnStart').disabled = on
    $('btnStop').disabled = !on

    if (s.context) {
      $('ctxSummary').textContent = s.context.summary || '还没有上下文。'
      $('ctxSource').textContent = s.source === 'model' ? '模型生成' : '规则生成'
      var tags = []
      if (s.context.emotion) tags.push('情绪：' + s.context.emotion.name)
      ;(s.context.needs || []).forEach(function (n) { tags.push(n.label) })
      if (s.context.confidence != null) tags.push('置信 ' + Math.round(s.context.confidence * 100) + '%')
      $('ctxTags').innerHTML = tags.map(function (t) { return '<span>' + escapeHtml(t) + '</span>' }).join('')
      $('sourceFact').textContent = s.source === 'model' ? '云端模型' : '规则（离线）'
      if (s.analysis) {
        $('identityFact').textContent = s.analysis.identity ? s.analysis.identity.name : '-'
        $('scenarioFact').textContent = s.analysis.scenario ? s.analysis.scenario.name : '-'
      }
    }
    if (s.region) $('regionText').textContent = s.region.width + '×' + s.region.height + ' 已框选'
    else $('regionText').textContent = '未框选'
    renderReplies($('replies'), s.replies, '还没有结果。框选区域后开始，或到「样本分析」试一段对话。')
  }

  function addLog(entry) {
    if (!entry) return
    var host = $('logs')
    var time = new Date(entry.at || Date.now())
    var hh = String(time.getHours()).padStart(2, '0')
    var mm = String(time.getMinutes()).padStart(2, '0')
    var ss = String(time.getSeconds()).padStart(2, '0')
    var row = document.createElement('div')
    row.className = 'log ' + (entry.level || 'info')
    row.innerHTML = '<time>' + hh + ':' + mm + ':' + ss + '</time><span>' + escapeHtml(entry.message) + '</span>'
    host.insertBefore(row, host.firstChild)
    while (host.children.length > 20) host.removeChild(host.lastChild)
  }

  /* ---------------- 配置 ---------------- */
  function fillSettings(c) {
    $('modelProvider').value = c.model.provider || 'rule'
    $('modelBaseUrl').value = c.model.baseUrl || ''
    $('modelName').value = c.model.model || ''
    $('modelKey').value = ''
    $('modelKey').placeholder = c.model.hasKey ? '已保存密钥；留空则不变' : '输入 API Key（仅存本机）'
    $('modelState').textContent = c.model.provider === 'openai' ? (c.model.hasKey ? '云端模型 · 已配置' : '云端模型 · 缺密钥') : '离线规则'

    $('ocrProvider').value = c.ocr.provider || 'auto'
    $('ocrInterval').value = c.ocr.intervalMs || 1500
    $('varsName').value = (c.vars && c.vars.name) || ''
    $('varsIndustry').value = (c.vars && c.vars.industry) || ''

    $('overlayOpacity').value = c.overlay.opacity != null ? c.overlay.opacity : 1
    $('defaultIdentity').value = (c.last && c.last.identity) || 'peer'

    $('sampleIdentity').value = (c.last && c.last.identity) || 'peer'
    $('sampleScenario').value = ''
    $('sampleDraft').value = (c.last && c.last.draft) || ''
  }

  function loadConfig() {
    return smma.getConfig().then(function (c) {
      cfg = c
      fillSettings(c)
      return c
    })
  }

  function saveConfig(patch, done) {
    return smma.patchConfig(patch).then(function (c) {
      cfg = c
      fillSettings(c)
      if (done) done(c)
      return c
    }).catch(function (e) { toast(e.message || '保存失败') })
  }

  /* ---------------- 运行 ---------------- */
  $('btnRegion').addEventListener('click', function () {
    smma.selectRegion().then(function (r) {
      if (r) { $('regionText').textContent = r.width + '×' + r.height + ' 已框选'; }
    }).catch(function (e) { addLog({ level: 'error', message: e.message }) })
  })
  $('btnStart').addEventListener('click', function () {
    smma.start().then(applyState).catch(function (e) { addLog({ level: 'error', message: e.message }) })
  })
  $('btnStop').addEventListener('click', function () {
    smma.stop().then(applyState).catch(function () {})
  })
  $('btnOverlay').addEventListener('click', function () { if (smma.openOverlay) smma.openOverlay() })

  /* ---------------- 样本 ---------------- */
  $('sampleText').value = [
    '对方：你们这个怎么收费？',
    '我：基础套餐 3000 一个月',
    '对方：太贵了，而且我最近特别忙，没时间弄这些',
    '对方：你们这个怎么保证效果？会不会是骗子',
    '对方：我再考虑一下吧'
  ].join('\n')

  $('btnAnalyze').addEventListener('click', function () {
    smma.analyze({
      text: $('sampleText').value,
      identity: $('sampleIdentity').value,
      scenario: $('sampleScenario').value,
      draft: $('sampleDraft').value,
      contextText: ''
    }).then(function (res) {
      $('sampleCtx').textContent = res.context.summary
      $('sampleCtxTag').textContent = (res.analysis && res.analysis.scenario ? res.analysis.scenario.name : '自动') + ' · ' + (res.source === 'model' ? '模型' : '规则')
      renderReplies($('sampleReplies'), res.replies, '没有生成结果。')
    }).catch(function (e) { toast(e.message || '分析失败') })
  })

  /* ---------------- 设置 ---------------- */
  $('btnPresetDeepSeek').addEventListener('click', function () {
    $('modelProvider').value = 'openai'
    $('modelBaseUrl').value = 'https://api.deepseek.com/v1'
    $('modelName').value = 'deepseek-chat'
  })
  $('btnPresetSilicon').addEventListener('click', function () {
    $('modelProvider').value = 'openai'
    $('modelBaseUrl').value = 'https://api.siliconflow.cn/v1'
    $('modelName').value = 'Qwen/Qwen2.5-7B-Instruct'
  })

  function modelPatch() {
    var patch = {
      model: {
        provider: $('modelProvider').value,
        baseUrl: $('modelBaseUrl').value.trim(),
        model: $('modelName').value.trim()
      }
    }
    var key = $('modelKey').value.trim()
    if (key) patch.model.apiKey = key
    return patch
  }

  $('btnSaveModel').addEventListener('click', function () {
    saveConfig(modelPatch(), function () { toast('模型设置已保存') })
  })

  $('btnTestModel').addEventListener('click', function () {
    var el = $('modelTest')
    el.className = 'test-result'
    el.textContent = '测试中…'
    saveConfig(modelPatch()).then(function () {
      return smma.testModel()
    }).then(function (r) {
      el.className = 'test-result ' + (r.ok ? 'ok' : 'bad')
      el.textContent = (r.ok ? '✓ ' : '✕ ') + r.message + (r.latencyMs ? ' · ' + r.latencyMs + 'ms' : '')
    }).catch(function (e) {
      el.className = 'test-result bad'
      el.textContent = '✕ ' + (e.message || '测试失败')
    })
  })

  $('btnSaveOcr').addEventListener('click', function () {
    saveConfig({
      ocr: {
        provider: $('ocrProvider').value,
        intervalMs: Math.max(700, parseInt($('ocrInterval').value, 10) || 1500)
      },
      vars: {
        name: $('varsName').value.trim(),
        industry: $('varsIndustry').value.trim()
      }
    }, function () { toast('识别设置已保存') })
  })

  $('btnSaveOverlay').addEventListener('click', function () {
    saveConfig({
      overlay: { opacity: parseFloat($('overlayOpacity').value) || 1 },
      last: { identity: $('defaultIdentity').value }
    }, function () { toast('浮窗设置已保存') })
  })

  /* ---------------- 启动 ---------------- */
  function boot() {
    loadConfig().then(function () {
      return smma.getState()
    }).then(function (s) {
      applyState(s)
    }).catch(function () {})

    smma.getAppInfo().then(function (info) {
      $('aboutVersion').textContent = info.version || '-'
      $('aboutPath').textContent = info.dataPath || '-'
      $('aboutPlatform').textContent = info.platform || '-'
      $('aboutSafe').textContent = info.safeStorage ? '系统加密可用' : '系统加密不可用（降级本地编码）'
      $('ocrFact').textContent = info.ocr || '-'
    }).catch(function () {})

    if (smma.onState) smma.onState(applyState)
    if (smma.onLog) smma.onLog(addLog)
  }

  boot()
})()
