/**
 * 可选的大模型调用（OpenAI 兼容接口）。规则引擎始终可用，模型只是增强。
 * 任何异常都由调用方捕获并回退规则。
 */

function buildPrompt(payload) {
  const p = payload || {}
  const lines = (p.messages || []).map(function (m) {
    return (m.role === 'me' ? '我' : m.role === 'them' ? '对方' : '') + '：' + m.text
  }).join('\n')
  return [
    '你是资深职场/销售沟通顾问。基于下面的聊天记录，给出 3 条可直接发送的回复。',
    '要求：只学表达，不编造事实与数字；缺信息用 [待确认] 占位。',
    '严格输出 JSON：{"replies":[{"tone":"normal","text":"","reason":"","risk":""},{"tone":"blade","text":"","reason":"","risk":"","cost":""},{"tone":"soft","text":"","reason":"","risk":""}]}',
    '三种语气：normal 正常专业；blade 直接点破（必须写 cost 代价）；soft 委婉给台阶。',
    '身份关系：' + (p.identity || '未指定') + '；场景：' + (p.scenario || '未指定') + '。',
    '用户想表达：' + (p.draft || '（未填写，按上下文判断）'),
    '聊天记录：\n' + (lines || '（空）')
  ].join('\n')
}

function extractJson(text) {
  const s = String(text || '')
  const start = s.indexOf('{')
  const end = s.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  try { return JSON.parse(s.slice(start, end + 1)) } catch (e) { return null }
}

async function postJson(url, headers, body, timeoutMs) {
  const ctrl = new AbortController()
  const timer = setTimeout(function () { ctrl.abort() }, timeoutMs || 20000)
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: Object.assign({ 'Content-Type': 'application/json' }, headers || {}),
      body: JSON.stringify(body),
      signal: ctrl.signal
    })
    const text = await res.text()
    if (!res.ok) throw new Error('模型返回 ' + res.status + ': ' + text.slice(0, 200))
    return JSON.parse(text)
  } finally {
    clearTimeout(timer)
  }
}

function endpoint(baseUrl, pathPart) {
  let base = String(baseUrl || '').replace(/\/+$/, '')
  if (!base) base = 'https://api.openai.com/v1'
  if (!/\/v1$/.test(base) && !/\/chat\/completions$/.test(base)) base += '/v1'
  return base + pathPart
}

async function generate(modelConfig, payload) {
  const cfg = modelConfig || {}
  const url = endpoint(cfg.baseUrl, '/chat/completions')
  const headers = cfg.apiKey ? { Authorization: 'Bearer ' + cfg.apiKey } : {}
  const body = {
    model: cfg.model || 'gpt-4o-mini',
    temperature: typeof cfg.temperature === 'number' ? cfg.temperature : 0.6,
    messages: [{ role: 'user', content: buildPrompt(payload) }]
  }
  const data = await postJson(url, headers, body, cfg.timeoutMs)
  const content = data && data.choices && data.choices[0] && data.choices[0].message
    ? data.choices[0].message.content
    : ''
  const json = extractJson(content)
  if (!json || !Array.isArray(json.replies)) return null
  return json.replies
}

async function testConnection(modelConfig) {
  const cfg = modelConfig || {}
  if (!cfg.baseUrl || !cfg.apiKey) {
    return { ok: false, message: '请先填写 baseUrl 和 apiKey' }
  }
  const started = Date.now()
  try {
    await generate(Object.assign({}, cfg, { timeoutMs: 12000 }), { messages: [], draft: '连通性测试' })
    return { ok: true, latencyMs: Date.now() - started, message: '连通正常' }
  } catch (e) {
    return { ok: false, message: e.message, latencyMs: Date.now() - started }
  }
}

module.exports = { generate, testConnection, buildPrompt }
