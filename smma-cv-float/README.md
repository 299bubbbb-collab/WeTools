# SMMA 悬浮话术顾问（smma-cv-float）

一个始终悬浮在聊天窗口上方的销售副驾：**读屏 → 识别对话 → 判断销售阶段与异议 → 给出 3 条可直接复制发送的话术**。

默认纯本地运行（截图 + 系统 OCR + 内置话术库），只有你主动开启 AI 时才联网。

![悬浮窗](docs/overlay-preview.png)

---

## 它解决什么

DM 销售（Instagram / WhatsApp / 微信 / 企微）里最耗神的不是打字，而是**在对方那句话之后，立刻说对下一句**。
这个工具把「下一句该说什么」放到屏幕右上角：你看一眼、点复制、粘贴发送。

设计上刻意避开上一版容易失败的地方：

| 常见失败点 | 这一版的做法 |
| --- | --- |
| 依赖 OpenCV / PaddleOCR 等重型 CV 环境，装不上就跑不起来 | Windows 直接用系统自带 OCR（PowerShell 调用 WinRT），零安装；Linux/macOS 用 tesseract 兜底 |
| 大模型链路不稳定，一断就没有输出 | 规则引擎 + 本地话术库永远可用；AI 只是增强，失败自动回退 |
| 每次都要手动复制对话 | 框选区域后自动定时读屏，悬浮窗自动刷新 |
| 悬浮窗挡操作 | 一键鼠标穿透（`Ctrl+Alt+T`），点击直接落到下方窗口 |
| 话术是写死的，改不了 | 知识库是可编辑 JSON，支持导入自己的话术体系 |

---

## 快速开始

环境：Node.js 20+，Windows 10/11（推荐）或 macOS / Linux。

```bash
cd smma-cv-float
npm install
npm start
```

首次启动会打开**控制台**。悬浮窗默认隐藏，点「开始实时识别」或按 `Ctrl+Alt+S` 出现。

### 三步使用

1. 控制台点 **选择识别区域**，拖动框住聊天窗口的对话内容区（不要框到输入框）。
2. 点 **开始实时识别**（或 `Ctrl+Alt+S`）。默认每 1.5 秒读一次屏。
3. 悬浮窗出现 3 条话术 → 点 **复制** → 粘贴发送。识别到异议时会优先给拆招话术。

### 快捷键

| 快捷键 | 作用 |
| --- | --- |
| `Ctrl+Alt+S` | 开始 / 暂停实时识别 |
| `Ctrl+Alt+H` | 显示 / 隐藏悬浮窗 |
| `Ctrl+Alt+T` | 鼠标穿透开关 |

---

## 想先看界面？

不用装 Electron，直接起预览服务：

```bash
npm run preview
# 打开 http://localhost:4173/
```

预览页用模拟数据驱动**同一套 UI 代码**，悬浮窗会自动演示「回应 → 异议 → 推进」的完整流程；
也可以直接打开 `/src/renderer/control/index.html` 看控制台。

---

## 换成你自己的话术

控制台 → **话术知识库**，改两处：

1. **话术变量**：`行业 / 场景`、`对方称呼`，会替换话术里的 `{industry}`、`{name}`。
2. **知识库 JSON**：
   - `stages[]`：每个销售阶段的 `keywords`（用来识别阶段）和 `scripts[]`（话术）。
   - `objections[]`：异议的 `triggers`（触发词）和 `responses[]`（应对）。
   - `global.clarify / cta`：澄清提问与推动下一步的通用话术。

改完点 **保存知识库** 立即生效。也可以直接编辑应用数据目录下的 `kb.json`
（Windows：`%APPDATA%/SMMA 悬浮话术顾问/smma-cv-float/kb.json`，
macOS：`~/Library/Application Support/SMMA 悬浮话术顾问/smma-cv-float/kb.json`，控制台「关于」里可直接看到完整路径），
或把默认库 [`src/main/kb.default.json`](src/main/kb.default.json) 整个换成你的。

> 话术质量决定效果上限。建议每个阶段 3–5 条、异议按「价格 / 时间 / 已有供应商 / 不信任 / 考虑一下 / 没效果」分类。

---

## 可选：接入 AI 实时生成

控制台 → 设置 → **AI 实时生成**：

- Base URL：任意 OpenAI 兼容接口，如 `https://api.openai.com/v1`、DeepSeek、通义、本地 Ollama（`http://127.0.0.1:11434/v1`）。
- 模型、API Key 填好并勾选启用。

开启后：AI 生成的话术排在前面（标签「AI 实时」），规则库结果作为兜底补齐到 3 条。
接口失败 / 超时 25 秒会自动回退，不会卡住悬浮窗。

Key 只保存在本机 `config.json`，不会上传。

---

## 识别引擎说明

| 平台 | 默认引擎 | 说明 |
| --- | --- | --- |
| Windows 10/11 | Windows 自带 OCR（WinRT） | 无需安装；需在「设置 → 时间和语言 → 语言」里装好中文 OCR 语言包（中文系统默认有） |
| Linux / macOS | Tesseract CLI | `brew install tesseract tesseract-lang` / `apt install tesseract-ocr tesseract-ocr-chi-sim` |

识别不准时：框选范围只包住**消息气泡区域**、避免输入框和侧边栏；提高截图区域的对比度通常最有效。

---

## 打包

```bash
npm run dist:win       # Windows 安装包 + 便携版，输出到 release/
npm run dist:portable  # 只出便携版 exe
```

macOS：`npx electron-builder --mac`；Linux：`npx electron-builder --linux`。
（在非 Windows 机器上交叉打 Windows 包需要 wine，建议在 Windows 上打包。）

---

## 架构

```
src/
  main/
    index.js          # 窗口、IPC、会话循环、全局快捷键
    capture.js        # 区域框选 + desktopCapturer 截图裁剪
    ocr.js            # 引擎选择：Windows WinRT / Tesseract
    windows-ocr.ps1   # Windows 自带 OCR 的 PowerShell 桥
    llm.js            # OpenAI 兼容调用（可选增强）
    store.js          # config.json / kb.json 持久化
    kb.default.json   # 默认话术知识库（8 阶段 / 6 类异议）
  shared/
    engine.js         # 纯函数推荐引擎：阶段识别、异议识别、话术匹配
  preload/
    index.js          # contextBridge 安全 API
    selector.js       # 选区窗口最小 API
  renderer/
    overlay/          # 悬浮窗 HUD
    control/          # 控制台（运行 / 知识库 / 设置 / 关于）
    selector/         # 全屏框选遮罩
    mock-host.js      # 浏览器演示用的假宿主（仅预览时生效）
preview/index.html    # 可部署的演示落地页
tests/engine.test.js  # 推荐引擎单测
```

数据流：

```
定时器 → 截图(区域) → OCR(行文本) → 清洗去重 → 推荐引擎
      → { 阶段 + 置信度, 异议, 3 条话术 } → 悬浮窗 / 控制台
```

---

## 已知限制 / 下一步

- OCR 是「画面级」识别，气泡归属（谁说的）依赖排版；框选窄一点效果更好。
- 目前按固定间隔截图，游戏/视频等高频变化场景会浪费 CPU，可在设置里调大间隔。
- 未内置语音转写（会议/电话场景）；可后续加本地 ASR。
- AI 直连不走系统代理；如需代理，可在 `llm.js` 里接入 `undici.ProxyAgent`。
