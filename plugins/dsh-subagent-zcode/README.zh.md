<p align="center">
  <img src="./icon.svg" width="56" height="56" alt="dsh-subagent-zcode icon">
</p>

<h1 align="center">dsh-subagent-zcode</h1>

<p align="center"><strong>把 ZCode CLI 变成 DSH 的一次性子智能体。</strong></p>

<p align="center">
  <a href="package.json"><img src="https://img.shields.io/badge/version-0.1.0-4D6BFE?style=flat-square" alt="version 0.1.0"></a>
  <a href="#兼容性-compatibility"><img src="https://img.shields.io/badge/DSH-0.3%20%2F%200.4-4D6BFE?style=flat-square" alt="DSH 0.3 / 0.4"></a>
  <img src="https://img.shields.io/badge/Node-22.19%2B-2AB67B?style=flat-square" alt="Node 22.19+">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-6E7781?style=flat-square" alt="MIT License"></a>
</p>

<p align="center"><a href="README.md">English</a> · 简体中文</p>

给 DeepSeek Harness 加一个 **ZCode 子智能体**：父会话里的模型调用 `subagent_zcode`，
在独立进程里启动 ZCode CLI（`zcode`），在父会话工作目录中自主读写文件、执行命令，
只把最终答案带回父会话。

## 概述 Overview

- 一次委派 = 一个全新的 `zcode --prompt <task> --json` 进程；ZCode 在结束时打印一个 JSON
  结果对象，插件只把其中的 `response` 作为最终答案写回 DSH。
- 使用你已登录的 ZCode 账号、模型、MCP 与工具，不需要在 DSH 里另配模型或 API key。
- 默认不传 `--mode`，沿用 ZCode 对 `--prompt` 的默认权限模式（`yolo`）；可通过配置显式设为
  `build`、`edit`、`plan`、`yolo` 或 `guarded`。
- 安装 `dsh-subagent-router`（或 `dsh-subagent-suite`）后，可作为一次性 Provider 被绑定，由主 Agent 通过 `delegate` 委派任务。

## 兼容性 Compatibility

| 组件 | 验证情况 |
|---|---|
| DeepSeek Harness | `0.3.0-rc.5`：desktop profile 真实安装与 `subagent_zcode` 委派通过；`0.4.0-alpha.1` / `0.4.0-rc.2` / `0.4.1-alpha.1` / `0.4.1-alpha.2`：打包、安装、`--dump-config` 层与 web profile 启动冒烟通过（`validate.mjs`）；`engines.dsh` 同时接受 `0.4.0-alpha.1`、`0.4.1-alpha.1` 与 `0.4.1-alpha.2` 起的 0.4 版本线 |
| ZCode CLI | `0.18.4`（macOS，runtime 4.2.0）实测；`zcode --prompt ... --json` 输出单个 JSON 对象 |
| Node.js | `^22.19.0` 或 `>=24.0.0` |
| 平台 | macOS 已实测；Linux 预期可用；Windows 只做尽力查找（未实测） |

不兼容 DSH 0.2.x。需要 ZCode CLI 支持 `--prompt` 与 `--json`。

## 安装与卸载 Installation & Uninstall

先确认 ZCode CLI 可用并有登录态：

```bash
zcode --version
zcode --prompt "只回复：PONG" --json   # 能返回含 response 的 JSON
zcode login                           # 若尚未登录
```

在 `dsh-plugins` 仓库根执行：

```bash
npm run pack:zcode
dsh plugin --profile desktop add ./dsh-subagent-zcode-0.1.0.tgz
```

也可以在 DSH Desktop 的 **插件** 页选择 **添加插件** 安装本地包或目录。安装后重启或在插件页重新应用，
新模型请求会看到 `subagent_zcode` 工具（已运行的会话通常从下一次请求起生效）。源码无需构建。

卸载：

```bash
dsh plugin --profile desktop remove dsh-subagent-zcode
```

## 快速开始 Quick start

父会话模型直接调用工具；安装 `dsh-subagent-router` 后也可由 `delegate` 按路由委派：

