<p align="center">
  <img src="./icon.svg" width="56" height="56" alt="dsh-subagent-router icon">
</p>

<h1 align="center">dsh-subagent-router</h1>

<p align="center"><strong>把任意已注册 Provider 接入 DSH，按任务稳定委派。</strong></p>

<p align="center">
  <a href="package.json"><img src="https://img.shields.io/badge/version-0.6.2-4D6BFE?style=flat-square" alt="version 0.6.2"></a>
  <a href="#兼容性与验证"><img src="https://img.shields.io/badge/DSH-0.4-4D6BFE?style=flat-square" alt="DSH 0.4"></a>
  <img src="https://img.shields.io/badge/Node-22.19%2B-2AB67B?style=flat-square" alt="Node 22.19+">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-6E7781?style=flat-square" alt="MIT License"></a>
</p>

<p align="center"><a href="README.md">English</a> · 简体中文</p>

> **0.6.2 — 动态子智能体接入**：支持手动绑定或由主 Agent 自动配置任意已注册的 DSH Provider、动态路由、真实的注册/兼容/观测状态、Profile 隔离的 State v3，以及 Owner 专属的四页签设置页。

## 重要变更：不再兼容旧版本

从 0.5.0 起，本插件只维护新的动态模型，**彻底移除旧版本兼容**：

- 不再识别或提示旧共享 `$DSH_HOME/delegation-router-state.json`，也不会自动/手动导入它。
- 不再支持 v1/v2 状态迁移、`.v1.bak`/`.v2.bak` 迁移备份、旧 Provider 配置字段（`codexProvider` 等）。
- 不再注册 `/codex`、`/antigravity`、`/zcode`、`/pi` 斜杠命令，也不再装饰这四个宿主命令的图标/名称；统一使用 `delegate` 和设置页。
- State 只接受 **v3**。如果当前 profile 状态目录存在旧 schema 文件，它会进入只读错误态；请自行备份并移走后重新配置。旧共享文件保持原样但不再被读取。

## 当前能力

- **接入 Agent**：第一个设置页签（`#agents`）。输入精确的 `providerName`，通过 DSH `getProvider()` 检查注册与兼容性后绑定；也可重命名、启停、查看详情、重新检查、移除未被路由引用的实例。在 `manage` 模式下，主 Agent 也可以通过 `delegation_agent_update` 自动完成这些配置。
- **动态路由**：路由目标是 Router 的稳定 `agentId`，下拉选项来自当前接入实例；支持 `primary: null` 的未配置路由。新增子智能体 Provider 插件并注册后，绑定即可参与路由，不需要修改本插件源码。
- **Provider 图标**：已接入的 Codex / Antigravity / ZCode / Pi 按 `providerName` 使用各自官方图标；未知 Provider 使用首字母头像兜底。
- **状态真实展示**：已停用 / 未注册 / 状态未知 / 不兼容 / 未就绪 / 可用 / 已注册·待验证分别展示；模型、认证、用量、额度独立显示「未上报 / 不支持 / 不可用 / 过期」。没有用量或额度数据不代表实例不可用。
- **模型仅来自真实上报**：模型显示取自该实例最近的 Provider 用量上报；未上报前显示「未上报」。不读取 Codex/AGY 的本地配置或日志，也不执行 CLI 探测。
- **启动边界**：只有 Router 在调用 `startActivation()` 之前完成的确定性预检失败（实例不存在、停用、未注册、不兼容）才自动按路由切备选。已开始启动后的失败绝不自动回退或重试，提示词与工具描述也不再鼓励同轮自动补试。
- **稳定任务/用量归因**：调用前持久化 task 与 attempt；按 `childId` / `runId` / `senderSessionId` 关联乱序事件。`subagent/start/end` 只提供生命周期身份，token 用量只采用 Provider 上报值；缺失显示未上报，不按子任务名称推断 Provider。
- **Profile 隔离**：状态与用量账本以当前 DSH profile 为单位；同一 profile 写入使用跨进程锁和锁内重读合并；文件权限 `0600`。
- **权限**：设置 API 要求 Owner、同源与 CSRF。`agentRouterManagement=manage`（默认）时，普通主 Agent 可通过 `delegation_agent_update` 绑定、重命名、启停和设置路由授权，并通过 `delegation_router_update` 配置路由与任务类型；路由目标仍须 `allowMainAgentRouting=true`。主 Agent 绑定时可显式将 `allow_main_agent_routing` 设为 `true`，新绑定的默认值仍为关闭。移除子智能体需要 `agentRouterAllowDelete=true`。Owner 始终可在设置页完成同样操作。
- **四页签设置页**：**接入 Agent / 路由 / 任务 / 用量记录**（`#agents` / `#routing` / `#tasks` / `#usage`，旧 `#models` 映射到 `#agents`）。无可用实例默认进入接入页，否则默认路由页。

### 明确不做

