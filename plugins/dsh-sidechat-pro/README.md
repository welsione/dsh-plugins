<p align="center">
  <img src="./icon.svg" width="56" height="56" alt="dsh-sidechat-pro icon">
</p>

<h1 align="center">dsh-sidechat-pro</h1>

<p align="center"><strong>Native side chat and multi-agent group chat in the right sidebar.</strong></p>

<p align="center">
  <a href="package.json"><img src="https://img.shields.io/badge/version-0.2.0-4D6BFE?style=flat-square" alt="version 0.2.0"></a>
  <a href="#compatibility"><img src="https://img.shields.io/badge/DSH-0.4-4D6BFE?style=flat-square" alt="DSH 0.4"></a>
  <img src="https://img.shields.io/badge/Node-22.19%2B-2AB67B?style=flat-square" alt="Node 22.19+">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-6E7781?style=flat-square" alt="MIT License"></a>
</p>

<p align="center">English · <a href="README.zh.md">简体中文</a></p>

<p align="center">
  <img src="./assets/readme/hero.en.svg" width="100%" alt="dsh-sidechat-pro: a native side chat beside the main conversation, with @member and @main mentions and a read-only main-conversation snapshot">
</p>

## Overview

A **Side chat Pro** plugin for DeepSeek Harness (DSH) that genuinely reuses the native Chat UI:

- **Native chat UI with a dedicated side composer**: the right-sidebar tab renders the host `conversation.content` factory (embedded variant, fixed Chat view), so messages, reasoning, tool steps, timings, token usage, and the message action strip match the main conversation. Only the side chat takes over its own composer; the main conversation keeps the native input area.
- **Live main-conversation context**: before each side-chat model request, the Host reads the latest main-conversation messages and builds a read-only reference snapshot injected only into that request. It never enters the side Session log and never changes the main log.
- **Send directly to main conversation**: each finalized assistant reply in the side chat gets a **Send to main chat** action. It submits the reply as a user message to the source main conversation (`queue` mode) and wakes the main Agent.
- **One entry**: the right-sidebar Start page has only one **Side chat** card; it creates or reopens the single unified tab for the current main conversation and replaces the Start tab.
- **Persistent and bound**: one side conversation per main conversation (`origin: 'side'`, `parentSession` pointing to the main Session). It is hidden from the left session list; closing the tab keeps the Session, and the Start card reopens it.
- **One unified conversation window with automatic direct/group switching**: the window header keeps only basic management for already-added members. Choosing from the `@` menu or typing `@provider` auto-adds members; the same side-chat message area and dedicated composer remain in use. **ACP participants run only when explicitly @-mentioned**; with no recognized @, messages go only to direct providers in the room in parallel through `delivery: 'caller'` (ACP members never join broadcasts); if the room contains only ACP members, plain messages fall back to the side assistant. `@main`/`@主会话` also adds the main conversation as a participant. The Host aggregates results into one labelled assistant message written back to the same side Session without sending anything to the real main conversation. Stop cancels the whole turn; send-to-main and restart recovery remain available. Main context is off by default and can be enabled with a header checkbox for subsequent messages in that room.
- **Private ACP (sidechat only)**: `@pi`, `@codex`, `@zcode`, and `@agy` (`@antigravity` also maps to `agy`) run through a private ACP executor: Pi via the `pi-acp` adapter, Codex via `@agentclientprotocol/codex-acp`, Agy via native `agy acp`, and ZCode via the plugin's ACP bridge invoking `zcode --prompt … --json`. These ACP participants are **not registered on global `ctx.subagents`** and exist only in the sidechat `@` menu and Room; main conversations, ordinary plugin settings, and other plugins cannot see them. ACP never participates in no-@ broadcasts, and same-named direct providers are replaced by their ACP versions in sidechat. The ACP permission callback is `allow` (children may execute their own tools), so use this in trusted environments only.
- **@ members and @ main session (sidechat only)**: the side-chat composer's `@` menu lists room members, **unadded ACP participants**, other installed compatible direct providers, and a **Main session** candidate; it no longer shows DSH's built-in `@file`/`@session`/`@plugin` references. Picking an unadded provider adds it to the room immediately and inserts `@alias`; manually typing `@provider` and sending also auto-adds it. Picking Main session inserts `@主会话`. Host routing uses those mentions: mentioned members alone are targeted; `@main` alone runs only the main participant; multiple mentions run in parallel. `@main` works in direct mode even without any group members. Each `@main` starts a one-shot local DSH agent with a main-conversation snapshot and the main session's current model (preferring `spawn` under the side Session; falling back to `fork` under the main Session when spawn is unavailable). Its reply is labelled **主会话** and aggregated with member replies in the side Session; no user message is sent to or written into the real main conversation.
- **One side Session and dedicated composer**: direct and group modes share the same `sidechatpro-*` side Session, native Chat message area, and dedicated side-chat composer; there is no separate group textarea or message list. The composer reuses DSH's native input state and submission pipeline, retaining drafts, send, and Stop, but takes over only `sidechatpro-*` sessions; main conversations keep the native input area. Room members, run records, and the context switch live in `sidechat-pro-rooms.json` in the profile; aggregated assistant messages become part of the side Session history. A single `prepareCall` wrapper remains. Group execution only depends on the DSH subagent service and does not statically bind a specific Provider plugin.

