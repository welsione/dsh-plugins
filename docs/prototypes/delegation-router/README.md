# 委派路由插件原型

| 文件 | 说明 |
|---|---|
| [`page.html`](./page.html) + [`page.bundle.js`](./page.bundle.js) | **实现版页面**：React 18 + Ant Design 5.29.3 + @ant-design/icons，经 esbuild 打包；按 UIUX 通用规范 v2.6 与 Ant Design 实现附录 v1.2 制作 |
| [`antd-src/`](./antd-src/) | 实现版页面源码（`src/main.jsx`、`assets/*.svg`、`package.json`） |
| [`PAGE-SPEC.md`](./PAGE-SPEC.md) | 实现版页面规范、组件映射、状态与验收清单 |
| [`index.html`](./index.html) | 概念原型（用于对照信息与交互方向，不是最终页面规范） |

## 实现版页面（Ant Design）

- 打开 `page.html`（保持 `page.bundle.js` 同目录）。预览参数：`?theme=dark`、`#routing/#models/#tasks/#usage`，`?drawer=provider:antigravity|task:T-009|record:rec-04|onboard` 打开对应 Drawer。
- 使用组件：`ConfigProvider` / `App`（`App.useApp().message`）/ `Tabs` / `Table` / `Select` / `Switch` / `Button` / `Input` / `Typography` / `Tag` / `Badge` / `Drawer` / `Descriptions` / `Timeline` / `Progress` / `Collapse` / `Steps` / `Empty` / `Tooltip`。
- 主题：唯一入口 `ConfigProvider`，seed token（`colorPrimary`/`colorLink`/`colorSuccess`/`colorWarning`/`colorError`/`fontSize:14`/`borderRadius:6`/`controlHeight:32`/`fontFamily`）+ `defaultAlgorithm`/`darkAlgorithm`；页面内颜色取自 `theme.useToken()`；不覆盖 `.ant-*`、不用 `!important`。
- 页面结构：路由（规则表 + 会话触发）/ 模型与额度（对比表 + 额度 Drawer）/ 任务（只读任务表 + 尝试记录 Drawer）/ 用量记录（筛选/搜索/导出 + 记录 Drawer）。规范要求删除的假入口、教程文案、统计卡与主视图机器值均已去掉。设置页不承担「待你决定」或「追问 worker」——问题/诊断直接随完成通知回到主 Agent，由它在会话中处理。
- 状态徽标：统一使用 antd `Badge` 状态点 + 文字（绿/橙/红/蓝/灰），不再使用带底色的方框 `Tag`。
- 交互验证：切换/保存脏状态、模型选择、筛选与清除、Drawer 打开、深色主题已走查（见 `PAGE-SPEC.md`）；真实接口与完整可访问性验收仍需实现阶段补做。
- 构建：在 `antd-src/` 安装依赖后用 esbuild 打包（`--bundle --minify --format=iife --loader:.svg=dataurl`）生成 `page.bundle.js`；当前未做 tree-shaking 优化（约 1.1MB minified）。

### 实现版截图

- [`page-routing-light.png`](./page-routing-light.png) — 路由规则与会话触发
- [`page-models-light.png`](./page-models-light.png) — 模型与额度（Ant Design Table / Select）
- [`page-provider-drawer-light.png`](./page-provider-drawer-light.png) — 提供方额度详情（Drawer / Descriptions / Progress）
- [`page-tasks-light.png`](./page-tasks-light.png) — 委派任务（只读）
- [`page-task-drawer-light.png`](./page-task-drawer-light.png) — 任务详情 Drawer
- [`page-usage-light.png`](./page-usage-light.png) — 用量记录（Input / Select / Table）
- [`page-record-drawer-light.png`](./page-record-drawer-light.png) — 记录详情 Drawer
- [`page-models-dark.png`](./page-models-dark.png) — 深色主题（darkAlgorithm）

## 概念原型（保留作对照）

`index.html` 及以下图片是概念原型，用于记录信息方向与交互想法（含 Orca 吸纳：模型/额度、提供商目录、任务流与决策门等），不按实际页面规范约束；其中设置页的「待你决定」决策门/追问 worker 在实现版中已移除，由主 Agent 在会话中处理。

可交互项：页签切换（`#models`、`#tasks`、`#records`、`#chat`）、首选/备选编辑下拉、提供商目录（Codex / Antigravity / Pi / ZCode / Claude / Grok）、决策门联动、任务/记录详情抽屉、`?theme=dark`、`?open=rec-04#records`、`?task=T-009#tasks`。

- 概念截图：[`overview-light.png`](./overview-light.png)、[`models-light.png`](./models-light.png)、[`tasks-light.png`](./tasks-light.png)、[`task-detail-light.png`](./task-detail-light.png)、[`records-light.png`](./records-light.png)、[`record-detail-light.png`](./record-detail-light.png)、[`chat-light.png`](./chat-light.png)、[`chat-dark.png`](./chat-dark.png)
- 概念原型数据对应：Codex/Antigravity 额度取自本机 Orca `account list --json` 只读快照（13:18）；Claude 未登录（API key 计费）、Grok 未登录；Pi 当前默认仍是云端模型，落地时需在 profile 固定为 `studio/splash/local`；用量记录由完成通知的 Usage 行解析，`task_type`、任务标题、首选/备选与尝试状态需由新插件补充落盘。
