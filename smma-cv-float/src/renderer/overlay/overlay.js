;(function () {
  var smma = window.smma
  var Engine = window.SmmaEngine
  if (!smma || !Engine) return

  var root = document.getElementById('root')
  var ringWrap = document.getElementById('ringWrap')
  var ring = document.getElementById('ring')
  var panelDot = document.getElementById('panelDot')
  var panelSummary = document.getElementById('panelSummary')
  var variants = document.getElementById('variants')
  var panelHint = document.getElementById('panelHint')
  var ctxText = document.getElementById('ctxText')
  var ctxStatus = document.getElementById('ctxStatus')
  var draftInput = document.getElementById('draft')
  var idDots = document.getElementById('idDots')
  var scenes = document.getElementById('scenes')
  var edHint = document.getElementById('edHint')
  var toastEl = document.getElementById('toast')

  var state = null
  var config = null
  var lastReplies = []
  var toastTimer = null
  var hoverTimer = null

  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
  }

  function toast(msg) {
    toastEl.textContent = msg
    toastEl.classList.add('show')
    clearTimeout(toastTimer)
    toastTimer = setTimeout(function () { toastEl.classList.remove('show') }, 1800)
  }

  function setBusy(on) {
    ring.classList.toggle('busy', !!on)
    panelDot.classList.toggle('busy', !!on)
  }

  function currentIdentity() {
    return state && state.last ? state.last.identity : (config && config.last.identity)
  }
  function currentScenario() {
    return state && state.last ? state.last.scenario : (config && config.last.scenario)
  }

  function renderSummary() {
    var a = state && state.analysis
    if (!a || !a.context) { panelSummary.textContent = '正等你粘贴聊天截图…'; return }
    panelSummary.textContent = a.context.summary || '（暂无摘要）'
    panelDot.classList.toggle('err', !!state.error)
    panelHint.textContent = (state.error ? '错误：' + state.error : '') ||
      (a.context.count ? ('共 ' + a.context.count + ' 条对话 · 置信度 ' + Math.round((a.context.confidence || 0) * 100) + '%') : '')
  }

  function renderReplies() {
    var a = state && state.analysis
    var list = (a && a.replies) || []
    lastReplies = list
    if (!list.length) {
      variants.innerHTML = '<div class="reply" style="border-left-color:#94a3b8"><div class="text">还没有话术。粘贴聊天截图，或双击圆环手动生成。</div></div>'
      return
    }
    variants.innerHTML = list.map(function (r, i) {
      return '<div class="reply" data-idx="' + i + '" style="border-left-color:' + r.color + '">' +
        '<span class="tone" style="color:' + r.color + '">' + escapeHtml(r.name) + '</span>' +
        '<div class="text">' + escapeHtml(r.text) + '</div>' +
        (r.cost ? '<div class="cost">代价：' + escapeHtml(r.cost) + '</div>' : '') +
        '<div class="meta">' + escapeHtml(r.reason || '') + (r.risk ? ' · 风险：' + escapeHtml(r.risk) : '') + '</div>' +
        '</div>'
    }).join('')
  }

  function dotHtml(item, selected, kind) {
    var sel = item.id === selected ? ' sel' : ''
    return '<span class="dot' + sel + '" data-kind="' + kind + '" data-id="' + escapeHtml(item.id) +
      '" title="' + escapeHtml(item.name) + '" style="background:' + item.color + '"></span>'
  }

  function renderDots() {
    if (!config) return
    var ids = Engine.IDENTITIES.map(function (x) { return { id: x.id, name: x.name, color: x.color } })
      .concat((config.customIdentities || []).map(function (x) { return { id: x.id, name: x.name, color: x.color || '#64748b' } }))
    var scs = Engine.SCENARIOS.filter(function (x) { return !x.hidden })
      .concat((config.customScenarios || []).map(function (x) { return { id: x.id, name: x.name, color: x.color || '#64748b' } }))
    var curId = currentIdentity()
    var curSc = currentScenario() || 'normal'
    idDots.innerHTML = ids.map(function (x) { return dotHtml(x, curId, 'identity') }).join('') +
      '<span class="dot" data-kind="add-identity" title="新增身份" style="background:#cbd5e1;display:flex;align-items:center;justify-content:center;color:#475569;font-size:14px;line-height:1">+</span>'
    scenes.innerHTML = scs.map(function (x) { return dotHtml(x, curSc, 'scenario') }).join('') +
      '<span class="dot" data-kind="add-scenario" title="新增场景" style="background:#cbd5e1;display:flex;align-items:center;justify-content:center;color:#475569;font-size:14px;line-height:1">+</span>'
  }

  function applyState(s) {
    state = s
    renderSummary()
    renderReplies()
    renderDots()
    setBusy(false)
    if (s && s.last) {
      if (document.activeElement !== draftInput) draftInput.value = s.last.draft || ''
    }
  }

  /* ---------- 交互 ---------- */

  function expand() {
    root.classList.add('expanded')
    root.classList.remove('ring-mode')
    smma.resizeOverlay({ width: 400, height: 520 })
  }

  function collapse() {
    root.classList.remove('expanded', 'editor-mode')
    root.classList.add('ring-mode')
    smma.resizeOverlay({ width: 100, height: 90 })
    smma.backToRing()
  }

  function enterEditor() {
    root.classList.add('expanded', 'editor-mode')
    root.classList.remove('ring-mode')
    var a = state && state.analysis
    if (a && a.context) ctxText.value = a.context.summary || ''
    ctxStatus.textContent = a && a.context && a.context.overridden
      ? '使用你改写的摘要（清空则恢复自动摘要）'
      : '上下文摘要（可直接改，改完会覆盖自动摘要）'
    draftInput.value = (state && state.last && state.last.draft) || ''
    smma.resizeOverlay({ width: 400, height: 640 })
    smma.openEditor()
  }

  ringWrap.addEventListener('mouseenter', function () {
    clearTimeout(hoverTimer)
    hoverTimer = setTimeout(expand, 160)
  })
  ringWrap.addEventListener('mouseleave', function () {
    clearTimeout(hoverTimer)
  })
  ringWrap.addEventListener('click', function () {
    if (root.classList.contains('expanded')) collapse()
    else expand()
  })
  ringWrap.addEventListener('dblclick', function (e) {
    e.preventDefault()
    enterEditor()
  })

  document.getElementById('btnCollapse').addEventListener('click', collapse)

  variants.addEventListener('click', function (e) {
    var card = e.target.closest('.reply')
    if (!card) return
    var idx = Number(card.getAttribute('data-idx'))
    var r = lastReplies[idx]
    if (!r) return
    smma.copy(r.text)
    ring.classList.add('flash')
    setTimeout(function () { ring.classList.remove('flash') }, 460)
    toast('已复制「' + r.name + '」这版')
  })

  function regenerate(extra) {
    var payload = Object.assign({
      identity: currentIdentity(),
      scenario: currentScenario() || undefined,
      draft: draftInput.value,
      contextText: (ctxText.value || '').trim()
    }, extra || {})
    setBusy(true)
    edHint.textContent = '生成中…'
    smma.analyze(payload).then(function (s) {
      applyState(s)
      edHint.textContent = '已生成三版'
      ctxStatus.textContent = payload.contextText ? '使用你改写的摘要' : '上下文摘要（可直接改）'
    }).catch(function (err) {
      setBusy(false)
      edHint.textContent = '生成失败：' + (err && err.message ? err.message : err)
    })
  }

  idDots.addEventListener('click', function (e) {
    var dot = e.target.closest('.dot')
    if (!dot) return
    var kind = dot.getAttribute('data-kind')
    if (kind === 'add-identity') { return addCustom('identity') }
    var id = dot.getAttribute('data-id')
    regenerate({ identity: id })
  })

  scenes.addEventListener('click', function (e) {
    var dot = e.target.closest('.dot')
    if (!dot) return
    var kind = dot.getAttribute('data-kind')
    if (kind === 'add-scenario') { return addCustom('scenario') }
    var id = dot.getAttribute('data-id')
    regenerate({ scenario: id })
  })

  function addCustom(kind) {
    var container = kind === 'identity' ? idDots : scenes
    var label = kind === 'identity' ? '身份' : '场景'
    var input = document.createElement('input')
    input.placeholder = '新' + label + '名称'
    input.style.cssText = 'width:90px;height:22px;border-radius:11px;border:1px solid #cbd5e1;padding:0 8px;font-size:11px;outline:none'
    container.appendChild(input)
    input.focus()
    function done() {
      var name = (input.value || '').trim()
      if (!name) { input.remove(); return }
      var tag = { id: 'c_' + Date.now().toString(36), name: name, color: '#64748b' }
      var patch = {}
      if (kind === 'identity') patch.customIdentities = (config.customIdentities || []).concat([tag])
      else patch.customScenarios = (config.customScenarios || []).concat([tag])
      smma.patchConfig(patch).then(function (c) {
        config = c
        renderDots()
        regenerate(kind === 'identity' ? { identity: tag.id } : { scenario: tag.id })
      })
    }
    input.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter') done()
      if (ev.key === 'Escape') input.remove()
    })
    input.addEventListener('blur', function () { setTimeout(function () { if (input.parentNode) input.remove() }, 120) })
  }

  document.getElementById('btnRun').addEventListener('click', function () { regenerate() })

  function readScreen() {
    setBusy(true)
    edHint.textContent = '正在读取屏幕识别…'
    smma.readScreenOnce().then(function (r) {
      var count = r && r.messages && r.messages.length ? r.messages.length : (r && r.lines ? r.lines.length : 0)
      if (!count) throw new Error('没识别到对话')
      edHint.textContent = '识别到 ' + count + ' 条对话 · 生成中…'
      return smma.analyze(Object.assign({ contextText: '' }, r.messages ? { messages: r.messages } : { text: r.text }))
    }).then(function (s) {
      applyState(s)
      edHint.textContent = '完成'
      if (state && state.analysis) toast('已根据屏幕生成三版')
    }).catch(function (err) {
      setBusy(false)
      edHint.textContent = '读取失败：' + (err && err.message ? err.message : err)
    })
  }

  document.getElementById('btnReread').addEventListener('click', readScreen)

  function pasteImage() {
    setBusy(true)
    edHint.textContent = '正在识别剪贴板截图…'
    smma.readClipboardImage().then(function (r) {
      var count = r && r.messages && r.messages.length ? r.messages.length : (r && r.lines ? r.lines.length : 0)
      if (!count) throw new Error('截图里没识别到对话')
      edHint.textContent = '识别到 ' + count + ' 条对话 · 生成中…'
      return smma.analyze(Object.assign({ contextText: '' }, r.messages ? { messages: r.messages } : { text: r.text })).then(function (s) {
        applyState(s)
        edHint.textContent = '完成'
        if (r.dropped) toast('已自动过滤 ' + r.dropped + ' 行列表/界面噪音')
        else toast('已根据截图生成三版')
      })
    }).catch(function (err) {
      setBusy(false)
      edHint.textContent = '粘贴失败：' + (err && err.message ? err.message : err)
    })
  }

  document.getElementById('btnPaste').addEventListener('click', pasteImage)

  document.addEventListener('paste', function (e) {
    var items = (e.clipboardData && e.clipboardData.items) || []
    for (var i = 0; i < items.length; i++) {
      if (items[i].type && items[i].type.indexOf('image') === 0) {
        e.preventDefault()
        pasteImage()
        return
      }
    }
  })

  /* ---------- 订阅 ---------- */

  smma.onState(function (s) { applyState(s) })
  smma.onMode(function (m) {
    if (m === 'editor') enterEditor()
    else if (m === 'ring') { root.classList.remove('expanded', 'editor-mode'); root.classList.add('ring-mode') }
  })

  smma.getConfig().then(function (c) {
    config = c
    renderDots()
  })
  smma.getState().then(function (s) {
    applyState(s)
    if (smma.windowType === 'preview') document.body.classList.add('preview')
    collapse()
  })
})()
