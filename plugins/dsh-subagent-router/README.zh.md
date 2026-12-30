# dsh-subagent-router（子智能体委派）

> **0.3.0 — 已合并为单个「子智能体委派」插件**：斜杠命令 + `delegate` 路由工具 + 统一的 Ant Design 设置页（**插件详情 → 设置**；含路由规则 / 模型与额度 / 任务 / 用量记录）。


给 DeepSeek Harness 加四个显式的子智能体斜杠命令：`/codex <任务>`、`/antigravity <任务>`、`/zcode <任务>` 与 `/pi <任务>`。
它们不经过父模型去决定是否调用工具，而是把任务直接交给已注册的对应子智能体提供方。

[English](README.md) | 中文

## 概述 Overview

- 默认系统提示会优先建议主智能体在已启用的任务类型（内置：规划与架构、代码评审、疑难排查、第二意见、摘要、提取、样板代码）上调用 `delegate`；这些任务类型及提示/触发词支持在设置页**自定义新增、编辑、停用与删除**。**插件详情 → 设置** 中可开关「规划与评审提醒（实验）」，命中内置规则或自定义触发词时在会话里注入一条轻量提醒（不会自动启动子代理）。
- 主智能体可以通过 `delegation_router_get` / `delegation_router_update` 工具读取并修改委派路由与任务类型（受 `agentRouterManagement` 配置控制，默认 `manage`，删除任务类型默认关闭）。修改使用 `revision` 乐观锁与批量原子校验，支持 `dry_run`。
- `/codex <任务>` 通过 `ctx.subagents.startActivation` 启动提供方 `codex`（由本仓库维护的 `@deepseek-ai/dsh-subagent-codex` fork 注册）。
- `/antigravity <任务>` 启动提供方 `antigravity`（由 `dsh-subagent-antigravity` 注册）。
- `/zcode <任务>` 启动提供方 `zcode`（由 `dsh-subagent-zcode` 注册）。
- `/pi <任务>` 启动提供方 `pi`（由 `dsh-subagent-pi` 注册）。
- 一条命令启动一个一次性子代理运行：任务原文作为纯文本 prompt，子代理在父会话工作目录中执行。
- 命令本身立即返回「已启动 …子代理」；子代理完成后，DSH 照常把完成通知送回当前会话。
- 如果命令是在**空白新会话**（「探索未至之境」的输入框）里第一次发出的，子代理成功启动后插件会向该会话追加一条说明消息并开启第 1 轮：会话会立刻离开 hero、出现在侧边栏并获得标题，子代理完成后的回复始终可见。已经开始的会话不会追加额外轮次。
- 不修改任何子代理插件，只使用公开的 `commands` 与 `subagents` 服务。
- 启动成功的确认和空白会话 kickoff 都会带模型提示：Codex 从 provider 的 `config.model` 或 `~/.codex/config.toml` 读取 `model` / `model_reasoning_effort`；Antigravity 从 provider 的 `config.model` 或 `agy` 的本地日志读取当前选择的显示标签（读不到就标成「跟随 CLI 默认设置」）。提示只用于展示，不改变提供方真正使用的模型。
- 子代理完成时，提供方上报的 `Usage:` 诊断会进入完成通知（收在折叠的上下文里）；插件从会话事件抽取这些记录，在「子智能体委派」设置页的 **用量记录** 页签（**插件详情 → 设置**）展示当前模型与最近运行，不再让主代理把原始 `Usage:` 行贴进回复。
- 客户端展示面支持 HMR 热更新；插件重载后仍保持一个共享 wrapper，新的菜单 face 会覆盖旧样式。
- 斜杠菜单中的 `/codex`、`/antigravity`、`/zcode`、`/pi` 行带本地化标题和**官方品牌图标**（Codex 是 `>_` 云朵渐变标记，Antigravity 是官方彩色符号，ZCode 是应用图标里的白色 Z，pi 是 pi.dev 的三色 logo），例如中文「Codex 子代理」「Antigravity 子代理」「ZCode 子代理」「Pi 子代理」。图标来源见 `assets/README.md`：Antigravity 来自 [antigravity.google/press](https://antigravity.google/press) 官方 press kit；Codex 来自官方 Codex 桌面应用图标；ZCode 来自 `/Applications/ZCode.app` 应用图标；pi 来自 [pi.dev/logo-auto.svg](https://pi.dev/logo-auto.svg)。DSH 0.3/0.4 只给内置命令硬编码了图标和本地化标题，本插件的客户端半边 `lib/client.js` 通过 `ctx.commandUi.candidates` 的候选装饰为这些宿主命令补上展示面，不改变命令注册、参数认领与生命周期。

## 兼容性 Compatibility

| 组件 | 说明 |
|---|---|
| DeepSeek Harness | `0.3.0-rc.5`、`0.4.0-alpha.1`、`0.4.0-alpha.2`、`0.4.0-alpha.3`、`0.4.0-rc.1`、`0.4.0-rc.2`、`0.4.1-alpha.1` 均通过验证（打包/安装/启动冒烟）；`engines.dsh` 覆盖 `0.3.0-rc.5` 起的 0.3 线与 `0.4.0-alpha.1`、`0.4.1-alpha.1` 起的 0.4 版本线 |
| Node.js | `^22.19.0` 或 `>=24.0.0` |
| Web GUI | `0.3.0-rc.5` 实测：在真实 Desktop 会话页面的新窗口中输入 `/code`、`/anti`、`/zco`、`/pi` 显示带图标的对应行 |
| 提供方 | `/codex`、`/antigravity`、`/zcode`、`/pi` 分别需安装并启用 Codex、Antigravity、ZCode、pi 子代理插件 |

## 安装与卸载 Installation & Uninstall

在 `dsh-plugins` 仓库根执行：

```bash
npm pack --workspace dsh-subagent-router
dsh plugin --profile desktop add ./dsh-subagent-router-0.3.0.tgz
```

也可以在 DSH Desktop 的 **插件** 页添加 `plugins/dsh-subagent-router` 目录。
安装器会把 `dsh-subagent-router` 加进 profile 的 `dsh.profile.bundles`；
启用后 `/codex`、`/antigravity`、`/zcode`、`/pi` 会出现在斜杠命令列表中。

卸载：

```bash
dsh plugin --profile desktop remove dsh-subagent-router
```

> 插件原名 `dsh-subagent-commands`（Unreleased 起更名为 `dsh-subagent-router`）。已有 profile 请先移除旧包再加入新包；路由状态文件 `$DSH_HOME/delegation-router-state.json` 保持不变，cordis 覆写行 id 从 `subagent-commands` 改为 `subagent-router`。

## 快速开始 Quick start

在聊天输入框直接输入：

```text
/codex 请为这个仓库规划一次安全的重构，并给出验证步骤。
```

```text
/antigravity 独立评审这段实现，重点看边界条件与回归风险。
```

- 命令后的文字会去掉首尾空白后作为任务；可以跨行。
- `/zcode 检查当前的未提交改动。`
- `/pi 修复测试失败并给出验证结果。`
- 参数为空时只显示用法，不会启动子代理。
- 命令返回后任务在后台继续；结果通过正常的子代理完成通知进入会话。
- 只支持纯文本任务，不支持给命令附加大头贴/文件附件。

## 用量记录 Usage records

打开「子智能体委派」设置页（**插件详情 → 设置**）的 **用量记录** 页签可以看到：

- 当前可用提供方的默认模型（Codex 读 `~/.codex/config.toml`；Antigravity 读 provider 配置或 `agy` 日志的当前选择）；
- 最近完成的通知记录：模型、总 tokens、输入 / 缓存读取 / 输出 / 推理 tokens、上下文窗口、账号额度与耗时。

数据来源是当前会话的 `subagent-settled` 通知：宿主监听 `session/event`，把带 `Usage:` 行的通知解析后写入本地 ledger（默认 `$DSH_HOME/subagent-usage.json`，最多保留最近 200 条）。页面通过 owner-only 的 `GET /api/subagent-usage` 读取，不把数据发到本机之外。当前能上报用量的是 Codex fork 与 Antigravity；ZCode / pi 在它们自己支持之前只会显示当前模型或「未提供模型信息」。

注意：ledger 从本插件启用后开始记录，启用前的历史通知不会自动回填。可在页签内点「刷新」获取最新记录。

## 自定义任务类型与路由管理 Custom task types & Agent management

- 设置页「路由」页签点击 **新增任务类型**，可定义名称、稳定 ID、适用场景、委派提示、触发词、分组与排序；新增后可在路由表中设置首选/备选与启用状态。内置任务类型保留原有 ID，可编辑名称/描述/提示/触发词，不能删除，可停用。
- 保存会以 `operations` 批量提交并携带 `revision`；若配置被其他页面或主 Agent 修改，保存返回 `REVISION_CONFLICT`，草稿保留，需刷新后重试。
- `delegation_router_get({ task_type?, include_disabled?, include_providers? })` 返回当前 `revision`、任务类型、路由、触发开关、权限和可选提供方注册状态。
- `delegation_router_update({ expected_revision, operations, dry_run?, reason? })` 仅主 Agent 可调用；支持 `set_route`、`set_enabled`、`set_triggers`、`create_task_type`、`update_task_type`、`delete_task_type`、`reset_task_type`。`agentRouterManagement` 可选 `off` / `read` / `routes` / `manage`（默认 `manage`）；`routes` 只允许修改路由与启停，`manage` 额外允许任务类型与提示开关。`agentRouterAllowDelete=false`（默认）时不能删除任务类型。
- `delegate({ task_type, task, provider? })` 按任务路由启动子代理：默认先试首选，启动失败时自动尝试备选；若首选运行中途失败，可在同一次委派重试中传 `provider` 指定该路由的备选提供方 key。失败完成通知会更新任务状态并记录安全诊断（例如 `Product subagent failure (product: Codex; stage: turn; category: product-error)`）。
- 路由状态保存在 `$DSH_HOME/delegation-router-state.json`（v2，可用 `stateFile` 覆盖）。v1 文件首次写入前会备份为 `.v1.bak`；损坏或未来版本文件会进入只读错误状态，不会被自动覆盖。

## 配置 Configuration

| 字段 | 默认值 | 含义 |
|---|---|---|
| `codexProvider` | `codex` | `/codex` 要调用的子代理提供方名称 |
| `antigravityProvider` | `antigravity` | `/antigravity` 要调用的子代理提供方名称 |
| `zcodeProvider` | `zcode` | `/zcode` 要调用的子代理提供方名称 |
| `piProvider` | `pi` | `/pi` 要调用的子代理提供方名称 |
| `usageLedgerFile` | `` | 用量记录 JSON 的可选路径；空字符串使用 `$DSH_HOME/subagent-usage.json` |
| `stateFile` | `` | 路由状态 JSON 的可选路径；空字符串使用 `$DSH_HOME/delegation-router-state.json` |
| `agentRouterManagement` | `manage` | 主 Agent 管理权限：`off` / `read` / `routes` / `manage` |
| `agentRouterAllowDelete` | `false` | `manage` 模式下是否允许主 Agent 删除自定义任务类型 |

在 profile 的 `cordis.patch.yml` 里按行 id 覆盖（整行替换，需要写全四个字段）：

```yaml
- id: subagent-router
  config:
    codexProvider: codex
    antigravityProvider: antigravity
    zcodeProvider: zcode
    piProvider: pi
    usageLedgerFile: ''
    stateFile: ''
    agentRouterManagement: manage
    agentRouterAllowDelete: false
```

## 权限与数据 Permissions & data

- 本插件自己不启动进程、不访问网络、不保存凭据；只在本地写入 `usageLedgerFile`（默认 `$DSH_HOME/subagent-usage.json`）保存子代理用量，以及 `stateFile`（默认 `$DSH_HOME/delegation-router-state.json`）保存路由配置与最近任务（包含任务标题与最多 2,000 字符的任务说明）。
- Pi 不再被假定为本地模型：`/pi` 及其路由是否使用本地推理取决于 Pi 自身配置，插件不会根据模型名猜测「本地」或强制禁用备选。
- 子代理的权限、模型与工作目录策略来自对应提供方插件；越快越的安全边界与它单独使用 `subagent_codex` / `subagent_antigravity` / `subagent_zcode` / `subagent_pi` 工具时相同。
- 命令参数按 DSH 命令注册表的默认行为记入当前会话日志（`command/run`）。
- 父模型不会「看到」这条命令的聊天输入；它只会在子代理结束时收到完成通知。
- 本插件不限制并发；子代理容量沿用 DSH 的 `maxActiveSubagents` 限制，各提供方自己的超时/权限仍由各自配置决定。

## 故障排查 Troubleshooting

- **命令列表里没有 `/codex`、`/antigravity`、`/zcode` 或 `/pi`**：确认 `dsh-subagent-router` 已在 profile 的 bundles 中启用，并重新加载／重启 DSH。
- **提示「没有注册名为 … 的子代理提供方」**：确认对应的 Codex / Antigravity / ZCode / pi 子代理插件已启用，且提供方名称与配置一致。
- **Codex 报 `product-error`**：先查 `~/.codex/logs_2.sqlite` 最近的 `ERROR`/`WARN`；`gpt-6.3-astra` 需要 profile 内 `@openai/codex` 为 `0.180.0`（`pnpm-workspace.yaml` 的 `overrides`）。
- **命令已启动但一直没有完成通知**：创建者父会话必须在线；子代理仍在运行、已失败或被取消时可查看子代理列表与宿主日志。
- **`/zcode` 或 `/pi` 提示没有提供方**：安装并启用对应的 `dsh-subagent-zcode` / `dsh-subagent-pi` 插件。
- **在空白新会话里调用后停留在欢迎页 / 回复丢失**：插件会追加一条 kickoff 用户消息来开启第 1 轮；若看到 `could not start the blank-session turn` 警告，检查当前 `agents` 服务是否可用。
- **提示子代理名称冲突**：重试即可；名称带随机后缀，正常不会冲突。

## 开发 Development

```bash
npm test --workspace dsh-subagent-router
```

测试使用假的 `ctx` 与隔离的临时状态文件，不启动真实子代理。`lib/index.js` 是服务端入口；设置页源码在 `src/ui.jsx`，修改后运行 `npm run build:client` 重新生成 `lib/client.js`。
新增提供方命令时，在 `lib/index.js` 的 `SPECS` 与 `Config` 里加一项即可。

## 许可证与安全 License & security

MIT，见 [LICENSE](LICENSE)。插件不包含密钥、不读写凭据文件，只调用 DSH 的公开服务接口。
