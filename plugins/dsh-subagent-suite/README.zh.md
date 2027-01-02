<p align="center">
  <img src="./icon.svg" width="56" height="56" alt="dsh-subagent-suite icon">
</p>

<h1 align="center">dsh-subagent-suite</h1>

<p align="center"><strong>一次安装，管理全部子智能体与委派路由。</strong></p>

<p align="center">
  <a href="package.json"><img src="https://img.shields.io/badge/version-0.1.0-4D6BFE?style=flat-square" alt="version 0.1.0"></a>
  <a href="#compatibility"><img src="https://img.shields.io/badge/DSH-0.4-4D6BFE?style=flat-square" alt="DSH 0.4"></a>
  <img src="https://img.shields.io/badge/Node-22.19%2B-2AB67B?style=flat-square" alt="Node 22.19+">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-6E7781?style=flat-square" alt="MIT License"></a>
</p>

<p align="center"><a href="README.md">English</a> · 简体中文</p>

<p align="center">
  <img src="./assets/readme/hero.svg" width="100%" alt="dsh-subagent-suite：四个子智能体 Provider 经 Suite 中枢路由到 delegate 工具，Provider 默认关闭">
</p>

## Overview

DeepSeek Harness（DSH）的统一子 Agent 套件：**一次安装，内部模块化管理子 Agent Provider 与 delegate 路由**。

本套件**不包含侧聊/群聊**。`dsh-sidechat-pro` 与它仍是两个独立 Bundle；两者同时安装时可组合出多 Agent 群聊能力。

套件内部保持模块化，不把代码物理合成巨型单文件：

- **ProviderManager**（`lib/provider-manager.js`）：管理 Codex / Antigravity / Pi / ZCode 四个 Provider 适配器。Provider 默认全部**关闭**；只有配置中显式 `enabled: true` 才会加载并注册。Codex 适配器采用懒加载，`@openai/codex` 缺失只影响 Codex；其他 Provider 与 Router 继续工作。若同名 Provider 已由独立插件注册，Suite 复用已有实例，不重复注册。
- **Router**（`lib/router/`）：由现有 `dsh-subagent-router` 0.6.2 内部模块移植（`delegate` 工具、动态 Provider 绑定、State v3、任务、用量与设置页 API）；仍通过 `ctx.subagents` 调用任意已注册 Provider，不静态绑定具体 CLI。
- **统一设置页**（`lib/client.js`，单 Client 入口）：上层显示 Suite Provider 健康状态（providerName、启用/注册/兼容/来源/问题），下方复用 Router 的调用方/路由/任务/用量页面。
- **状态 API**：`GET /api/subagent-suite/state`（需要认证）返回各 Provider 的 enabled/registered/compatible/source/issue 与 Router 状态。
- **默认配置不自动授权**：安装 Suite 不会启用任何外部 CLI；用户需要在 profile 中显式启用。

## Compatibility

| 依赖 | 版本 |
|---|---|
| DeepSeek Harness | `0.4.0-rc.2` / `0.4.1-alpha.2`（`validate.mjs` 矩阵全部 PASS；0.4.1-alpha.2 修复 Cordis 4.3.1 函数插件 effect 返回值） |
| Node.js | `^22.19.0 || >=24.0.0` |

Provider 适配器与 Router 模块复制并适配自本仓库 MIT 许可的独立插件（`dsh-subagent-antigravity`、`dsh-subagent-pi`、`dsh-subagent-zcode`、`dsh-subagent-codex`、`dsh-subagent-router`）；独立插件继续保留，不会被 Suite 删除或修改。

## Installation

从仓库根目录：

```bash
npm pack --workspace dsh-subagent-suite
dsh plugin --profile desktop add ./dsh-subagent-suite-0.1.0.tgz
```

也可以在 DSH Desktop 的 **插件 → 添加插件** 中按路径添加，或让 agent 用 `plugin_manager` 的 `install_bundle` 安装。**安装/更新后需要重启 DSH。**

### 配置示例（profile 的 `cordis.patch.yml`）

```yaml
- id: subagent-suite
  name: dsh-subagent-suite
  config:
    routerEnabled: true
    routerMode: managed # managed | external | auto；external 表示不挂载 Suite Router
    providers:
      codex:
        enabled: false
      antigravity:
        enabled: false
      pi:
        enabled: false
      zcode:
        enabled: false
```

