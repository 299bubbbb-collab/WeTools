/**
 * SMMA 悬浮话术顾问 - 推荐引擎（纯函数，无依赖）
 * 可同时在 Electron 主进程（require）与预览网页（<script> 全局 SmmaEngine）使用。
 */
;(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory()
  else root.SmmaEngine = factory()
})(typeof self !== 'undefined' ? self : this, function () {
  const STAGE_ORDER = ['opener', 'qualify', 'value', 'proof', 'offer', 'close', 'followup', 'reengage']

  function normalize(text) {
    return String(text || '')
      .replace(/[\u200b-\u200f\ufeff]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
  }

  function lower(text) {
    return normalize(text).toLowerCase()
  }

  function fill(text, vars) {
    return String(text || '').replace(/\{(\w+)\}/g, function (m, key) {
      return vars && vars[key] != null && vars[key] !== '' ? vars[key] : m
    })
  }

  /** 阶段识别：关键词权重 + 位置加成 + 连续性加成 */
  function detectStage(messages, kb, prevStageId) {
    const list = (messages || []).filter(Boolean).map(normalize)
    const recent = list.slice(-4)
    const last = lower(list[list.length - 1] || '')
    const blob = lower(recent.join(' '))

    let best = { id: 'opener', score: 0, hits: [] }
    const scores = {}

    ;(kb.stages || []).forEach(function (stage) {
      let score = 0
      const hits = []
      ;(stage.keywords || []).forEach(function (kw) {
        const k = lower(kw)
        if (!k) return
        if (last.indexOf(k) >= 0) {
          score += 3
          hits.push(kw)
        } else if (blob.indexOf(k) >= 0) {
          score += 1
          hits.push(kw)
        }
      })
      // 连续性：停留在同一阶段略加分，推进到下一阶段也加分
      const idx = STAGE_ORDER.indexOf(stage.id)
      const prevIdx = STAGE_ORDER.indexOf(prevStageId)
      if (prevIdx >= 0) {
        if (idx === prevIdx) score += 0.6
        if (idx === prevIdx + 1) score += 0.4
      }
      scores[stage.id] = score
      if (score > best.score) best = { id: stage.id, score: score, hits: hits }
    })

    const total = Object.keys(scores).reduce(function (s, k) {
      return s + scores[k]
    }, 0)
    const confidence = total > 0 ? Math.min(1, best.score / total + 0.15) : 0.2
    const stage = (kb.stages || []).find(function (s) {
      return s.id === best.id
    }) || { id: 'opener', name: '开场破冰' }

    return {
      id: stage.id,
      name: stage.name,
      goal: stage.goal,
      score: best.score,
      hits: best.hits,
      confidence: Number(confidence.toFixed(2))
    }
  }

  /** 异议识别：返回命中的异议类型（按命中次数排序） */
  function detectObjection(text, kb) {
    const blob = lower(text)
    let best = null
    ;(kb.objections || []).forEach(function (obj) {
      let hit = 0
      ;(obj.triggers || []).forEach(function (t) {
        if (t && blob.indexOf(lower(t)) >= 0) hit++
      })
      if (hit > 0 && (!best || hit > best.hit)) best = { obj: obj, hit: hit }
    })
    return best ? Object.assign({}, best.obj, { hit: best.hit }) : null
  }

  function isProspectQuestion(text) {
    const t = normalize(text)
    if (!t) return false
    return /(\?|？|吗|怎么|多少|为什么|如何|能不能|可不可以|有没有|是不是|多久|哪[个种里])/.test(t)
  }

  function scriptsOf(kb, stageId) {
    const s = (kb.stages || []).find(function (x) {
      return x.id === stageId
    })
    return (s && s.scripts) || []
  }

  function nextStageId(stageId) {
    const i = STAGE_ORDER.indexOf(stageId)
    if (i < 0 || i >= STAGE_ORDER.length - 1) return stageId
    return STAGE_ORDER[i + 1]
  }

  /**
   * 生成推荐建议
   * @returns {{stage, objection, suggestions: Array, next: string}}
   */
  function recommend(opts) {
    const messages = (opts && opts.messages) || []
    const kb = (opts && opts.kb) || { stages: [], objections: [], global: {} }
    const vars = (opts && opts.vars) || {}
    const prevStageId = opts && opts.prevStageId

    const lastUserText = normalize(messages[messages.length - 1] || '')
    const stage = messages.length ? detectStage(messages, kb, prevStageId) : {
      id: 'opener',
      name: '开场破冰',
      goal: '让对方愿意回你一句',
      confidence: 0.5,
      hits: []
    }
    const objection = lastUserText ? detectObjection(lastUserText, kb) : null

    const suggestions = []
    const push = function (src, kind, label, text, reason, tags) {
      const filled = fill(text, vars)
      if (!filled) return
      if (suggestions.some(function (s) { return s.text === filled })) return
      suggestions.push({
        label: label,
        text: filled,
        kind: kind,
        reason: reason,
        tags: tags || []
      })
    }

    if (objection) {
      ;(objection.responses || []).forEach(function (r) {
        push('kb', '异议处理', r.label, r.text, '识别到异议：' + objection.name, ['异议', objection.name])
      })
      const promoteId = nextStageId(stage.id)
      const promoteStage = (kb.stages || []).find(function (s) { return s.id === promoteId })
      const st = scriptsOf(kb, promoteId)[0] || scriptsOf(kb, stage.id)[0]
      if (st) {
        push('kb', '阶段推进', st.label, st.text,
          '异议拆解后推进到：' + (promoteStage ? promoteStage.name : stage.name),
          [promoteStage ? promoteStage.name : stage.name])
      }
      stage.confidence = Math.min(1, stage.confidence + 0.2)
    } else if (!messages.length) {
      scriptsOf(kb, 'opener').forEach(function (s) {
        push('kb', '开场', s.label, s.text, '尚无对话，先破冰', ['开场'])
      })
    } else {
      const pool = scriptsOf(kb, stage.id)
      pool.slice(0, 2).forEach(function (s) {
        push('kb', '阶段话术', s.label, s.text, '阶段：' + stage.name, [stage.name])
      })
      if (isProspectQuestion(lastUserText)) {
        const clarify = (kb.global && kb.global.clarify) || []
        if (clarify.length) push('kb', '澄清提问', '先反问澄清', clarify[0], '对方在提问/犹豫，先澄清需求', ['澄清'])
      }
      if (pool[2]) push('kb', '阶段话术', pool[2].label, pool[2].text, '阶段：' + stage.name, [stage.name])
      else {
        const cta = (kb.global && kb.global.cta) || []
        const c = cta[(stage.id.length + messages.length) % Math.max(1, cta.length)]
        if (c) push('kb', '推进', '推动下一步', c, '给一个低门槛的下一步', ['CTA'])
      }
    }

    return {
      stage: stage,
      objection: objection ? { id: objection.id, name: objection.name } : null,
      suggestions: suggestions.slice(0, 3),
      next: nextStageId(stage.id),
      at: Date.now()
    }
  }

  /** 把 OCR 行清洗成会话文本（去空、去重、限制长度） */
  function cleanTranscript(lines, limit) {
    const max = limit || 40
    const out = []
    const seen = {}
    ;(lines || []).forEach(function (raw) {
      const t = normalize(raw)
      if (!t) return
      if (t.length < 2) return
      if (seen[t]) return
      seen[t] = true
      out.push(t)
    })
    return out.slice(-max)
  }

  return {
    STAGE_ORDER: STAGE_ORDER,
    normalize: normalize,
    fill: fill,
    detectStage: detectStage,
    detectObjection: detectObjection,
    isProspectQuestion: isProspectQuestion,
    recommend: recommend,
    cleanTranscript: cleanTranscript,
    nextStageId: nextStageId
  }
})