- **`$` file candidates with Host path parsing (first phase)**: typing `$` in the side-chat composer lists files/directories in the current sidechat workspace through DSH's `fileReferences` remote. Picking one inserts `$path` or `$"path with spaces"` (directories keep a trailing `/` for drill-down). The Host parses file-reference ranges and passes paths as metadata only to explicitly selected Agents or the main participant; it does not read file contents, and `@` inside a file path never participates in Agent routing. Unclosed quotes and empty paths are rejected on send; canonical `@[...](dsh-session:…)` session references are rejected in sidechat with a hint to use `@main` or `@主会话`. Main conversations are unaffected.
- **Composer MVP scope**: the dedicated composer rebuilds text input, send/Stop, draft persistence, IME-safe Enter, the `@` menu, and `$` file candidates. Native toolbar features such as attachments, the `/` command menu, and model selection are not rebuilt yet.

## Compatibility

| Dependency | Version |
|---|---|
| DeepSeek Harness | `0.4.0-rc.2` / `0.4.1-alpha.2` (`validate.mjs` matrix PASS) |
| Node.js | `^22.19.0 || >=24.0.0` |

Uses DSH 0.4.0-rc.2 client contracts (`SessionProvider`, `conversation.content`, `conversation.composer`, `conversation.chat.assistant-actions`, `sidebar.right.tab.guide.entry`, `remote.fileReferences`, `ctx.llm.prepareCall`).

## Installation

From the repository root, pack and install into the `desktop` profile:

```bash
npm pack --workspace dsh-sidechat-pro
dsh plugin --profile desktop add ./dsh-sidechat-pro-0.2.0.tgz
```

You can also choose `plugins/dsh-sidechat-pro` via **Plugins → Add plugin** in DSH Desktop, or let an agent install it with `plugin_manager` `install_bundle`. **Restart DSH after installing/updating** so the browser bundle loads.

The private ACP runtime dependencies `@agentclientprotocol/sdk@1.4.0`, `pi-acp@0.0.36`, and `@agentclientprotocol/codex-acp@2.18.0` are declared in the plugin `package.json`; when linking from source, run `npm install` at the repository root first. The machine also needs executable, signed-in `pi`, `zcode`, and `agy` CLIs; the Codex adapter bundles a compatible Codex dependency. A participant whose CLI is missing is marked unavailable, omitted from the `@` menu, and reported in Host logs.

> Disable or remove other side-chat plugins (`dsh-sidechat`, `@deepseek-ai/dsh-client-ui-sidechat`, `dsh-side-chat`) first to avoid duplicate Start cards or `/side` command conflicts.

## Quick start

