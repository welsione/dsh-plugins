# dsh-subagent-router（子智能体委派）

> **0.4.0 — V1.0 通用子智能体接入**：支持手动绑定任意已注册的 DSH Provider、动态路由、真实的注册/兼容/观测状态、Profile 隔离的 State v3，以及 Owner 专属的「接入 Agent」设置页。

[English](README.md) | 中文

## 本版能力

- **接入 Agent**：第一个设置页签（`#agents`）。输入精确的 `providerName`，通过 DSH `getProvider()` 检查注册与兼容性后绑定；也可重命名、启停、重新检查、移除未被路由引用的实例。
- **动态路由**：路由目标是 Router 的稳定 `agentId`，下拉选项来自当前接入实例；支持 `primary: null` 的未配置路由。新增子智能体 Provider 插件并注册后，绑定即可参与路由，不需要修改本插件源码。
- **状态真实展示**：已停用 / 未注册 / 状态未知 / 不兼容 / 未就绪 / 可用 / 已注册·待验证分别展示；模型、认证、用量、额度独立显示「未上报 / 不支持 / 不可用 / 过期」。没有用量或额度数据不代表实例不可用。
- **启动边界**：只有 Router 在调用 `startActivation()` 之前的确定性预检失败（实例不存在、停用、未注册、不兼容）才允许按路由切备选。已开始启动后的失败**绝不自动回退或重试**，上层提示词也不再鼓励同一轮自动补试。
- **稳定任务/用量归因**：调用前持久化 task 与 attempt；按 `childId`/`runId`/`senderSessionId` 关联乱序事件。`subagent/start/end` 只提供生命周期身份，token 用量只采用 Provider 上报值；缺失显示未上报，不按子任务名称推断 Provider。
- **Profile 隔离**：State、用量账本、未来的 onboarding 数据以 profile 为单位；同 profile 写入使用跨进程锁和锁内重读合并。legacy 共享状态不再自动充当权威来源，需在 Owner 确认后显式导入。
- **权限**：设置 API 要求 Owner、同源与 CSRF。`allowMainAgentRouting` 默认关闭；普通主 Agent 只能通过 `delegation_router_update` 在已授权实例内选择路由目标，且不能管理实例/CLI/环境/Provider 配置。
- **迁移**：v1/v2 按旧语义迁移到 State v3，保留显式未知路由引用；备份为 `.v1.bak`/`.v2.bak`，不覆盖内容不同的旧备份；旧 Provider 配置字段只作一次性迁移输入。
- **旧快捷命令**：`/codex`、`/antigravity`、`/zcode`、`/pi` 仍保留，但只对已存在、启用且兼容的 legacy 实例生效；新手动绑定不会自动恢复旧别名。
- **设置页**：四页签固定为 **接入 Agent / 路由 / 任务 / 用量记录**（`#agents` / `#routing` / `#tasks` / `#usage`，旧 `#models` 映射到 `#agents`）。无可用实例默认进入接入页，否则默认路由页；刷新/启停不强制跳页签。
- **会话页进度**：运行中的外部子智能体会显示在输入框上方的紧凑状态条和 Session 面板的「子智能体委派」活动区（并计入顶栏 Island 运行数），展示提供方、任务标题、状态与真实耗时；不伪造百分比进度。客户端为每个观察中的会话共享一个 owner-only `GET /api/delegation-router/runs?sessionId=` 轮询快照，按需启动、页面隐藏暂停、失败退避、退订即清理。

### V1.0 不包含

- 自动发现已注册 Provider（DSH 没有公开 `listProviders()`）、自动探测或执行未知 CLI。
- 自动安装/启用插件、受控安装、自动登录或配置编辑。
- AI 协助接入 / onboarding Job（属于后续 V2.0，必须先通过独立安全 PoC；本版 `capabilities.aiOnboarding=false`）。
- 删除被引用实例时的联动路由清理和首次接入快捷默认引导（属于 V1.1）。
- 通用 CLI Adapter、共享 Agent SDK、动态斜杠命令。

## 接入流程

1. 在 DSH 插件管理中人工安装并启用一个提供 DSH Provider 的子智能体插件（Codex、Antigravity、pi、ZCode 或第三方）。
2. 打开 **插件详情 → 子智能体委派 → 接入 Agent**，点击「接入子智能体」。
3. 填写显示名称与精确的 `Provider 标识`（区分大小写）；保存时 Router 调用 `getProvider()` 检查是否已注册且为一次性 Provider（`continuable !== true` 且有 `start`）。
4. 在 **路由** 页为该实例配置首选/备选并启用路由。
5. 之后通过 `delegate(task_type, task)` 或旧快捷命令使用；Router 仍然只调用 DSH `startActivation()`。

