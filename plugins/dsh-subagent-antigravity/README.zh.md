<p align="center">
  <img src="./icon.svg" width="56" height="56" alt="dsh-subagent-antigravity icon">
</p>

<h1 align="center">dsh-subagent-antigravity</h1>

<p align="center"><strong>把 Google Antigravity CLI 变成 DSH 的一次性子智能体。</strong></p>

<p align="center">
  <a href="package.json"><img src="https://img.shields.io/badge/version-0.2.0-4D6BFE?style=flat-square" alt="version 0.2.0"></a>
  <a href="#兼容性-compatibility"><img src="https://img.shields.io/badge/DSH-0.3%20%2F%200.4-4D6BFE?style=flat-square" alt="DSH 0.3 / 0.4"></a>
  <img src="https://img.shields.io/badge/Node-22.19%2B-2AB67B?style=flat-square" alt="Node 22.19+">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-6E7781?style=flat-square" alt="MIT License"></a>
</p>

<p align="center"><a href="README.md">English</a> · 简体中文</p>

给 DeepSeek Harness 0.4 加一个 **Antigravity 子智能体**：父会话里的模型调用 `subagent_antigravity`，
在独立进程里启动 Google 官方 Antigravity CLI（`agy`），在父会话工作目录中自主读写文件、执行命令，
只把最终答案带回父会话。

