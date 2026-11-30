;(function () {
  'use strict'

  var Engine = window.SmmaEngine
  var smma = window.smma || {}
  var isPreview = smma.windowType === 'preview' || !window.smma

  var HOVER = { width: 384, height: 288 }
  var RING = 72

  var root = document.getElementById('root')
  var ring = document.getElementById('ring')
  var ringCore = document.getElementById('ringCore')
  var ringWrap = document.getElementById('ringWrap')
  var panel = document.getElementById('panel')
  var panelSummary = document.getElementById('panelSummary')
  var panelDot = document.getElementById('panelDot')
  var panelHint = document.getElementById('panelHint')
  var panelSource = document.getElementById('panelSource')
  var variants = document.getElementById('variants')
  var editor = document.getElementById('editor')
  var ctxText = document.getElementById('ctxText')
  var ctxStatus = document.getElementById('ctxStatus')
  var draftInput = document.getElementById('draft')
  var idDots = document.getElementById('idDots')
  var scenes = document.getElementById('scenes')
  var repliesEl = document.getElementById('replies')
  var edHint = document.getElementById('edHint')
  var edSource = document.getElementById('edSource')
  var toastEl = document.getElementById('toast')

  var state = {
    replies: [],
    context: null,
    analysis: null,
    source: 'rule',
    running: false
  }
  var mode = 'ring'
  var expanded = false
  var hovered = 0
  var clickTimer = null
  var collapseTimer = null
  var busy = false
  var ctxSource = 'grey' // green | grey | coral
  var ctxDirty = false
  var identity = 'peer'
  var scenario = ''
  var drag = null
  var suppressClick = false
  var toastTimer = null
  var customScenarios = []   // 用户自建类别 [{id,name,color}]
  var customIdentities = []  // 用户自建身份
  var CUSTOM_COLORS = ['#6B7280', '#0EA5E9', '#10B981', '#F59E0B', '#EF4444', '#8B5CF6', '#EC4899', '#14B8A6']
  var pendingRun = false     // 生成进行中又点了别的：结束后补跑一次

  /* ---------------- 基础 ---------------- */

  function toast(msg) {
    toastEl.textContent = msg
    toastEl.classList.add('show')
    clearTimeout(toastTimer)
    toastTimer = setTimeout(function () { toastEl.classList.remove('show') }, 1800)
  }

  function copyText(text) {
    if (!text) return
    if (smma.copy) smma.copy(text)
    else if (navigator.clipboard) navigator.clipboard.writeText(text).catch(function () {})
  }

  function setBusy(v) {
    busy = v
    ring.classList.toggle('busy', v)
    var btns = [document.getElementById('btnRun'), document.getElementById('btnRun2')]
    btns.forEach(function (b) { if (b) b.disabled = v })
  }

  function setCtxStatus(kind) {
    ctxSource = kind
    var cls = kind === 'green' ? ' green' : kind === 'coral' ? ' coral' : kind === 'reading' ? ' reading' : ''
    ctxStatus.className = 'st' + cls
    panelDot.style.background = kind === 'green' ? 'var(--green)' : kind === 'coral' ? 'var(--coral)' : kind === 'reading' ? 'var(--blue)' : 'var(--grey)'
  }

  function setReading(v) {
    root.classList.toggle('reading', !!v)
    if (v) setCtxStatus('reading')
  }

  /* ---------------- 渲染 ---------------- */

  function isCustomId(id) { return typeof id === 'string' && id.indexOf('c_') === 0 }

  function allIdentities() { return Engine.IDENTITIES.concat(customIdentities) }
  function allScenarios() {
    return Engine.SCENARIOS.filter(function (s) { return !s.hidden }).concat(customScenarios)
  }

  function renderIdentityDots() {
    idDots.innerHTML = allIdentities().map(function (x) {
      var tip = x.name + (isCustomId(x.id) ? '（右键删除）' : '')
      return '<span class="dot idot' + (x.id === identity ? ' sel' : '') + '" data-id="' + x.id + '" title="' + tip + '" style="background:' + x.color + '"></span>'
    }).join('')
  }

  function renderScenes() {
    scenes.innerHTML = allScenarios().map(function (x) {
      var tip = x.name + (isCustomId(x.id) ? '（右键删除）' : '')
      return '<span class="dot sdot' + (x.id === scenario ? ' sel' : '') + '" data-id="' + x.id + '" title="' + tip + '" style="background:' + x.color + '"></span>'
    }).join('')
  }

  // 把当前选中的 id 解析成引擎可用的对象（自定义类别需要传 name/color）
  function resolveIdentityObj(id) {
    return allIdentities().filter(function (x) { return x.id === id })[0] || id
  }
  function resolveScenarioObj(id) {
    if (!id) return undefined
    return Engine.SCENARIOS.concat(customScenarios).filter(function (x) { return x.id === id })[0] || id
  }

  function renderVariants() {
    if (!state.replies || !state.replies.length) {
      variants.innerHTML = '<div class="panel-empty">粘贴一张聊天截图，或双击展开手动输入。<br/>不会自动运行，也不会自动发送。</div>'
      return
    }
    variants.innerHTML = state.replies.map(function (r, i) {
      var why = r.reason || ''
      if (r.risk) why += (why ? ' ' : '') + '风险：' + r.risk
      if (r.cost) why += ' ' + r.cost
      return '<div class="vrow" data-i="' + i + '" data-color="' + r.color + '">' +
        '<span class="vd" style="background:' + r.color + '"></span>' +
        '<div><p>' + escapeHtml(r.text) + '</p><div class="why">' + escapeHtml(why) + '</div></div>' +
        '</div>'
    }).join('')
  }

  function renderReplies() {
    if (!state.replies || !state.replies.length) {
      repliesEl.innerHTML = '<div class="panel-empty" style="padding:16px 4px">还没有结果。粘贴截图，或在上面写一句意图，点 ↵。</div>'
      return
    }
    repliesEl.innerHTML = state.replies.map(function (r, i) {
      var meta = ''
      if (r.reason) meta += '<div>' + escapeHtml(r.reason) + '</div>'
      if (r.risk) meta += '<div>风险：' + escapeHtml(r.risk) + '</div>'
      if (r.cost) meta += '<div class="cost">' + escapeHtml(r.cost) + '</div>'
      return '<div class="rrow" data-i="' + i + '">' +
        '<span class="rd" style="background:' + r.color + '"></span>' +
        '<div class="body"><p>' + escapeHtml(r.text) + '</p><div class="meta">' + meta + '</div></div>' +
        '</div>'
    }).join('')
  }

  function renderPanelSummary() {
    var c = state.context
    if (!c) {
      panelSummary.textContent = '等待上下文'
      return
    }
    panelSummary.textContent = c.summary || '等待上下文'
    panelSource.textContent = state.source === 'model' ? '模型' : '规则'
  }

  function applyState(s) {
    if (!s) return
    state.replies = s.replies || []
    state.context = s.context || null
    state.analysis = s.analysis || null
    state.source = s.source || 'rule'
    state.running = !!s.running

    ring.classList.toggle('active', state.replies.length > 0)
    if (s.context && s.context.overridden === false && ctxSource === 'grey' && s.context.count > 0 && mode === 'ring') {
      // 自动识别来的上下文默认绿点
    }
    if (s.last) {
      var lid = s.last.identity
      if (lid && typeof lid === 'object') lid = lid.id
      if (lid && lid !== identity) {
        identity = lid
        renderIdentityDots()
      }
      var lsc = s.last.scenario
      if (lsc && typeof lsc === 'object') lsc = lsc.id
      if (lsc != null && lsc !== scenario) {
        scenario = lsc
        renderScenes()
      }
      if (s.last.draft != null && document.activeElement !== draftInput) {
        draftInput.value = s.last.draft
      }
    }
    if (s.context && s.context.summary && !ctxDirty) {
      ctxText.textContent = s.context.summary
    }
    if (s.analysis && s.analysis.scenario) {
      edSource.textContent = (s.source === 'model' ? '模型' : '规则') + ' · ' + s.analysis.scenario.name
    }
    renderVariants()
    renderReplies()
    renderPanelSummary()
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
  }

  /* ---------------- 模式 ---------------- */

  function previewSize(size) {
    if (!isPreview) return
    document.body.dataset.size = size
    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage({ type: 'smma-size', size: size }, '*')
      }
    } catch (e) {}
  }

  function expand() {
    if (mode !== 'ring' || expanded) return
    expanded = true
    root.classList.add('expanded')
    previewSize('hover')
    if (smma.resizeOverlay) smma.resizeOverlay(HOVER)
  }

  function collapseLater() {
    clearTimeout(collapseTimer)
    if (mode !== 'ring' || drag) return
    collapseTimer = setTimeout(function () {
      if (mode !== 'ring') return
      expanded = false
      root.classList.remove('expanded')
      previewSize('ring')
      if (smma.resizeOverlay) smma.resizeOverlay({ width: RING, height: RING })
    }, 320)
  }

  function enterEditor() {
    if (mode === 'editor') return
    clearTimeout(clickTimer)
    clickTimer = null
    mode = 'editor'
    expanded = false
    root.classList.remove('expanded')
    root.classList.add('editor-mode')
    root.classList.remove('ring-mode')
    editor.hidden = false
    previewSize('editor')
    if (smma.openEditor) smma.openEditor()
    setTimeout(function () { ctxText.focus() }, 120)
  }

  function exitEditor() {
    if (mode !== 'editor') return
    mode = 'ring'
    root.classList.add('ring-mode')
    root.classList.remove('editor-mode')
    editor.hidden = true
    previewSize('ring')
    if (smma.backToRing) smma.backToRing()
    if (smma.collapseOverlay) smma.collapseOverlay()
    else if (smma.resizeOverlay) smma.resizeOverlay({ width: RING, height: RING })
  }

  /* ---------------- 生成 ---------------- */

  // 渲染进程本地即时生成：规则引擎已在本页加载，点切换零延迟出结果
  function runLocal() {
    try {
      var res = Engine.recommend({
        contextText: (ctxText.textContent || '').trim(),
        draft: draftInput.value.trim(),
        identity: resolveIdentityObj(identity),
        scenario: resolveScenarioObj(scenario)
      })
      applyState(Object.assign({ last: { identity: identity, scenario: scenario, draft: draftInput.value } }, res))
      return res
    } catch (e) { return null }
  }

  // 先本地出结果（即时），再让主进程同步状态；模型开启时主进程会用模型结果升级
  function generate() {
    runLocal()
    if (smma.analyze) { run().catch(function () {}) }
  }

  async function run(payload) {
    if (busy) { pendingRun = true; return }
    if (!smma.analyze) { toast('预览模式：接口未就绪'); return }
    setBusy(true)
    edHint.textContent = '生成中…'
    try {
      var res = await smma.analyze(Object.assign({
        contextText: (ctxText.textContent || '').trim(),
        draft: draftInput.value.trim(),
        identity: resolveIdentityObj(identity),
        scenario: resolveScenarioObj(scenario),
        useModel: true
      }, payload || {}))
      applyState(Object.assign({ last: { identity: identity, scenario: scenario, draft: draftInput.value } }, res))
      if (res && res.context) setCtxStatus(ctxSource === 'coral' ? 'grey' : ctxSource)
      toast('已生成 3 版 · 点一行复制')
    } catch (e) {
      setCtxStatus('coral')
      toast(e && e.message ? e.message : '生成失败')
    } finally {
      setBusy(false)
      edHint.textContent = 'Ctrl+V 粘贴截图 · 点行复制 · 永不自动发送'
      if (pendingRun) { pendingRun = false; run() }
    }
  }

  async function readFromScreen() {
    if (!smma.readScreenOnce) { toast('预览模式：无法读屏'); return }
    setReading(true)
    edHint.textContent = '正在读取当前窗口…'
    try {
      var r = await smma.readScreenOnce()
      var count = r && r.messages && r.messages.length ? r.messages.length : (r && r.lines ? r.lines.length : 0)
      if (!count) throw new Error('框选区域没识别到对话')
      ctxText.textContent = r.text
      ctxDirty = false
      setCtxStatus('green')
      edHint.textContent = '识别到 ' + count + ' 条对话 · 生成中…'
      await run(Object.assign({ contextText: '' }, r.messages ? { messages: r.messages } : { text: r.text }))
      toast('已重读当前窗口')
    } catch (e) {
      setCtxStatus('coral')
      toast(e.message || '读取失败，请粘贴截图')
    } finally {
      setReading(false)
      if (!busy) edHint.textContent = 'Ctrl+V 粘贴截图 · 点行复制 · 永不自动发送'
    }
  }

  async function readFromClipboard() {
    if (!smma.readClipboardImage) { toast('预览模式：无法读剪贴板'); return }
    setReading(true)
    edHint.textContent = '已粘贴截图，识别中…'
    toast('已粘贴，正在识别…')
    try {
      var r = await smma.readClipboardImage()
      var count = r && r.messages && r.messages.length ? r.messages.length : (r && r.lines ? r.lines.length : 0)
      if (!count) throw new Error('截图里没识别到对话')
      ctxText.textContent = r.text
      ctxDirty = false
      setCtxStatus('green')
      edHint.textContent = '识别到 ' + count + ' 条对话 · 生成中…'
      await run(Object.assign({ contextText: '' }, r.messages ? { messages: r.messages } : { text: r.text }))
      if (r.dropped) toast('已自动过滤 ' + r.dropped + ' 行列表/界面噪音')
    } catch (e) {
      setCtxStatus('coral')
      toast(e.message || '剪贴板里没有可识别的图片')
    } finally {
      setReading(false)
      if (!busy) edHint.textContent = 'Ctrl+V 粘贴截图 · 点行复制 · 永不自动发送'
    }
  }

  /* ---------------- 自定义类别 ---------------- */

  function persistCustom() {
    if (smma.patchConfig) smma.patchConfig({ customScenarios: customScenarios, customIdentities: customIdentities })
  }

  function addCustom(kind, raw) {
    var name = String(raw || '').trim()
    if (!name) return
    var list = kind === 'identity' ? customIdentities : customScenarios
    if (list.some(function (x) { return x.name === name })) { toast('已存在「' + name + '」'); return }
    var id = 'c_' + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36)
    var color = CUSTOM_COLORS[list.length % CUSTOM_COLORS.length]
    list.push({ id: id, name: name, color: color })
    persistCustom()
    if (kind === 'identity') { identity = id; renderIdentityDots() }
    else { scenario = id; renderScenes() }
    generate()
    toast('已添加「' + name + '」')
  }

  function deleteCustom(kind, id) {
    if (kind === 'identity') {
      customIdentities = customIdentities.filter(function (x) { return x.id !== id })
      if (identity === id) identity = 'peer'
      renderIdentityDots()
    } else {
      customScenarios = customScenarios.filter(function (x) { return x.id !== id })
      if (scenario === id) scenario = ''
      renderScenes()
    }
    persistCustom()
    generate()
    toast('已删除')
  }

  function closeAddInput(input, btn) {
    input.classList.remove('open')
    btn.style.display = ''
    input.value = ''
  }
  function wireAddInput(addBtn, input, kind) {
    addBtn.addEventListener('click', function () {
      input.classList.add('open')
      addBtn.style.display = 'none'
      input.value = ''
      setTimeout(function () { input.focus() }, 0)
    })
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); addCustom(kind, input.value); closeAddInput(input, addBtn) }
      else if (e.key === 'Escape') { e.preventDefault(); closeAddInput(input, addBtn) }
    })
    input.addEventListener('blur', function () { closeAddInput(input, addBtn) })
  }

  /* ---------------- 事件 ---------------- */

  ring.addEventListener('mouseenter', expand)
  ringWrap.addEventListener('mouseenter', expand)

  document.addEventListener('mouseleave', function () {
    if (mode === 'ring' && !drag) collapseLater()
  })
  document.addEventListener('mouseenter', function () {
    clearTimeout(collapseTimer)
  })

  ring.addEventListener('click', function (e) {
    if (suppressClick) return
    clearTimeout(clickTimer)
    clickTimer = setTimeout(function () {
      var r = state.replies[hovered]
      if (!r) { toast('还没有可用回复，双击展开或粘贴截图'); return }
      copyText(r.text)
      ring.classList.add('flash')
      setTimeout(function () { ring.classList.remove('flash') }, 460)
      toast('已复制 · 未发送')
    }, 250)
  })

  ring.addEventListener('dblclick', function (e) {
    e.preventDefault()
    clearTimeout(clickTimer)
    clickTimer = null
    enterEditor()
  })

  // 拖动：按住圆环移动；移动超过阈值就不算点击
  ring.addEventListener('pointerdown', function (e) {
    if (e.button !== 0) return
    drag = { x: e.screenX, y: e.screenY, moved: false }
    try { ring.setPointerCapture(e.pointerId) } catch (err) {}
  })

  document.addEventListener('pointermove', function (e) {
    if (!drag) return
    var dx = e.screenX - drag.x
    var dy = e.screenY - drag.y
    if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 4) return
    drag.moved = true
    if (smma.moveOverlay) smma.moveOverlay({ dx: dx, dy: dy })
    drag.x = e.screenX
    drag.y = e.screenY
  })

  document.addEventListener('pointerup', function () {
    if (!drag) return
    var moved = drag.moved
    drag = null
    if (moved) {
      suppressClick = true
      setTimeout(function () { suppressClick = false }, 50)
    }
  })

  // 面板行
  variants.addEventListener('mouseover', function (e) {
    var row = e.target.closest('.vrow')
    if (!row) return
    hovered = parseInt(row.getAttribute('data-i'), 10) || 0
    var color = row.getAttribute('data-color')
    ringCore.style.background = color
  })
  variants.addEventListener('mouseleave', function () {
    if (mode === 'ring') ringCore.style.background = 'transparent'
  })
  variants.addEventListener('click', function (e) {
    var row = e.target.closest('.vrow')
    if (!row) return
    var i = parseInt(row.getAttribute('data-i'), 10) || 0
    var r = state.replies[i]
    if (!r) return
    clearTimeout(clickTimer)
    clickTimer = setTimeout(function () {
      copyText(r.text)
      ring.classList.add('flash')
      setTimeout(function () { ring.classList.remove('flash') }, 460)
      toast('已复制 · 未发送')
    }, 250)
  })

  // 小框
  document.getElementById('btnCollapse').addEventListener('click', exitEditor)

  idDots.addEventListener('click', function (e) {
    var dot = e.target.closest('.idot')
    if (!dot) return
    identity = dot.getAttribute('data-id') || 'peer'
    renderIdentityDots()
    if (smma.patchConfig) smma.patchConfig({ last: { identity: identity } })
    generate()
  })
  idDots.addEventListener('contextmenu', function (e) {
    var dot = e.target.closest('.idot')
    if (!dot) return
    var id = dot.getAttribute('data-id')
    if (!isCustomId(id)) return
    e.preventDefault()
    deleteCustom('identity', id)
  })

  scenes.addEventListener('click', function (e) {
    var dot = e.target.closest('.sdot')
    if (!dot) return
    scenario = dot.getAttribute('data-id') || ''
    renderScenes()
    if (smma.patchConfig) smma.patchConfig({ last: { scenario: scenario } })
    generate()
  })
  scenes.addEventListener('contextmenu', function (e) {
    var dot = e.target.closest('.sdot')
    if (!dot) return
    var id = dot.getAttribute('data-id')
    if (!isCustomId(id)) return
    e.preventDefault()
    deleteCustom('scenario', id)
  })

  ctxText.addEventListener('input', function () {
    ctxDirty = true
    setCtxStatus('grey')
  })
  ctxText.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      generate()
    }
  })
  draftInput.addEventListener('keydown', function (e) {
    if (e.key === 'Enter') { e.preventDefault(); generate() }
  })
  document.getElementById('btnRun').addEventListener('click', generate)
  document.getElementById('btnRun2').addEventListener('click', generate)
  document.getElementById('btnReread').addEventListener('click', readFromScreen)

  document.addEventListener('paste', function (e) {
    if (mode !== 'editor') return
    var items = e.clipboardData && e.clipboardData.items
    var hasImage = false
    if (items) {
      for (var i = 0; i < items.length; i++) {
        if (items[i].type && items[i].type.indexOf('image/') === 0) hasImage = true
      }
    }
    if (!hasImage) return
    e.preventDefault()
    readFromClipboard()
  })

  // 自定义类别输入
  wireAddInput(document.getElementById('idAdd'), document.getElementById('idAddInput'), 'identity')
  wireAddInput(document.getElementById('scAdd'), document.getElementById('scAddInput'), 'scenario')

  // 小框头部拖动
  var head = document.getElementById('dragHead')
  head.addEventListener('pointerdown', function (e) {
    if (e.target.closest('button') || e.target.closest('.dot') ||
        e.target.closest('.add-chip') || e.target.closest('input')) return
    drag = { x: e.screenX, y: e.screenY, moved: false }
    try { head.setPointerCapture(e.pointerId) } catch (err) {}
  })

  if (smma.onState) {
    smma.onState(function (s) {
      applyState(s)
      if (s && s.context && s.context.count > 0 && ctxSource === 'grey' && !s.context.overridden) {
        setCtxStatus('green')
      }
    })
  }
  if (smma.onMode) {
    smma.onMode(function (m) {
      if (m === 'editor') enterEditor()
      else if (m === 'ring') exitEditor()
    })
  }
  if (smma.onSide) {
    smma.onSide(function (side) {
      root.classList.toggle('panel-left', side === 'left')
    })
  }

  function boot() {
    if (isPreview) document.body.classList.add('preview')
    renderIdentityDots()
    renderScenes()
    if (smma.getConfig) {
      smma.getConfig().then(function (cfg) {
        if (cfg) {
          customIdentities = Array.isArray(cfg.customIdentities) ? cfg.customIdentities.slice() : []
          customScenarios = Array.isArray(cfg.customScenarios) ? cfg.customScenarios.slice() : []
          if (cfg.last) {
            var lid = cfg.last.identity
            identity = (lid && lid.id) || lid || identity
            var lsc = cfg.last.scenario
            scenario = (lsc && lsc.id) || lsc || scenario
            draftInput.value = cfg.last.draft || ''
          }
          renderIdentityDots()
          renderScenes()
        }
      }).catch(function () {})
    }
    if (smma.getState) {
      smma.getState().then(applyState).catch(function () {})
    }
    previewSize('ring')
    setCtxStatus('grey')
    renderVariants()
    renderReplies()
    if (isPreview) {
      root.classList.add('ring-mode')
      ring.classList.add('active')
    }
  }

  boot()
})()
