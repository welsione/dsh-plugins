# dsh-emobile-desk

An e-mobile **chat client + follow-up desk** inside DeepSeek Harness: browse chats, read messages and type to send from the right sidebar, while following private/group chats with incremental catch-up, tracking issues, keeping your speaking-style profile, and sending replies from an **editable in-conversation reply card** after you confirm.

## Overview

The `emobile_*` MCP tools still perform individual reads and writes. This plugin adds the cross-turn memory and safe workflow around them:

- **Followed chats** — private chats (`uid:<uid>`) and groups (`group_id`), optionally linked to a Jira key.
- **Incremental catch-up** — `emobile_desk_catchup` returns only messages newer than each chat's watermark, deduplicating same-second messages by msgid. Watermarks advance only when the history scan completed; truncated scans never advance.
- **Open issues** — track items as `pending-reply`, `waiting-feedback`, or `resolved`.
- **Speaking-style profile** — saved text is injected into the system prompt and must be followed when drafting replies.
- **In-conversation reply card** — `emobile_desk_reply_card` renders a card at the end of the current assistant turn. Edit each message directly, then press **Send** on the card. Messages are sent in order; the first failure stops the run; uncertain deliveries are never retried automatically and wait for your "Delivered / Not delivered" confirmation.
- **Chat client (Messages tab)** — chat list (search, All/Unread/Followed filters, pinned first, last-message preview, unread badge); bubbles with history paging (load earlier), 2.6s incremental refresh of the open chat, sender names in groups and date separators; **inline images and downloadable file cards**; composer sends text and attachments (Enter sends, Shift+Enter newline, IME-safe, per-chat drafts, failed-send preservation); **@ member picker** with search in groups; **reply** action with a reply preview bar; **Search messages** mode (last 30 days via server index, click a result to open the chat and highlight the message) and an **AI assistant** menu in the chat header (summarize / extract action items / draft a reply) that sends a request to a chosen DSH conversation (the main/current session or another auxiliary session). Single pane on narrow panels, two panes (list + chat) when expanded/fullscreen.
- **Right-sidebar "e-mobile Desk" panel** — Messages / Follow-up tabs; the Follow-up tab shows followed chats and sync times, open issues, recent drafts, style profile status.
- **Send guard** — with the default config, model calls to `emobile_send_message`, `emobile_forward_messages` and `emobile_recall_message` are denied; only your action in the Messages composer or the reply card sends.

## Compatibility