本仓库是 [PipeDream941/dsh-subagent-antigravity](https://github.com/PipeDream941/dsh-subagent-antigravity)
0.1.0 的 **0.2.0 系列**，同时支持 DSH `0.3.0-rc.5` 与 `0.4.0-alpha.1` / `0.4.1-alpha.1` 起的 0.4 版本线（`engines.dsh`：`>=0.3.0-rc.5 <0.4.0-0 || >=0.4.0-alpha.1 <0.5.0-0 || >=0.4.1-alpha.1 <0.5.0-0`）。
它位于 [welsione/dsh-plugins](https://github.com/welsione/dsh-plugins/tree/main/plugins/dsh-subagent-antigravity)
的 `plugins/dsh-subagent-antigravity`，该仓库统一管理我们的多个 DSH 插件。

## 概述 Overview

- 一次委派 = 一个全新的 `agy --print --output-format stream-json` 进程、一个轮次、最终答案；
  成功完成时还会根据 `result.usage` / `duration_seconds` 回传一行 `Usage:` 诊断（模型、tokens、耗时），DSH 把它附在完成通知末尾。子智能体的思考、工具活动与 stderr 不进入父会话。
- 使用你已登录的 Antigravity 账号、模型与工具，不需要单独的 Gemini API key。
- **默认不指定模型**：沿用 Antigravity CLI 自己当前选中的模型。`agy` 的模型清单变化很快，
  0.1.0 里写死的 `gemini-4-argon-medium` 在 `agy` 1.6.4 中已经不存在，会导致每次委派 `product-error`。
- 本 0.2.0 系列的兼容性修复：
  - `engines.dsh` 同时接受 DSH 0.3.0-rc.5 与 0.4 小版本线（`>=0.3.0-rc.5 <0.4.0-0 || >=0.4.0-alpha.1 <0.5.0-0 || >=0.4.1-alpha.1 <0.5.0-0`）；旧版 manifest 会被插件管理器直接拒绝；
  - 默认模型失效 → 现在 `model: ''`，不传 `--model`；
  - 取消/释放语义遵循 DSH 0.4 的 out-of-process seam：`dispose()` 会以 `aborted` 结算、超时与进程退出都有安全诊断；
  - 本地 seam 辅助函数对齐 `@deepseek-ai/dsh-subagent` `0.4.0-alpha.1`：`NO_START_CAPABILITIES` 不再声明已移除的 `outputSchema` 能力，`assertUsableCwd` 抛出带 `INVALID_CWD` 的 `SubagentError`，诊断按 4096 UTF-8 字节截断；
  - 配置改为 Schemastery 严格校验（枚举、类型、计时上界），错误配置在加载时直接失败。

## 兼容性 Compatibility

| 组件 | 验证情况 |
|---|---|
| DeepSeek Harness | `0.3.0-rc.5`：desktop profile 真实安装与 `agy` 委派通过（当时经由旧版 Router 的 `/antigravity` 命令验证）；`0.4.0-alpha.1` / `0.4.0-alpha.2` / `0.4.0-alpha.3` / `0.4.0-rc.1` / `0.4.0-rc.2` / `0.4.1-alpha.1` / `0.4.1-alpha.2`：打包、安装、`--dump-config` 层与 web profile 启动冒烟通过（`validate.mjs`；`0.4.0-rc.2` 仅调整 DSH 文件写入默认权限；`0.4.1-alpha.1` / `0.4.1-alpha.2` 保持 subagent seam 不变，仅涉及本提供方未使用的 Cordis 内部与功能变更） |
| Antigravity CLI (`agy`) | `1.6.4`（macOS）实测；使用 NDJSON 事件 `init` / `step_update` / `result` |
| Node.js | `^22.19.0` 或 `>=24.0.0` |
| 平台 | macOS 已实测；Linux 预期可用；Windows 仅做尽力查找（未实测） |

不兼容 DSH 0.2.x（`engines.dsh` 的下界是 `0.3.0-rc.5`）。

## 安装与卸载 Installation & Uninstall

先确认 Antigravity CLI 已安装并已登录：

```bash
agy --version   # 1.6.4 已测试
agy models      # 列出你账号当前可用的模型
agy login       # 如果尚未登录
```

本地安装（本插件未单独发布 npm）。在 `dsh-plugins` 仓库根执行：

```bash
npm run pack:antigravity
dsh plugin --profile desktop add ./dsh-subagent-antigravity-0.2.0.tgz
```

也可以在 `plugins/dsh-subagent-antigravity` 目录内直接 `npm pack`。

也可以在 DSH Desktop 的 **插件** 页选择 **添加插件**，安装这个本地包或目录。
安装器会把 `dsh-subagent-antigravity` 加进 `dsh.profile.bundles`；重启或在插件页重新应用后，
新的模型请求就会看到全局工具 `subagent_antigravity`（已在运行的会话从下一次请求起生效）。
源码目录没有构建步骤：`lib/` 就是可运行入口。

卸载：

```bash
dsh plugin --profile desktop remove dsh-subagent-antigravity
```

并从该 profile 的 `dsh.profile.bundles` 中移除 `dsh-subagent-antigravity`（若还在）。

## 快速开始 Quick start

父会话模型这样调用：

```json
{
  "name": "subagent_antigravity",
  "arguments": {
    "description": "修复登录超时",
    "prompt": "在工作区把登录请求超时从 5s 改为 15s，运行相关测试，只回复改动与测试结果。"
  }
}
```

工具先返回子任务名字，任务完成后由运行时送来完成通知。**一次委派只执行一次、不能追加输入或恢复**；
`prompt` 必须自包含（路径、约束、验收标准都写清楚），因为子智能体看不到父会话上下文。

## 配置 Configuration

在 profile 的 `cordis.patch.yml` 中按行 id 覆盖 `subagent-antigravity` 的 `config`（整行替换）：

```yaml
- id: subagent-antigravity
  config:
    model: gemini-4-neon-high
    mode: plan
    skipPermissions: false
    timeoutMs: 900000
```

| 字段 | 默认值 | 含义 |
|---|---|---|
| `providerName` | `antigravity` | `ctx.subagents` 上的 provider 名，每层需唯一 |
| `command` | `''` | `agy` 路径或裸命令名；空则查 `PATH` 及 `~/.local/bin`、`/opt/homebrew/bin`、`/usr/local/bin` 等 |
| `model` | `''` | 空 = 不传 `--model`，沿用 CLI 默认；用 `agy models` 查看你账号的可用 id |
| `effort` | `''` | `''`、`none`、`low`、`medium`、`high`、`xhigh`、`max` |
| `mode` | `''` | `''`、`accept-edits`、`auto`、`plan`（`plan` 只读） |
| `skipPermissions` | `true` | 传 `--dangerously-skip-permissions`；headless 没有人工审批通道 |
| `sandbox` | `false` | 传 `--sandbox` 使用 CLI 自带终端沙箱 |
| `timeoutMs` | `900000` | 单次委派整体超时（毫秒），必须为正且 ≤ 2147483647 |
| `disposeGraceMs` | `5000` | 托管进程终止梯级的宽限（毫秒） |
| `env` | `{}` | 追加给子进程的环境变量（值必须是字符串） |
| `extraArgs` | `[]` | 追加的 CLI 参数，供未来特性兼容 |

## 权限与数据 Permissions & data

- 默认 `skipPermissions: true` 是**无人值守**模式：子智能体可自主改文件、跑命令。只在可信工作区使用，
  任务结束后检查 `git diff`。想只读时用 `mode: plan` + `skipPermissions: false`；headless 无法弹审批，
  被拒绝的操作会以 `permission` 类别报错。
- 子进程经 DSH 的 `ctx.subprocess.spawn` 启动：DSH 会清理继承的环境凭据，只有 `env` 显式给出的变量
  才会额外传入；不得放进 `env` 的密钥请交给 Antigravity CLI 自己的登录态管理。
- 本插件不读取、记录或回传凭据，没有遥测。失败诊断只包含固定的阶段/类别/固定提示；
  原始 `result.error` 与 stderr 不会进入父会话。

## 故障排查 Troubleshooting

| 现象 | 处理 |
|---|---|
| 启动报 `Antigravity CLI (agy) was not found` | 运行官方安装脚本，或把 `command` 设为 `agy` 的绝对路径 |
| 诊断 `category: auth` | 在终端运行 `agy login`；确认 `agy models` 能输出模型 |
| 诊断 `category: configuration` | `model` 不在 `agy models` 中：改用列出的 id，或清空 `model` 使用 CLI 默认 |
| 诊断 `category: permission` | headless 无法审批：保持 `skipPermissions: true`，或用 `mode: plan` 只读 |
| 诊断 `category: timeout` | 调大 `timeoutMs`，或拆分任务 |
| 委派结束但没有最终文本 | 父模型会看到 `invalid-result` 或 `product-error`；先跑 `npm run smoke` 确认 `agy` 本体可用 |
| 安装后看不到工具 | 确认 bundle 已加入 profile 的 `dsh.profile.bundles` 并已启用；从新请求/新会话重试 |

`npm run smoke` 会真实调用一次 `agy`（会消耗一次很小的请求）：它用与 provider 相同的参数与事件解析，
期望返回 `PONG`。不加 `--json` 时输出人类可读的报告。

## 开发 Development

在 `dsh-plugins` 仓库根执行（唯一运行时依赖是 `@deepseek-ai/schemastery`）：

```bash
npm install
npm test                              # 运行所有插件的测试
npm run smoke -w dsh-subagent-antigravity   # 真实 agy 冒烟：期望 PONG
```

代码结构：

- `lib/index.js` — 插件入口（`name` / `inject` / `Config` / `apply`），注册 `antigravity` provider
- `lib/config.js` — Schemastery 配置及参数构造
- `lib/resolve.js` — 查找 `agy` 可执行文件
- `lib/run.js` — NDJSON 解析、终态映射、超时/取消/清理
- `lib/seam.js` — 取自 `@deepseek-ai/dsh-subagent` 0.4.0-alpha.1 的最小 seam 辅助函数（本地实现，便于离线单测）
- `cordis.patch.yml` — 插入 provider 行和 `subagent_antigravity` 委派工具行

对 DSH `0.4.0-alpha.1` 的验证：`npm test` 通过（46/46 单测），
`node scripts/dsh-upgrade/validate.mjs --version 0.4.0-alpha.1 --dsh <target>` 的打包、安装、
bundle 注册、`--dump-config` 层与 web profile 启动冒烟均通过。DSH `0.3.0-rc.5` 下，
DSH `0.3.0-rc.5` 下也经由旧版 Router 的 `/antigravity` 命令端到端返回过真实 `agy` 1.6.4 的答复。

## 许可证与安全 License & security

MIT（见 [LICENSE](LICENSE)）。原始实现来自 PipeDream941/dsh-subagent-antigravity（MIT），
参考了 DeepSeek 官方 `@deepseek-ai/dsh-subagent-codex` 的 out-of-process seam 约定。
Antigravity 与 Google 是其各自权利人的商标；本插件与 Google 无关。
