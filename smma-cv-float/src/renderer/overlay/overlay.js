;(function () {
  'use strict'
  var Engine = window.SmmaEngine
  var smma = window.smma || {}
  var HOVER = { width: 384, height: 288 }
  var EDITOR = { width: 380, height: 568 }

  var root = document.getElementById('root')
  var ring = document.getElementById('ring')
  var ringWrap = document.getElementById('ringWrap')
  var panelSummary = document.getElementById('panelSummary')
  var panelDot = document.getElementById('panelDot')
  var panelHint = document.getElementById('panelHint')
  var variants = document.getElementById('variants')
  var editor = document.getElementById('editor')
  var ctxText = document.getElementById('ctxText')
  var draftInput = document.getElementById('draft')
  var idDots = document.getElementById('idDots')
  var scenes = document.getElementById('scenes')
  var repliesEl = document.getElementById('replies')
  var edHint = document.getElementById('edHint')
  var toastEl = document.getElementById('toast')

  var state = null
  var config = null
  var lastReplies = []
  var toastTimer = null
  var hoverTimer = null
  var collapseTimer = null
  var suppressClick = false
  var ctxDirty = false
  var busy = false
  var lastMessages = null

  var isPreview = smma.windowType === 'preview' || !window.smma
  if (isPreview) document.body.classList.add('preview')

  /* ---------- 拖动 ---------- */
  var previewPos = { x: 16, y: 16 }
  var drag = null
  var winPos = null
  var pendingPos = null
  var dragRaf = 0

  function clampPreview(p) {
    var w = window.innerWidth || 420
    var h = window.innerHeight || 660
    return {
      x: Math.max(4, Math.min(p.x, w - 48)),
      y: Math.max(4, Math.min(p.y, h - 48))
    }
  }
  function applyPreviewPos() {
    previewPos = clampPreview(previewPos)
    root.style.setProperty('--dx', previewPos.x + 'px')
    root.style.setProperty('--dy', previewPos.y + 'px')
  }
  function loadPreviewPos() {
    if (!isPreview) return
    try {
      var p = JSON.parse(localStorage.getItem('smma.preview.pos') || 'null')
      if (p && typeof p.x === 'number') previewPos = p
    } catch (e) {}
    applyPreviewPos()
  }
  function savePreviewPos() {
    if (!isPreview) return
    try { localStorage.setItem('smma.preview.pos', JSON.stringify(previewPos)) } catch (e) {}
  }
  function updatePanelSide() {
    if (!isPreview) return
    var x = previewPos.x
    var w = window.innerWidth || 420
    root.classList.toggle('panel-left', x + 56 + 310 > w - 6)
  }
  function beginDrag(e, electronOnly) {
    if (e.button !== 0) return
    drag = {
      sx: e.clientX,
      sy: e.clientY,
      wx: e.screenX,
      wy: e.screenY,
      moved: false,
      base: isPreview ? { x: previewPos.x, y: previewPos.y } : winPos
    }
    if (!isPreview && !winPos && smma.getOverlayPos) {
      smma.getOverlayPos().then(function (p) {
        winPos = p
        if (drag && !drag.base) drag.base = { x: p.x, y: p.y }
      })
    }
  }
  function onDragMove(e) {
    if (!drag) return
    var dx = e.clientX - drag.sx
    var dy = e.clientY - drag.sy
    if (!drag.moved) {
      if (Math.abs(dx) < 4 && Math.abs(dy) < 4) return
      drag.moved = true
      suppressClick = true
      document.body.classList.add('dragging')
    }
    if (isPreview) {
      previewPos = { x: drag.base.x + dx, y: drag.base.y + dy }
      applyPreviewPos()
      if (root.classList.contains('expanded')) updatePanelSide()
    } else if (drag.base) {
      pendingPos = {
        x: drag.base.x + (e.screenX - drag.wx),
        y: drag.base.y + (e.screenY - drag.wy)
      }
      if (!dragRaf) {
        dragRaf = requestAnimationFrame(function () {
          dragRaf = 0
          if (pendingPos && smma.moveOverlay) {
            winPos = pendingPos
            smma.moveOverlay(pendingPos)
          }
        })
      }
    }
    e.preventDefault()
  }
  function endDrag() {
    if (!drag) return
    var moved = drag.moved
    drag = null
    document.body.classList.remove('dragging')
    if (moved) {
      if (isPreview) savePreviewPos()
      else if (pendingPos) { winPos = pendingPos; smma.moveOverlay(pendingPos) }
      setTimeout(function () { suppressClick = false }, 0)
    }
    pendingPos = null
  }

  var PALETTE = ['#378ADD', '#1D9E75', '#BA7517', '#D85A30', '#7F77DD', '#888780']

  function esc(s) {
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
  function resize(w, h) { if (smma.resizeOverlay) smma.resizeOverlay({ width: w, height: h }) }
  function setPreviewSize(s) { if (isPreview) document.body.setAttribute('data-size', s || 'ring') }
  function setBusy(v) {
    busy = !!v
    ring.classList.toggle('busy', busy)
    var b1 = document.getElementById('btnRun')
    var b2 = document.getElementById('btnRun2')
    if (b1) b1.disabled = busy
    if (b2) b2.disabled = busy
  }
  function setStatus(kind, text) {
    panelDot.style.background = kind === 'ok' ? 'var(--green)'
      : kind === 'err' ? 'var(--coral)'
        : kind === 'busy' ? 'var(--orange)' : 'var(--faint)'
    if (text != null) panelHint.textContent = text
  }
  function currentIdentity() {
    return (state && state.last && state.last.identity) ||
      (config && config.last && config.last.identity) || 'client'
  }
  function currentScenario() {
    return (state && state.last && state.last.scenario) ||
      (config && config.last && config.last.scenario) || 'normal'
  }
  function ctxValue() { return (ctxText.textContent || '').trim() }

  /* ---------- 渲染 ---------- */
  function renderSummary() {
    var a = state && state.analysis
    if (!a || !a.context) {
      panelSummary.textContent = '正等你粘贴聊天截图…'
      panelDot.style.background = 'var(--faint)'
      panelHint.textContent = '粘贴截图 · 双击展开'
      return
    }
    panelSummary.textContent = a.context.summary || '（暂无摘要）'
    panelDot.style.background = state.error ? 'var(--coral)' : 'var(--green)'
    panelHint.textContent = state.error
      ? ('错误：' + state.error)
      : ('粘贴截图 · 双击展开' + (a.context.count ? ' · ' + a.context.count + ' 条' : ''))
  }

  function vrowHtml(r, i) {
    return '<div class="vrow" data-i="' + i + '">' +
      '<span class="vd" style="background:' + (r.color || '#888780') + '"></span>' +
      '<div><p>' + esc(r.text) + '</p>' +
      '<div class="why">' + esc(r.reason || '') + (r.risk ? (' 风险：' + esc(r.risk)) : '') + '</div></div></div>'
  }
  function rrowHtml(r, i) {
    return '<div class="rrow" data-i="' + i + '">' +
      '<span class="rd" style="background:' + (r.color || '#888780') + '"></span>' +
      '<div class="body"><p>' + esc(r.text) + '</p>' +
      '<div class="meta">' +
      (r.reason ? ('<div>' + esc(r.reason) + '</div>') : '') +
      (r.risk ? ('<div>风险：' + esc(r.risk) + '</div>') : '') +
      (r.cost ? ('<div class="cost">' + esc(r.cost) + '</div>') : '') +
      '</div></div></div>'
  }

  function renderReplies() {
    var a = state && state.analysis
    var list = (a && a.replies) || []
    lastReplies = list
    if (!list.length) {
      variants.innerHTML = '<div class="panel-empty">还没有话术。粘贴截图或双击绿环生成。</div>'
      repliesEl.innerHTML = ''
      return
    }
    variants.innerHTML = list.map(vrowHtml).join('')
    repliesEl.innerHTML = list.map(rrowHtml).join('')
  }

  function renderDots() {
    if (!config || !Engine) return
    var ids = Engine.IDENTITIES.concat(config.customIdentities || [])
    var scs = Engine.SCENARIOS.filter(function (x) { return !x.hidden }).concat(config.customScenarios || [])
    var curId = currentIdentity()
    var curSc = currentScenario()
    idDots.innerHTML = ids.map(function (x, i) {
      return '<span class="idot' + (x.id === curId ? ' sel' : '') + '" data-id="' + esc(x.id) +
        '" title="' + esc(x.name) + '" style="background:' + PALETTE[i % PALETTE.length] + '"></span>'
    }).join('') + '<button class="adddot" data-kind="identity" title="新增身份">+</button>'
    scenes.innerHTML = scs.map(function (x, i) {
      return '<span class="sdot' + (x.id === curSc ? ' sel' : '') + '" data-id="' + esc(x.id) +
        '" title="' + esc(x.name) + '" style="background:' + PALETTE[i % PALETTE.length] + '"></span>'
    }).join('') + '<button class="adddot" data-kind="scenario" title="新增场景">+</button>'
  }

  var lastReplySig = ''
  function replySig(list) {
    return (list || []).map(function (r) { return r.text }).join('\u0001')
  }
  function setRingDot(color) {
    var core = document.getElementById('ringCore')
    if (core) core.style.background = color || 'transparent'
  }

  function applyState(s) {
    state = s
    renderSummary()
    var sig = replySig(s && s.analysis && s.analysis.replies)
    if (sig !== lastReplySig) {
      lastReplySig = sig
      setRingDot('')
    }
    renderReplies()
    renderDots()
    setBusy(false)
    ring.classList.toggle('active', !!(s && s.running))
    if (s && s.last && document.activeElement !== draftInput) draftInput.value = s.last.draft || ''
  }

  /* ---------- 形态 ---------- */
  function expand() {
    if (root.classList.contains('editor-mode')) return
    clearTimeout(collapseTimer)
    root.classList.add('expanded')
    root.classList.remove('ring-mode')
    updatePanelSide()
    setPreviewSize('hover')
    resize(HOVER.width, HOVER.height)
  }
  function collapse() {
    clearTimeout(hoverTimer)
    clearTimeout(collapseTimer)
    root.classList.remove('expanded', 'editor-mode')
    root.classList.add('ring-mode')
    editor.hidden = true
    setPreviewSize('ring')
    resize(72, 72)
    if (smma.backToRing) smma.backToRing()
  }
  function enterEditor() {
    clearTimeout(collapseTimer)
    clearTimeout(hoverTimer)
    root.classList.add('editor-mode')
    root.classList.remove('expanded', 'ring-mode')
    editor.hidden = false
    var a = state && state.analysis
    if (a && a.context && !ctxDirty) ctxText.textContent = a.context.summary || ''
    ctxDirty = false
    draftInput.value = (state && state.last && state.last.draft) || ''
    setPreviewSize('editor')
    resize(EDITOR.width, EDITOR.height)
    if (smma.openEditor) smma.openEditor()
  }

  /* ---------- 交互 ---------- */
  ring.addEventListener('mouseenter', function () {
    clearTimeout(hoverTimer)
    hoverTimer = setTimeout(expand, 120)
  })
  ringWrap.addEventListener('mouseleave', function () {
    clearTimeout(hoverTimer)
    clearTimeout(collapseTimer)
    collapseTimer = setTimeout(function () {
      if (drag) return
      if (!root.classList.contains('editor-mode')) collapse()
    }, 260)
  })
  ringWrap.addEventListener('mouseenter', function () { clearTimeout(collapseTimer) })
  ring.addEventListener('click', function () {
    if (suppressClick) { suppressClick = false; return }
    if (root.classList.contains('expanded')) collapse()
    else expand()
  })
  ring.addEventListener('dblclick', function (e) {
    e.preventDefault()
    if (suppressClick) return
    suppressClick = false
    enterEditor()
  })
  ring.addEventListener('pointerdown', function (e) { beginDrag(e) })
  document.addEventListener('pointermove', onDragMove)
  document.addEventListener('pointerup', endDrag)
  document.addEventListener('pointercancel', endDrag)

  var dragHead = document.getElementById('dragHead')
  if (dragHead) {
    dragHead.addEventListener('pointerdown', function (e) {
      if (!isPreview && !e.target.closest('.icon')) beginDrag(e)
    })
  }
  document.getElementById('btnCollapse').addEventListener('click', collapse)

  panelSummary.addEventListener('click', function () {
    suppressClick = true
    enterEditor()
  })

  function copyReply(target) {
    var row = target.closest('.vrow, .rrow')
    if (!row) return
    var r = lastReplies[Number(row.getAttribute('data-i'))]
    if (!r) return
    if (smma.copy) smma.copy(r.text)
    else if (navigator.clipboard) navigator.clipboard.writeText(r.text).catch(function () {})
    setRingDot(r.color || '#1D9E75')
    toast('已复制 · 未发送')
  }
  variants.addEventListener('click', function (e) { if (e.target.closest('.vrow')) copyReply(e.target) })
  repliesEl.addEventListener('click', function (e) { if (e.target.closest('.rrow')) copyReply(e.target) })

  function addCustom(kind) {
    var wrap = kind === 'identity' ? idDots : scenes
    if (!wrap || wrap.querySelector('.dotinput')) return
    var input = document.createElement('input')
    input.className = 'dotinput'
    input.placeholder = kind === 'identity' ? '新身份' : '新场景'
    wrap.appendChild(input)
    input.focus()
    function commit() {
      var name = (input.value || '').trim()
      if (!name) { input.remove(); return }
      var tag = { id: 'c_' + Date.now().toString(36), name: name, color: '#888780' }
      var patch = {}
      if (kind === 'identity') patch.customIdentities = (config.customIdentities || []).concat([tag])
      else patch.customScenarios = (config.customScenarios || []).concat([tag])
      if (input.parentNode) input.remove()
      if (!smma.patchConfig) return
      smma.patchConfig(patch).then(function (c) {
        config = c
        renderDots()
        regenerate(kind === 'identity' ? { identity: tag.id } : { scenario: tag.id })
        toast('已添加自定义' + (kind === 'identity' ? '身份' : '场景') + '「' + name + '」')
      })
    }
    input.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter') { ev.preventDefault(); commit() }
      else if (ev.key === 'Escape') input.remove()
    })
    input.addEventListener('blur', function () { setTimeout(function () { if (input.parentNode) input.remove() }, 140) })
  }

  function regenerate(extra) {
    if (!smma.analyze) return
    var payload = Object.assign({
      identity: currentIdentity(),
      scenario: currentScenario() || undefined,
      draft: draftInput.value,
      contextText: ctxDirty ? ctxValue() : ''
    }, extra || {})
    // 乐观更新：先用本地规则立即出结果，再等后台（模型）覆盖，切换不卡
    if (Engine && Engine.recommend && (lastMessages || payload.contextText)) {
      try {
        var local = Engine.recommend({
          identity: payload.identity,
          scenario: payload.scenario,
          draft: payload.draft,
          contextText: payload.contextText,
          messages: lastMessages || undefined
        })
        applyState({
          analysis: local,
          last: { identity: payload.identity, scenario: payload.scenario, draft: payload.draft },
          error: null
        })
      } catch (e) {}
    }
    setBusy(true)
    edHint.textContent = '生成中…'
    smma.analyze(payload).then(function (s) {
      ctxDirty = false
      applyState(s)
      edHint.textContent = '点行复制 · 永不自动发送'
    }).catch(function (err) {
      setBusy(false)
      edHint.textContent = '生成失败：' + (err && err.message ? err.message : err)
    })
  }

  idDots.addEventListener('click', function (e) {
    var add = e.target.closest('.adddot')
    if (add) { addCustom('identity'); return }
    var d = e.target.closest('.idot')
    if (!d) return
    regenerate({ identity: d.getAttribute('data-id') })
  })
  scenes.addEventListener('click', function (e) {
    var add = e.target.closest('.adddot')
    if (add) { addCustom('scenario'); return }
    var d = e.target.closest('.sdot')
    if (!d) return
    regenerate({ scenario: d.getAttribute('data-id') })
  })
  ctxText.addEventListener('input', function () { ctxDirty = true })
  var b1 = document.getElementById('btnRun')
  if (b1) b1.addEventListener('click', function () { regenerate() })
  var b2 = document.getElementById('btnRun2')
  if (b2) b2.addEventListener('click', function () { regenerate() })
  draftInput.addEventListener('keydown', function (e) { if (e.key === 'Enter') regenerate() })

  function readScreen() {
    if (!smma.readScreenOnce) return
    setBusy(true)
    setStatus('busy', '正在读取屏幕…')
    edHint.textContent = '正在读取屏幕…'
    smma.readScreenOnce().then(function (r) {
      var count = (r && r.messages && r.messages.length) ? r.messages.length : (r && r.lines ? r.lines.length : 0)
      if (!count) throw new Error('没识别到对话')
      lastMessages = (r && r.messages) || null
      setStatus('busy', '识别到 ' + count + ' 条 · 生成中…')
      edHint.textContent = '识别到 ' + count + ' 条 · 生成中…'
      return smma.analyze(Object.assign({ contextText: '' }, r.messages ? { messages: r.messages } : { text: r.text }))
    }).then(function (s) {
      ctxDirty = false
      applyState(s)
      setStatus('ok', '已根据屏幕生成三版')
      edHint.textContent = '已根据屏幕生成三版'
      toast('已根据屏幕生成三版')
    }).catch(function (err) {
      setBusy(false)
      setStatus('err', '读取失败：' + (err && err.message ? err.message : err))
      edHint.textContent = '读取失败：' + (err && err.message ? err.message : err)
    })
  }
  var br = document.getElementById('btnReread')
  if (br) br.addEventListener('click', readScreen)

  function pasteImage() {
    if (!smma.readClipboardImage) return
    setBusy(true)
    setStatus('busy', '截图已收到 · 识别中…')
    edHint.textContent = '截图已收到 · 识别中…'
    toast('截图已收到，识别中…')
    smma.readClipboardImage().then(function (r) {
      var count = (r && r.messages && r.messages.length) ? r.messages.length : (r && r.lines ? r.lines.length : 0)
      if (!count) throw new Error('截图里没识别到对话')
      lastMessages = (r && r.messages) || null
      setStatus('busy', '识别到 ' + count + ' 条 · 生成中…')
      edHint.textContent = '识别到 ' + count + ' 条 · 生成中…'
      return smma.analyze(Object.assign({ contextText: '' }, r.messages ? { messages: r.messages } : { text: r.text })).then(function (s) {
        ctxDirty = false
        applyState(s)
        setStatus('ok', '已识别 ' + count + ' 条 · 已生成三版')
        edHint.textContent = '已识别 ' + count + ' 条，已生成三版'
        toast('已识别 ' + count + ' 条，已生成三版')
      })
    }).catch(function (err) {
      setBusy(false)
      setStatus('err', '粘贴失败：' + (err && err.message ? err.message : err))
      edHint.textContent = '粘贴失败：' + (err && err.message ? err.message : err)
    })
  }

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
  if (smma.onState) smma.onState(function (s) { applyState(s) })
  if (smma.onMode) smma.onMode(function (m) {
    if (m === 'editor') enterEditor()
    else if (m === 'ring') {
      root.classList.remove('expanded', 'editor-mode')
      root.classList.add('ring-mode')
      editor.hidden = true
      setPreviewSize('ring')
    }
  })
  if (smma.getConfig) smma.getConfig().then(function (c) { config = c; renderDots() })
  if (smma.getState) smma.getState().then(function (s) { applyState(s); collapse() })
  else collapse()

  loadPreviewPos()
  if (!isPreview && smma.getOverlayPos) {
    smma.getOverlayPos().then(function (p) { winPos = p }).catch(function () {})
  }
  window.addEventListener('resize', function () {
    if (isPreview) applyPreviewPos()
    if (root.classList.contains('expanded')) updatePanelSide()
  })
})()
