/**
 * SMMA 悬浮话术顾问 · 推荐引擎（纯函数，无依赖）
 * 主进程 require，浏览器预览通过 <script> 暴露 window.SmmaEngine。
 *
 * 设计纪律：
 * 1. 三版固定顺序：normal(蓝) → blade(橙红) → soft(绿)，blade 必带代价。
 * 2. 只学表达、不编事实；缺信息就写 [待确认]，不造数字与承诺。
 * 3. 规则引擎永远可用；模型输出必须经过同一套校验，不合格就回退规则。
 */
;(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory()
  else root.SmmaEngine = factory()
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict'

  var TONES = [
    { id: 'normal', name: '正常', color: '#378ADD' },
    { id: 'blade', name: '执剑', color: '#D85A30' },
    { id: 'soft', name: '委婉', color: '#1D9E75' }
  ]

  var IDENTITIES = [
    { id: 'boss', name: '上级', color: '#378ADD' },
    { id: 'peer', name: '平级', color: '#1D9E75' },
    { id: 'junior', name: '下级', color: '#BA7517' },
    { id: 'family', name: '家人', color: '#D85A30' },
    { id: 'friend', name: '朋友', color: '#7F77DD' },
    { id: 'client', name: '客户', color: '#888780' }
  ]

  var SCENARIOS = [
    { id: 'urge', name: '催办', color: '#378ADD' },
    { id: 'congrats', name: '祝贺', color: '#1D9E75' },
    { id: 'ask', name: '求助', color: '#BA7517' },
    { id: 'thanks', name: '致谢', color: '#7F77DD' },
    { id: 'refuse', name: '拒绝', color: '#D4537E' },
    { id: 'sales', name: '客户沟通', color: '#888780', hidden: true },
    { id: 'normal', name: '正常', color: '#888780' }
  ]

  var EMOTIONS = [
    { id: 'impatient', name: '不耐/催促', re: /催|快点|到底|怎么还|还没|别废话|着急|赶紧|等不|多久/ },
    { id: 'hesitant', name: '犹豫', re: /考虑|再看看|想想|不确定|再说|观望|以后|回头/ },
    { id: 'cold', name: '冷淡/拒绝', re: /不用了|不需要|算了|没兴趣|别发|拒绝|没空|不看了/ },
    { id: 'worried', name: '担心/防备', re: /怕|担心|保证|靠谱|骗子|会不会|风险|万一|真的吗/ },
    { id: 'softening', name: '松动', re: /可以|那你说|怎么弄|发我|多少钱|怎么合作|行吧|试试/ },
    { id: 'positive', name: '积极', re: /好的|感兴趣|需要|安排|约|方便|发我|聊聊/ }
  ]

  var NEEDS = [
    { id: 'price', label: '预算/价格', re: /价格|多少钱|贵|预算|费用|报价|成本|便宜/ },
    { id: 'effect', label: '效果/确定性', re: /效果|保证|有用|见效|转化|结果|做不到|没用/ },
    { id: 'trust', label: '信任/靠谱', re: /骗子|靠谱|信任|正规|案例|评价|口碑/ },
    { id: 'time', label: '时间/精力', re: /忙|没时间|精力|复杂|麻烦|操作|学不会/ },
    { id: 'compare', label: '对比/观望', re: /对比|同行|别家|考虑|看看|再说|比较/ },
    { id: 'authority', label: '决策权', re: /老板|领导|合伙|决定|拍板|审批/ }
  ]

  var OBJECTIONS = [
    { id: 'price', name: '价格贵', re: /贵|价格|预算|便宜|费用|报价|成本/ },
    { id: 'time', name: '没时间', re: /忙|没时间|精力|麻烦|复杂/ },
    { id: 'trust', name: '怕不靠谱', re: /骗子|靠谱|信任|正规|风险|万一/ },
    { id: 'think', name: '再考虑', re: /考虑|想想|再看看|以后|回头/ },
    { id: 'noeffect', name: '怕没效果', re: /效果|保证|有用|见效|做不到|没用/ },
    { id: 'vendor', name: '在对比', re: /对比|同行|别家|比较|看看/ }
  ]

  var STAGES = [
    { id: 'opener', name: '开场破冰' },
    { id: 'qualify', name: '需求确认' },
    { id: 'value', name: '价值说明' },
    { id: 'proof', name: '信任证明' },
    { id: 'offer', name: '方案报价' },
    { id: 'close', name: '推进成交' },
    { id: 'followup', name: '跟进唤醒' },
    { id: 'reengage', name: '二次激活' }
  ]

  var STAGE_ORDER = STAGES.map(function (s) { return s.id })

  function normalize(text) {
    return String(text == null ? '' : text)
      .replace(/[\u200b-\u200f\ufeff]/g, '')
      .replace(/\r/g, '')
      .replace(/[ \t]+/g, ' ')
      .trim()
  }

  function lower(text) { return normalize(text).toLowerCase() }

  function clamp(n, a, b) { return Math.max(a, Math.min(b, n)) }

  function hash(str) {
    var h = 0
    for (var i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) | 0
    return Math.abs(h)
  }

  function pick(list, seed) {
    if (!list || !list.length) return ''
    return list[hash(String(seed || '')) % list.length]
  }

  function fill(text, vars) {
    return String(text || '').replace(/\{(\w+)\}/g, function (m, key) {
      return vars && vars[key] != null && vars[key] !== '' ? String(vars[key]) : m
    })
  }

  function tidy(text, limit) {
    var t = normalize(text)
      .replace(/\s*([，。！？；：])\s*/g, '$1')
      .replace(/[，,]{2,}/g, '，')
      .replace(/。{2,}/g, '。')
      .replace(/^[，。；：]+/, '')
    if (!t) return ''
    if (!/[。！？…]$/.test(t)) t += '。'
    var max = limit || 150
    if (t.length > max) {
      var cut = t.slice(0, max)
      var p = Math.max(cut.lastIndexOf('。'), cut.lastIndexOf('！'), cut.lastIndexOf('？'))
      t = (p > max * 0.6 ? cut.slice(0, p + 1) : cut + '…')
    }
    return t
  }

  /* ---------------- 对话解析 ---------------- */

  var PREFIX = /^\s*(?:[-*·]\s*)?(?:(\d+)[.、)]\s*)?(我|自己|me|对方|客户|他|她|them|老板|领导|A|B)\s*[:：]\s*/i

  function roleOf(label) {
    var l = String(label || '').toLowerCase()
    if (l === '我' || l === '自己' || l === 'me' || l === 'a') return 'me'
    if (['对方', '客户', '他', '她', 'them', '老板', '领导', 'b'].indexOf(l) >= 0) return 'them'
    return 'unknown'
  }

  function inferRole(text) {
    var t = normalize(text)
    if (!t) return 'unknown'
    if (/^(我|我们)/.test(t)) return 'me'
    if (/[?？]|你|您/.test(t) && !/^我/.test(t)) return 'them'
    return 'unknown'
  }

  /**
   * 把 OCR 文本 / 聊天原文解析成 [{role:'me'|'them'|'unknown', text}]
   * 支持「我：」「对方：」「客户：」「A:」「B:」等前缀；无前缀时按第一人称/问句粗判。
   */
  function parseConversation(input) {
    var arr = Array.isArray(input) ? input : String(input || '').split(/\r?\n/)
    var out = []
    var seen = {}
    var lastRole = 'them'
    arr.forEach(function (raw) {
      if (raw && typeof raw === 'object') {
        var role = raw.role === 'me' || raw.role === 'them' ? raw.role : (raw.role || 'unknown')
        var txt = normalize(raw.text)
        if (txt) out.push({ role: role, text: txt })
        return
      }
      var line = normalize(raw)
      if (!line) return
      if (/^[-—_=·\s]+$/.test(line)) return
      var m = line.match(PREFIX)
      var role = 'unknown'
      if (m) {
        role = roleOf(m[2])
        line = line.slice(m[0].length).trim()
      }
      if (!line) return
      if (seen[line]) return
      seen[line] = true
      if (role === 'unknown') {
        role = inferRole(line)
        if (role === 'unknown') {
          role = lastRole === 'them' ? 'me' : 'them'
        }
      }
      lastRole = role
      out.push({ role: role, text: line })
    })
    return out.slice(-24)
  }

  function cleanTranscript(lines, limit) {
    var out = []
    var seen = {}
    ;(lines || []).forEach(function (raw) {
      var t = normalize(raw && typeof raw === 'object' ? raw.text : raw)
      if (!t || t.length < 2 || seen[t]) return
      if (t.length > 300) t = t.slice(0, 300)
      seen[t] = true
      out.push(t)
    })
    return out.slice(-(limit || 40))
  }

  function transcriptText(messages) {
    return (messages || []).map(function (m) {
      return typeof m === 'string' ? m : (m.role === 'me' ? '我：' : m.role === 'them' ? '对方：' : '') + m.text
    }).join('\n')
  }

  /* ---------------- 布局提取：从带坐标的 OCR 行还原真实对话 ---------------- */

  // 已知 UI 噪音：时间戳、已读未读、搜索框、列表分组标题、导航项、新消息提示等
  var NOISE_RES = [
    /^\d{1,2}:\d{2}$/,                                  // 10:09
    /^\d{4}[-/]\d{1,2}[-/]\d{1,2}\s+\d{1,2}:\d{2}/,     // 2026-11-30 09:46
    /^(已读|未读|发送|搜索)$/,
    /^搜索/,                                            // 搜索联系人…
    /^\d+个置顶聊天$/,
    /^\[图片\]$/,
    /^\[\d+条\]/,
    /^\d*条新消息$/,
    /^(消息|会议|通讯录|业务|知识|电话|收藏|朋友圈|视频号|小程序|设置|我)$/
  ]
  // 发送者元信息：「马少明 00117329 2026-11-30 09:46」
  var META_RE = /^[\u4e00-\u9fa5A-Za-z·\s]{1,14}\d{3,10}\s+\d{4}[-/]\d{1,2}/
  // 纯姓名+工号标题：「于紫英 00046759」
  var TITLE_ID_RE = /^[\u4e00-\u9fa5A-Za-z·\s]{1,14}\d{3,10}$/
  // 顶部无标点短标题：「李权臻 徐工财务」
  var TOP_TITLE_RE = /^[\u4e00-\u9fa5A-Za-z\s·]{2,16}$/

  function median(nums) {
    if (!nums || !nums.length) return 0
    var s = nums.slice().sort(function (a, b) { return a - b })
    var mid = Math.floor(s.length / 2)
    return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2
  }

  function dedupConsecutive(messages) {
    var out = []
    messages.forEach(function (m) {
      var prev = out.length ? out[out.length - 1] : null
      if (prev && prev.text === m.text) return
      out.push(m)
    })
    return out
  }

  /**
   * 从带坐标的 OCR 文本块还原对话消息。
   * 自适应两种布局：
   *  - split：左侧列表 + 右侧聊天 → 自动切到右半区，丢弃列表噪音
   *  - single：只有聊天（独立窗口或只框了聊天区）
   * 窗口大小变化也能工作：所有阈值用百分比。
   *
   * @param {Array<{text:string,x:number,y:number,w:number,h:number}|string>} blocks
   * @param {{width?:number,height?:number}} [opts] 图片像素尺寸；缺省时从块坐标推断
   * @returns {{messages:Array<{role:string,text:string}>,layout:string,pane:object|null,dropped:number}}
   */
  function extractConversation(blocks, opts) {
    opts = opts || {}
    var items = []
    ;(blocks || []).forEach(function (b) {
      var t = normalize(b && typeof b === 'object' ? b.text : b)
      if (!t) return
      if (b && typeof b === 'object' && typeof b.x === 'number' && typeof b.y === 'number') {
        var w = typeof b.w === 'number' ? b.w : (typeof b.width === 'number' ? b.width : 1)
        var h = typeof b.h === 'number' ? b.h : (typeof b.height === 'number' ? b.height : 1)
        if (w < 1) w = 1
        if (h < 1) h = 1
        items.push({ text: t, x: b.x, y: b.y, w: w, h: h, cx: b.x + w / 2, x2: b.x + w, y2: b.y + h })
      } else {
        items.push({ text: t, x: null })
      }
    })

    // 没有任何坐标 → 退化为纯文本解析
    var withCoords = items.filter(function (i) { return i.x != null })
    if (!withCoords.length) {
      return {
        messages: parseConversation(items.map(function (i) { return i.text })),
        layout: 'unknown',
        pane: null,
        dropped: 0
      }
    }

    var imgW = (typeof opts.width === 'number' && opts.width > 0)
      ? opts.width
      : Math.max.apply(null, withCoords.map(function (i) { return i.x2 }))
    var imgH = (typeof opts.height === 'number' && opts.height > 0)
      ? opts.height
      : Math.max.apply(null, withCoords.map(function (i) { return i.y2 }))
    if (imgW <= 0) imgW = 1
    if (imgH <= 0) imgH = 1

    // 1) 先做与布局无关的全局噪音过滤（时间戳、已读未读、发送、搜索、发送者元信息、标题等），
    //    避免这些短行干扰后续的分屏判定与双边检查。
    function isGlobalNoise(it) {
      var t = it.text
      for (var k = 0; k < NOISE_RES.length; k++) if (NOISE_RES[k].test(t)) return true
      if (META_RE.test(t) && t.length < 42) return true
      if (TITLE_ID_RE.test(t) && t.length < 22) return true
      if (it.y < imgH * 0.07 && TOP_TITLE_RE.test(t)) return true // 顶部标题栏
      return false
    }
    var clean = withCoords.filter(function (it) { return !isGlobalNoise(it) })
    var droppedGlobal = withCoords.length - clean.length

    // 2) 扫描候选分割线，判断是否存在「左列表 / 右聊天」分屏。
    //    不能用「x 最大间隙」——聊天区内左气泡与右气泡之间也有大间隙，会误切。
    //    判定条件：左侧是短而密、纵向跨度大的列表列；右侧是同时含左对齐(对方)与右对齐(我)实质文字的聊天区。
    //    分割线优先落在列表与聊天之间的空隙（无文本跨越），避免切进列表列把预览文字混进聊天。
    function detectSplit(items) {
      // 候选分割线：每个文本块右边缘之后，外加 12%~55% 百分比网格兜底。
      //   WeLink 列表约占 30%，微信两栏列表约占 46%，都要覆盖到。
      var cands = []
      var seen = {}
      function add(x) {
        if (x < imgW * 0.12 || x > imgW * 0.55) return
        var k = Math.round(x)
        if (seen[k]) return
        seen[k] = true
        cands.push(x)
      }
      items.forEach(function (it) { add(it.x2 + 1) })
      for (var p = 12; p <= 55; p += 1) add(imgW * p / 100)
      cands.sort(function (a, b) { return a - b })

      var bestClean = 0
      var bestAny = 0
      cands.forEach(function (x0) {
        var left = items.filter(function (it) { return it.x2 <= x0 })
        var right = items.filter(function (it) { return it.x >= x0 })
        var straddle = items.filter(function (it) { return it.x < x0 && it.x2 > x0 }).length
        if (left.length < 4 || right.length < 4) return
        if (straddle > 2) return // 分割线应落在空隙里，允许少量 OCR 边缘溢出
        var avgLen = left.reduce(function (s, it) { return s + it.text.length }, 0) / left.length
        if (avgLen > 22) return
        var ys = left.map(function (it) { return it.y }).sort(function (a, b) { return a - b })
        if (ys[ys.length - 1] - ys[0] < imgH * 0.30) return // 列表应纵向延伸
        var rcLeft = Infinity, rcRight = 0
        right.forEach(function (it) { rcLeft = Math.min(rcLeft, it.x); rcRight = Math.max(rcRight, it.x2) })
        var rcW = rcRight - rcLeft
        if (rcW <= 0) return
        var hasL = right.some(function (it) { return it.text.length >= 4 && it.x - rcLeft < rcW * 0.30 })
        var hasR = right.some(function (it) { return it.text.length >= 4 && rcRight - it.x2 < rcW * 0.30 })
        if (!(hasL && hasR)) return
        // 取最靠右的合格线：列表完整归左丢弃，聊天区尽量完整保留
        bestAny = x0
        if (straddle === 0) bestClean = x0
      })
      return bestClean || bestAny
    }
    var splitX = detectSplit(clean)
    var layout = splitX > 0 ? 'split' : 'single'
    var pane = { left: splitX, right: imgW, top: 0, bottom: imgH }
    var paneW = pane.right - pane.left
    var paneH = pane.bottom - pane.top

    // 3) 只保留聊天区的行，再剔除底部输入区（草稿 + 发送）
    var inPane = clean.filter(function (it) { return it.cx >= pane.left && it.x2 <= pane.right + 2 })
    var bottomBandY = pane.bottom - paneH * 0.14
    // 判定底部输入区要参考「原始行」：「发送」按钮会被全局噪音过滤先移除，
    // 若只统计 clean 后的行，「草稿 + 发送」会只剩 1 行，底部带保护不触发，草稿泄漏。
    // 这里把「发送」按钮算作有效行；时间戳/已读等噪音仍不计入，避免误删最后一条真实消息。
    var rawInPane = withCoords.filter(function (it) { return it.cx >= pane.left && it.x2 <= pane.right + 2 })
    var bottomCount = rawInPane.filter(function (it) {
      if (it.y <= bottomBandY) return false
      if (/发送/.test(it.text)) return true
      return !isGlobalNoise(it)
    }).length
    var kept = inPane.filter(function (it) {
      // 仅当底部有 ≥2 行时才整片丢弃输入区，避免误删最后一条消息
      return !(bottomCount >= 2 && it.y > bottomBandY)
    })
    var dropped = droppedGlobal + (inPane.length - kept.length)

    // 4) 按垂直邻近度聚成气泡消息，按左右对齐判角色
    kept.sort(function (a, b) { return a.y - b.y || a.x - b.x })
    var lineHeights = kept.map(function (it) { return it.h }).filter(function (h) { return h > 0 })
    var medianH = median(lineHeights) || 16
    var gapThreshold = medianH * 1.35
    var clusters = []
    var cur = null
    kept.forEach(function (it) {
      if (!cur) { cur = { items: [it], maxY2: it.y2, lastX: it.x }; return }
      var gap = it.y - cur.maxY2
      var xClose = Math.abs(it.x - cur.lastX) < paneW * 0.45
      if (gap <= gapThreshold && xClose) {
        cur.items.push(it)
        cur.maxY2 = Math.max(cur.maxY2, it.y2)
        cur.lastX = it.x
      } else {
        clusters.push(cur)
        cur = { items: [it], maxY2: it.y2, lastX: it.x }
      }
    })
    if (cur) clusters.push(cur)

    var messages = []
    var lastRole = 'them'
    var paneMid = pane.left + paneW / 2
    var deadBand = paneW * 0.06
    clusters.forEach(function (c) {
      c.items.sort(function (a, b) { return a.y - b.y || a.x - b.x })
      var minX = Infinity, maxX2 = 0
      var texts = []
      c.items.forEach(function (it) {
        minX = Math.min(minX, it.x)
        maxX2 = Math.max(maxX2, it.x2)
        texts.push(it.text)
      })
      var text = normalize(texts.join(''))
      if (!text) return
      var cx = (minX + maxX2) / 2
      // 角色按气泡中心在窗格左半/右半判定：对方永远在左、我永远在右。
      // 窗口缩放时气泡边距比例会变，用边距阈值不稳；中心位置在任何窗宽下都可靠。
      // 只有气泡正好居中（落在中间死区）时才用交替兜底。
      var role
      if (cx > paneMid + deadBand) role = 'me'
      else if (cx < paneMid - deadBand) role = 'them'
      else role = lastRole === 'them' ? 'me' : 'them'
      lastRole = role
      messages.push({ role: role, text: text })
    })

    return {
      messages: dedupConsecutive(messages).slice(-24),
      layout: layout,
      pane: pane,
      dropped: dropped
    }
  }

  /* ---------------- 上下文分析 ---------------- */

  function detectEmotion(blob) {
    var best = { id: 'neutral', name: '平静', hits: 0 }
    EMOTIONS.forEach(function (e) {
      var m = blob.match(e.re)
      if (!m) return
      var hits = (blob.match(e.re) || []).length
      if (hits > best.hits) best = { id: e.id, name: e.name, hits: hits }
    })
    return best
  }

  function detectNeeds(blob) {
    var out = []
    NEEDS.forEach(function (n) {
      if (n.re.test(blob)) out.push({ id: n.id, label: n.label })
    })
    return out
  }

  function detectObjection(blob) {
    var best = null
    OBJECTIONS.forEach(function (o) {
      if (o.re.test(blob)) {
        var hits = (blob.match(o.re) || []).length
        if (!best || hits > best.hits) best = { id: o.id, name: o.name, hits: hits }
      }
    })
    return best ? { id: best.id, name: best.name } : null
  }

  function detectStage(messages, prevStageId) {
    var list = (messages || []).filter(Boolean)
    if (!list.length) return { id: 'opener', name: '开场破冰' }
    var blob = lower(list.slice(-4).map(function (m) { return m.text || m }).join(' '))
    var rules = [
      ['offer', /价格|报价|多少钱|套餐|费用|预算/],
      ['proof', /案例|客户|效果|评价|靠谱|保证/],
      ['close', /签约|合同|怎么开始|付款|定金|安排|约/],
      ['followup', /考虑|以后|再说|回头|忙/],
      ['reengage', /还在吗|之前的|上次|重新|又想到/],
      ['qualify', /需求|现在|主要|情况|想要|解决/],
      ['value', /价值|好处|帮|解决|提升|转化/]
    ]
    for (var i = 0; i < rules.length; i++) {
      if (rules[i][1].test(blob)) {
        var id = rules[i][0]
        var found = STAGES.filter(function (s) { return s.id === id })[0]
        return { id: id, name: found ? found.name : id }
      }
    }
    var prevIdx = STAGE_ORDER.indexOf(prevStageId)
    var next = prevIdx >= 0 ? STAGE_ORDER[Math.min(prevIdx + 1, STAGE_ORDER.length - 1)] : 'opener'
    var st = STAGES.filter(function (s) { return s.id === next })[0] || STAGES[0]
    return { id: st.id, name: st.name }
  }

  function detectScenario(blob, draft) {
    var text = lower(blob + ' ' + (draft || ''))
    if (/恭喜|祝贺|升职|中标|签约成功|生日|结婚|毕业|拿到/.test(text)) return 'congrats'
    if (/谢谢|感谢|辛苦了|多亏|麻烦你了/.test(text)) return 'thanks'
    if (/拒绝|做不了|接不了|不行|不方便|无法|帮不上/.test(text)) return 'refuse'
    if (/催|进度|什么时候|尽快|节点|deadline|还没|等回复/.test(text)) return 'urge'
    if (/帮我|帮忙|求助|请教|指点|能不能帮|支持一下/.test(text)) return 'ask'
    if (/价格|效果|合作|客户|成交|方案|投放|获客|销售|预算/.test(text)) return 'sales'
    return 'sales'
  }

  function lastOf(messages, role) {
    for (var i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === role || (role === 'them' && messages[i].role === 'unknown')) return messages[i]
    }
    return null
  }

  function shortText(text, n) {
    var t = normalize(text)
    return t.length > n ? t.slice(0, n) + '…' : t
  }

  /**
   * @param {{messages?:Array, text?:string, contextText?:string, draft?:string}} opts
   * @returns {{summary:string, emotion:object, needs:Array, core:string, lastThem:object, count:number, confidence:number, overridden:boolean}}
   */
  function analyzeContext(opts) {
    var messages = Array.isArray(opts && opts.messages) && opts.messages.length && typeof opts.messages[0] === 'object'
      ? opts.messages
      : parseConversation(opts && (opts.messages || opts.text))
    var blob = lower(messages.slice(-6).map(function (m) { return m.text }).join(' '))
    var emotion = detectEmotion(blob)
    var needs = detectNeeds(blob)
    var lastThem = lastOf(messages, 'them')
    var core = needs.length ? needs.slice(0, 2).map(function (n) { return n.label }).join(' + ') : '还没看出明确诉求'
    var count = messages.length
    var confidence = clamp(0.25 + count * 0.1 + (needs.length ? 0.2 : 0) + (emotion.id !== 'neutral' ? 0.1 : 0), 0.2, 0.92)

    var summary
    if (opts && normalize(opts.contextText)) {
      summary = normalize(opts.contextText)
    } else if (!count) {
      summary = '还没有上下文。粘贴聊天截图，或直接写你要表达的意思。'
      confidence = 0.2
    } else {
      summary = '对方最后一句是「' + shortText(lastThem ? lastThem.text : messages[messages.length - 1].text, 34) + '」；' +
        '情绪偏' + emotion.name + '；核心诉求是「' + core + '」。'
      if (needs.length > 2) summary += ' 另外还提到「' + needs.slice(2).map(function (n) { return n.label }).join('、') + '」。'
    }

    return {
      summary: summary,
      emotion: emotion,
      needs: needs,
      core: core,
      lastThem: lastThem ? { text: lastThem.text, role: lastThem.role } : null,
      count: count,
      confidence: Number(confidence.toFixed(2)),
      overridden: !!(opts && normalize(opts.contextText))
    }
  }

  /* ---------------- 话术生成 ---------------- */

  function extractTime(blob) {
    var m = String(blob || '').match(/今天|明天|后天|本周|这周|下周|周[一二三四五六日天]|月底|月初|上午|下午|今晚|这两天|三天内|一周内/)
    return m ? m[0] : '这两天'
  }

  function defaultWho(identity, vars) {
    if (vars && vars.name) return vars.name
    if (identity === 'boss') return '领导'
    if (identity === 'client') return ''
    if (identity === 'family' || identity === 'friend') return '你'
    return '您'
  }

  function cleanThing(text) {
    return normalize(text)
      .replace(/^(催一下|催下|催|推进|跟进|确认一下|确认|问一下|问下|反馈一下|回复一下|帮我|请|跟)\s*/g, '')
      .replace(/^(一下|下)\s*/g, '')
      .trim()
  }

  var SALES_BANK = {
    price: {
      normal: [
        '理解，价格确实要算清楚。先不谈套餐：您现在每月投在这块的预算大概多少？我按现有预算算一笔，看同样的钱能不能多拿到到店。',
        '明白，贵不贵得看回本。您先告诉我现在一个月大概投多少，我按您的数算，不合适我直接说。'
      ],
      blade: [
        '贵不贵不看报价，看回本。您现在卡住的不是预算，是进来的线索没接住——这块不补，换哪家都一样。给我两周，看不到变化您直接停。',
        '价格我可以谈，但先说明白：继续按现在的方式投，钱是持续漏的。要么补转化，要么停下，别用低价方案拖着。'
      ],
      soft: [
        '理解，预算紧的时候更不想乱花。这样，我先不聊合作，发您一份不花钱的到店转化自查，您看完觉得有用再说。',
        '没关系，预算这事急不来。我先把同城同行的公开做法整理一页给您，您自己对照看看，不用回我。'
      ]
    },
    time: {
      normal: [
        '知道您忙，我不占整块时间。就两个问题，您方便时语音回我 30 秒：现在主要靠什么来客户？最想先解决哪一块？',
        '理解，时间是最贵的。我把流程压到十分钟：您说现状，我给判断，不合适就散，不耽误您。'
      ],
      blade: [
        '忙不是问题，方向错了才最费时间。您只需要决定一件事：这周要不要花十分钟把转化补上。要，我就压到十分钟；不要，我立刻不打扰。',
        '您现在不是没时间，是时间都花在低效的投放上。给我一次把转化接住的机会，省下来的才是您的时间。'
      ],
      soft: [
        '完全理解，最近都忙。您先忙，我把要点整理成一页发您，有空扫一眼就行，不用回。',
        '没事，不着急。等您这阵忙完，我再问一句；期间不打扰您。'
      ]
    },
    trust: {
      normal: [
        '您担心是正常的，这行确实鱼龙混杂。我先不给承诺：您可以先看两个同城同行的实际数据，再决定要不要聊。',
        '理解，信任要慢慢建。我先把资料和合同条款发您，您看完再判断，不着急。'
      ],
      blade: [
        '信任不是聊出来的。您给我一个可核验的点——同城案例、合同条款、退款条件，我一条条摊开；验不过，您直接不用我。',
        '我不跟您保证效果，只给您可验证的东西：案例、条款、退出条件。只要有一项对不上，您就别签。'
      ],
      soft: [
        '理解您的顾虑，换我我也会谨慎。这样，我先发您资料，您什么时候觉得靠谱了再聊，不催您。',
        '谨慎是对的。您先看，有疑问随时问；我不会追着您成交。'
      ]
    },
    think: {
      normal: [
        '应该再想想。为了让您想得更清楚，我把「继续投」和「先补转化」两条路的成本各列一行，您对比完再决定。',
        '可以，决定之前多看看是对的。我把关键差异写清楚，您不用现在回我。'
      ],
      blade: [
        '可以想，但别把决定拖成成本。您的广告费每天都在跑，拖一周就是一周的钱。给我一个明确时间点，到点没想好我就当您拒绝。',
        '考虑没问题。但我要提醒一句：现在的投放每天都在花钱，犹豫本身也有成本。您定个时间，我们到点再谈。'
      ],
      soft: [
        '不着急，您慢慢考虑。我先把资料放这儿，您想聊了随时找我，期间我不打扰。',
        '好，您先想。需要补什么信息跟我说，我不催。'
      ]
    },
    noeffect: {
      normal: [
        '理解，您怕投入没结果。我们先把目标拆小：两周只盯一个指标——到店数。达不到就停，不绑定长期。',
        '担心效果很正常。要不先不谈合作，我帮您免费看一次现在的投放结构，问题您自己改也行。'
      ],
      blade: [
        '效果不是靠保证，是靠可验证。两周一个指标，数据不好您直接停；但如果您连两周都不愿意试，那说明现在还不是时候。',
        '我不能保证结果，任何人保证都是骗您。我能给的是两周可验证：到店数不涨，您停，我不收后面的钱。'
      ],
      soft: [
        '担心没效果很正常。要不先不合作，我帮您免费看一次现在的投放结构，有问题您自己改也行。',
        '理解。您先不用投入，我把自查清单发您，您自己先跑一遍，有需要再找我。'
      ]
    },
    vendor: {
      normal: [
        '多对比是对的。我只说一个判断标准：别只看报价，看谁对您的到店转化负责。您可以把别家方案发我，我帮您挑刺。',
        '对比是应该的。您重点看两件事：谁负责落地、效果不好怎么退出。这两条比价格重要。'
      ],
      blade: [
        '对比可以，但别被低价牵着走。低价通常省的是执行，最后还是要您自己补。您把别家方案发我，我直接指出哪几项会漏。',
        '您可以把别家方案发我。我不评价他们的人，只看条款：哪项没写清楚，最后都会变成您的成本。'
      ],
      soft: [
        '多看看更稳妥。您先对比，需要我帮您解释哪一项，随时问我。',
        '理解。您先看别家，不用急着定；需要第二意见的时候我在。'
      ]
    },
    none: {
      normal: [
        '明白您的意思。我先确认一下：您现在最想解决的是「来客户」还是「来了留不住」？方向对了，方案才有意义。',
        '收到。为了不浪费您时间，我先问一句：您更在意成本，还是更在意结果稳不稳？'
      ],
      blade: [
        '那我们直说：您现在缺的不是又一个方案，是把已有的流量接住。给我十分钟，我只讲怎么补这一块。',
        '如果只是想再比比价，我就不占用您时间了。真想解决问题，我们直接看数据。'
      ],
      soft: [
        '理解。您方便的时候我们再聊，我先把跟您情况接近的案例整理一份发您。',
        '没事，您先忙。需要的时候招呼一声，我随时在。'
      ]
    }
  }

  var SCENE_BANK = {
    urge: {
      normal: [
        '{who}，想跟您确认一下「{thing}」的进度。如果{time}能推进，我这边先把配合的部分准备好；有卡点也请直接说。',
        '{who}，关于「{thing}」，想跟您对一下时间点。您看{time}给个明确说法方便吗？'
      ],
      blade: [
        '{who}，「{thing}」已经影响到下一步了。我需要在{time}前拿到明确答复，否则只能先按备选方案推进。',
        '{who}，「{thing}」不能再拖。请您在{time}前给一个明确结论，我好安排后面的事。'
      ],
      soft: [
        '{who}，知道您最近忙。「{thing}」不着急今天，您看{time}哪天方便给我一句准信就行。',
        '{who}，打扰一下。「{thing}」我这边先等着，您方便时回我一句就好，不用特意抽时间。'
      ]
    },
    congrats: {
      normal: [
        '{who}，恭喜「{thing}」！这是实打实的结果，替您高兴。',
        '{who}，看到「{thing}」的消息，真心恭喜。后续如果有需要我配合的，随时说。'
      ],
      blade: [
        '{who}，恭喜「{thing}」。这一步做成不容易，接下来如果要往前再推一步，我可以帮您把后面的路先铺一段。',
        '{who}，恭喜。结果拿到了，但别停在庆祝上——下一步更关键，需要的时候我在。'
      ],
      soft: [
        '看到「{thing}」的消息，真替您开心。先不打扰，改天请您喝杯咖啡。',
        '{who}，恭喜恭喜！您先忙庆祝的事，不用回我。'
      ]
    },
    ask: {
      normal: [
        '{who}，有个事想请您帮个忙：「{thing}」。不占您太多时间，您方便时给我个方向就行。',
        '{who}，冒昧请教一下「{thing}」。您经验比我足，想听听您的判断。'
      ],
      blade: [
        '{who}，「{thing}」卡在我这儿，需要您一句话。您给个明确方向，我立刻执行，不再反复打扰您。',
        '{who}，这件事我只能请您拍板：「{thing}」。您定，我照做。'
      ],
      soft: [
        '{who}，冒昧打扰。「{thing}」我拿不准，想听听您的意见；您方便时回我一句就好。',
        '{who}，不急的事。等您有空再指点我一下「{thing}」，我先自己再想想。'
      ]
    },
    thanks: {
      normal: [
        '{who}，谢谢您「{thing}」，帮了大忙。后续我来跟进，有进展及时同步您。',
        '{who}，感谢您在这件事上的支持。「{thing}」我记下了，后面需要我配合的随时说。'
      ],
      blade: [
        '{who}，谢谢。「{thing}」我记下了，下次您需要对应的事，直接找我，不用客气。',
        '{who}，这次多亏您。人情我记着，后面有需要我出力的地方，您开口。'
      ],
      soft: [
        '真心感谢您「{thing}」，这份情我记着。您先忙，不打扰。',
        '{who}，谢谢您。「{thing}」多亏您帮忙，改天我去看您。'
      ]
    },
    refuse: {
      normal: [
        '{who}，理解您的考虑。「{thing}」我这边确实接不了，不想耽误您，建议您考虑替代方案。',
        '{who}，谢谢您想到我。这次「{thing}」我可能帮不上，怕做不好反而耽误您。'
      ],
      blade: [
        '{who}，这个我只能拒绝。原因是「{thing}」超出了我能负责的范围，越界对双方都不好；替代方案可以继续谈。',
        '{who}，「{thing}」我不接。不是客气，是我做不好；您另找更合适的人，对您更有利。'
      ],
      soft: [
        '{who}，谢谢您想到我。这次「{thing}」我可能帮不上，怕做不好反而耽误您；如果您需要替代方案，我随时在。',
        '{who}，真的很抱歉，「{thing}」这次我接不了。不是不想帮，是怕辜负您的信任。'
      ]
    },
    normal: {
      normal: [
        '{who}，关于「{thing}」，我整理了一版先跟您对一下：方向没问题我就按这个推进，您看合适吗？',
        '{who}，「{thing}」想跟您同步一下我的想法，确认后我再动手，省得来回返工。'
      ],
      blade: [
        '{who}，「{thing}」不能再悬着了。您给我一个明确结论，我立刻执行；定不下来我这边没法往下走。',
        '{who}，「{thing}」需要您拍板。再拖下去影响的是整体进度，您定个方向，我马上动。'
      ],
      soft: [
        '{who}，「{thing}」不急，您方便的时候给我个回复就行，我先把能准备的准备好。',
        '{who}，打扰了。「{thing}」我先按理解放着，您有空看一眼，有问题随时说。'
      ]
    }
  }

  function normalizeIdentity(id) {
    var found = IDENTITIES.filter(function (x) { return x.id === id })[0]
    return found || IDENTITIES[1]
  }

  function normalizeScenario(id) {
    var found = SCENARIOS.filter(function (x) { return x.id === id })[0]
    return found || SCENARIOS[5]
  }

  // 自定义身份/类别：运行时传入 {id,name,color}，这里规整成统一结构
  function asTag(v) {
    if (v && typeof v === 'object' && !Array.isArray(v) && v.id) {
      return { id: String(v.id), name: String(v.name || v.id), color: String(v.color || '#888780') }
    }
    return null
  }

  function resolveIdentity(v) {
    return asTag(v) || normalizeIdentity(v)
  }

  function buildSlots(opts, context) {
    var draft = normalize(opts && opts.draft)
    var blob = (context && context.summary) || ''
    var thing = cleanThing(draft) || (context && context.core && context.core !== '还没看出明确诉求' ? context.core : '这件事')
    return {
      who: defaultWho(opts && opts.identity, opts && opts.vars),
      thing: thing,
      time: extractTime(draft + ' ' + blob),
      name: (opts && opts.vars && opts.vars.name) || '',
      industry: (opts && opts.vars && opts.vars.industry) || ''
    }
  }

  function reasonFor(tone, context, scenario) {
    var emo = context && context.emotion ? context.emotion.name : '平静'
    if (tone === 'normal') return '先接住「' + emo + '」，再给一个低压力动作。'
    if (tone === 'blade') return '点破隐性成本，给出可验证的边界。'
    return '给对方面子与退路，降低对抗。'
  }

  function riskFor(tone, scenario) {
    if (tone === 'normal') return '信息偏多时可能被跳过。'
    if (tone === 'blade') return '语气偏强，关系敏感时慎用。'
    return '推进速度会慢。'
  }

  function makeReply(tone, text, context, scenario) {
    var out = {
      tone: tone,
      name: TONES.filter(function (t) { return t.id === tone })[0].name,
      color: TONES.filter(function (t) { return t.id === tone })[0].color,
      text: tidy(text),
      reason: reasonFor(tone, context, scenario),
      risk: riskFor(tone, scenario)
    }
    if (tone === 'blade') {
      out.cost = '对方可能读成施压；只有在你有替代方案、且愿意承担关系成本时再用。'
    }
    return out
  }

  function rulesGenerate(opts, context, scenario, objection) {
    var scenarioId = scenario && scenario.id
    var slots = buildSlots(opts, context)
    var seed = (context.summary || '') + '|' + (opts.draft || '') + '|' + scenarioId
    var bank
    if (scenarioId === 'sales') {
      var obj = objection && objection.id
      bank = SALES_BANK[obj] || SALES_BANK.none
    } else {
      // 内置场景或自定义类别都走 SCENE_BANK；未命中（自定义）回退通用 normal 库
      bank = SCENE_BANK[scenarioId] || SCENE_BANK.normal
    }
    return ['normal', 'blade', 'soft'].map(function (tone) {
      var list = bank[tone] || []
      var raw = pick(list, seed + tone)
      return makeReply(tone, fill(raw, slots), context, scenario)
    }).filter(function (r) { return r.text })
  }

  /* ---------------- 模型输出校验 ---------------- */

  var UNSAFE = /伪造|造假|造谣|诽谤|抹黑|威胁|恐吓|百分百|一定成功|保证赚|政治|涉黄|违法/

  function normalizeModelReplies(raw, opts, context, scenario) {
    if (!Array.isArray(raw) || !raw.length) return null
    var byTone = {}
    raw.forEach(function (r) {
      if (!r) return
      var tone = r.tone || r.kind
      if (['normal', 'blade', 'soft'].indexOf(tone) < 0) return
      var text = tidy(r.text)
      if (!text || text.length < 4 || UNSAFE.test(text)) return
      byTone[tone] = r
    })
    if (!byTone.normal || !byTone.blade || !byTone.soft) return null
    return ['normal', 'blade', 'soft'].map(function (tone) {
      var r = byTone[tone]
      var reply = makeReply(tone, r.text, context, scenario)
      reply.reason = tidy(r.reason || reply.reason, 80) || reply.reason
      reply.risk = tidy(r.risk || reply.risk, 80) || reply.risk
      if (tone === 'blade') {
        var cost = tidy(r.cost || '')
        reply.cost = cost || reply.cost
        if (!reply.cost) return null
      }
      return reply
    }).filter(Boolean)
  }

  /* ---------------- 对外主入口 ---------------- */

  function recommend(opts) {
    var options = opts || {}
    var messages = Array.isArray(options.messages) && options.messages.length && typeof options.messages[0] === 'object'
      ? options.messages
      : parseConversation(options.messages || options.text)

    var context = options.context && options.context.summary
      ? options.context
      : analyzeContext({
        messages: messages,
        contextText: options.contextText,
        draft: options.draft
      })

    var scenario, scenarioId
    var scenarioTag = asTag(options.scenario)
    if (scenarioTag) {
      scenario = scenarioTag
      scenarioId = scenarioTag.id
    } else if (options.scenario) {
      scenarioId = options.scenario
      scenario = normalizeScenario(scenarioId)
    } else {
      scenarioId = detectScenario(context.summary + ' ' + (options.draft || ''), options.draft)
      scenario = normalizeScenario(scenarioId)
    }
    var identity = resolveIdentity(options.identity)
    var objection = detectObjection(lower(context.summary + ' ' + (options.draft || '')))
    var stage = detectStage(messages, options.prevStageId)

    var replies = null
    if (options.modelReplies) {
      replies = normalizeModelReplies(options.modelReplies, options, context, scenario)
    }
    var source = replies ? 'model' : 'rule'
    if (!replies) replies = rulesGenerate(options, context, scenario, objection)

    return {
      context: context,
      scenario: scenario,
      identity: identity,
      stage: stage,
      objection: objection,
      replies: replies.slice(0, 3),
      source: source,
      at: Date.now()
    }
  }

  return {
    TONES: TONES,
    IDENTITIES: IDENTITIES,
    SCENARIOS: SCENARIOS,
    STAGES: STAGES,
    analyzeContext: analyzeContext,
    parseConversation: parseConversation,
    cleanTranscript: cleanTranscript,
    transcriptText: transcriptText,
    extractConversation: extractConversation,
    detectEmotion: detectEmotion,
    detectNeeds: detectNeeds,
    detectObjection: detectObjection,
    detectScenario: detectScenario,
    normalizeModelReplies: normalizeModelReplies,
    recommend: recommend,
    fill: fill,
    normalize: normalize
  }
})
