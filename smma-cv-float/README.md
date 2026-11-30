# SMMA 悬浮话术顾问

读取聊天截图 → 自动识别上下文 → 给出三版话术（正常 / 执剑 / 委婉）。**只建议，不自动发送；截图与聊天文本只留在本机。**

## 能力

- **布局自适应识别**：微信/WeLink 的「左列表 + 右聊天」大窗和「只有聊天」小窗都能认。
  自动判断分屏还是单屏，只保留真正聊天气泡，按气泡在左/右判定「对方 / 我」。
  窗口拉大拉小都不影响（所有阈值用百分比）。
- **噪音自动剔除**：会话列表项、置顶聊天、通知中心、时间戳、已读/未读、顶部标题、搜索框、
  底部没发出去的输入草稿、发送按钮——都不会混进对话。
- **三版话术**：固定顺序 正常(蓝) → 执剑(橙红，必带代价) → 委婉(绿)；只学表达、不编事实。
- **规则引擎离线可用**；可选接大模型增强，模型输出同样要过校验，不合格回退规则。

## 目录

```
src/
  shared/engine.js        # 核心：对话解析、上下文分析、话术生成、布局提取（纯函数，无依赖）
  main/
    index.js              # Electron 主进程：窗口、IPC、自动识别循环
    ocr.js                # OCR：Windows 自带 OCR / tesseract，输出带坐标的文本块
    windows-ocr.ps1       # Windows OCR（输出 JSON：[{t,x,y,w,h}]）
    capture.js            # 框选区域 + 抓屏裁切
    store.js              # 配置持久化（userData/smma-config.json）
    llm.js                # 可选大模型调用
  preload/                # contextBridge 暴露 window.smma
  renderer/
    overlay/              # 悬浮窗（圆环 + 三版 + 编辑态）
    control/              # 控制台（框选、启停、模型、日志）
    selector/             # 全屏框选遮罩
    mock-host.js          # 浏览器预览用的假宿主
tests/engine.test.js      # 18 项单元测试
scripts/preview-server.js # 浏览器预览静态服务器（无需 Electron）
preview/float.html        # 预览入口
```

## 一、先跑测试（不装任何依赖）

```bash
node --test tests/engine.test.js
```

应 **18/18 通过**。覆盖：分屏丢列表、单屏不误切、无坐标回退、缩放前后一致、
微信两栏列表占 46% 宽、窄窗角色判定等。

## 二、浏览器验收浮窗（不装 Electron）

```bash
node scripts/preview-server.js
# 打开 http://localhost:4173/preview/float.html
```

- 鼠标移到左上角绿环 → 展开三版话术；单击任意一版即复制。
- 双击绿环 → 编辑态：改摘要、点身份/场景圆点即时重算、粘贴截图重新识别。
- 预览里的识别是演示数据（走无坐标回退）；真实 OCR 需在 Windows 上跑 Electron。

## 三、在 Windows 上跑真实程序

```bash
npm install            # 需要时会下载 Electron（.npmrc 可配镜像）
npm start
```

- 启动后出现「控制台」窗口和右上角浮窗。
- 控制台点「框选区域」→ 拖拽框选微信/WeLink 聊天区（可框整个窗口，含左侧列表）。
- 点「开始识别」。注意看日志：`识别 N 条对话（split，丢弃 M 行噪音）`。
- OCR：Windows 10/11 自带 OCR 优先；否则安装 tesseract 并加入 PATH。
- 想接大模型：控制台填 Base URL / 模型 / API Key，点「测试连通」。

## 边界与已知

- 识别效果依赖截图清晰度与窗口缩放；极端情况（气泡紧贴中缝）可能判错角色，可在浮窗里手动改摘要兜底。
- 不会自动点击、不会自动发送、不读取账号凭证。