- 自动发现已注册 Provider（DSH 没有公开 `listProviders()`）、自动探测或执行未知 CLI。
- 自动安装/启用插件、受控安装、自动登录或配置编辑。
- 独立受限的 AI 协助接入会话 / onboarding Job（属于后续 V2.0；本版 `capabilities.aiOnboarding=false`；主 Agent 目前直接通过管理工具配置实例）。
- 删除被引用实例时的联动路由清理和首次接入快捷默认引导（属于 V1.1）。
- 通用 CLI Adapter、共享 Agent SDK、动态斜杠命令、旧版本兼容。

## 接入流程

1. 在 DSH 插件管理中人工安装并启用一个提供 DSH Provider 的子智能体插件（Codex、Antigravity、pi、ZCode 或第三方）。
2. 打开 **插件详情 → 子智能体委派 → 接入 Agent**，点击「接入子智能体」。
3. 填写显示名称与精确的 `Provider 标识`（区分大小写、区分首尾空白错误）；保存时 Router 调用 `getProvider()` 检查是否已注册且为一次性 Provider（`continuable !== true` 且有 `start`）。
4. 在 **路由** 页为该实例配置首选/备选并启用路由。
5. 之后通过 `delegate(task_type, task[, provider])` 使用；Router 仍然只调用 DSH `startActivation()`。

只在本机存在 CLI、没有对应 DSH Provider 插件的工具，不能通过 Router 接入；需要先安装或开发 Provider 适配插件。Router 不拼接 shell 命令、不扫描未知二进制。

也可以在 `agentRouterManagement=manage`（默认）时直接让主 Agent 根据已安装 Provider 插件的文档自动绑定与配置；主 Agent 会使用 `delegation_agent_update` 和 `delegation_router_update`。Router 仍不会枚举未注册 Provider，Provider 标识由用户提供或由主 Agent 从插件文档确认。

## 设置页

| 页签 | 内容 |
|---|---|
| 接入 Agent | 实例卡片、汇总、手动绑定、详情、重命名、启停、重新检查、移除；状态与模型/额度/用量摘要 |
| 路由 | 动态首选/备选、任务类型与触发词、系统提示/提醒开关、草稿保存与预览 |
| 任务 | 任务、执行子智能体、尝试、用量、状态；详情含安全失败诊断 |
| 用量记录 | 按当前实例、历史已删除实例、来源（路由/原生/未归属）筛选；CSV 导出；详情区分历史快照 |

- 状态值：`已停用`、`未注册`、`状态未知`、`不兼容`、`需用户操作`、`未就绪`、`可用`、`已注册·待验证`。`routable = 已启用 && 已注册 && 兼容`；默认页签和路由资格以此为准，不要求有历史成功。
- 观测数据：模型/认证/用量/额度的 `reported` / `unreported` / `unsupported` / `unavailable` / `stale` 独立呈现。额度超窗口周期或快照超过 24 小时会标记「旧值可能已过期」。
- 「重新检查」只查询 Provider 注册/兼容性与已有记录；不执行 CLI、不发真实任务、不探测登录态或额度。
- 停用与移除只影响 Router 的路由与绑定；**不中止进行中任务，不卸载 Provider 插件，不停用独立原生 `subagent_*` 工具**。停用/移除确认会显示该边界。
- 有未保存路由草稿时，接入页的绑定/启停/删除等操作会先要求「保存草稿 / 放弃草稿 / 取消」，避免 revision 冲突或覆盖草稿。
- 状态文件只读时显示全局横幅并禁用所有持久化修改；仍可查看历史与只读重新检查。

## 数据与状态

Router 以当前 DSH profile 为数据隔离单元，从宿主 `profileContext.dir` 解析数据目录：

- 状态：`<profileDir>/delegation-router-state.json`（State v3；`stateFile` 可显式覆盖）。
- 用量账本：`<profileDir>/subagent-usage.json`（`usageLedgerFile` 可显式覆盖）。
- 同一 profile 的状态与账本写入使用跨进程锁：锁内重读 → 校验 revision → 合并 → 原子写 → 校验权限 → 释放；文件权限 `0600`。
- 仅接受 State v3。v1/v2 文件进入只读错误态（`UNSUPPORTED_STATE_VERSION`），不会迁移或覆盖；不再生成迁移备份。
- 保留显式未知路由引用；`primary: null, enabled: false` 合法，`primary: null, enabled: true` 非法。只在修改路由目标时校验目标存在，存量悬空引用不阻断其他设置保存。
- 删除的实例 ID 进入退役列表永不复用；重新绑定同一 Provider 生成新 ID；历史任务/用量保留旧 ID 与显示名称快照。

`revision` 是 `settingsRevision`：只有实例、路由、任务类型、触发词等设置更改递增；任务创建/结算与用量写回不递增。所有配置写入必须携带 `expectedRevision`；过期返回 409。

