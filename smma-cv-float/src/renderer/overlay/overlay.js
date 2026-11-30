;(function () {
  const $ = function (id) { return document.getElementById(id) }
  const STAGES = (window.SmmaEngine && window.SmmaEngine.STAGE_ORDER) || [
    'opener', 'qualify', 'value', 'proof', 'offer', 'close', 'followup', 'reengage'
  ]

  const el = {
    stageName: $('stage-name'),
    conf: $('conf'),
    goal: $('goal'),
    progress: $('progress'),
    objection: $('objection'),
    objName: $('obj-name'),
    transcript: $('transcript'),
    src: $('src'),
    recs: $('recs'),
    status: $('status')
  }

  function renderProgress(stageId) {
    const idx = STAGES.indexOf(stageId)
    el.progress.innerHTML = STAGES.map(function (id, i) {
      const cls = i < idx ? 'done' : i === idx ? 'on' : ''
      return '<i class="' + cls + '"></i>'
    }).join('')
  }

  function renderSuggestions(list) {
    if (!list || !list.length) {
      el.recs.innerHTML = '<div class="empty"><div class="empty-ring"></div><p>启动后，这里会出现 3 条可直接发送的话术</p></div>'
      return
    }
    el.recs.innerHTML = ''
    list.forEach(function (s, i) {
      const card = document.createElement('article')
      card.className = 'card'
      card.style.animationDelay = (i * 0.05) + 's'
      const top = document.createElement('div')
      top.className = 'card-top'
      const tag = document.createElement('span')
      tag.className = 'tag'
      tag.dataset.kind = s.kind || '阶段话术'
      tag.textContent = s.kind || '阶段话术'
      const label = document.createElement('span')
      label.className = 'label'
      label.textContent = s.label || ''
      const copy = document.createElement('button')
      copy.className = 'copy'
      copy.textContent = '复制'
      copy.addEventListener('click', function () {
        const text = s.text || ''
        if (window.smma && window.smma.copy) window.smma.copy(text)
        else if (navigator.clipboard) navigator.clipboard.writeText(text)
        copy.textContent = '已复制'
        copy.classList.add('done')
        setTimeout(function () { copy.textContent = '复制'; copy.classList.remove('done') }, 1200)
      })
      top.appendChild(tag)
      top.appendChild(label)
      top.appendChild(copy)
      const p = document.createElement('p')
      p.className = 'text'
      p.textContent = s.text || ''
      card.appendChild(top)
      card.appendChild(p)
      if (s.reason) {
        const r = document.createElement('div')
        r.className = 'reason'
        r.textContent = s.reason
        card.appendChild(r)
      }
      el.recs.appendChild(card)
    })
  }

  function render(state) {
    const a = state.analysis
    if (a && a.stage) {
      el.stageName.textContent = a.stage.name || '—'
      el.goal.textContent = a.stage.goal || ''
      el.conf.textContent = '置信 ' + Math.round((a.stage.confidence || 0.5) * 100) + '%'
      renderProgress(a.stage.id)
    }
    if (a && a.objection && a.objection.name) {
      el.objection.hidden = false
      el.objName.textContent = a.objection.name
    } else {
      el.objection.hidden = true
    }
    const lines = state.transcript || []
    el.transcript.textContent = lines.length ? lines.slice(-3).join('\n') : '等待识别…'
    el.src.textContent = a && a.source === 'llm' ? 'AI 实时' : a ? '话术库' : ''
    renderSuggestions(a && a.suggestions)

    el.status.className = 'status'
    if (state.error) {
      el.status.classList.add('err')
      el.status.innerHTML = '<i></i>' + state.error
    } else if (state.running) {
      el.status.classList.add('live')
      el.status.innerHTML = '<i></i>实时识别中 · ' + (state.provider || 'ocr')
    } else {
      el.status.innerHTML = '<i></i>待机'
    }
  }

  /* ---------------- 真实运行环境 ---------------- */
  if (window.smma) {
    window.smma.onState(render)

    $('btn-ghost').addEventListener('click', async function () {
      const cfg = await window.smma.getConfig()
      const next = !cfg.overlay.clickThrough
      await window.smma.setClickThrough(next)
      $('btn-ghost').classList.toggle('active', next)
    })
    $('btn-control').addEventListener('click', function () { window.smma.openControl() })
    $('btn-close').addEventListener('click', function () { window.smma.hideOverlay() })

    window.smma.getConfig().then(function (cfg) {
      $('btn-ghost').classList.toggle('active', !!cfg.overlay.clickThrough)
    })
    window.smma.getKb().then(function () {})
    return
  }
})()
