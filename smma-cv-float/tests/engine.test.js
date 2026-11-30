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

/* ---------------- extractConversation 布局提取 ---------------- */

function b(text, x, y, w, h) { return { text: text, x: x, y: y, w: w || 100, h: h || 22 } }

function textsOf(ext) { return ext.messages.map(function (m) { return m.text }) }

test('分屏：左侧列表被丢弃，只保留右侧聊天，角色按左右判定', function () {
  // 模拟 WeLink：左列表 x<340，右聊天 x>380，图宽 1920
  var blocks = [
    // 左列表（噪音，纵贯全高，贴近真实截图）
    b('徐工国际-财…', 80, 120, 200), b('刘蕊:辛苦大家按…', 80, 170, 220),
    b('马少明 00117329', 80, 220, 180), b('RK202610280119', 80, 270, 220),
    b('明', 80, 320, 40), b('通知中心', 80, 420, 140), b('7个置顶聊天', 80, 500, 160),
    b('张工:下午开会', 80, 620, 200), b('李总:资料收到', 80, 760, 200),
    // 右聊天
    b('于紫英 00046759', 400, 110, 180),                // 标题（姓名+工号）应丢弃
    b('是发了提交坏账核销报告的通知 收到两份资料', 400, 160, 520), // 对方
    b('已读', 400, 200, 40),                              // 已读丢弃
    b('马少明 00117329 2026-11-30 09:46', 400, 235, 280), // 发送者元信息丢弃
    b('别的没有什么更新', 1500, 270, 360),                // 我（右对齐）
    b('我把我自己更新的表发给姚部了', 400, 380, 380),     // 对方
    b('就这样吧', 400, 420, 120),                         // 对方（同上一条相邻合并）
    b('ok', 1500, 500, 60),                               // 我
    b('未读', 1500, 540, 50),                             // 丢弃
    b('姐 我有个问题 一笔回款 可以被分成好多个分配单', 400, 950, 900), // 底部输入框草稿
    b('发送', 1820, 950, 60)                              // 发送按钮
  ]
  var ext = Engine.extractConversation(blocks, { width: 1920, height: 1080 })
  assert.equal(ext.layout, 'split')
  var tx = textsOf(ext)
  // 列表项、标题、已读/未读、元信息、输入草稿、发送都不应出现
  assert.ok(!tx.some(function (t) { return t.indexOf('刘蕊') >= 0 }))
  assert.ok(!tx.some(function (t) { return t.indexOf('徐工国际') >= 0 }))
  assert.ok(!tx.some(function (t) { return t === '已读' || t === '未读' || t === '发送' }))
  assert.ok(!tx.some(function (t) { return t.indexOf('一笔回款') >= 0 }))
  // 真实对话保留
  assert.ok(tx.some(function (t) { return t.indexOf('坏账核销') >= 0 }))
  assert.ok(tx.some(function (t) { return t.indexOf('别的没有什么更新') >= 0 }))
  // 角色：对方在左 -> them，我在右 -> me
  var roles = ext.messages.map(function (m) { return m.role })
  assert.ok(roles.indexOf('me') >= 0 && roles.indexOf('them') >= 0)
  // 第一条真实消息是对方
  assert.equal(ext.messages[0].role, 'them')
})

test('单屏：纯聊天窗口不误切，对方消息不被当列表丢掉', function () {
  // 模拟微信独立窗口：只有聊天，对方在左、我在右，图宽 770
  var blocks = [
    b('李权臻 徐工财务', 20, 20, 160),   // 顶部标题丢弃
    b('10:09', 340, 60, 60),             // 时间戳丢弃
    b('我以为你在厕所', 560, 90, 180),   // 我
    b('1条新消息', 330, 120, 100),       // 丢弃
    b('发现你也不在', 540, 150, 200),    // 我
    b('我下来了', 540, 210, 140),        // 我
    b('我在一楼', 20, 270, 140),         // 对方
    b('ok', 20, 330, 60)                 // 对方
  ]
  var ext = Engine.extractConversation(blocks, { width: 770, height: 640 })
  assert.equal(ext.layout, 'single')
  var roles = ext.messages.map(function (m) { return m.role })
  // 对方的消息必须保留（不能被误判为左侧列表）
  assert.ok(roles.indexOf('them') >= 0)
  assert.ok(roles.indexOf('me') >= 0)
  // 我以为你在厕所 = me；我在一楼 = them
  var find = function (kw) { return ext.messages.find(function (m) { return m.text.indexOf(kw) >= 0 }) }
  assert.equal(find('我以为你在厕所').role, 'me')
  assert.equal(find('我在一楼').role, 'them')
  assert.ok(!textsOf(ext).some(function (t) { return t === '10:09' || t === '1条新消息' }))
})

test('无坐标时回退为纯文本解析', function () {
  var ext = Engine.extractConversation(['对方：在吗', '我：在的'], {})
  assert.equal(ext.layout, 'unknown')
  assert.equal(ext.messages.length, 2)
  assert.equal(ext.messages[0].role, 'them')
  assert.equal(ext.messages[1].role, 'me')
})