启用某个 Provider 时把对应 `enabled` 改为 `true`，并保留该 Provider 原有配置字段（例如 `model`、`command`、`mode`、`timeoutMs` 等；各字段含义见对应独立插件的 README）。

## Quick start

1. 安装并重启 DSH，在 **插件 → 子 Agent 套件** 设置页查看 Provider 状态。默认全部未启用。
2. 在 profile 的 `cordis.patch.yml` 中为想使用的 Provider 设置 `enabled: true` 后重启；只应在明确需要时启用外部 CLI。
3. 在 **插件 → 子 Agent 套件** 中配置 Agent 绑定与路由，主 Agent 通过 `delegate` 工具委派任务；任务与用量可在同一设置页查看。
4. 若同时安装了独立 Provider/Router 插件：
   - 同名 Provider 已被独立插件注册时，Suite 会复用外部实例并在状态里标为「外部 Provider」，不重复注册；
   - 若 `delegate` 已被独立 Router 注册，Suite 不会重复注册 Router，并在状态里显示冲突原因；
   - 不要把 Suite 的 Router 与独立 `dsh-subagent-router` 同时作为两个路由管理器写入同一状态；建议先用独立插件或 Suite 其中一种。迁移时先停用旧 Router 再启用 Suite Router。

## Configuration

- `routerEnabled`（默认 `true`）：是否启用 Suite 内挂载的 Router。
- `routerMode`（默认 `managed`）：`managed` 挂载 Suite Router；`external` 不挂载；`auto` 目前等同于检测是否已有 `delegate` 再决定。
- `providers.<id>.enabled`（默认 `false`）：显式启用对应 Provider；其余字段原样传给对应 Provider 适配器。
- **Codex 依赖**：Codex 适配器懒加载；若缺少 `@openai/codex` 或相关 DSH 包，只记录 Codex 的 issue，不影响其他 Provider 与 Router。
- Router 配置字段沿用 `dsh-subagent-router`（`stateFile`、`usageLedgerFile`、`agentRouterManagement`、`agentRouterAllowDelete`），放在 `config.router` 下。

## Permissions & data

- 所有外部 Provider 默认关闭；Suite 不探测到 CLI 就自动授权执行。
- 启用外部 Provider 后，对应适配器会按其原有规则启动本地 CLI/子进程，拥有其原有权限；请阅读各独立插件 README 的权限说明。
- Provider 状态中的 `installed` / `login` 目前可能是 `unknown`：Suite 不把“已注册/命令存在”冒充“已登录/有额度”。真实任务结果请以 Router 任务记录为准。
- Router 继续使用 profile 内的 `delegation-router-state.json` 与用量账本；Suite 不自动改写或迁移旧的 State v3。
- 本套件不含侧聊/群聊，不读写 `dsh-sidechat-pro` 的文件或会话。

## Troubleshooting

- **设置页显示某 Provider 未注册**：确认 profile 中对应 `providers.<id>.enabled: true` 且已重启；查看 issue 文本（例如缺少 `@openai/codex` 或适配器加载失败）。
- **Provider 显示外部 Provider**：已有独立插件注册了同名 Provider；Suite 正在复用该实例。若要改用 Suite 管理，请先停用独立 Provider 插件。
- **Router 未激活 / 冲突**：查看设置页中的 Router 状态与 issue；若已有独立 `dsh-subagent-router` 注册了 `delegate`，请使用 `routerMode: external` 或停用其中一个。
- **启用多个 Provider 后只有个别可用**：每个适配器相互隔离；检查对应 issue 与子 Agent CLI 自身配置。
- **需要旧版行为**：继续安装原先的独立 Provider 与 Router 插件即可；Suite 不会卸载它们。

## Development

```bash
npm test --workspace dsh-subagent-suite
npm run build:client --workspace dsh-subagent-suite
npm pack --workspace dsh-subagent-suite --dry-run
```

- Host 入口：`lib/index.js` → `lib/provider-manager.js` + `lib/router/index.js`。
- Provider 适配器：`lib/providers/{codex,antigravity,pi,zcode}/`（模块化，不静态导入 Codex）。
- Client：`src/client.jsx` + `src/providers.jsx` + 复用的 Router `src/ui.jsx`；通过 `scripts/build-client.mjs` 生成 `lib/client.js`。
- 测试：`test/suite.test.mjs`（默认关闭、外部 Provider 复用、冲突检测、包结构）。

## License

MIT。Provider/Router 适配代码来自同仓库 MIT 许可插件，保留原作者与上游归属。
