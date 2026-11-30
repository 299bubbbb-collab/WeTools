/**
 * 统一模型适配层（OpenAI 兼容）
 * - provider=rule 时不调用，直接回退规则引擎。
 * - provider=openai 时走任意 OpenAI 兼容 /chat/completions（DeepSeek、硅基流动、Moonshot、火山方舟、自建网关等）。
 * - 不内置任何厂商密钥；key 由用户在设置里填，主进程用 safeStorage 加密保存。
 * - 模型输出必须能通过 engine.normalizeModelReplies 的校验，否则回退规则。
 */
const Engine = require('../shared/engine')

function endpoint(baseUrl) {
  const base = String(baseUrl || '').trim().replace(/\/+$/, '')
  if (!base) return ''
  if (/\/chat\/completions$/.test(base)) return base
  return base + '/chat/completions'
}

function buildPrompt(opts) {
  const ctx = opts.context || {}
  const ctxLines = Array.isArray(opts.messages)
    ? opts.messages.map(function (m) {
      const who = m.role === 'me' ? '我' : m.role === 'them' ? '对方' : '未知'
      return who + '：' + m.text
    }).join('\n')
    : ''

  const system = [
    '你是一名中文沟通助手，服务对象是做社媒获客（SMMA）的销售，也会处理职场沟通。',
    '任务：读懂上下文，给出 3 条可直接发送的回复，顺序固定为 normal（正常）→ blade（执剑/强硬但有边界）→ soft（委婉/留余地）。',
    '',
    '硬规则：',
    '1. 不编造事实、数字、日期、承诺；缺信息就写 [待确认]。',
    '2. blade 必须并列给出，且必须带 cost 字段，说明对方可能怎么读、会失去什么。',
    '3. 不生成欺骗、诽谤、抹黑第三方、越权承诺、政治敏感内容。',
    '4. 每条不超过 120 个汉字，口语化，不套模板，不重复。',
    '5. 只输出 JSON，不要 markdown、不要解释。',
    '',
    '判断顺序（第一性）：',
    'A. 事实是什么（只来自对话原文，不补脑）；',
    'B. 要改变对方什么认知或行动；',
    'C. 对方现在什么状态、关系约束是什么；',
    'D. 不改事实的前提下，最短路径是什么。'
  ].join('\n')

  const user = [
    '【身份】' + (opts.identityName || '平级'),
    '【场景】' + (opts.scenarioName || '客户沟通'),
    '【它理解到的上下文】' + (ctx.summary || '(无)'),
    '【我方的意图/草稿】' + (opts.draft || '(未填，按上下文推进)'),
    '【对话原文】',
    ctxLines || '(无，只有上下文摘要)',
    '',
    '请输出 JSON：',
    '{"summary":{"emotion":"情绪","needs":["诉求1","诉求2"],"core":"核心诉求一句话"},',
    '"replies":[',
    '{"tone":"normal","text":"...","reason":"一句话理由","risk":"一条风险"},',
    '{"tone":"blade","text":"...","reason":"...","risk":"...","cost":"代价：对方会读成什么/会失去什么"},',
    '{"tone":"soft","text":"...","reason":"...","risk":"..."}',
    ']}'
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
  try { return JSON.parse(t.slice(start, end + 1)) } catch (e) { return null }
}

async function request(config, body, timeoutMs) {
  const url = endpoint(config.baseUrl)
  if (!url) throw new Error('未配置 baseUrl')
  const controller = new AbortController()
  const timer = setTimeout(function () { controller.abort() }, timeoutMs || 20000)
  try {
    const res = await fetch(url, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + String(config.apiKey || '')
      },
      body: JSON.stringify(body)
    })
    if (!res.ok) {
      const text = await res.text().catch(function () { return '' })
      throw new Error('模型接口 HTTP ' + res.status + '：' + text.slice(0, 180))
    }
    return res.json()
  } finally {
    clearTimeout(timer)
  }
}

function pickContent(data) {
  return (data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) || ''
}

/**
 * 生成 3 版回复；失败返回 null，由调用方回退规则。
 * @returns {Promise<null|{summary:object, replies:Array, source:'model', latencyMs:number}>}
 */
async function generate(opts) {
  const config = opts && opts.model
  if (!config || config.provider !== 'openai' || !config.apiKey || !config.baseUrl) return null
  const prompt = buildPrompt(opts)
  const started = Date.now()
  const data = await request(config, {
    model: config.model || 'deepseek-chat',
    temperature: typeof config.temperature === 'number' ? config.temperature : 0.6,
    max_tokens: 900,
    messages: [
      { role: 'system', content: prompt.system },
      { role: 'user', content: prompt.user }
    ]
  }, config.timeoutMs)
  const parsed = extractJson(pickContent(data))
  if (!parsed || !Array.isArray(parsed.replies)) throw new Error('模型返回格式不合法')
  return {
    summary: parsed.summary || null,
    replies: parsed.replies,
    source: 'model',
    latencyMs: Date.now() - started
  }
}

async function testConnection(config) {
  if (!config || !config.baseUrl || !config.apiKey) {
    return { ok: false, message: '请先填写 baseUrl 和 apiKey' }
  }
  const started = Date.now()
  const data = await request(config, {
    model: config.model || 'deepseek-chat',
    temperature: 0,
    max_tokens: 8,
    messages: [{ role: 'user', content: '只回复两个字母：OK' }]
  }, 12000)
  const content = pickContent(data)
  return { ok: true, latencyMs: Date.now() - started, message: content ? '连通正常：' + content.slice(0, 40) : '连通正常' }
}

module.exports = { generate, testConnection, buildPrompt, extractJson, endpoint }
