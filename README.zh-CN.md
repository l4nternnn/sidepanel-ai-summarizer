[English](README.md) | [简体中文](README.zh-CN.md)

# SidePanel AI Summarizer / AI 网页总结

[![CI](https://github.com/l4nternnn/sidepanel-ai-summarizer/actions/workflows/ci.yml/badge.svg)](https://github.com/l4nternnn/sidepanel-ai-summarizer/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/l4nternnn/sidepanel-ai-summarizer)](https://github.com/l4nternnn/sidepanel-ai-summarizer/releases)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
![Edge & Chrome MV3](https://img.shields.io/badge/Edge_%26_Chrome-MV3-2563EB)

在浏览器侧边栏里总结网页正文、选中文字和视频字幕，读完摘要就能继续追问。使用你自己的 API Key（BYOK），设置和历史保存在本机，扩展直接请求你选择的模型服务。

> **界面语言：** 默认使用简体中文，不随浏览器语言改变。点击侧边栏顶部的 **EN** 切换到英语，点击 **ZH** 切回中文，也可在设置页的「界面语言」中选择。已打开的侧边栏、设置页和划词右键菜单即时同步，不改变摘要输出语言。
>
> **当前状态：** 扩展尚未上架 Microsoft Edge 加载项商店或 Chrome 网上应用店，请通过「开发人员模式 → 加载解压缩的扩展」安装。

## 安装

### 方式一：下载预构建 ZIP

1. 打开 [GitHub Releases](https://github.com/l4nternnn/sidepanel-ai-summarizer/releases)，在 **Assets** 中下载以 `-edge.zip` 或 `-chrome.zip` 结尾的文件，不要选源码压缩包。若尚无发行包，请使用方式二。
2. 解压到准备长期保留的位置，找到含有 `manifest.json` 的目录。
3. 按下表在对应浏览器中加载该目录。

### 方式二：从源码构建

准备 Node.js 24+ 和 pnpm 11（项目指定 `11.21.0`），依次执行：

```sh
git clone https://github.com/l4nternnn/sidepanel-ai-summarizer.git
cd sidepanel-ai-summarizer
pnpm install --frozen-lockfile
pnpm build:edge
pnpm build:chrome
```

只使用一种浏览器时，仅需执行对应的构建命令。

| 浏览器 | 加载步骤 | 从源码构建时选择的目录 |
| --- | --- | --- |
| Microsoft Edge | 打开 `edge://extensions`，开启「开发人员模式」，点击「加载解压缩的扩展」并选择目录。 | `.output/edge-mv3/` |
| Google Chrome | 打开 `chrome://extensions`，开启「开发者模式」，点击「加载已解压的扩展程序」并选择目录。 | `.output/chrome-mv3/` |

## 第一次总结

1. 点击工具栏图标或使用建议快捷键 `Alt+S` 打开侧边栏，再点击齿轮「打开设置」进入扩展选项页。
2. 从七个「服务商预设」中选择 OpenAI、DeepSeek、OpenRouter、SiliconFlow、Anthropic、Gemini 或 Ollama（本地）。核对 Base URL 和 Model ID，按需填写 API Key。点击「测试连接」会用当前草稿发送小请求，成功后显示耗时（ms），不会保存改动。
3. 点击「保存设置」。新增模型后，点击「设为默认」，或在侧边栏的「当前模型」中选用。
4. 打开普通 HTTP(S) 网页，选择提示词模板。可先展开「查看/编辑原文」检查和修改内容，再点击「开始总结」。浏览器内部页及其他受限页面无法提取正文。

| 流式协议 | 默认 Base URL | 预填 Model ID |
| --- | --- | --- |
| `openai-compatible`（Chat Completions） | `https://api.openai.com/v1` | `gpt-4o-mini` |
| `anthropic`（Messages） | `https://api.anthropic.com` | `claude-sonnet-4-6` |
| `gemini`（streamGenerateContent） | `https://generativelanguage.googleapis.com` | `gemini-3.8-flash` |

以上是三种协议的默认值，不代表服务商一定提供这些模型。新配置的上下文上限默认为 **64,000 个字符**，不是 Token 数。Base URL 应填服务基址，无需拼接完整请求路径。

只有 `localhost`、`127.0.0.1` 或 `[::1]` 上的 OpenAI 兼容接口允许不配置 API Key。例如，选择 Ollama，保留 `http://localhost:11434/v1`，填写本机已安装的模型名即可。远程接口及原生 Anthropic、Gemini 协议始终要求密钥。已有密钥时，留空仅在 Base URL 不变时复用；更换地址须重新输入密钥，要改用无密钥服务请新建配置。

测试连接、总结或追问失败时，扩展只根据白名单内的 HTTP 或 SSE 错误码显示本地化提示（如模型不存在、额度不足），不回显服务商的原始错误响应。

## 功能

- **浏览器显示语言。** 扩展名称、描述和工具栏提示由浏览器根据 MV3 语言包选择（`en` 或默认的 `zh_CN`），与扩展内的界面语言独立。
- **手动触发。** 工具栏图标和 `Alt+S` 只打开侧边栏。选中文字后右键点击「AI 总结选中内容」，会立即开始总结，并单独保存一条划词记录。
- **三种协议原生流式输出。** 可新建、复制、编辑、删除模型配置，在侧边栏快速切换。服务返回相应数据时，可展开思考过程、查看 Token 用量。支持停止生成和失败重试。
- **正文提取与长文分段。** 优先使用 `@mozilla/readability`，结果过短或为空时回退到可见文本。发送前可在折叠编辑区删改原文。超过输入预算时采用 Map-Reduce，先分段提炼，再合并摘要，可展开查看首轮分段要点。多次模型调用可能增加费用。
- **视频笔记。** 支持 YouTube 播放页的 `json3` 字幕和 B 站多分 P 视频的当前分 P 字幕（WBI 请求），可切换字幕轨道。对应视频处于活动标签页时，点击摘要或回答中的 `[MM:SS]`、`[HH:MM:SS]` 即可跳转。没有可用字幕时，可仅总结标题与可用简介，或手动粘贴字幕、文案；扩展不做音频转写。
- **自适应摘要。** 「简单」（默认）提炼核心信息，「深入」保留关键细节、限定条件和不同观点。两者都根据教程、讨论等内容的实际特点选择 Markdown 结构。划词时按片段长短提炼或解释要点。「视频分段时间戳」沿用原有格式。
- **提示词与语言。** 未编辑的预设名称和提示词随界面切换，已编辑的预设和自定义模板保持原样。「恢复内置默认」按当前界面语言重置三个预设，保留自定义模板。输出可选简体中文（默认）、跟随原文、英语、日语或繁体中文。
- **模板变量。** 支持 `{{title}}`、`{{url}}`、`{{sourceType}}`（随界面语言显示的来源类型）、`{{content}}` 和 `{{language}}`。「简单」和「深入」通过 `{{url}}` 发送 HTTP(S) 网址的协议、主机、端口和路径，去除凭据、查询参数和片段。两个提示词都省略 `{{content}}` 时会自动追加正文。
- **页面追问（Chat with Page）。** 围绕已保存的摘要和资料提问。`Enter` 发送，`Shift+Enter` 换行。可在两轮之间切换模型，或只清空对话、保留摘要。已有追问时，重新总结前会请求确认；成功覆盖后会清空该记录的追问。
- **本地历史。** 按标题、域名或摘要搜索，可叠加来源筛选（全部、网页、视频、划词），回看或删除记录。IndexedDB 按规范化 URL 缓存整页摘要，忽略常见追踪参数，区分 B 站不同分 P。再次打开命中缓存的页面不会调用模型。
- **Markdown 下载。** 一键下载摘要或含追问的全文，文件名为 `<清理后的标题>-YYYYMMDD.md`。鼠标悬停在摘要或回答中的代码块上，可单独复制代码。
- **导出与恢复。** 复制 Markdown 摘要或含追问的全文时，元信息标题使用当前界面语言。JSON 备份包含历史、消息、模板和偏好，导入缺少 `uiLanguage` 的旧备份时保留本机界面语言。默认不导出模型配置或 API Key。
- **首屏无闪烁主题。** 在 React 渲染前应用跟随系统（`system`，默认）、亮色（`light`）或暗色（`dark`）主题。跟随系统时会响应系统主题变化。

## 截图

> 完成 Edge 和 Chrome 真机浏览器测试后，将在这里补充截图。

## 权限与隐私

| 权限 | 用途 |
| --- | --- |
| `storage` | 本地保存模型配置、模板和偏好，通过会话存储临时传递划词任务。 |
| `unlimitedStorage` | 为原文、字幕和对话等本地历史提供更大的存储空间，仍受磁盘容量限制。 |
| `contextMenus` | 在右键菜单添加「AI 总结选中内容」。 |
| `tabs` | 识别活动标签页、读取标题和网址，跟踪页面切换并匹配本地摘要。 |
| `scripting` | 按需提取正文、读取 YouTube 播放器信息和执行时间戳跳转。 |
| `sidePanel` | 在当前标签页旁展示摘要和追问。 |
| `<all_urls>`（主机权限） | 访问不同站点的 HTTP(S) 正文、视频平台及字幕地址，并连接用户自定义的模型服务。 |

**本地存储不等于离线推理。** 项目没有自建后端，加载网页时不会自动把内容发送给模型。主动开始总结、右键总结选区或发送追问时，扩展才会把相关文本和提示词直接发给所选服务。追问可能包含原文或分段要点、摘要及最近几轮对话，换用其他服务商后也可能向其发送这些上下文。

侧边栏打开时，未命中缓存的视频可能在开始总结前向视频平台请求元数据和字幕。B 站接口请求可能携带已有的登录 Cookie，扩展不申请 `cookies` 权限。

API Key 仅以**未加密**形式持久保存在 `chrome.storage.local`，访问级别设为 `TRUSTED_CONTEXTS`。仅后台 Service Worker 从存储中读取密钥，常规设置响应只返回是否已配置。主动勾选导出模型配置时，设置页会收到明文密钥并写入 JSON。默认备份也含原文和网址，请妥善保管，并使用可信的 HTTPS 服务。

## 开发

技术栈：WXT（Manifest V3）、TypeScript、React 19、Tailwind CSS 4、Readability、`react-markdown` 与 GFM、Fetch/SSE 流和 IndexedDB。测试使用 Vitest、jsdom、Testing Library 和 fake-indexeddb。

| 命令 | 用途 |
| --- | --- |
| `pnpm install --frozen-lockfile` | 按锁文件安装依赖，`postinstall` 自动执行 `wxt prepare`。 |
| `pnpm dev:edge` / `pnpm dev:chrome` | 启动对应浏览器的 WXT 开发环境。 |
| `pnpm typecheck` | 运行 TypeScript 类型检查，不输出文件。 |
| `pnpm test` | 仅运行 Vitest 测试。 |
| `pnpm test:e2e` | 先执行 `pnpm build:chrome`，再用 Playwright Chromium 加载真实 MV3 扩展，对设置页和侧边栏做冒烟测试。仅使用本机 HTTP/SSE 模拟服务，无需密钥。 |
| `pnpm build:edge` / `pnpm build:chrome` | 构建可直接加载的 MV3 扩展目录。 |
| `pnpm zip:edge` / `pnpm zip:chrome` | 构建并在 `.output/` 下生成对应浏览器的压缩包。 |

若尚未安装 Playwright Chromium，先执行一次 `pnpm exec playwright install chromium`。Windows 上请逐条执行 pnpm 命令，避免并发重命名文件导致冲突。

[贡献指南](CONTRIBUTING.md) · [安全政策](SECURITY.md) · [更新日志](CHANGELOG.md) · [MIT 许可证](LICENSE) © 2026 L4NTERNNN
