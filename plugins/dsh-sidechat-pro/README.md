# dsh-sidechat-pro

English | [中文](README.zh.md)

## Overview

A **Side chat Pro** plugin for DeepSeek Harness (DSH) that genuinely reuses the native Chat UI:

- **Native UI**: the right-sidebar tab renders the host `conversation.content` factory (embedded variant, fixed Chat view), so the composer, reasoning, tool steps, timings, token usage, and message action strip match the main conversation.
- **Live main-conversation context**: before each side-chat model request, the Host reads the latest main-conversation messages and builds a read-only reference snapshot injected only into that request. It never enters the side Session log and never changes the main log.
- **Send directly to main conversation**: each finalized assistant reply in the side chat gets a **Send to main chat** action. It submits the reply as a user message to the source main conversation (`queue` mode) and wakes the main Agent.
- **Entry on the right-sidebar Start page**: a **Side chat** card creates or reopens the side conversation tab for the current main conversation and replaces the Start tab.
- **Persistent and bound**: one side conversation per main conversation (`origin: 'side'`, `parentSession` pointing to the main Session). It is hidden from the left session list; closing the tab keeps the Session, and the Start card reopens it.

## Compatibility

| Dependency | Version |
|---|---|
| DeepSeek Harness | `0.4.0-rc.2` (`engines.dsh: >=0.4.0-rc.2 <0.5.0-0`) |
| Node.js | `^22.19.0 || >=24.0.0` |

Uses DSH 0.4.0-rc.2 client contracts (`SessionProvider`, `conversation.content`, `conversation.chat.assistant-actions`, `sidebar.right.tab.guide.entry`, `ctx.llm.prepareCall`).

## Installation

From the repository root, pack and install into the `desktop` profile:

```bash
npm pack --workspace dsh-sidechat-pro
dsh plugin --profile desktop add ./dsh-sidechat-pro-0.1.0.tgz
```

You can also choose `plugins/dsh-sidechat-pro` via **Plugins → Add plugin** in DSH Desktop, or let an agent install it with `plugin_manager` `install_bundle`. **Restart DSH after installing/updating** so the browser bundle loads.

> Disable or remove other side-chat plugins (`dsh-sidechat`, `@deepseek-ai/dsh-client-ui-sidechat`, `dsh-side-chat`) first to avoid duplicate Start cards or `/side` command conflicts.

## Quick start

1. Restart DSH and open any non-empty main conversation.
2. Open the right sidebar, switch to the **Start** page, and click the **Side chat** card. The side-chat tab opens (created on first use, restored afterwards).
3. Ask in the native side-chat composer. The main conversation is sent to the model as read-only reference context with each side request; newer main messages are re-read on the next side question.
4. After a side reply finishes, click **Send to main chat** in its action strip. The reply is queued as a user message in the main conversation and wakes the main Agent.

## Configuration

No configuration. Fixed limits:

- Main-conversation snapshot total: 24000 characters
- Per message in the snapshot: 6000 characters (head/tail kept when exceeded)
- One persistent side conversation per main conversation

## Permissions & data

- The side Session is created through the normal Agent lifecycle and inherits the main conversation's working directory, Agent preset, and model selection at creation time (the model can still be switched in the side composer).
- The side Session lives in the same DSH session store as the main Session; its log contains only side messages, tool steps, and usage—no main-conversation copy and no injected snapshot.
- Snapshots exist only in the model request copy sent to the current provider; they are never written to session events.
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

Implementation: `lib/index.js` (Host: side Session creation/restore, request-time snapshot injection, RPC), `lib/client.js` (Client: Start card, sidebar tab, native Chat view, send-to-main action), `test/snapshot.test.mjs`. Snapshot injection is adapted from MIT-licensed community plugins (YuanX1a0/dsh-side-chat, rannyrjjy/dsh-sidechat); native sidebar tab/Start page wiring follows the official `dsh-client-ui-sidechat` 0.4.0-rc.2 patterns.

## License

MIT
