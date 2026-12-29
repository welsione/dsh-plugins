# 委派路由 · 实现版页面规范（v2 · Ant Design）

依据：[`UIUX-design-universal.md`](../../design/UIUX-design-universal.md) v2.6 与 [`antd-implementation.md`](../../design/antd-implementation.md) v1.2。实现版页面原型见 [`page.html`](./page.html)（构建产物 [`page.bundle.js`](./page.bundle.js)），源码在 [`antd-src/`](./antd-src/)；概念稿保留在 [`index.html`](./index.html)。

## 0. 技术形态（Ant Design 实现）

- **技术栈**：React 18.3.1 + antd 5.29.3 + @ant-design/icons 5.6.1，经 esbuild 打包为单文件 `page.bundle.js`（约 1.1 MB minified）。`page.html` 只加载该 bundle。
- **组件**：全部使用 Ant Design 组件，不再使用原生 `<select>` / `<table>` / `<details>` 等控件外观：`ConfigProvider`、`App`（`App.useApp()` 的 `message`）、`Tabs`、`Table`、`Select`、`Switch`、`Button`、`Input`、`Typography`、`Tag`、`Badge`、`Drawer`、`Descriptions`、`Timeline`、`Progress`、`Collapse`、`Steps`、`Empty`、`Tooltip`。
- **主题**：唯一的主题入口是 `ConfigProvider`：seed token（`colorPrimary`、`colorLink`、`colorSuccess`、`colorWarning`、`colorError`、`fontSize: 14`、`borderRadius: 6`、`controlHeight: 32`、`fontFamily`）+ `theme.defaultAlgorithm / darkAlgorithm`；组件级只配置 `Table.cellPaddingBlock/Inline`。页面和业务组件不写裸色值，颜色取自 `theme.useToken()`；不使用 `!important`、不覆盖 `.ant-*` 内部结构。
- **页内不伪造外壳**：无侧边栏、无主题切换；实际页面是 DSH 插件的 Client 页面，宿主负责应用外壳。若最终部署在宿主 Web 控制台（AINS 等已使用 antd 的壳）直接沿用其 `ConfigProvider`；若进入 DSH 插件，需要把 antd 以依赖打包进插件 bundle（当前 1.1MB 产物）或与宿主约定统一的 antd/主题桥接，这是实现阶段的待定项。
- **独立预览**：`?theme=dark` 切换 `darkAlgorithm`；`#routing|#models|#tasks|#usage` 切换页签；`?drawer=provider:codex|task:T-009|record:rec-04|onboard` 打开对应 Drawer。

## 0.1 职责边界：插件不做「待你处理」

- **插件设置页只做配置与可观测**：路由规则、会话触发、模型额度、只读任务/用量记录。页面**不提供**「待你决定」阻塞项，也不提供「追问 worker」按钮。
- **问题与诊断直接返回主 Agent**：DSH 子代理跑完通过完成通知把结果/诊断回到父会话，主 Agent 拥有完整对话上下文，负责向用户澄清、决定重试/换路由、并向用户解释；插件仅在启动失败时按规则启用备选。
- **原因**：若在设置页再做决策门，会分裂交互入口与状态，且插件无权代替主 Agent 理解任务与用户意图；Orca 的 decision gate 属于它自己的 coordinator 层，不应照搬到 DSH 插件设置页。

## 1. 页面范围与结构

- **页面**：设置 → 委派路由。页头：标题（`Typography.Title level={4}`）、一句短副标题、未保存状态文本与主按钮「保存更改」。页签（`Tabs`）：**路由 / 模型与额度 / 任务 / 用量记录**，与 URL hash 同步。
- **路由**：`Table` 呈现 5 条路由规则（任务类型 / 首选 / 备选 / 启用），两个 `Select` 选项带 provider 图标与中文名；`Switch` 启用/停用。下方「会话触发」用 `Switch` 列表 + `Collapse` 中的「查看系统提示预览」。
- **模型与额度**：`Table` 对比 4 个提供方（提供方 / 模型 `Select` / 剩余订阅额度 / 近 7 天 / 详情）。额度分组、来源时间与模型 ID 在 `Drawer`（`Descriptions` + `Progress` + 复制按钮）；未接入的 Claude / Grok 收在表尾的「查看接入方式」`Drawer`（`Steps`）。
- **任务**：只读 `Table` 呈现任务、状态、执行方、依赖、用量；行内任务名（`Typography.Link`）打开 `Drawer`，展示 `Descriptions`、尝试 `Timeline` 与「查看用量记录」跳转。没有待决定 Alert、没有追问按钮。
- **用量记录**：`Input`（搜索）+ 两个 `Select`（状态/提供方）+ `Button` 导出；`Table` 显示尝试级记录，空结果用 `Empty` +「清除筛选」；行内任务名打开 `Drawer`。
- **会话内卡片**属于会话 surface，不是设置页页签；待确认 DSH 提供的会话 slot 后另行设计/实现，不在设置页里做假预览。

