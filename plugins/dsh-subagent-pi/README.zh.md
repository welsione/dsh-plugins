<p align="center">
  <img src="./icon.svg" width="56" height="56" alt="dsh-subagent-pi icon">
</p>

<h1 align="center">dsh-subagent-pi</h1>

<p align="center"><strong>把 pi CLI 变成 DSH 的一次性子智能体。</strong></p>

<p align="center">
  <a href="package.json"><img src="https://img.shields.io/badge/version-0.1.0-4D6BFE?style=flat-square" alt="version 0.1.0"></a>
  <a href="#兼容性-compatibility"><img src="https://img.shields.io/badge/DSH-0.3%20%2F%200.4-4D6BFE?style=flat-square" alt="DSH 0.3 / 0.4"></a>
  <img src="https://img.shields.io/badge/Node-22.19%2B-2AB67B?style=flat-square" alt="Node 22.19+">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-6E7781?style=flat-square" alt="MIT License"></a>
</p>

<p align="center"><a href="README.md">English</a> · 简体中文</p>

给 DeepSeek Harness 加一个 **Pi 子智能体**：父会话里的模型调用 `subagent_pi`，
在独立进程里启动 [pi](https://pi.dev) CLI，在父会话工作目录中用 pi 自己的模型与工具完成任务，
只把最终答案带回父会话。

## 概述 Overview

- 一次委派 = 一个全新的 `pi --print --mode json --no-session -- <task>` 进程；插件读取严格
  JSONL 事件流，在 `agent_settled` 边界结算，返回最后一个非空 assistant 文本。
- 使用 pi 自己的 `~/.pi` 登录、模型目录与扩展；默认不指定模型，沿用 pi 当前选中的模型。
- 默认 `--no-session`，不写入 pi 的会话历史，每次委派都是新鲜的临时的运行。可用 `ephemeral: false` 改为
  pi 默认的落盘会话（仍是一次性 `--print` 运行）。
- 安装 `dsh-subagent-router`（或 `dsh-subagent-suite`）后，可作为一次性 Provider 被绑定，由主 Agent 通过 `delegate` 委派任务。

## 兼容性 Compatibility

| 组件 | 验证情况 |
|---|---|
| DeepSeek Harness | `0.3.0-rc.5`：desktop profile 真实安装与 `subagent_pi` 委派通过；`0.4.0-alpha.1` / `0.4.0-rc.2` / `0.4.1-alpha.1` / `0.4.1-alpha.2`：打包、安装、`--dump-config` 层与 web profile 启动冒烟通过（`validate.mjs`）；`engines.dsh` 同时接受 `0.4.0-alpha.1`、`0.4.1-alpha.1` 与 `0.4.1-alpha.2` 起的 0.4 版本线 |
| pi CLI | `1.11.0`（macOS）实测；`--print --mode json` 的 JSONL 事件包含 `turn_end` / `agent_settled` |
| Node.js | `^22.19.0` 或 `>=24.0.0` |
| 平台 | macOS 已实测；Linux 预期可用；Windows 只做尽力查找（未实测） |

不兼容 DSH 0.2.x。需要 pi CLI 支持 `--print`/`--mode json`/`--no-session`。

## 安装与卸载 Installation & Uninstall

先确认 pi CLI 可用并有可用模型/凭据：

```bash
pi --version
pi -p "只回复四个字母：PONG" --mode json   # 最后能看到 agent_settled
pi auth check --json                      # 查看凭据状态
```

在 `dsh-plugins` 仓库根执行：

```bash
npm run pack:pi
dsh plugin --profile desktop add ./dsh-subagent-pi-0.1.0.tgz
```

也可以在 DSH Desktop 的 **插件** 页选择 **添加插件** 安装本地包或目录。安装后重启或在插件页重新应用，
新模型请求会看到 `subagent_pi` 工具。源码无需构建。

卸载：

```bash
dsh plugin --profile desktop remove dsh-subagent-pi
```

## 快速开始 Quick start

父会话模型直接调用工具；安装 `dsh-subagent-router` 后也可由 `delegate` 按路由委派：

```json
{
  "name": "subagent_pi",
  "arguments": {
    "description": "修复登录超时",
    "prompt": "在工作区把登录请求超时从 5s 改为 15s，运行相关测试，只回复改动与测试结果。"
  }
}
```

工具先返回子任务名字，完成时由 DSH 把完成通知送回父会话。一次委派只执行一次，**不能追加输入或恢复**；
`prompt` 要自包含目标、约束与验收标准。

## 配置 Configuration

在 profile 的 `cordis.patch.yml` 里按行 id `subagent-pi` 覆盖 config（整行替换）：

```yaml
- id: subagent-pi
  config:
    model: "magpie/opencode-go/deepseek-v4.1-flash"
    thinking: high
    timeoutMs: 1200000
```

| 字段 | 默认值 | 含义 |
|---|---|---|
| `providerName` | `pi` | `ctx.subagents` 上的 provider 名；与命令插件的 `piProvider` 对应 |
| `command` | `''` | `pi` 路径或命令名；空则从 `PATH` 及 `~/.local/bin`、`/opt/homebrew/bin`、`/usr/local/bin` 等查找 |
| `model` | `''` | 可选 `--model` pattern 或 `provider/id`；空 = 沿用 pi 设置里的默认模型 |
| `provider` | `''` | 可选 `--provider <name>`（必须同时设置 `model`） |
| `thinking` | `''` | 可选 `--thinking`：`''`（不传）、`off`、`minimal`、`low`、`medium`、`high`、`xhigh`、`max` |
| `ephemeral` | `true` | 传 `--no-session`，不保存 pi 会话；设为 false 时去掉该开关 |
| `timeoutMs` | `900000` | 单次委派整体超时（毫秒），必须为正且 ≤ 2147483647 |
| `disposeGraceMs` | `5000` | 托管进程终止梯级的宽限（毫秒） |
| `env` | `{}` | 传给 `ctx.subprocess.spawn` 的环境变量覆盖/补充（值必须是字符串） |
| `extraArgs` | `[]` | 追加给 `pi` 的参数（位于 `--` 与任务文本之前），供新特性兼容 |

## 权限与数据 Permissions & data

- pi 是**外部编码智能体**：它的工具（bash、edit、write 等）继承 pi 子进程的系统权限，不受 DSH 工具审批
  或 DSH 沙箱控制。只在可信工作区使用；pi 的项目信任选项可用 `extraArgs: ['--approve']` 等方式传入。
- 默认不保存 pi 会话（`--no-session`）。pi 的凭据、设置、扩展与日志由 pi 自己管理（`~/.pi`）；本插件不读取
  也不保存它们。若改 `ephemeral: false`（或 `extraArgs` 带 `--continue`），落盘位置由 pi 决定。
- 子进程经 `ctx.subprocess.spawn` 启动；prompt 在 `--` 之后作为单个 argv 元素传入，不经 shell。
- 只有最终 assistant 文本成为模型可见输出。事件流里的 system 消息、工具调用参数、stderr 与原始错误文本
  不回显到父会话；诊断固定为 `Product subagent failure (product: Pi; ...)`，不携带原始内容。

## 故障排查 Troubleshooting

- **`pi CLI (pi) was not found`**：确认 `pi --version` 可在终端运行，或设置 `command` 为绝对路径；检查后重载 profile。
- **退出码 127**：通常是 `#!/usr/bin/env node` 找不到 node。确认运行 DSH 的环境 PATH 包含 node，或设置 `command`
  指向可用的 pi 入口。
- **`category: auth`**：在终端运行 `pi auth login <provider>` 或配置对应模型；`pi auth check --json` 可查就绪状态。
- **`category: configuration`**：检查 `model`/`provider`/`thinking`，用 `pi --list-models` 对照。
- **`category: quota` / `timeout`**：等待额度恢复或调大 `timeoutMs`；也可把任务缩小。
- **`category: invalid-result`**：pi 正常结束但最后一个 assistant 消息没有文本；先在终端验证同一模型。

## 开发 Development

```bash
npm test --workspace dsh-subagent-pi
npm run pack:check --workspace dsh-subagent-pi
```

代码在 `lib/`：`config.js`（Schemastery 配置与 argv）、`resolve.js`（可执行文件查找）、`run.js`（JSONL 解析、
事件状态、超时/取消）、`seam.js`（对齐 DSH out-of-process seam 的最小自包含辅助）、`index.js`（provider 注册）。
`test/fixtures/fake-pi.mjs` 模拟成功、工具多轮、失败与重试失败等 JSONL 输出；测试不访问网络或真实账号。

## 许可与安全 License & security

MIT。插件只启动已安装的 `pi` CLI；不内嵌密钥、不访问网络、不执行任意 shell 字符串。请像对待普通终端里
运行的 pi 一样对待它的文件/命令权限。