test('缩放自适应：同相对坐标放大两倍，结果一致', function () {
  function make(scale) {
    return [
      b('列表项A', 40 * scale, 100 * scale, 100 * scale),
      b('列表项B', 40 * scale, 150 * scale, 100 * scale),
      b('列表项C', 40 * scale, 200 * scale, 100 * scale),
      b('列表项D', 40 * scale, 250 * scale, 100 * scale),
      b('列表项E', 40 * scale, 300 * scale, 100 * scale),
      b('对方消息内容在这里', 200 * scale, 120 * scale, 260 * scale),
      b('我的回复在右边', 620 * scale, 180 * scale, 180 * scale),
      b('对方又说了一句', 200 * scale, 240 * scale, 200 * scale),
      b('我又回了一句', 600 * scale, 300 * scale, 200 * scale)
    ]
  }
  var small = Engine.extractConversation(make(1), { width: 800, height: 400 })
  var big = Engine.extractConversation(make(2), { width: 1600, height: 800 })
  assert.equal(small.layout, big.layout)
  assert.equal(small.messages.length, big.messages.length)
  assert.deepEqual(small.messages.map(function (m) { return m.role }),
    big.messages.map(function (m) { return m.role }))
})

test('微信两栏：列表列宽占 46%，仍能切分且列表预览不混入对话', function () {
  // 贴合真实截图：左列表右边缘约在 46%，超过旧的 42% 扫描上限
  var blocks = [
    b('消息', 30, 30, 60), b('通讯录', 30, 90, 80),
    b('接受变化，相信自己', 150, 100, 240),
    b('7个置顶聊天', 150, 150, 140),
    b('chatterfly iOS好友群: 钙奶饼干', 150, 210, 300),
    b('公众号: 标领智慧仓储平台', 150, 290, 300),
    b('HikingClub: 伊卡洛斯', 150, 370, 280),
    b('李权臻 徐工财务: ok', 150, 450, 260),
    b('王经理: 在吗忙不忙', 150, 530, 240),
    b('李权臻 徐工财务', 510, 30, 180),
    b('我以为你在厕所', 700, 100, 180),
    b('发现你也不在', 700, 180, 200),
    b('我在一楼', 510, 300, 140),
    b('ok', 510, 380, 60)
  ]
  var ext = Engine.extractConversation(blocks, { width: 1024, height: 650 })
  assert.equal(ext.layout, 'split')
  var tx = textsOf(ext)
  assert.ok(!tx.some(function (t) { return t.indexOf('chatterfly') >= 0 }))
  assert.ok(!tx.some(function (t) { return t.indexOf('HikingClub') >= 0 }))
  assert.ok(!tx.some(function (t) { return t.indexOf('王经理') >= 0 }))
  // 右对齐的两条都是「我」
  var find = function (kw) { return ext.messages.find(function (m) { return m.text.indexOf(kw) >= 0 }) }
  assert.equal(find('我以为你在厕所').role, 'me')
  assert.equal(find('发现你也不在').role, 'me')
  assert.equal(find('我在一楼').role, 'them')
})

test('角色按气泡中心判定：窗格变窄后右对齐气泡仍判为我', function () {
  // 气泡宽 200、右留 124px，旧的「右边距 < 22%」会判不中掉进交替；中心在右半应判 me
  var blocks = [
    b('对方说的一句话', 20, 100, 180),
    b('我回复的一句话', 250, 160, 200)
  ]
  var ext = Engine.extractConversation(blocks, { width: 574, height: 400 })
  var find = function (kw) { return ext.messages.find(function (m) { return m.text.indexOf(kw) >= 0 }) }
  assert.equal(find('对方说的一句话').role, 'them')
  assert.equal(find('我回复的一句话').role, 'me')
})

test('WeLink 单屏实测：已读/未读/时间戳工号、底部草稿都被剔除', function () {
  var blocks = [
    b('于紫英 00046759', 60, 20, 200),
    b('报告的通知 收到两份资料', 140, 200, 300),
    b('已读', 800, 240, 40),
    b('马少明 00117329 2026-11-30 09:46', 640, 265, 260),
    b('别的没有什么更新', 660, 300, 200),
    b('已读', 800, 330, 40),
    b('于紫英 00046759 2026-11-30 09:46', 100, 380, 300),
    b('我把我自己更新的表发给姚部了', 100, 410, 340),
    b('就这样吧', 100, 450, 120),
    b('马少明 00117329 2026-11-30 09:46', 640, 480, 260),
    b('ok', 800, 500, 50),
    b('未读', 800, 540, 40),
    b('姐 我有个问题 一笔回款可以被分成好多分配单 大部分情况下 这笔回款是不是指向', 60, 750, 500),
    b('发送', 800, 810, 60)
  ]
  var ext = Engine.extractConversation(blocks, { width: 940, height: 860 })
  var tx = textsOf(ext)
  var find = function (kw) { return ext.messages.find(function (m) { return m.text.indexOf(kw) >= 0 }) }
  assert.equal(ext.layout, 'single')
  assert.equal(find('收到两份资料').role, 'them')
  assert.equal(find('别的没有什么更新').role, 'me')
  assert.equal(find('我把我自己').role, 'them')
  assert.equal(find('ok').role, 'me')
  assert.ok(!tx.some(function (t) { return /已读|未读|009|发送|一笔回款/.test(t) }))
})