## 2. 对照通用规范的取舍

| 规范 | 本页面的做法 |
|---|---|
| §1.2 低认知负担 / 渐进披露 | 首屏直接是路由规则表；比较用 `Table` 并排；详情/额度分组/尝试链/接入方式进 Drawer 或 `Collapse`；无统计卡、流程讲解、设计理由 |
| §1.3 清理固定文案 | 页头只留一句用途说明；区块下只保留决策必需的后果说明；设计说明留在 PAGE-SPEC |
| §1.5 机器值不上主视图 | 主表不显示 task_type 代码、任务/记录 ID、子代理名、会话 ID、原始模型 ID；用中文类型与友好模型名。ID 与原始模型 ID 在 Drawer 的 `Descriptions` 里，用 `Text code` + 带对象名称的复制按钮（`aria-label` 如「复制任务 ID」） |
| §1.4 / §2.1 视觉与克制 | 一个页面标题、一个主操作「保存更改」；操作绝大多数带文字（详情 / 查看接入方式 / 导出 / 查看用量记录）；状态统一用 antd `Badge` 状态点 + 文字（成功绿点、警告橙点、失败红点、运行中蓝色处理中、待开始灰点），不再使用方框 `Tag`；正常状态不堆彩色标签；数字右对齐 `tabular-nums` |
| §1.6 解释按需 | 默认无教程；接入方式为具名 `Button type="link"` 打开 `Drawer`；系统提示在 `Collapse` 中 |
| §2.2 字体与尺寸 | 全局 `fontSize: 14`、`controlHeight: 32`、`borderRadius: 6`；页标题用 `Title level={4}`（20px），区块标题 `Title level={5}`（16px），元信息 12px；间距用 Space/Flex + 4px 基线 |
| §2.3 组件 | 控件全部来自 antd；下拉、开关、标签页、抽屉、提示、描述、时间线、进度、折叠、步骤都用组件原生交互与 token，不手写浮层或全局覆盖 `.ant-*` |
| §3.1–3.4 导航/返回 | 页面级 `Tabs`；`Drawer` 由 antd 处理标题、遮罩、Esc、关闭按钮与焦点返回；关闭后列表筛选/搜索状态保留。真实实现需把筛选/分页同步到可分享 URL（原型只同步 tab hash 与初始 Drawer） |
| §4.3 表格 / 筛选 / 导出 | `Table` 使用稳定 `rowKey`、`scroll={{ x: 'max-content' }}`；列对齐；用量筛选由受控 `Input/Select` 驱动，并显示「筛选后 N 条」；空态给「清除筛选」；导出只导出当前筛选结果，带 BOM 与 CSV 公式注入防护 |
| §4.4–4.5 写操作 | 修改规则/开关/模型会标「有未保存更改」并启用「保存更改」；点击后 `loading` →「已保存」；每次操作使用当前状态计算并重置不合法组合（首选改变时若与备选相同则备选置为不设置）。真实接口需加幂等与失败重试（见 §4） |
| §4.6 反馈 | 保存状态在页头就地反馈；复制/导出用 `App.useApp()` 的 `message`；不叠加横幅/弹窗 |
| §5.1–5.3 状态与口径 | 未上报显示「未上报」/「—」；额度标明更新时间、来源与范围；任务/用量计数从同一份数据计算；筛选无匹配与无数据区分；列表加载/失败状态按 §4 实现要求补齐 |
| §5.4–5.5 保护与重试 | 不显示凭据；ID 仅在 Drawer 中以复制动作提供；备选只在首选启动失败时启用，运行中失败不静默重试；任务详情保留尝试链；问题/失败诊断通过完成通知回主 Agent 处理 |
| §6 响应式 | 页头 `Flex wrap`；`Table` 容器内横向滚动；`Drawer` 宽度 480 且 `min(480px, 100vw)`（antd Drawer 自带移动端适配）；触屏不依赖悬停（`Tooltip` 仅辅助复制按钮） |
| §7 可访问性 | `Tabs` 键盘方向键、`Switch` 的 `role=switch`、`Drawer` 的 dialog 语义与焦点管理由 antd 提供；`aria-label`/可见标签、`:focus-visible`（antd token）、状态不只靠颜色、`prefers-reduced-motion`（antd `motion` 默认可按需关闭）、`Tooltip` 有可访问名称；中文 locale（zhCN） |

