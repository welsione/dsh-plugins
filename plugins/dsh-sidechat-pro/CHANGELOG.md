# Changelog

## [Unreleased]

- **DSH 0.4.1-alpha.2 审计（无需代码变更）**：核对 `0.4.0-rc.2` → `0.4.1-alpha.2` 升级指南与源码差异，确认 Host 使用的 `ctx.agents.create/get`、`ctx.sessions`、`ctx.sessionPersistence.stat/list`、`ctx.agentPresets.resolve/mount`、`ctx.subagents.startActivation`、`ctx.llm.prepareCall`/`llm/stream`、`agent/pre-step` 与 Client `sessions`/`sidebarRight`/`inputTriggers`/`uiWorkspace`/slots 接口均兼容；未使用被移除的 `agentPresets.recompose`、`fiber.inject` 写入、`ctx.reflect` 或旧 `SessionSnapshot.pendingSubmissions` 字段。`npm test` 通过，`validate.mjs` 在 `0.4.0-rc.2` 与 `0.4.1-alpha.2` PASS。

## [0.2.0] - 2027-01-01

### Added
- 统一会话窗口：只保留一个「旁侧对话」入口和一个侧栏 tab；单聊和群聊始终复用同一个原生 Chat 消息区和同一个侧聊专用 Composer，不再有群聊专用的 textarea/消息列表；添加成员后消息自动路由到并行子 Agent，移除全部成员回到旁侧助手。
- 群聊模式：为每个主会话维护一个持久群聊 Room（`sidegroup-*` 独立名称空间，不占用单聊 `sidechatpro-*` 前缀）。
- 群聊成员优先来自私有 ACP（`pi`、`codex`、`zcode`、`agy`），其它仍从 `ctx.subagents` 中已注册且兼容的一次性直连 Provider 发现；默认不添加、不自动启用。
- 并行提问：各参与者通过私有 ACP 执行器或 `ctx.subagents.startActivation({ delivery: 'caller', ... })` 并行运行；Host 在侧聊模型请求处拦截并汇总成员结果为一条带成员标签的助手消息，写回同一条 `sidechatpro-*` 旁侧会话，不唤醒主 Agent；Stop 取消整轮，超时 5 分钟。
- 私有 ACP（仅辅助会话，不注册到全局 `ctx.subagents`）：`@pi` 使用 `pi-acp@0.0.36`，`@codex` 使用 `@agentclientprotocol/codex-acp@2.18.0`（内置兼容 Codex），`@agy`/`@antigravity` 使用原生 `agy acp`，`@zcode` 使用插件内置 ACP bridge 调用 `zcode --prompt … --json`；另使用 `@agentclientprotocol/sdk@1.4.0`。同名直连 Provider 在辅助会话中被 ACP 版本遮蔽，旧 Room 中的 `antigravity` 成员加载时归一到 `agy`。ACP 参与者只在显式 @ 时运行，不参与无 @ 广播；权限回调为 `allow`；缺少 CLI 的参与者不会出现在 `@` 菜单。
- 群聊成员与运行记录保存到 profile 内的 `sidechat-pro-rooms.json`；重启恢复已完成内容，遗留运行状态标为 `unknown` 且不自动重跑。
- 群聊回答可通过原生助手操作栏「发送到主对话」；默认不附带主对话上下文，可在窗口顶部勾选，对该 Room 的后续群聊消息生效（只读快照）。
- 单聊与群聊共用唯一一个 `llm.prepareCall` 包装器：无成员时保持原旁侧快照逻辑，有成员时把请求路由到并行子 Agent 并返回合成助手流。
- 侧聊 Composer 的 `@` 菜单列出 Room 成员、未加入的 ACP 参与者和「主会话」候选：`@成员` 精确路由到被 @ 的成员；没有可识别的 @ 时只广播给 Room 内的直连成员（若只有 ACP 成员则回退旁侧助手）；`@主会话`/`@main` 会让主会话参与一次性本地子 Agent 回复（优先 `spawn` 并附带主会话快照与当前模型，缺少 `spawn` 时回退 `fork`），结果与成员回答汇总写回同一条侧聊会话；单聊模式也可 `@主会话`。
- `@` 菜单同时列出已安装且兼容但尚未加入 Room 的子 Agent Provider，选中即自动加入并 `@`；手动 `@provider` 发送时也会自动加入。移除顶部单独的「可用 Provider」按钮行；`@` 解析要求后接空白或标点，避免 `@pi/`、`@pi.svg` 等文件引用误触。
- 侧聊专用 Composer（MVP）：通过 `conversation.composer` 的 session chain 仅接管 `sidechatpro-*` 会话，主对话继续使用原生输入区；`@` 菜单只展示 Room 成员、未加入的 ACP/直连参与者和「主会话」，不再显示 DSH 自带的 `@文件`/`@会话`/`@插件` 候选。发送、Stop、草稿持久化和 Enter 提交复用原生 `inputActions`；Enter 对 IME 组合输入安全（同时检查 `isComposing` 与 `keyCode === 229`）。附件、`/` 命令菜单和模型选择等原生工具栏暂未重建。
- `$` 文件候选与 Host 路径解析（第一阶段）：在侧聊 Composer 输入 `$` 通过 `remote.fileReferences` 列出当前侧聊工作区的文件/目录，选择后插入 `$path` 或 `$"path with spaces"`；目录保留 `/` 以便继续下钻。Host 解析文件引用区间并将路径作为元数据附给显式 Agent/主会话；未闭合引号或空路径在发送时拒绝，Host 不读取文件内容。
- Host 路由收口：`$` 文件引用区间内的 `@` 不参与 Agent/ACP 路由，`@` 增加前置边界（`foo@pi`、`test@codex.com`、`src/@pi` 不误识别）；侧聊拒绝 canonical `@[...](dsh-session:…)` 会话引用并提示改用 `@main`/`@主会话`（通过 `agent/pre-step` 避免 DSH 提前展开），旧的 `group-send` RPC 要求 ACP 成员必须在正文中被显式 `@` 提及且整个请求先校验后执行；文件路径由侧聊 `$` 候选插入，Host 不自动读取文件内容。

### Fixed
- 客户端 bundle 的模块注册 ID 与包名/boot graph 行一致（`dsh-sidechat-pro`），修复浏览器端模块加载器拒绝注册导致「开始」页不显示入口的问题。

## [0.1.0] - 2026-12-30

### Added
- 右侧栏「开始」页「旁侧对话」入口卡片；点击创建/恢复当前主会话的旁侧对话 tab。
- 旁侧对话复用原生 Chat 界面（`conversation.content` embedded 固定 Chat 视图）。
- Host 侧请求期主对话快照注入（只读参考，不写入会话日志）。
- 旁侧已定稿助手回复的「发送到主对话」操作：作为用户消息直接发送到来源主会话并唤醒主 Agent。
- 每主会话一条持久侧聊（`origin: 'side'`、`parentSession`），隐藏于左侧会话列表。
