;(function () {
  const smma = window.smma
  if (!smma) return

  const $ = function (id) { return document.getElementById(id) }
  const state = { config: null, kb: null, running: false }

  function toast(message, isError) {
    const t = $('toast')
    t.textContent = message
    t.className = 'toast show' + (isError ? ' err' : '')
    clearTimeout(toast._timer)
    toast._timer = setTimeout(function () { t.className = 'toast' }, 2200)
  }

  /* ---------- tabs ---------- */
  document.querySelectorAll('.nav-item').forEach(function (btn) {
    btn.addEventListener('click', function () {
      document.querySelectorAll('.nav-item').forEach(function (b) { b.classList.remove('active') })
      document.querySelectorAll('.panel').forEach(function (p) { p.classList.remove('active') })
      btn.classList.add('active')
      $('tab-' + btn.dataset.tab).classList.add('active')
    })
  })

  /* ---------- render ---------- */
  function renderRecs(list) {
    const box = $('rec-list')
    if (!list || !list.length) {
      box.innerHTML = '<div class="empty">等待分析…</div>'
      return
    }
    box.innerHTML = ''
    list.forEach(function (s) {
      const card = document.createElement('div')
      card.className = 'rec'
      const head = document.createElement('div')
      head.className = 'rec-head'
      const tag = document.createElement('span')
      tag.className = 'tag'
      tag.dataset.kind = s.kind || '阶段话术'
      tag.textContent = s.kind || '阶段话术'
      const label = document.createElement('span')
      label.className = 'rec-label'
      label.textContent = s.label || ''
      const copy = document.createElement('button')
      copy.className = 'rec-copy'
      copy.textContent = '复制'
      copy.addEventListener('click', function () {
        smma.copy(s.text || '')
        copy.textContent = '已复制'
        setTimeout(function () { copy.textContent = '复制' }, 1000)
      })
      head.appendChild(tag)
      head.appendChild(label)
      head.appendChild(copy)
      const text = document.createElement('div')
      text.className = 'rec-text'
      text.textContent = s.text || ''
      card.appendChild(head)
      card.appendChild(text)
      if (s.reason) {
        const reason = document.createElement('div')
        reason.className = 'rec-reason'
        reason.textContent = s.reason
        card.appendChild(reason)
      }
      box.appendChild(card)
    })
  }

  function renderState(s) {
    state.running = s.running
    const statusEl = $('stat-status')
    statusEl.className = 'stat-value' + (s.error ? ' err' : s.running ? ' live' : '')
    statusEl.textContent = s.error ? '异常' : s.running ? '实时识别中' : '待机'
    $('stat-ocr').textContent = s.provider && s.provider !== 'off' ? s.provider : '未启用'
    $('stat-region').textContent = s.region ? s.region.width + ' × ' + s.region.height : '未设置'
    $('stat-stage').textContent = s.analysis && s.analysis.stage
      ? s.analysis.stage.name + ' · ' + Math.round((s.analysis.stage.confidence || 0) * 100) + '%'
      : '-'
    $('readout').textContent = s.error
      ? '⚠ ' + s.error
      : (s.transcript && s.transcript.length ? s.transcript.join('\n') : '启动后这里显示从屏幕上识别到的对话。')
    renderRecs(s.analysis && s.analysis.suggestions)

    const btn = $('btn-toggle')
    btn.textContent = s.running ? '暂停实时识别' : '开始实时识别'
    btn.classList.toggle('danger', !!s.running)
  }

  const MAX_LOG = 200
  function addLog(entry) {
    const box = $('log')
    const empty = box.querySelector('.log-empty')
    if (empty) empty.remove()
    const line = document.createElement('div')
    line.className = 'log-line ' + (entry.level || 'info')
    const time = new Date(entry.at || Date.now())
    const hh = String(time.getHours()).padStart(2, '0')
    const mm = String(time.getMinutes()).padStart(2, '0')
    const ss = String(time.getSeconds()).padStart(2, '0')
    const t = document.createElement('span')
    t.className = 't'
    t.textContent = hh + ':' + mm + ':' + ss
    const m = document.createElement('span')
    m.textContent = entry.message
    line.appendChild(t)
    line.appendChild(m)
    box.appendChild(line)
    while (box.children.length > MAX_LOG) box.removeChild(box.firstChild)
    box.scrollTop = box.scrollHeight
  }

  /* ---------- settings ---------- */
  function fillConfig(cfg) {
    state.config = cfg
    $('ocr-provider').value = cfg.ocr.provider
    $('ocr-lang').value = cfg.ocr.lang
    $('ocr-interval').value = cfg.ocr.intervalMs
    $('llm-enabled').checked = !!cfg.llm.enabled
    $('llm-base').value = cfg.llm.baseUrl || ''
    $('llm-model').value = cfg.llm.model || ''
    $('llm-key').value = cfg.llm.apiKey || ''
    $('overlay-opacity').value = cfg.overlay.opacity
    $('opacity-val').textContent = Math.round(cfg.overlay.opacity * 100) + '%'
    $('overlay-ghost').checked = !!cfg.overlay.clickThrough
    $('var-industry').value = (cfg.vars && cfg.vars.industry) || ''
    $('var-name').value = (cfg.vars && cfg.vars.name) || ''
  }

  function collectSettings() {
    return {
      ocr: {
        provider: $('ocr-provider').value,
        lang: $('ocr-lang').value,
        intervalMs: Number($('ocr-interval').value) || 1500
      },
      llm: {
        enabled: $('llm-enabled').checked,
        baseUrl: $('llm-base').value.trim(),
        model: $('llm-model').value.trim(),
        apiKey: $('llm-key').value.trim()
      },
      overlay: {
        opacity: Number($('overlay-opacity').value) || 0.94,
        clickThrough: $('overlay-ghost').checked
      },
      vars: {
        industry: $('var-industry').value.trim(),
        name: $('var-name').value.trim()
      }
    }
  }

  async function saveSettings(silent) {
    const cfg = await smma.patchConfig(collectSettings())
    fillConfig(cfg)
    if (!silent) toast('设置已保存')
  }

  /* ---------- kb ---------- */
  function fillKb(kb) {
    state.kb = kb
    $('kb-json').value = JSON.stringify(kb, null, 2)
    setKbTip('已加载 ' + (kb.stages || []).length + ' 个阶段 / ' + (kb.objections || []).length + ' 类异议', 'ok')
  }

  function setKbTip(text, kind) {
    const tip = $('kb-tip')
    tip.textContent = text
    tip.className = 'kb-tip' + (kind ? ' ' + kind : '')
  }

  function parseKbEditor() {
    try {
      const kb = JSON.parse($('kb-json').value)
      if (!kb || !Array.isArray(kb.stages)) throw new Error('缺少 stages 数组')
      setKbTip('JSON 有效 · ' + kb.stages.length + ' 个阶段', 'ok')
      return kb
    } catch (e) {
      setKbTip('JSON 有误：' + e.message, 'err')
      return null
    }
  }

  /* ---------- events ---------- */
  $('btn-toggle').addEventListener('click', async function () {
    try {
      const s = state.running ? await smma.stop() : await smma.start()
      renderState(s)
    } catch (e) {
      toast(e.message || '操作失败', true)
    }
  })

  $('btn-region').addEventListener('click', async function () {
    try {
      const rect = await smma.selectRegion()
      if (rect) toast('已设置区域 ' + rect.width + '×' + rect.height + '，已自动保存')
      const cfg = await smma.getConfig()
      fillConfig(cfg)
    } catch (e) {
      toast(e.message || '选区失败', true)
    }
  })

  $('btn-analyze').addEventListener('click', async function () {
    const text = $('manual').value.trim()
    if (!text) return toast('先贴一段对话', true)
    try {
      const analysis = await smma.analyze(text)
      renderRecs(analysis.suggestions)
      $('stat-stage').textContent = analysis.stage
        ? analysis.stage.name + ' · ' + Math.round((analysis.stage.confidence || 0) * 100) + '%'
        : '-'
      toast('已生成推荐')
    } catch (e) {
      toast(e.message || '分析失败', true)
    }
  })

  $('btn-save-settings').addEventListener('click', function () { saveSettings(false) })
  $('overlay-opacity').addEventListener('input', function () {
    $('opacity-val').textContent = Math.round(Number(this.value) * 100) + '%'
  })

  $('btn-kb-save').addEventListener('click', async function () {
    const kb = parseKbEditor()
    if (!kb) return toast('知识库 JSON 有误，请先修正', true)
    try {
      const saved = await smma.setKb(kb)
      state.kb = saved
      await saveSettings(true)
      toast('知识库已保存并生效')
    } catch (e) {
      toast(e.message || '保存失败', true)
    }
  })

  $('btn-kb-format').addEventListener('click', function () {
    const kb = parseKbEditor()
    if (!kb) return
    $('kb-json').value = JSON.stringify(kb, null, 2)
    toast('已格式化')
  })

  $('btn-kb-reset').addEventListener('click', async function () {
    const kb = await smma.resetKb()
    fillKb(kb)
    toast('已恢复默认知识库')
  })

  $('kb-json').addEventListener('input', function () {
    clearTimeout($('kb-json')._t)
    $('kb-json')._t = setTimeout(parseKbEditor, 500)
  })

  ;['var-industry', 'var-name'].forEach(function (id) {
    $(id).addEventListener('blur', function () { saveSettings(true) })
  })

  /* ---------- boot ---------- */
  ;(async function () {
    const cfg = await smma.getConfig()
    fillConfig(cfg)
    const kb = await smma.getKb()
    fillKb(kb)
    smma.onState(renderState)
    smma.onLog(addLog)
    if (smma.getAppInfo) {
      const info = await smma.getAppInfo()
      $('data-path').textContent = (info.dataPath || '-') + '\n版本 ' + (info.version || '-')
      document.title = 'SMMA 话术顾问 · 控制台'
    }
    const s = await smma.getState()
    if (s) renderState(s)
  })()
})()