## 3. 概念稿里已删除 / 推迟的内容

- 删除：伪造侧边栏/主题开关/原型说明；4 个统计卡；设计说明卡片；无真实后端的「新增规则」「新建任务」「自动启动高级模型」；主视图中的 `task_type` 代码、子代理名、任务/记录 ID、会话 ID、原始模型 ID。
- 删除（职责纠正）：设置页里的「待你决定」阻塞 Alert 与「追问 worker」按钮；这些交互属于主 Agent 会话，不属于插件设置页。
- 推迟：会话内卡片（依赖宿主 slot）、任务依赖关系图连线（当前用依赖名称 `Tag` 表达）、多选批量操作（当前无真实批量接口）。

## 4. 真实实现仍需补齐

- **组件来源**：当前为独立预览的 antd 打包版本；进入 DSH 插件或 AINS 时需要统一使用宿主的 antd `ConfigProvider`/主题入口，去掉重复的 theme seed token，并核对 antd 版本（附录按 5.x 公开 API 表述）。
- **接口**：读取配置、提供方与模型目录、额度快照、任务与用量记录；写操作仅 `保存路由配置`（带幂等键与版本校验）。子代理结果/诊断由完成通知进入主 Agent 会话；重试、换路由、向用户提问均由主 Agent 决定，插件不提供设置页内的决策或追问接口。
- **数据来源**：DSH `ctx.subagents` 注册表 + 插件 Config；`subagent-usage.json`（当前由 `dsh-subagent-commands` 维护，后续迁移为 router 的派生 ledger，会话日志仍是事实来源）；Orca 只读 CLI（`account list --json` / `agent models --json`）作为可选额度与模型目录快照，需缓存并标注更新时间，Orca 不可用时回退到提供方上报。
- **状态**：加载（`Table loading` 保留表头/列宽）、空、筛选无匹配、读取失败（错误提示 + 重试，保留上次内容）、无权限、部分失败；保存失败需提示并保留草稿；按 `AC-02/AC-04/AC-05` 验收。
- **安全**：导出仅当前筛选结果；CSV 公式注入防护；复制失败回退到手动选择文本；Orca 账号信息不落日志/URL，界面不显示凭据。
- **性能**：antd + icons 打包约 1.1MB minified；上线前按项目构建链做 tree-shaking / 分包 / gzip 评估；图表与大量记录时使用 `Table` 分页（服务端分页或受控分页）。

## 5. 验收（内部走查，未做真实用户测试）

- 对照 `AC-01/AC-20/AC-13/AC-15/AC-16/AC-17/AC-22/AC-23/AC-24/AC-25` 检查首屏任务、视觉主次、去色可读、无机器值主视图、按需展开与帮助入口；
- 已交互验证：Switch 修改 → 出现未保存状态并启用保存按钮；保存中/已保存；提供方/任务/记录 Drawer 打开与切换；用量筛选无匹配 → Empty + 清除筛选；复制/导出动作可触发；深浅色 token 可通过 `?theme=dark` 切换；任务页只读、无待决定项与追问入口；状态徽标改为 antd `Badge` 状态点 + 文字；
- 未验证：真实读屏器、200% 文字放大、320px 实机重排、宿主 antd 主题合并、真实接口状态与失败重试。
