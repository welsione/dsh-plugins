<p align="center">
  <img src="./icon.svg" width="56" height="56" alt="dsh-bot icon">
</p>

<h1 align="center">dsh-bot</h1>

<p align="center"><strong>把 Bot 做成 DSH 一等公民：文本总机、工作区 Bot，以及可选悬浮球。</strong></p>

<p align="center">
  <a href="package.json"><img src="https://img.shields.io/badge/version-0.1.0-4D6BFE?style=flat-square" alt="version 0.1.0"></a>
  <a href="#兼容性"><img src="https://img.shields.io/badge/DSH-0.4-4D6BFE?style=flat-square" alt="DSH 0.4"></a>
  <img src="https://img.shields.io/badge/Node-22.19%2B-2AB67B?style=flat-square" alt="Node 22.19+">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-6E7781?style=flat-square" alt="MIT License"></a>
</p>

<p align="center"><a href="README.md">English</a> · 简体中文</p>

<p align="center">
  <img src="./assets/readme/hero.svg" width="100%" alt="dsh-bot：Root 光球总机与工作区 Bot 光球">
</p>

## 概述

`dsh-bot` 让 **Bot** 成为 DSH 一等公民：

- 全局唯一 **Root Bot**（`tier: "root"`），以及每个工作区目录下的一个或多个 **工作区 Bot**。
- 完整文本体验：对话、按 id/名称/别名切换、回到总机、异步委派、批准敏感操作。Mac 悬浮球是可选客户端。
- 右侧栏 **Bot 总机** 面板：实时迷你光球、按工作区分组、对话区、创建/配置抽屉、确认卡片。
- 异步 `dispatch_to_bot` / `check_bot_task` / `stop_bot_task`，完成后回调 Root，并可同步摘要。
- 安全确认门与审计日志。
- 本地 WebSocket 协议，供文本客户端、HTML 预览、Mac 悬浮球和 Mac Studio 语音引擎使用。
- 可选本地全双工语音（`voice-mac/`）：打断、AI 插话、流式 ASR/TTS，不依赖云端语音 API。

每个 Bot 会话都会绑定到所属工作区目录，并通过 DSH `workspaceRegistry` 入组。无法入组时拒绝创建，不会落入「未分组会话」。

## 兼容性

| 组件 | 版本 |
|---|---|
| DeepSeek Harness | 已验证 `0.4.0-rc.2` 与 `0.4.1-alpha.2`（`validate.mjs` 矩阵全部 PASS；`engines.dsh` 同时接受两条 0.4 版本线） |
| Node.js | `^22.19.0 \|\| >=24.0.0` |

## 安装

```bash
npm pack --workspace dsh-bot
dsh plugin --profile desktop add ./dsh-bot-0.1.0.tgz
```

安装后重启 DSH。打开右侧栏「开始」页，选择 **Bot 总机**。

没有 DSH 时，可先启动本地服务，再打开 `http://127.0.0.1:17890/ui` 体验总机面板，或打开 `http://127.0.0.1:17890/orb` 查看纯视觉悬浮球预览。该独立服务上的对话会明确报错「没有 DSH 模型运行时」，不会回显用户原文。

## 快速开始

真实模型对话需要插件运行在 DSH 内，并已选择模型。安装并重启后：

```text
/bot help
/bot create notes /absolute/path/to/project Notes
/bot switch notes
你好
/bot dispatch notes 总结 README
/bot root
```

Bot 会话会建在所属工作区，消息通过 `agent.followup()` 交给 Agent，插件等待 `agent.whenIdle()` 后再从 Session 日志读取助手文本。

独立 CLI（注册表、总机、UI 预览；对话会报告没有模型运行时）：

```bash
npm run serve --workspace dsh-bot
npm run chat --workspace dsh-bot
npx dsh-bot send "你好"
```

## 配置

| 键 | 默认值 | 含义 |
|---|---|---|
| `dataDir` | `<profile>/dsh-bot` | 注册表、记忆与审计目录 |
| `rootWorkspace` | `<dataDir>/workspaces/root` | Root Bot 专用工作区目录 |
| `wsHost` | `127.0.0.1` | 本机回环 WebSocket 地址 |
| `wsPort` | `17890` | WebSocket / 本地 HTTP 端口 |
| `idleFallbackMs` | `300000` | 空闲后回到 Root；`0` 关闭 |
| `autoStartWs` | `true` | 随插件启动本地 WebSocket |
| `createRootOnStart` | `true` | 缺失时创建 Root Bot |

## 权限与数据

插件在 `dataDir` 写入 Bot 元数据、各 Bot 独立记忆和安全审计日志。WebSocket 只绑定回环地址。敏感操作会停在 `confirming`，直到批准或拒绝。请只在可信工作区使用。

## 故障排查

- **会话出现在「未分组会话」**：本插件在无法通过 `workspaceRegistry` 入组时拒绝创建会话。请确认工作区目录存在，且宿主提供 `workspaceRegistry`。
- **面板无法加载**：确认插件已启用，且 `/api/dsh-bot/status` 可访问。
- **悬浮球连不上**：先启动 `dsh-bot`，并保持 `wsHost` 为回环地址。
- **对话提示没有 DSH 模型运行时**：当前连的是独立 CLI/服务。请在 DSH 中安装插件，并从 Bot 总机、`/bot` 或 DSH 工具发消息。独立进程不托管模型。

## 开发

```bash
npm test --workspace dsh-bot
npm run build:client --workspace dsh-bot
```

WebSocket 入站命令：`user_input`、`switch_bot`、`return_root`、`barge_in`、`confirm_action`、`dispatch_task`、`check_task`、`stop_task`、`list_bots`、`ping`、`status`、`voice_telemetry`。

出站事件：`hello`、`state`、`bot`、`text_delta`、`text_done`、`tool_progress`、`confirm_request`、`confirm_resolved`、`task_update`、`task_complete`、`bots`、`status`、`pong`、`error`、`audio_level`、`interrupt`。

Mac 悬浮球说明见 [orb-mac/README.md](orb-mac/README.md)。

Mac Studio 语音引擎见 [voice-mac/README.zh.md](voice-mac/README.zh.md)。

## 许可证

MIT
