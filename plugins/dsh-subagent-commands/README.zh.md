# dsh-subagent-commands

给 DeepSeek Harness 加两个显式的子智能体斜杠命令：`/codex <任务>` 与 `/antigravity <任务>`。
它们不经过父模型去决定是否调用工具，而是把任务直接交给已注册的对应子智能体提供方。

[English](README.md) | 中文

## 概述 Overview

- `/codex <任务>` 通过 `ctx.subagents.startActivation` 启动提供方 `codex`（由官方 `@deepseek-ai/dsh-subagent-codex` 注册）。
- `/antigravity <任务>` 启动提供方 `antigravity`（由 `dsh-subagent-antigravity` 注册）。
- 一条命令启动一个一次性子代理运行：任务原文作为纯文本 prompt，子代理在父会话工作目录中执行。
- 命令本身立即返回「已启动 …子代理」；子代理完成后，DSH 照常把完成通知送回当前会话。
- 不修改任何子代理插件，只使用公开的 `commands` 与 `subagents` 服务。
- 斜杠菜单中的 `/codex` / `/antigravity` 行带本地化标题和线条图标（例如中文「Codex 子代理」「Antigravity 子代理」）。DSH 0.3/0.4 只给内置命令硬编码了图标和本地化标题，本插件的客户端半边 `lib/client.js` 通过 `ctx.commandUi.candidates` 的候选装饰为这两个宿主命令补上展示面，不改变命令注册、参数认领与生命周期。

## 兼容性 Compatibility

| 组件 | 说明 |
|---|---|
| DeepSeek Harness | `0.3.0-rc.5`、`0.4.0-alpha.1`、`0.4.0-alpha.2`、`0.4.0-alpha.3`、`0.4.0-rc.1` 均通过验证（打包/安装/启动冒烟）；`engines.dsh` 覆盖 `0.3.0-rc.5` 起的 0.3 线与 `0.4.0-alpha.1` 起的 0.4 版本线 |
| Node.js | `^22.19.0` 或 `>=24.0.0` |
| Web GUI | 客户端半边使用 `dsh-client-ui-commands` 与 `dsh-client-locale` 的候选/语言接口，适配 `0.3.0-rc.5`；重新启用 bundle 后已进入客户端模块图，菜单展示需页面重载或重新打开 `/` 菜单后生效 |
| 提供方 | `/codex` 需安装并启用 Codex 子代理插件；`/antigravity` 需安装并启用 Antigravity 子代理插件 |

## 安装与卸载 Installation & Uninstall

在 `dsh-plugins` 仓库根执行：

```bash
npm pack --workspace dsh-subagent-commands
dsh plugin --profile desktop add ./dsh-subagent-commands-0.1.0.tgz
```

也可以在 DSH Desktop 的 **插件** 页添加 `plugins/dsh-subagent-commands` 目录。
安装器会把 `dsh-subagent-commands` 加进 profile 的 `dsh.profile.bundles`；
启用后 `/codex` 与 `/antigravity` 会出现在斜杠命令列表中。

卸载：

```bash
dsh plugin --profile desktop remove dsh-subagent-commands
```

## 快速开始 Quick start

在聊天输入框直接输入：

```text
/codex 请为这个仓库规划一次安全的重构，并给出验证步骤。
```

```text
/antigravity 独立评审这段实现，重点看边界条件与回归风险。
```

- 命令后的文字会去掉首尾空白后作为任务；可以跨行。
- 参数为空时只显示用法，不会启动子代理。
- 命令返回后任务在后台继续；结果通过正常的子代理完成通知进入会话。
- 只支持纯文本任务，不支持给命令附加大头贴/文件附件。

## 配置 Configuration

| 字段 | 默认值 | 含义 |
|---|---|---|
| `codexProvider` | `codex` | `/codex` 要调用的子代理提供方名称 |
| `antigravityProvider` | `antigravity` | `/antigravity` 要调用的子代理提供方名称 |

在 profile 的 `cordis.patch.yml` 里按行 id 覆盖（需要写全两个字段）：

```yaml
- id: subagent-commands
  config:
    codexProvider: codex
    antigravityProvider: antigravity
```

## 权限与数据 Permissions & data

- 本插件自己不启动进程、不访问网络、不保存凭据。
- 子代理的权限、模型与工作目录策略来自对应提供方插件；越快越的安全边界与它单独使用 `subagent_codex` / `subagent_antigravity` 工具时相同。
- 命令参数按 DSH 命令注册表的默认行为记入当前会话日志（`command/run`）。
- 父模型不会「看到」这条命令的聊天输入；它只会在子代理结束时收到完成通知。
- 本插件不限制并发；子代理容量沿用 DSH 的 `maxActiveSubagents` 限制，两个提供方各自的超时/权限仍由各自配置决定。

## 故障排查 Troubleshooting

- **命令列表里没有 `/codex` 或 `/antigravity`**：确认 `dsh-subagent-commands` 已在 profile 的 bundles 中启用，并重新加载／重启 DSH。
- **提示「没有注册名为 … 的子代理提供方」**：确认对应的 Codex / Antigravity 子代理插件已启用，且提供方名称与配置一致。
- **Codex 报 `product-error`**：先查 `~/.codex/logs_2.sqlite` 最近的 `ERROR`/`WARN`；`gpt-6.3-astra` 需要 profile 内 `@openai/codex` 为 `0.180.0`（`pnpm-workspace.yaml` 的 `overrides`）。
- **命令已启动但一直没有完成通知**：创建者父会话必须在线；子代理仍在运行、已失败或被取消时可查看子代理列表与宿主日志。
- **提示子代理名称冲突**：重试即可；名称带随机后缀，正常不会冲突。

## 开发 Development

```bash
npm test --workspace dsh-subagent-commands
```

测试使用假的 `ctx`，不启动真实子代理。`lib/index.js` 就是可运行入口，没有构建步骤。
新增提供方命令时，在 `lib/index.js` 的 `SPECS` 与 `Config` 里加一项即可。

## 许可证与安全 License & security

MIT，见 [LICENSE](LICENSE)。插件不包含密钥、不读写凭据文件，只调用 DSH 的公开服务接口。