1. Restart DSH and open any non-empty main conversation.
2. Open the right sidebar, switch to the **Start** page, and click the **Side chat** card. The side-chat tab opens (created on first use, restored afterwards).
3. Ask in the side-chat composer. The main conversation is sent to the model as read-only reference context with each side request; newer main messages are re-read on the next side question.
4. After a side reply finishes, click **Send to main chat** in its action strip. The reply is queued as a user message in the main conversation and wakes the main Agent.
5. For group chat/ACP: type `@` in the same side-chat composer and pick `pi`, `codex`, `zcode`, or `agy` (unadded ACP participants are added to the room automatically), or type `@pi` directly. You can also pick/type `@主会话` (`@main`) to make the main session reply through a one-shot local agent. **ACP participants run only when explicitly @-mentioned**; sending with no @ goes only to direct providers in the room, or back to the side assistant when the room contains only ACP members. The Host aggregates all replies as one labelled assistant message in the same side Session. Use the **Stop** button to cancel the whole turn. Enable **Include main conversation context (read-only snapshot)** when needed. Added members appear as header chips; remove them with × to return plain messages to the side assistant. Type `$` to open workspace file candidates and insert a path.

> Direct and group modes reuse the same native Chat message area and side-chat composer; main conversations keep the native input area, and group chat has no separate custom form. One group question appears as one assistant message containing each member's result.

## Sidechat composer (MVP)

- Only `sidechatpro-*` sessions are taken over through the `conversation.composer` session chain; main conversations keep the native input area.
- `@` lists only room members, unadded ACP/direct participants, and the main session; `$` lists only files/directories in the current sidechat workspace.
- Send, draft persistence, and Stop continue to use DSH's native `inputActions` and session cancel; Enter submission is IME-safe (checks both `isComposing` and `keyCode === 229`).
- File references are currently parsed as paths and passed as path metadata only; the Host does not read file contents automatically. Unclosed quotes, empty paths and canonical `@[...](dsh-session:…)` session references are rejected in sidechat, and `@` inside file paths never participates in Agent routing. Automatic file-content loading and permission policy are deferred.
- Attachments, the `/` command menu, and model selection are not rebuilt yet; group mode still sends text only to subagents.

## Agent group chat

- There is only one sidebar tab and one Start card; direct vs group mode is decided automatically by whether the current room has members. There is no separate **Agent group** Start entry.
- Members join the room when explicitly picked from the `@` menu or when `@provider` is present in a sent message; the header keeps only chips for added members (× removes) and the context switch, with no separate **Available providers** button row. `@member-alias` targets only the mentioned members (multiple mentions are allowed); `@main`/`@主会话` alone runs only the main participant; mentioning both members and main runs them in parallel. **ACP participants accept explicit @ only and never receive no-@ broadcasts**; with no recognized @, messages go only to direct providers in the room, or back to the side assistant when the room has only ACP members. A mention must be followed by whitespace or common punctuation, so file references such as `@pi/` and `@pi.svg` do not trigger subagents.
- `@main` is answered by a one-shot local DSH agent: it prefers the `spawn` provider with the side agent as parent, a read-only main-conversation snapshot, and `agentOptions` overriding the main session's current model; without `spawn` it falls back to `fork` under the main agent, inheriting the main conversation's completed history. Its reply is labelled **主会话** and aggregated with member replies. It never triggers the real main Agent or writes a user message into the main conversation; the local child does leave a Subagents catalog record (under the side Session for spawn, under the main Session for the fork fallback).
- Sidechat members prefer private ACP participants (`pi`, `codex`, `zcode`, `agy`) plus the remaining one-shot direct providers from `ctx.subagents` (`continuable !== true && typeof start === 'function'`); same-named direct providers (`pi`, `codex`, `zcode`, `antigravity`) are shadowed by their ACP versions in sidechat, and continuable providers are not supported in group chat. ACP services run only on explicit @ and are never registered as global providers.
- One group room per main conversation. Members and run records persist in the profile; completed side-session messages survive restarts, and leftover running states become `unknown` and are never re-executed automatically.
- Each participant run times out after 5 minutes; the side-chat composer Stop cancels the whole turn. A failed participant appears with a failure note in the aggregated reply; resend the question to retry. Mentions inside Agent replies never trigger other Agents.
- Main context is off by default; enable the header checkbox to attach a read-only snapshot to subsequent group messages in that room. The snapshot is never written to the room log.
- Group mode currently forwards text only; the Sidechat Composer MVP has not rebuilt attachment intake, so files cannot currently be picked or dropped as attachments in the sidechat composer (file paths can still be inserted through `$` candidates; the Host parses and forwards paths as metadata without reading file contents).
- ACP participants run in fresh child processes; their ACP permission requests are auto-answered with `allow`, so children may use their own configured tools. Direct-provider permission behavior remains owned by each provider plugin. Members must be added explicitly.