```json
{
  "name": "subagent_zcode",
  "arguments": {
    "description": "修复登录超时",
    "prompt": "在工作区把登录请求超时从 5s 改为 15s，运行相关测试，只回复改动与测试结果。"
  }
}
```

工具先返回子任务名字，完成时由 DSH 把完成通知送回父会话。一次委派只执行一次，**不能追加输入或恢复**；
`prompt` 要自包含目标、约束与验收标准。

## 配置 Configuration

在 profile 的 `cordis.patch.yml` 里按行 id `subagent-zcode` 覆盖 config（整行替换）：

```yaml
- id: subagent-zcode
  config:
    mode: guarded
    timeoutMs: 1200000
```

| 字段 | 默认值 | 含义 |
|---|---|---|
| `providerName` | `zcode` | `ctx.subagents` 上的 provider 名；与命令插件的 `zcodeProvider` 对应 |
| `command` | `''` | `zcode` 路径或命令名；空则从 `PATH` 及 `~/.local/bin`、`/opt/homebrew/bin`、`/usr/local/bin` 等查找 |
| `mode` | `''` | `''`（不传，沿用 CLI 默认）、`build`、`edit`、`plan`、`yolo`、`guarded` |
| `timeoutMs` | `900000` | 单次委派整体超时（毫秒），必须为正且 ≤ 2147483647 |
| `disposeGraceMs` | `5000` | 托管进程终止梯级的宽限（毫秒） |
| `env` | `{}` | 传给 `ctx.subprocess.spawn` 的环境变量覆盖/补充（值必须是字符串） |
| `extraArgs` | `[]` | 追加给 `zcode` 的参数，供新特性兼容 |

## 权限与数据 Permissions & data

- ZCode 是**外部编码智能体**：它的文件改动和命令执行由 ZCode 自己的权限模式管理，不受 DSH 工具审批控制。
  默认 `--prompt` 的 `yolo` 模式可无人值守地改文件；只在可信工作区使用，事后检查 `git diff`。
  需要更保守时设 `mode: plan`/`guarded`，并保证该模式下任务能自主完成（headless 没有人工提示）。
- 子进程经 `ctx.subprocess.spawn` 启动；`prompt` 作为单个 argv 参数传入，不经 shell。ZCode 自己的登录凭据、
  会话与日志由 ZCode 管理（`~/.zcode`），本插件不读取也不保存。
- 只有最终 `response` 成为模型可见输出。stderr、原始 JSON 错误与用户名/路径只用于宿主侧分类与诊断，
  不会直接进入模型消息；诊断固定为 `Product subagent failure (product: ZCode; ...)`。

## 故障排查 Troubleshooting

- **`ZCode CLI (zcode) was not found`**：确认 `zcode --version` 可在终端运行，或在配置里设置 `command` 为绝对路径；
  检查后重载 profile。
- **`category: auth`**：在终端运行 `zcode login`；检查 profile 所用账户。
- **`category: quota` / `timeout`**：等待额度恢复或调大 `timeoutMs`；也可把任务缩小。
- **`category: invalid-result`**：ZCode 退出码为 0 但 `--json` 输出无法解析或 `response` 为空；
  先在终端跑一次 `zcode --prompt "只回复：PONG" --json`。
- **工具没出现**：确认 `subagent-zcode` 与 `tool-subagent-zcode` 两个 patch 行都已生效（没有其他层把 `providerName` 改掉）。

## 开发 Development

```bash
npm test --workspace dsh-subagent-zcode
npm run pack:check --workspace dsh-subagent-zcode
```

代码在 `lib/`：`config.js`（Schemastery 配置与 argv）、`resolve.js`（可执行文件查找）、`run.js`（子进程与 JSON
解析、超时/取消）、`seam.js`（对齐 DSH out-of-process seam 的最小自包含辅助）、`index.js`（provider 注册）。
`test/fixtures/fake-zcode.mjs` 模拟各种成功/失败 JSON 输出。测试不访问网络或真实账号。

## 许可与安全 License & security

MIT。插件只启动已安装的 `zcode` CLI；不内嵌密钥、不访问网络、不执行任意 shell 字符串。请像对待普通终端
里的 ZCode 一样对待它的文件/命令权限。