## 配置

| 字段 | 默认值 | 含义 |
|---|---|---|
| `stateFile` | 空 | 空时使用 `<profileDir>/delegation-router-state.json`；显式路径由部署者保证归属 |
| `usageLedgerFile` | 空 | 空时使用 `<profileDir>/subagent-usage.json` |
| `agentRouterManagement` | `manage` | 普通主 Agent 管理权限：`off` / `read` / `routes` / `manage`；`manage` 同时允许管理路由、任务类型、触发器与子智能体实例 |
| `agentRouterAllowDelete` | `false` | `manage` 模式下是否允许主 Agent 删除自定义任务类型或移除未被路由引用的子智能体 |

安装（仓库根）：

```bash
npm run pack:subagent-router   # 自动重建 lib/client.js，产出 dsh-subagent-router-0.6.2.tgz
dsh plugin --profile desktop add ./dsh-subagent-router-0.6.2.tgz
```

## 权限与接口

设置 HTTP API（仅 Owner，`auth: required`）：

- `GET /api/delegation-router/state` — 状态、实例、路由、任务、记录、能力与 `csrfToken`。
- `POST /api/delegation-router/settings` — 路由/任务类型/触发开关；必须带 `expectedRevision` 与 `x-dsh-router-csrf`。
- `POST /api/delegation-router/agents/check` — Provider 注册/兼容性检查，不写配置、不执行 CLI。
- `POST /api/delegation-router/agents/update` — `bind` / `rename` / `enable` / `disable` / `setMainAgentRouting` / `remove`，Owner + CSRF + revision。
- `POST /api/delegation-router/preview` — 无写入草稿预览。
- `GET /api/subagent-usage` — 用量快照（Owner）。

所有写请求要求严格同源和随机 CSRF 令牌；令牌只从 Owner-only state 响应获取，不进入日志或错误文本。无 `webServer` 的 headless profile 不注册管理 API；仍支持数据归属明确的加载、已有绑定执行、任务/用量/提示词。

主 Agent 工具：`delegation_router_get` 只读（返回 current revision 与 `permissions.canManageAgents` / `canRemoveAgents`）；`delegation_agent_update` 在 `manage` 模式下执行 `bind` / `rename` / `enable` / `disable` / `set_routing_permission` / `remove`；`delegation_router_update` 修改路由/任务类型，目标必须 `allowMainAgentRouting=true`。主 Agent 可先绑定并设置 `allow_main_agent_routing=true`，再用新的 revision 配置路由。`delegate(provider)` 接受 Agent ID，要求目标在当前路由主/备中且已授权。

## 兼容性与验证

- 目标宿主：DSH `0.3.0-rc.5` / `0.4.0-alpha.1` / `0.4.0-rc.2` / `0.4.1-alpha.1` / `0.4.1-alpha.2`（矩阵全部通过 `validate.mjs`；`engines.dsh` 同时接受 0.3 与 0.4 版本线）。
- `node scripts/dsh-upgrade/validate.mjs --version <version> --dsh <DSH CLI> --only dsh-subagent-router` 在矩阵每个版本覆盖 pack → 独立 profile 安装 → bundle 注册 → dump-config → web 启动冒烟。
- 仓库测试继续使用本地解析的 DSH `0.4.0-rc.1` 工具包；真实矩阵宿主安装与启动验证通过。
- `npm test --workspace dsh-subagent-router` 覆盖 39 项测试：State v3、并发锁/进程竞争、手工绑定、主 Agent 自动配置与权限边界、权限/CSRF、路由回退、事件时序、原生用量、headless、客户端 bundle。

### Headless 边界

| 能力 | 支持 |
|---|---|
| 归属明确的加载、已有绑定执行、路由/任务/用量/提示词 | 支持 |
| 自动导入未归属数据、Owner 设置 API、设置页绑定管理、AI onboarding、安装 | 不支持 |
| 主 Agent 管理工具 | 有 `tools` 服务且状态可写时可用 |

## 开发

```bash
npm test --workspace dsh-subagent-router
npm run build:client --workspace dsh-subagent-router
```

`lib/index.js` 是服务端入口；`lib/router-store.js` 管理 State v3、Profile 数据集与跨进程锁；`lib/run-tracker.js` 关联生命周期与用量；`lib/usage-ledger.js` 是账本；`src/ui.jsx` 是设置页源码，`src/client.jsx` 只注册设置页，`lib/client.js` 为构建产物（`prepack` 强制重建）。测试使用隔离临时状态/账本和假 Provider，不启动真实模型。

## 安全

本插件不启动外部进程、不扫描 CLI、不管理外部 Provider 的认证/环境/密钥、不修改 `cordis.patch.yml` 或全局 CLI 配置。Provider 自身权限与模型策略由对应插件管理；Router 只使用 DSH 公开的子智能体服务。

MIT，见 [LICENSE](LICENSE)。
