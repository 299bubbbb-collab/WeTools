const test = require('node:test')
const assert = require('node:assert')
const path = require('node:path')
const fs = require('node:fs')
const Engine = require('../src/shared/engine.js')

const kb = JSON.parse(fs.readFileSync(path.join(__dirname, '../src/main/kb.default.json'), 'utf8'))

test('空对话推荐开场话术', () => {
  const r = Engine.recommend({ messages: [], kb })
  assert.strictEqual(r.stage.id, 'opener')
  assert.ok(r.suggestions.length >= 1)
  assert.ok(r.suggestions[0].kind === '开场')
})

test('识别“太贵”为价格异议并优先给异议话术', () => {
  const r = Engine.recommend({ messages: ['你们这个多少钱？太贵了吧'], kb })
  assert.ok(r.objection)
  assert.strictEqual(r.objection.id, 'price')
  assert.ok(r.suggestions.some((s) => s.kind === '异议处理'))
})

test('阶段识别：挖需问题命中 qualify', () => {
  const r = Engine.recommend({
    messages: ['你好', '方便问下你们现在一个月大概能接到多少条新咨询？'],
    kb
  })
  assert.strictEqual(r.stage.id, 'qualify')
})

test('对方提问时附带澄清型建议', () => {
  const r = Engine.recommend({
    messages: ['你们这个到底怎么做的？有案例吗？'],
    kb
  })
  assert.ok(r.suggestions.some((s) => s.kind === '澄清提问'))
})

test('模板变量填充', () => {
  const r = Engine.recommend({
    messages: [],
    kb,
    vars: { industry: '牙科诊所', name: '老王' }
  })
  assert.ok(r.suggestions[0].text.includes('牙科诊所'))
  assert.ok(!r.suggestions[0].text.includes('{industry}'))
})

test('会话清洗去重并保序', () => {
  const out = Engine.cleanTranscript(['你好', '你好', '  ', '在吗', 'a'])
  assert.deepStrictEqual(out, ['你好', '在吗'])
})

test('异议“再考虑一下”命中 think', () => {
  const r = Engine.recommend({ messages: ['我再考虑一下吧'], kb })
  assert.ok(r.objection)
  assert.strictEqual(r.objection.id, 'think')
})

test('识别“没时间”为时间异议', () => {
  const r = Engine.recommend({ messages: ['最近太忙了，没时间弄这个'], kb })
  assert.ok(r.objection)
  assert.strictEqual(r.objection.id, 'time')
})

test('建议数量不超过 3 且不重复', () => {
  const r = Engine.recommend({
    messages: ['太贵了', '而且我也没时间', '你们怎么保证效果？'],
    kb
  })
  assert.ok(r.suggestions.length <= 3)
  const texts = r.suggestions.map((s) => s.text)
  assert.strictEqual(new Set(texts).size, texts.length)
})