- DeepSeek Harness `>=0.4.0-rc.2 <0.5.0-0 || >=0.4.1-alpha.2 <0.5.0-0` (matrix verified on `0.4.0-rc.2` / `0.4.1-alpha.2`)
- Node.js ^22.19.0 or >=24.0.0
- A local [emobile-cli](https://github.com/welsione/emobile-cli) checkout (auto-detected in common locations, or set `emobileCliPath`)
- EMobile10 desktop client running and signed in
- Last verified: 2026-12-31

## Install / Uninstall

```sh
npm run pack:emobile-desk
dsh plugin --profile desktop add ./dsh-emobile-desk-0.13.0.tgz
# uninstall
dsh plugin --profile desktop remove dsh-emobile-desk
```

Once published to npm, `dsh plugin --profile desktop add dsh-emobile-desk` works too. Restart DSH Desktop after installation.

## Quick start

1. Tell the agent: "Follow group 1798077605707001964 and my direct chat with 邓茜茜 for CLOUD-15492."
2. Ask "what's new?" — the agent calls `emobile_desk_catchup` and summarizes; screenshots, forwarded records and older context still come from the emobile MCP tools.
3. Ask it to draft a reply — it loads the style profile (or builds one with `emobile_get_style`), then calls `emobile_desk_reply_card`. The card appears at the end of the reply.
4. Edit the text in the card and press **Send (N)**. Statuses update per message: sent, failed, or uncertain.
5. As replies arrive, the agent updates issues with `emobile_desk_issues`; ask "what's still open" for a summary.
6. Open the right-sidebar **e-mobile Desk** entry from the guide page: the **Messages** tab is the default — pick a chat to read and type in the composer (Enter sends); switch to **Follow-up** for followed chats/issues/drafts/style.

### Chat client (V1.5) notes and limits

- **Local read state**: opening a chat and being at the bottom records a local read watermark in `emobile-desk-state.json` (`imRead`). Reading here does not mark items read in e-mobile; the official unread counts stay independent. List badges use the official `unread_count` only until a local read exists, then a local new-message dot.
- **Freshness**: the open chat polls increments every 2.6s (from the latest timestamp, deduped by msgid); the chat list polls every 15s and on window focus. There is no WebSocket push; expect 2–3s latency.
- **Flows tab**: browse flow to-do / done / mine / all (total count, title search, paging); open a flow for details (status, current node, creator, department, submitted time, template); "Open in browser" opens the flow page with your local OA session. Read-only: approve or reject in the e-mobile client.
- **AI "Help me handle"**: use the hover action on a message or the multi-select toolbar button to open a processing panel: choose steps (search similar past issues / link or log an issue / draft a reply / log time when done) and the target DSH session (main or any auxiliary session). The selected messages (time, sender, text, msgid) are sent as a structured request to that session: the agent summarizes facts, possible causes, evidence, missing information and next steps; optionally searches history, links an issue with sourceKey/sourceMsgid, drafts a reply card for your confirmation, and deduplicates then logs time with issue_hours_list/issue_hours_save. No e-mobile message is sent or forwarded automatically. Issue rows can now open their source conversation and highlight the source message; open-chat requests are consumed once so refreshing the session list no longer snaps back to an earlier chat.
- **Issue time log (merged from the former standalone Time log plugin)**: a right-sidebar **Hours** tab (this-month / today totals, day groups, add a record, edit/delete) and the left-sidebar **Time log** global page (same monthly timeline for focused review), in Chinese and English; the initial month defaults to the latest month that has records. The ledger stays a separate v1 `issue-hours.json` file (0600, atomic writes, incrementing revision); on first enable it copies the legacy plugin's `plugin-data/.../issue-hours.json` byte-for-byte into the profile directory without touching the old file, so rollback stays possible. Agent tools keep their original names and shapes: `issue_hours_list`, `issue_hours_save`, `issue_hours_delete`; the existing AGENTS.md auto-logging rule and the daily 19:00 schedule keep working unchanged.
- **Proactive alerts & persistent watching**: the host polls the session list and new messages read-only every `watchPollSec` (default 20s), reusing emobile-cli's read-only watch logic (never marks read, never writes to e-mobile). A bell button in the panel header shows the unread alert count; the alert panel lists recent alerts (with @me marks), toggles desktop notifications, offers Check now and Mark all read; clicking an alert opens the chat and marks it read; new alerts can raise a system desktop notification (toggleable; clicking it opens the chat). First run only records watermarks (no backlog); alerts and watermarks are kept in `emobile-desk-watch.json` in the profile directory (0600, latest 100).
- **Supported**: colleague search (name / pinyin / department / title; index covers shared groups, existing chats and recent contacts) that can start a new private chat; group member list with search; 1:1 and group text/image/file viewing and sending (20MB attachment limit), history paging, chat search/filters, pinned/muted/unread fields, group @ member picker (inserts `@Name`, includes **All members**; explicit mentions are resolved via resolveMentions; plain `@Name` in the text is auto-upgraded), reply and quote modes with preview bar, recall of your own group messages (hover Recall + confirmation, own messages only), message search (server index, last 30 days; global search scans up to 24 readable recent chats and returns up to 50 hits; clicking opens the chat and highlights the message; per-chat search accepts a key), AI assistant menu (summarize / extract action items / draft a reply; choose the main (current) session or any auxiliary DSH session as the target; queues the request through that session's service; never sends e-mobile messages), "Help me handle" for a message or a multi-select (similar past issues, source-linked issues, reply draft, time logging; target main or auxiliary session; never sends e-mobile messages), message forward (hover Forward → pick a readable target chat); multi-select batch forwarding one by one (header select toggle → choose messages → Forward selected); selected messages can also be sent to a DSH chat ("Send to DSH chat" → pick the main or an auxiliary session; the selected messages with timestamps, senders and content are delivered as context, never sent to e-mobile); each alert has an "Ask agent to follow up" button (sends the chat context to the current main conversation; never sends e-mobile messages automatically); click a group member in the member panel to open a private chat; emoji picker in the composer (inserts at caret); follow-up panel actions to Open a chat, Unfollow, or Mark an issue resolved; own messages right-aligned.
- **Flow/notification system sessions** (approvals, CCs, check-in, system assistants; no peer, `key=null`) cannot be paged as chat history: they are labelled "Notification", sorted after chattable sessions, and clicking shows a read-only pane with the last preview, unread count and an explanation; service accounts (e.g. eteams assistant) are labelled "Service" and read-only.
- **Not yet**: merged forward (packaged chat-record cards; emobile-cli's 15917 merged payload only covers group→group and is not live-verified, so the UI offers one-by-one batch forwarding only), full contacts directory (index covers shared groups/chats/recent contacts only, no company-wide search), group management (create/rename/kick), flow approval actions (no safe approval write API found in emobile-cli or the protocol; the Flows tab stays read-only — approve/reject in the e-mobile client), notification-thread message history (system sessions with fuser.uid=0 return 1016 for both 15103 and 15302, so the read-only preview stays). List previews still show a text placeholder for images/files (the chat shows image bubbles and file cards); video/voice show a name placeholder. Images are shown at original resolution without client-side compression. AI actions require an on-screen conversation and a responsive main agent; they only queue a request and never send e-mobile messages automatically.
- A failed send keeps the text and shows the error; uncertain delivery asks you to refresh and confirm instead of auto-retrying.

### Tools

| Tool | Purpose |
|---|---|
| `emobile_desk_status` | Followed chats and watermarks, open issues, draft summaries, style status, bridge availability |
| `emobile_desk_follow` | Add / remove / list followed chats (stable key: `uid:<uid>` or group `group_id`) |
| `emobile_desk_catchup` | Incremental new messages for followed chats; supports `advance:false` preview and `days` look-back |
| `emobile_desk_issues` | Issue list / add / update |
| `emobile_desk_style` | Get / save the speaking-style profile |
| `emobile_desk_reply_card` | Create the in-conversation reply card (1–10 messages); a new card supersedes unfinished cards for the same chat |
| `issue_hours_list` | List time-log records (shared ledger), optionally filtered by `from`/`to` dates; returns count and total hours |
| `issue_hours_save` | Create (no id) or update (with id) a time record; original `requester/date/summary/hours` arguments unchanged |
| `issue_hours_delete` | Delete a record by id (only for confirmed duplicates or mistakes) |

## Configuration

| Field | Default | Meaning |
|---|---|---|
| `emobileCliPath` | `''` | emobile-cli directory; auto-detects `EMOBILE_CLI_PATH`, `/Volumes/Data/coding/rea/emobile-cli`, `~/emobile-cli`, `~/.emobile-cli` |
| `stateFile` | `''` | State file; defaults to `emobile-desk-state.json` in the current profile directory |
| `initialLookbackDays` | `3` | Look-back days for a chat without a watermark (1–30) |
| `maxMessagesPerCatchup` | `80` | Max messages returned per chat per catch-up call (1–300) |
| `sendGapMs` | `600` | Delay between consecutive messages (0–5000 ms) |
| `guardModelSend` | `true` | Deny model-initiated `emobile_send_message` / `forward_messages` / `recall_message` calls; sending is user-confirmed in Messages or the reply card |
| `injectStylePrompt` | `true` | Inject workflow rules and the style profile into the system prompt |
| `watchEnabled` | `true` | Persistent read-only watch: poll new messages on a timer and produce alerts |
| `watchPollSec` | `20` | Poll interval in seconds (10–300) |
| `hoursEnabled` | `true` | Enable the merged issue time log (ledger, three `issue_hours_*` tools, Hours tab and global page) |
| `hoursFile` | `''` | Time-log ledger path; empty uses `issue-hours.json` in the profile directory |

Override by row id in the profile's `cordis.patch.yml`:

```yaml
- id: emobile-desk
  config:
    emobileCliPath: /path/to/emobile-cli
```

## Permissions & data

- **Time-log ledger**: `issue-hours.json` in the profile directory (or `hoursFile`), mode 0600, directory 0700, atomic replace; stores each record's date, requester, summary, hours and timestamps. On first enable, if the target is absent and the legacy standalone ledger exists under `plugin-data/.../issue-hours.json`, it is validated and copied byte-for-byte first without deleting old data; the disabled legacy plugin can still be restored from backup for rollback.
- **State** lives in `emobile-desk-state.json` under the profile directory (or `stateFile`): mode 0600, atomic replace. It stores follows, watermarks (time + msgids), issues, style text, and up to 80 recent drafts. Chat history and attachments are not cached.
- **e-mobile access** goes through the local emobile-cli modules; credentials stay in EMobile10's local state and are never stored by this plugin.
- **Local HTTP** under `/api/emobile-desk/*` (state, drafts, chat/flow/notify endpoints, and hours endpoints `/hours`, `/hours/save`, `/hours/delete`) requires the Owner session plus same-origin and a CSRF header. Headless compositions simply skip these routes. Messages render as plain text (React-escaped), never as HTML; attachments are proxied with authorization (media verifies session/msgid/fileid), uploads are capped at 20MB, and images are fetched as blobs in the browser without exposing local paths or credentials.
- **Local read state and drafts**: `imRead` stores per-chat read timestamps and same-second msgids in the same 0600 state file and is never reported to e-mobile; composer drafts live in browser localStorage keyed by chat.
- **Send** happens only when you click the button in the card. Message texts are shown to the model as tool results, so keep confidential content out of followed chats if that matters to you.
- **Network**: only emobile-cli talks to your e-mobile server.

## Troubleshooting

- **emobile-cli unavailable** — verify `bin/emobile.mjs` and `lib/live.mjs` exist, set `emobileCliPath`, and run `node <dir>/bin/emobile.mjs sessions`.
- **Not signed in / ETEAMSID expired** — reopen and sign in to EMobile10, then retry.
- **Model send rejected** — expected with the send guard; ask for a reply card and send from it.
- **Card not visible** — wait for the answer to finish; the card renders at the turn tail. Refresh, or ask the agent to regenerate it.
- **Send button disabled** — an uncertain item needs Delivered / Not delivered confirmation, a send is in progress, or the draft is superseded / fully sent.
- **Corrupt state file** — startup fails with a clear error rather than overwriting the file; fix or move the JSON away.

## Development

```sh
npm test
npm run build:client
node ~/.agents/skills/dsh-plugin-developer/scripts/check.mjs .
node ~/.agents/skills/dsh-plugin-developer/scripts/test.mjs . --expect-marker "dsh-emobile-desk.*plugin ready"
```

## License & security

MIT. The plugin never sends automatically and never changes e-mobile read state. Report security issues privately via the repository issues.

Icon notice: the plugin icon and the e-mobile mark inside the UI come from the local EMobile10 desktop client (Weaver e-mobile's official app icon, `EMobile10.app/Contents/Resources/icons/logo_512.png`, resized to a 256px PNG). They only identify the e-mobile service this plugin integrates with. The e-mobile name and icon belong to Weaver; this project is not affiliated with Weaver. Confirm you have the right to use the mark before redistributing publicly.

## Changelog

See `CHANGELOG.md`.

## Logo

<p align="center">
  <img src="./assets/emobile-icon.png" width="96" alt="Official e-mobile icon (Weaver e-mobile)">
</p>

The icon is Weaver e-mobile's official application icon from the local EMobile10 client; see License & security.
