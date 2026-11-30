# SMMA 悬浮话术顾问 · v0.2

一个始终悬浮在聊天窗口上方的沟通副驾。它读懂上下文，给三版可直接用的回复；你点一下复制，自己改完再发送。

**极简是界面，严密是后台。** 默认纯规则离线运行，联网模型是可选项。

---

## 三个动作

| 动作 | 结果 |
| --- | --- |
| 鼠标放到绿环上 | 竖排展开三版：蓝=正常，橙红=执剑（必带代价），绿=委婉 |
| 单击圆环 / 单击某一版 | 延迟 250ms 复制；双击则取消复制 |
| 双击圆环 | 展开小框：身份色点、可编辑的上下文摘要、草稿、场景点、三版回复 |

它**永远不会自动发送**。只把文字放进剪贴板，发送由你完成。

---

## 快速开始

环境：Node.js 20+。Windows 10/11 优先。

```bash
cd smma-cv-float
npm install
npm start
```

首次启动打开控制台。浮窗默认隐藏；点「显示浮窗」或按 `Ctrl+Alt+Space`。

### 三种用法

1. **粘贴截图（推荐起步）**：双击绿环展开小框，截图后在框内按 `Ctrl+V`。自动 OCR → 上下文摘要 → 三版。
2. **自动读屏**：控制台「框选聊天区域」→「开始自动识别」。按间隔截取该区域并 OCR，适合 WeLink / 微信固定窗口。
3. **纯手动**：不框选也能用。在小框里改摘要、写意图，点 `↵` 生成。

### 快捷键

- `Ctrl+Alt+Space` 显示 / 隐藏浮窗
- `Ctrl+Alt+S` 启停自动识别
- `Ctrl+Alt+H` 直接展开小框
- `Ctrl+Alt+T` 鼠标穿透（让点击落到下方窗口）

---

## 识别能力

| 平台 | OCR |
| --- | --- |
| Windows | 系统自带 Windows.Media.Ocr（PowerShell WinRT，零安装） |
| macOS / Linux | Tesseract CLI（`brew install tesseract tesseract-lang` / `apt install tesseract-ocr tesseract-ocr-chi-sim`） |

自动识别是**区域截图 + OCR**，不依赖任何聊天软件的私有接口：
- WeLink / 微信都能用；
- 只读你框选的那一小块，不做全屏常驻录屏；
- 截图只写入系统临时目录，识别后立即删除；
- 浮窗若与框选区域重叠，会在抓屏那一瞬自动透明，避免把绿环读进上下文。建议把绿环放在区域外侧。

> 局限：OCR 读不出表情包语义、也可能漏掉小字。读不到时，摘要块可手动改，程序不会猜。

---

## 接模型（可选）

默认「纯规则」：零配置、零成本、离线可用。想要更强的判断，可在设置里接任意 **OpenAI 兼容** 接口：

- DeepSeek：`https://api.deepseek.com/v1` + `deepseek-chat`
- 硅基流动：`https://api.siliconflow.cn/v1`
- Moonshot / 火山方舟 / 自建网关：填对应 `baseUrl` 与模型名即可
- 本地 Ollama：`http://127.0.0.1:11434/v1`（数据完全不出机）

密钥用 Electron `safeStorage`（系统密钥环）加密保存；设置面板里不会回显明文，日志里不出现。换模型不改提示词、不放宽红线。

**没有内置任何厂商密钥**，也不会把数据发往你没配置的地址。DeepTutor 不参与运行时；它的「统一适配层」思路被保留在这里。

---

## 结构

```
src/
  shared/engine.js          纯函数引擎：解析、上下文摘要、情绪/诉求、三版生成、模型输出校验
  main/
    index.js                窗口、IPC、自动识别循环、密钥、快捷键
    llm.js                  OpenAI 兼容适配层 + 连通测试
    capture.js              区域框选与截图裁切
    ocr.js                  Windows OCR / Tesseract
    store.js                本地配置
  preload/index.js          contextBridge API
  renderer/
    overlay/                绿环 + 小框（锁定 UI）
    control/                运行 / 样本分析 / 设置 / 关于
    mock-host.js            浏览器预览假宿主
preview/
  float.html                浮窗交互演示（iframe + 假聊天窗口）
  options.html              方案决策台（路线复盘与评分器）
```

---

## 验证

```bash
npm test          # 引擎单测（10 项）
npm run preview   # 浏览器预览：http://localhost:4173/preview/float.html
```

引擎的关键行为都有测试覆盖：角色解析、情绪/诉求、三版顺序、执剑代价、职场场景、模型输出合法/缺项/违规回退。

---

## 红线

1. 永不自动发送，永不自动 @ 人，永不自动点按钮。
2. 不碰密码、验证码、Token、银行卡、身份证。
3. 不采集物理键盘输入。
4. 截图与聊天文本只在本机处理；接云端模型时只发送生成所需文本。
5. 不做全屏常驻录屏；可随时暂停。
6. 任何读取、学习、规则都能撤回、删除。

---

## 打包

```bash
npm run dist:win         # NSIS 安装包
npm run dist:portable    # 单文件便携版
```

产物在 `release/`。打包前先在 Windows 上跑一遍 `npm test` 与 `npm start`。
