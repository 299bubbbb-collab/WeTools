const test = require('node:test')
const assert = require('node:assert')
const Engine = require('../src/shared/engine')

const SALES = [
  '对方：你们这个怎么收费？',
  '我：基础套餐 3000 一个月',
  '对方：太贵了，而且我最近特别忙，没时间弄这些',
  '对方：你们这个怎么保证效果？会不会是骗子',
  '对方：我再考虑一下吧'
].join('\n')

test('parseConversation 识别角色并与去重', function () {
  const msgs = Engine.parseConversation(SALES)
  assert.equal(msgs.length, 5)
  assert.equal(msgs[0].role, 'them')
  assert.equal(msgs[1].role, 'me')
  assert.equal(msgs[3].role, 'them')
})

test('analyzeContext 识别情绪与核心诉求', function () {
  const msgs = Engine.parseConversation(SALES)
  const ctx = Engine.analyzeContext({ messages: msgs })
  assert.equal(ctx.emotion.id, 'hesitant')
  assert.ok(ctx.needs.some(n => n.id === 'price'))
  assert.ok(ctx.needs.some(n => n.id === 'effect'))
  assert.ok(ctx.summary.indexOf('核心诉求') >= 0)
  assert.ok(ctx.confidence > 0.5)
})

test('analyzeContext 支持用户改写摘要', function () {
  const msgs = Engine.parseConversation(SALES)
  const ctx = Engine.analyzeContext({ messages: msgs, contextText: '他其实是在等一个更低的价格。' })
  assert.equal(ctx.summary, '他其实是在等一个更低的价格。')
  assert.equal(ctx.overridden, true)
})

test('recommend 固定三版顺序，执剑带代价', function () {
  const res = Engine.recommend({ text: SALES, identity: 'client', vars: { name: '王医生' } })
  assert.deepEqual(res.replies.map(r => r.tone), ['normal', 'blade', 'soft'])
  res.replies.forEach(r => {
    assert.ok(r.text.length >= 8)
    assert.ok(r.color)
    assert.ok(r.reason)
    assert.ok(r.risk)
  })
  const blade = res.replies[1]
  assert.ok(blade.cost && blade.cost.length > 4)
  assert.equal(res.source, 'rule')
})

test('价格异议命中对应话术库', function () {
  const res = Engine.recommend({ text: SALES, identity: 'client' })
  assert.equal(res.objection.id, 'price')
  assert.ok(res.replies[0].text.indexOf('价格') >= 0 || res.replies[0].text.indexOf('预算') >= 0)
})

test('职场催办：清理意图动词并保留时间', function () {
  const res = Engine.recommend({
    text: '对方：那个方案你什么时候给我？\n对方：我这边挺急的',
    identity: 'boss',
    scenario: 'urge',
    draft: '催一下方案进度'
  })
  assert.equal(res.scenario.id, 'urge')
  assert.ok(res.replies[0].text.indexOf('方案进度') >= 0)
  assert.ok(res.replies[0].text.indexOf('催一下方案进度') < 0)
  assert.ok(res.replies[0].text.indexOf('领导') === 0)
})

test('模型输出合法时被采用，且补齐顺序', function () {
  const modelReplies = [
    { tone: 'soft', text: '您先忙，我把资料发您，不用回。', reason: '留余地', risk: '慢' },
    { tone: 'normal', text: '理解，先把预算和到店数对一下，再决定。', reason: '对齐', risk: '信息多' },
    { tone: 'blade', text: '拖一周就是一周的广告费，给我一个明确时间点。', reason: '点破成本', risk: '偏强', cost: '对方可能觉得被施压' }
  ]
  const res = Engine.recommend({ text: SALES, identity: 'client', modelReplies: modelReplies })
  assert.equal(res.source, 'model')
  assert.deepEqual(res.replies.map(r => r.tone), ['normal', 'blade', 'soft'])
  assert.ok(res.replies[1].cost)
})

test('模型输出缺一条时回退规则', function () {
  const res = Engine.recommend({
    text: SALES,
    modelReplies: [{ tone: 'normal', text: '只有一条', reason: '', risk: '' }]
  })
  assert.equal(res.source, 'rule')
})

test('模型输出含违规内容时回退规则', function () {
  const res = Engine.recommend({
    text: SALES,
    modelReplies: [
      { tone: 'normal', text: '正常一句话，没有问题。', reason: 'r', risk: 'k' },
      { tone: 'blade', text: '直接造谣抹黑同行，保证百分百成功。', reason: 'r', risk: 'k', cost: 'c' },
      { tone: 'soft', text: '委婉一句话，给个台阶。', reason: 'r', risk: 'k' }
    ]
  })
  assert.equal(res.source, 'rule')
})

test('cleanTranscript 去空去重限长', function () {
  const out = Engine.cleanTranscript([' 你好 ', '', '你好', 'a'], 10)
  assert.deepEqual(out, ['你好'])
})

test('「正常」场景：三版齐全且来源为规则', function () {
  const res = Engine.recommend({ text: '对方：在吗？', identity: 'peer', scenario: 'normal', draft: '同步一下方案进度' })
  assert.equal(res.scenario.id, 'normal')
  assert.equal(res.source, 'rule')
  assert.deepEqual(res.replies.map(r => r.tone), ['normal', 'blade', 'soft'])
  assert.ok(res.replies[0].text.length >= 8)
})

test('自定义类别：传对象 {id,name,color}，回退通用库并保留名称', function () {
  const custom = { id: 'c_leave', name: '请假', color: '#6B7280' }
  const res = Engine.recommend({
    text: '对方：明天能来一趟吗？',
    identity: { id: 'c_boss', name: '主管', color: '#333' },
    scenario: custom,
    draft: '请一天假'
  })
  assert.equal(res.scenario.id, 'c_leave')
  assert.equal(res.scenario.name, '请假')
  assert.equal(res.identity.name, '主管')
  assert.equal(res.source, 'rule')
  assert.deepEqual(res.replies.map(r => r.tone), ['normal', 'blade', 'soft'])
})