## Configuration

No configuration. Fixed limits:

- Main-conversation snapshot total: 24000 characters
- Per message in the snapshot: 6000 characters (head/tail kept when exceeded)
- One persistent side conversation per main conversation
- Private ACP participants: `pi`, `codex`, `zcode`, `agy`; the ACP permission callback is fixed to `allow`

## Permissions & data

- The side Session is created through the normal Agent lifecycle and inherits the main conversation's working directory, Agent preset, and model selection at creation time. The Sidechat Composer MVP has not rebuilt the model picker, so the model cannot currently be switched directly from the side chat.
- The side Session lives in the same DSH session store as the main Session; its log contains only side messages, tool steps, and usage—no main-conversation copy and no injected snapshot.
- In group mode each member is a one-shot external subagent activation; the Host writes the aggregated results back as one assistant message in the same side Session, while member run details and the context switch stay in the room file.
- Private ACP participants are independent child processes that inherit the current Host environment (including each CLI's login/credential environment) and the sidechat working directory; their final text is written back to the side Session. The ACP permission callback is `allow`, so children may execute tools according to their own configuration; use this in trusted environments and control permissions in the external CLIs.
- Snapshots exist only in the model request copy sent to the current provider; they are never written to session events.
- `$` paths produced by the sidechat composer are passed as plain path metadata to explicitly selected Agents or the main participant; the plugin Host does not read or upload file contents. Sidechat rejects canonical `@session` references, while the main conversation keeps its native reference behavior.
- **Send to main chat** submits an ordinary user message to the parent main Session and wakes its Agent, producing a visible user message and a normal model call (and token usage) there.
- The side Session does not appear in the left session list and does not modify the main Session's title, statistics, or membership; workspace file edits share the same working directory as the main conversation.

## Troubleshooting

- **No Side chat card on Start**: confirm the plugin is enabled and DSH was restarted; the Start guide renders entries for the current Session. Check the Plugins page for load errors.
- **Clicking the card does nothing / errors**: inspect the DevTools Console for `[dsh-side-chat-pro]` logs; confirm the Host row `dsh-side-chat-pro` is active and restart DSH if needed.
- **Send to main chat is missing**: it appears only on finalized assistant replies inside the side chat created by this plugin (side Session id starts with `sidechatpro-`, `origin: 'side'`).
- **Send failed**: confirm the parent main Session still exists and is not archived/deleted; empty assistant text is not sent; check Console error details.
- **Side chat does not see main context**: main snapshots are read while the main Session is live/open; open the main conversation first if it is cold.

## Development

```bash
npm test --workspace dsh-sidechat-pro
npm pack --workspace dsh-sidechat-pro --dry-run
```

Implementation: `lib/index.js` (Host: side Session creation/restore, request-time snapshot injection, sidechat input validation/rejection, routing side-session model requests to parallel participants while members exist and returning their aggregated text as the native assistant reply, RPC), `lib/group.js` (Host: group room, private ACP and direct-provider routing, parallel runs, persistence, waiting for settled results), `lib/input-syntax.js` (Host: pure parser and validation for `$` file references, `@` mentions and canonical session references), `lib/acp.js` (sidechat-only private ACP participant catalog and command resolution), `lib/acp-client.js` (private ACP client/session/cancellation/process cleanup), `lib/acp-zcode-bridge.js` (ZCode ACP bridge), `lib/client.js` (Client: the single Start card, unified tab, native Chat message area, a dedicated side-chat-only Composer (for `sidechatpro-*` sessions: `@` member menu, `$` file candidates, native `inputActions` send/draft/Stop), header member management, @ menu and context switch, send-to-main action), `test/snapshot.test.mjs` / `test/group.test.mjs` / `test/client-smoke.test.mjs` / `test/native-route.test.mjs` / `test/acp.test.mjs` / `test/input-syntax.test.mjs`. Snapshot injection is adapted from MIT-licensed community plugins (YuanX1a0/dsh-side-chat, rannyrjjy/dsh-sidechat); native sidebar tab/Start page wiring follows the official `dsh-client-ui-sidechat` 0.4.0-rc.2 patterns.

## License

MIT
