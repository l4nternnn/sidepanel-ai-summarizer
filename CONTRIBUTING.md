# 贡献指南

欢迎提交可复现的问题、使用场景和改进。涉及密钥、隐私或权限的漏洞请走[私密报告渠道](SECURITY.md)，不要在公开 Issue 或 PR 中披露。

## 准备环境

使用 Node.js 24+、pnpm 11（`package.json` 指定 `11.21.0`）和支持侧边栏的 Microsoft Edge 或 Google Chrome。将仓库派生到自己的账号，克隆后进入项目目录。

```sh
pnpm install --frozen-lockfile
```

安装后会自动执行 `wxt prepare`，生成类型检查需要的 `.wxt/` 文件。按目标浏览器选择 `pnpm dev:edge` 或 `pnpm dev:chrome` 启动开发环境。Windows 上不要并行运行 pnpm 命令，先退出开发进程再执行其他检查，以免文件重命名冲突。

## 开发与测试

- `entrypoints/` 包含后台、正文提取入口、侧边栏和设置页。`src/lib/` 负责内容提取与模型调用，`src/shared/` 管理消息类型、设置、历史和备份。
- 在 `src/shared/i18n.ts` 同步维护简体中文和英语文案。扩展清单的文案在 `public/_locales/` 下维护。修改语言相关行为时，检查双向切换、输出语言独立性与自定义模板保留。
- 在 `tests/` 补充与行为对应的 Vitest 用例。界面交互优先通过 Testing Library 的角色和可访问名称验证，存储使用 fake-indexeddb，网络和浏览器接口使用模拟实现。
- **测试不要使用真实 API Key、Cookie、用户备份或私有网页。** 用虚构数据模拟流式响应、错误、中止与重试。修复缺陷时，先写能复现原问题的用例。
- 修改权限、数据格式或公开行为时，说明对现有用户的影响，同步更新双语说明和相关安全文档。保留旧历史及备份的读取能力。

可先运行单个相关文件，例如 `pnpm exec vitest run tests/history.test.ts`。`pnpm test` 不包含 `e2e/`。如未安装 Playwright Chromium，先运行一次 `pnpm exec playwright install chromium`。提交 PR 前依次执行：

```sh
pnpm typecheck
pnpm test
pnpm build:edge
pnpm build:chrome
pnpm test:e2e
```

独立的 `e2e` CI 任务与本地一样，在无头 Chromium 中加载刚构建的 Chrome MV3 扩展。冒烟测试使用临时浏览器配置和本机随机端口的 HTTP/SSE 服务，不依赖外部模型。修改相关功能时，补充以下回归检查：

- 核对七个预设：OpenAI、DeepSeek、OpenRouter、SiliconFlow、Anthropic、Gemini、Ollama（本地）。仅 `localhost`、`127.0.0.1`、`[::1]` 上的 OpenAI 兼容接口可免 API Key。远程服务必须提供密钥，已有密钥的配置更换 Base URL 后须重新输入。
- 「测试连接」使用草稿且不保存，成功时显示毫秒耗时。HTTP 与 SSE 错误仅按白名单错误码提供本地化提示，不回显原始错误响应。
- 检查摘要与回答的代码块复制、摘要或含追问全文的一键 `.md` 下载及文件名清理，以及历史来源筛选（全部、网页、视频、划词）与关键词搜索的组合。

按[安装说明](README.zh-CN.md#安装)加载 `.output/edge-mv3/` 或 `.output/chrome-mv3/` 检查受影响的操作。涉及打包时，再依次运行 `pnpm zip:edge` 和 `pnpm zip:chrome`，检查 `.output/` 下的两个 ZIP。

## 发起合并请求

1. 搜索已有 Issue 和 PR。较大的功能或新增权限请先讨论使用场景与取舍。
2. 从最新 `main` 创建主题分支，一次解决一个问题。不要混入无关的格式化、依赖升级或构建产物。
3. 向 `main` 提交 PR，关联问题并说明改动、兼容性、测试结果和未验证项。界面变化请附脱敏截图和浏览器版本。
4. 查看 CI 结果，根据审阅意见更新同一分支。提交的贡献遵循本项目的 [MIT 许可证](LICENSE)。