只在本机存在 CLI、没有对应 DSH Provider 插件的工具，不能通过 Router 接入；需要先安装或开发 Provider 适配插件。Router 不拼接 shell 命令、不扫描未知二进制。

## 设置页与状态

| 页签 | 内容 |
|---|---|
| 接入 Agent | 实例卡片、汇总、手动绑定、详情、重命名、启用/停用、重新检查、移除；状态与模型/额度/用量摘要 |
| 路由 | 动态首选/备选、任务类型与触发词、系统提示/提醒开关、草稿保存与预览 |
| 任务 | 任务、执行子智能体、尝试、用量、状态；详情含安全失败诊断 |
| 用量记录 | 按当前实例、历史已删除实例、来源（路由/原生/未归属）筛选；CSV 导出；详情区分历史快照 |

- 状态值：`已停用`、`未注册`、`状态未知`、`不兼容`、`需用户操作`、`未就绪`、`可用`、`已注册·待验证`。`routable = 已启用 && 已注册 && 兼容`；默认页签和路由资格以此为准，不要求有历史成功。
- 观测数据：模型/认证/用量/额度的 `reported` / `unreported` / `unsupported` / `unavailable` / `stale` 独立呈现。额度超窗口周期或快照超过 24 小时会标记「旧值可能已过期」；旧四个 Provider 的本地只读提示仅作 `builtin_hint`，不扩展到第三方文件扫描。
- 「重新检查」只查询 Provider 注册/兼容性与已有记录；不执行 CLI、不发真实任务、不探测登录态或额度。缺失用量/模型不阻止路由，也不伪造 0。
- 停用与移除只影响 Router 路由与快捷命令；**不中止进行中任务，不卸载 Provider 插件，不停用独立原生 `subagent_*` 工具**。停用/移除确认会显示该边界。
- 有未保存路由草稿时，接入页的绑定/启停/删除等操作会先要求「保存草稿 / 放弃草稿 / 取消」，避免 revision 冲突或覆盖草稿。
- 状态文件只读时显示全局横幅并禁用所有持久化修改；仍可查看历史与只读重新检查。

## 数据与迁移

Router 以当前 DSH profile 为数据隔离单元，优先从宿主 `profileContext.dir` 解析数据目录：

- 状态：`<profileDir>/delegation-router-state.json`（State v3；`stateFile` 可显式覆盖）。
- 用量账本：`<profileDir>/subagent-usage.json`（`usageLedgerFile` 可显式覆盖）。
- 同一 profile 的状态与账本写入使用跨进程锁：锁内重读 → 校验 revision → 合并 → 原子写 → 校验权限 → 释放；文件权限 `0600`。
- 旧共享 `$DSH_HOME/delegation-router-state.json` 只在当前 profile 没有新状态文件时作为**未归属迁移来源**提示；Owner 点击「导入旧状态」后才迁移并导入旧共享 usage；源文件保留。
- v1/v2 自动迁移到 v3；首次写入前生成对应版本备份（`.v1.bak`/`.v2.bak`）。已有同名备份内容不同则使用唯一后缀；备份/权限失败阻断首次写入。
- 两个旧 Provider 字段解析到同一真实 Provider 时会进入迁移冲突状态，Owner 须选择规范实例后才能写入；不静默合并。
- 保留显式未知路由引用；`primary: null, enabled: false` 合法，`primary: null, enabled: true` 非法。只在修改路由目标时校验目标存在，存量悬空引用不阻断其他设置保存。
- 删除的实例 ID 进入退役列表永不复用；重新绑定同一 Provider 生成新 ID；历史任务/用量保留旧 ID 与显示名称快照。

`revision` 是 `settingsRevision`：只有实例、路由、任务类型、触发词等设置更改递增；任务创建/结算/用量写回不递增。所有配置写入必须携带 `expectedRevision`；过期返回 409。

## 配置

