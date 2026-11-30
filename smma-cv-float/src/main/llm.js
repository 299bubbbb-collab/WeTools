const Engine = require('../shared/engine')

function buildPrompt(kb, messages, vars) {
  const stageLines = (kb.stages || [])
    .map(function (s) { return '- ' + s.id + ' / ' + s.name + '：' + (s.goal || '') })
    .join('\n')
  const objectionLines = (kb.objections || [])
    .map(function (o) { return '- ' + o.name })
    .join('\n')
  const convo = messages.map(function (m, i) { return (i + 1) + '. ' + m }).join('\n')

  const system = [
    '你是一名中文销售话术教练，服务对象是做社媒获客（SMMA）的销售。',
    '你的任务：读懂对话最后一句，判断销售阶段与对方异议，给出 3 条可直接发送的下一句话术。',
    '要求：口语化、真诚、具体，不硬推；每条不超过 80 字；不重复；优先解决对方真实顾虑。',
    '只输出 JSON，不要输出任何解释或 markdown。'
  ].join('\n')

  const user = [
    '【人设】' + (kb.persona ? JSON.stringify(kb.persona) : '社媒获客顾问'),
    '【变量】' + JSON.stringify(vars || {}),
    '【阶段】\n' + stageLines,
    '【常见异议】\n' + objectionLines,
    '【对话记录】\n' + (convo || '(暂无，需要开场)'),
    '',
    '请输出 JSON：{"stage":"阶段id","objection":"异议名或null","suggestions":[{"label":"短标签","text":"可直接发送的话术","reason":"为什么这么说"}]}'
  ].join('\n')

  return { system: system, user: user }
}

function extractJson(text) {
  if (!text) return null
  let t = String(text).trim()
  t = t.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim()
  const start = t.indexOf('{')
  const end = t.lastIndexOf('}')
  if (start < 0 || end < 0) return null
  try {
    return JSON.parse(t.slice(start, end + 1))
  } catch (e) {
    return null
  }
}

async function callLlm(opts) {
  const config = opts.llm || {}
  if (!config.enabled || !config.apiKey) return null
  const prompt = buildPrompt(opts.kb, opts.messages || [], opts.vars)
  const url = String(config.baseUrl || '').replace(/\/+$/, '') + '/chat/completions'
  const controller = new AbortController()
  const timer = setTimeout(function () { controller.abort() }, 25000)
  try {
    const res = await fetch(url, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + config.apiKey
      },
      body: JSON.stringify({
        model: config.model || 'gpt-4o-mini',
        temperature: 0.7,
        messages: [
          { role: 'system', content: prompt.system },
          { role: 'user', content: prompt.user }
        ]
      })
    })
    if (!res.ok) {
      const body = await res.text().catch(function () { return '' })
      throw new Error('LLM HTTP ' + res.status + ' ' + body.slice(0, 200))
    }
    const data = await res.json()
    const content = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content
    const parsed = extractJson(content)
    if (!parsed || !Array.isArray(parsed.suggestions)) return null
    return {
      stage: parsed.stage || null,
      objection: parsed.objection || null,
      suggestions: parsed.suggestions.slice(0, 3).map(function (s) {
        return {
          label: String(s.label || 'AI 建议'),
          text: Engine.fill(String(s.text || ''), opts.vars),
          kind: 'AI 实时',
          reason: String(s.reason || ''),
          tags: ['AI']
        }
      }).filter(function (s) { return s.text }),
      at: Date.now(),
      source: 'llm'
    }
  } catch (e) {
    if (opts.onError) opts.onError(e)
    return null
  } finally {
    clearTimeout(timer)
  }
}

module.exports = { callLlm, buildPrompt, extractJson }
