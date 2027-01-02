<p align="center">
  <img src="./icon.svg" width="56" height="56" alt="dsh-bot icon">
</p>

<h1 align="center">dsh-bot</h1>

<p align="center"><strong>First-class Bots, a text switchboard, and an optional floating orb for DeepSeek Harness.</strong></p>

<p align="center">
  <a href="package.json"><img src="https://img.shields.io/badge/version-0.1.0-4D6BFE?style=flat-square" alt="version 0.1.0"></a>
  <a href="#compatibility"><img src="https://img.shields.io/badge/DSH-0.4-4D6BFE?style=flat-square" alt="DSH 0.4"></a>
  <img src="https://img.shields.io/badge/Node-22.19%2B-2AB67B?style=flat-square" alt="Node 22.19+">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-6E7781?style=flat-square" alt="MIT License"></a>
</p>

<p align="center">English · <a href="README.zh.md">简体中文</a></p>

<p align="center">
  <img src="./assets/readme/hero.en.svg" width="100%" alt="dsh-bot: a root orb switchboard with workspace bot orbs">
</p>

## Overview

`dsh-bot` makes **Bot** a first-class DSH entity:

- One global **Root Bot** (`tier: "root"`) and one or more **workspace Bots** per directory.
- A text-first switchboard: chat, switch by id/name/alias, return to root, dispatch work, and approve sensitive actions. The Mac orb is optional.
- A right-sidebar **Bot switchboard** panel: live mini-orbs, workspace grouping, a conversation pane, a create/configure drawer, and visual confirmation cards.
- Async `dispatch_to_bot` / `check_bot_task` / `stop_bot_task`, with root callbacks and optional summary sync.
- A safety confirmation gate with an audit log.
- A local WebSocket protocol for text clients, the HTML orb preview, the Mac orb, and the Mac Studio voice engine.
- Optional local full-duplex voice (`voice-mac/`): barge-in, AI interrupt, streaming ASR/TTS, no cloud voice API.

Every Bot session is created in the owning workspace directory and attached through DSH `workspaceRegistry`. Sessions are refused rather than left in 「未分组会话」.

## Compatibility

| Component | Version |
|---|---|
| DeepSeek Harness | Verified on `0.4.0-rc.2` and `0.4.1-alpha.2` (`validate.mjs` matrix PASS; `engines.dsh` accepts both 0.4 lines) |
| Node.js | `^22.19.0 \|\| >=24.0.0` |

## Installation

```bash
npm pack --workspace dsh-bot
dsh plugin --profile desktop add ./dsh-bot-0.1.0.tgz
```

Restart DSH after install. Open the right sidebar Start page and choose **Bot switchboard**.

Without DSH, start the local server and open `http://127.0.0.1:17890/ui` for the switchboard panel or `http://127.0.0.1:17890/orb` for the pure-visual orb preview. Chat turns on that standalone server fail with a clear “no DSH model runtime” error; they do not echo the user text.

## Quick start

Real model conversations require the plugin running inside DSH, with a selected model. After install and restart:

```text
/bot help
/bot create notes /absolute/path/to/project Notes
/bot switch notes
hello
/bot dispatch notes summarize the README
/bot root
```

The Bot session is created in the owning workspace, the message is delivered with `agent.followup()`, and the plugin waits for `agent.whenIdle()` before returning the assistant text from the Session log.

Standalone CLI (registry, switchboard, UI preview; chat reports that no model runtime is available):

```bash
npm run serve --workspace dsh-bot
npm run chat --workspace dsh-bot
npx dsh-bot send "hello"
```

## Configuration

| Key | Default | Meaning |
|---|---|---|
| `dataDir` | `<profile>/dsh-bot` | Registry, memory, and audit files |
| `rootWorkspace` | `<dataDir>/workspaces/root` | Dedicated Root Bot workspace directory |
| `wsHost` | `127.0.0.1` | Loopback WebSocket bind address |
| `wsPort` | `17890` | WebSocket / local HTTP port |
| `idleFallbackMs` | `300000` | Idle time before focus returns to root; `0` disables |
| `autoStartWs` | `true` | Start the local WebSocket server with the plugin |
| `createRootOnStart` | `true` | Create the root Bot if missing |

## Permissions & data

The plugin writes bot metadata, per-bot memory, a safety audit log, and a local auth token (`local-auth.token`) under `dataDir`. The WebSocket server binds to loopback only, rejects cross-origin browser requests, and requires that token for HTTP API and WebSocket control. Same-origin `/ui` and `/orb` pages bootstrap the token automatically. Sensitive actions pause in `confirming` until approved or rejected. Use workspace Bots only in trusted directories.

## Troubleshooting

- **Sessions appear in 未分组会话**: this plugin refuses to create a DSH session unless `workspaceRegistry` can attach it. Check that the workspace directory exists and the host exposes `workspaceRegistry`.
- **UI panel cannot load**: confirm the plugin is enabled and `/api/dsh-bot/status` responds.
- **Orb cannot connect**: start `dsh-bot` and keep `wsHost` on loopback.
- **Chat says no DSH model runtime is available**: you are talking to the standalone CLI/server. Install the plugin in DSH and send the message from the Bot switchboard, `/bot`, or a DSH tool. The standalone process does not host a model.

## Development

```bash
npm test --workspace dsh-bot
npm run build:client --workspace dsh-bot
```

WebSocket commands: `user_input`, `switch_bot`, `return_root`, `barge_in`, `confirm_action`, `dispatch_task`, `check_task`, `stop_task`, `list_bots`, `ping`, `status`, `voice_telemetry`.

Outbound events: `hello`, `state`, `bot`, `text_delta`, `text_done`, `tool_progress`, `confirm_request`, `confirm_resolved`, `task_update`, `task_complete`, `bots`, `status`, `pong`, `error`, `audio_level`, `interrupt`.

Mac orb instructions: [orb-mac/README.md](orb-mac/README.md).

Mac Studio voice engine: [voice-mac/README.md](voice-mac/README.md).

Visual settings: open `/settings` on the local host, `/ui#settings`, the **设置** tab in the Bot switchboard, or **Open Settings…** from the Mac orb menu.

## License

MIT