| 字段 | 默认值 | 含义 |
|---|---|---|
| `codexProvider` / `antigravityProvider` / `zcodeProvider` / `piProvider` | 对应同名值 | **只作 v1/v2 迁移输入**；迁移后以 State v3 中的 `providerName` 为准，不再覆盖运行时绑定 |
| `stateFile` | 空 | 空时使用 `<profileDir>/delegation-router-state.json`；显式路径由部署者保证归属 |
| `usageLedgerFile` | 空 | 空时使用 `<profileDir>/subagent-usage.json` |
| `agentRouterManagement` | `manage` | 普通主 Agent 路由管理权限：`off` / `read` / `routes` / `manage` |
| `agentRouterAllowDelete` | `false` | `manage` 模式下是否允许主 Agent 删除自定义任务类型 |

安装（仓库根）：

```bash
npm pack --workspace dsh-subagent-router   # 自动重建 lib/client.js，产出 dsh-subagent-router-0.4.0.tgz
dsh plugin --profile desktop add ./dsh-subagent-router-0.4.0.tgz
```

## 权限与接口

设置 HTTP API（仅 Owner，`auth: required`）：

- `GET /api/delegation-router/state` — 状态、实例、路由、任务、记录、能力与 `csrfToken`。
- `POST /api/delegation-router/settings` — 路由/任务类型/触发开关；必须带 `expectedRevision` 与 `x-dsh-router-csrf`。
- `POST /api/delegation-router/agents/check` — Provider 注册/兼容性检查，不写配置、不执行 CLI。
- `POST /api/delegation-router/agents/update` — `bind` / `rename` / `enable` / `disable` / `setMainAgentRouting` / `remove`，Owner + CSRF + revision。
- `POST /api/delegation-router/migrate` — 显式 legacy 导入与冲突解决。
- `POST /api/delegation-router/preview` — 无写入草稿预览。
- `GET /api/subagent-usage` — 用量快照（Owner）。

所有写请求要求严格同源和随机 CSRF 令牌；令牌只从 Owner-only state 响应获取，不进入日志或错误文本。无 `webServer` 的 headless profile 不注册管理 API；仍支持数据归属明确的迁移、已有绑定执行、任务/用量/提示词。

主 Agent 工具：`delegation_router_get` 只读；`delegation_router_update` 只改路由/任务类型，不支持实例管理，且目标必须 `allowMainAgentRouting=true`；接入协助会话（未来 V2）无任何执行权限。`delegate(provider)` 接受 Agent ID/旧别名，要求目标在当前路由主/备中且已授权。

## 兼容性与验证

- 目标宿主：DSH `0.4.0-rc.2`。`engines.dsh` 收窄为 `>=0.4.0-rc.2 <0.5.0-0`。
- `node scripts/dsh-upgrade/validate.mjs --version 0.4.0-rc.2 --dsh <DSH CLI> --only dsh-subagent-router` 已通过 pack → 独立 profile 安装 → bundle 注册 → dump-config → web 启动冒烟。
- 仓库本地依赖仍解析到 DSH `0.4.0-rc.1` 的 `dsh-tools`/`dsh-llm`；真实 `rc.2` 宿主安装与启动验证通过。
- `npm test --workspace dsh-subagent-router` 覆盖 49 项测试：迁移/备份/State/并发锁/进程竞争/手工绑定/权限与 CSRF/路由回退/事件时序/原生用量/legacy 导入/headless/客户端 bundle。

### Headless 边界

| 能力 | 支持 |
|---|---|
| 归属明确的迁移、已有绑定执行、路由/任务/用量/提示词 | 支持 |
| 未归属共享数据自动导入、Owner 设置 API、绑定管理、AI 接入、安装 | 不支持 |

## 开发

```bash
npm test --workspace dsh-subagent-router
npm run build:client --workspace dsh-subagent-router
```

`lib/index.js` 是服务端入口；`lib/router-store.js` 管理 State v3、Profile 数据集与跨进程锁；`lib/agent-registry` 逻辑内联在服务端；`lib/run-tracker.js` 关联生命周期与用量；`lib/usage-ledger.js` 是账本；`src/ui.jsx` 是设置页源码，`lib/client.js` 为构建产物（`prepack` 会强制重建）。测试使用隔离临时状态/账本和假 Provider，不启动真实模型。

## 安全

本插件不启动外部进程、不扫描 CLI、不管理外部 Provider 的认证/环境/密钥、不修改 `cordis.patch.yml` 或全局 CLI 配置。Provider 自身权限与模型策略由对应插件管理；Router 只使用 DSH 公开的子智能体服务。

MIT，见 [LICENSE](LICENSE)。
