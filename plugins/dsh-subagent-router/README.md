# dsh-subagent-router (Subagent delegation)

> **0.3.0 — merged into one subagent delegation plugin**: slash commands + the `delegate` routing tool + one Ant Design settings page (**Plugins → 子智能体委派 → 设置**: routing rules / models & quota / tasks / usage).


Four explicit subagent slash commands for DeepSeek Harness: `/codex <task>`,
`/antigravity <task>`, `/zcode <task>` and `/pi <task>`. They bypass the parent model's tool-selection step and
hand the task straight to the matching registered subagent provider.

[中文](README.zh.md) | English

## Overview

- The default system prompt directs the main model to prefer `delegate` for enabled task types (built-in: planning/architecture, code review, hard debugging, second opinions, summary, extraction and boilerplate). Task types, their hints and trigger keywords can be added, edited, disabled and deleted from the settings page. The experimental **规划与评审提醒** trigger injects a lightweight reminder for built-in patterns or custom keywords without starting a subagent automatically.
- The main Agent can read and update delegation routing and task types through `delegation_router_get` / `delegation_router_update` (controlled by `agentRouterManagement`, default `manage`; deleting custom task types is off by default). Updates use a `revision` optimistic lock, atomic batch validation and support `dry_run`.
- `/codex <task>` starts the `codex` provider (registered by this repository's
  `@deepseek-ai/dsh-subagent-codex` fork) via `ctx.subagents.startActivation`.
- `/antigravity <task>` starts the `antigravity` provider (registered by
  `dsh-subagent-antigravity`).
- `/zcode <task>` starts the `zcode` provider (registered by `dsh-subagent-zcode`).
- `/pi <task>` starts the `pi` provider (registered by `dsh-subagent-pi`).
- One command starts one one-shot child run: the task text becomes its plain
  text prompt and it works in the parent session's working directory.
- The command returns immediately with a "started" message. When the child
  finishes, DSH delivers the usual subagent completion notice to the session.
- If the command is sent first from a **blank new conversation** (the hero composer),
  the plugin adds a kickoff note to that session and starts its first turn after
  the child is accepted: the session leaves the hero view, appears in the sidebar
  and gets a title immediately, so the eventual answer stays visible. An already
  started session gets no extra turn.
- It does not modify any subagent provider plugin; it only uses the public
  `commands` and `subagents` services.
- Start acknowledgement (and the blank-session kickoff) includes a model hint: Codex reads the provider `config.model` or `~/.codex/config.toml` (`model` / `model_reasoning_effort`); Antigravity reads `config.model` or the selected label in its local CLI log (falling back to "跟随 CLI 默认设置"). The hint is display-only and never changes what the provider runs.
- When the provider result carries a `Usage:` diagnostic (currently the Codex fork and Antigravity), it becomes part of the collapsed completion context; the plugin derives local ledger records from it and shows current models plus recent runs in the **用量记录** tab of the settings page (**Plugins → 子智能体委派 → 设置**). The main agent no longer echoes the raw `Usage:` line in its reply.
- The menu decoration is HMR-safe: one shared page-level wrapper survives module reloads and a newer generation replaces stale labels/icons in place.
- In the slash-command menu `/codex`, `/antigravity`, `/zcode` and `/pi` rows carry
  localized titles and the **official brand marks** (the gradient `>_` Codex blob,
  the Google Antigravity full-color symbol, the ZCode app icon white Z and the pi.dev
  three-colour logo), for example "Codex subagent", "Antigravity subagent",
  "ZCode subagent" and "Pi subagent". See `assets/README.md` for provenance: the
  Antigravity symbol comes from the [antigravity.google/press](https://antigravity.google/press)
  kit, the Codex mark from the official Codex desktop app icon, ZCode from
  `/Applications/ZCode.app`, and pi from [pi.dev/logo-auto.svg](https://pi.dev/logo-auto.svg). DSH 0.3/0.4
  only hardcodes icons and localized titles for built-in commands; this bundle's
  browser half `lib/client.js` decorates the candidate rows from
  `ctx.commandUi.candidates()` for these two host commands without changing their
  registration, argument claim, or lifecycle.

## Compatibility

| Component | Notes |
|---|---|
| DeepSeek Harness | Verified on `0.3.0-rc.5`, `0.4.0-alpha.1`, `0.4.0-alpha.2`, `0.4.0-alpha.3`, `0.4.0-rc.1`, `0.4.0-rc.2` and `0.4.1-alpha.1` (pack/install/boot smoke); `engines.dsh` covers the 0.3 line from `0.3.0-rc.5` and the 0.4 lines from `0.4.0-alpha.1` and `0.4.1-alpha.1` |
| Node.js | `^22.19.0` or `>=24.0.0` |
| Web GUI | verified on `0.3.0-rc.5`: on a new window of the real Desktop session page, typing `/code`, `/anti`, `/zco` and `/pi` shows the four decorated rows with icons |
| Providers | `/codex`, `/antigravity`, `/zcode` and `/pi` require the Codex, Antigravity, ZCode and pi subagent plugins respectively |

## Installation & Uninstall

From the `dsh-plugins` repository root:

```bash
npm pack --workspace dsh-subagent-router
dsh plugin --profile desktop add ./dsh-subagent-router-0.3.0.tgz
```

You can also add the `plugins/dsh-subagent-router` directory from the DSH
Desktop **Plugins** page. The installer adds `dsh-subagent-router` to the
profile's `dsh.profile.bundles`; once enabled, `/codex`, `/antigravity`, `/zcode` and `/pi` show
up in the slash-command list.

Uninstall:

```bash
dsh plugin --profile desktop remove dsh-subagent-router
```

> The plugin was renamed from `dsh-subagent-commands` to `dsh-subagent-router` (Unreleased). For an existing profile, remove the old package before adding the new one; the router state file `$DSH_HOME/delegation-router-state.json` is unchanged, and Cordis override row ids change from `subagent-commands` to `subagent-router`.

## Quick start

Type either line in the chat composer:

```text
/codex Plan a safe refactor for this repository and list its verification steps.
```

```text
/antigravity Independently review this implementation for edge cases and regressions.

```text
/zcode Inspect the current uncommitted changes.
```

```text
/pi Fix the failing tests and report verification.
```
```

- Text after the command name is trimmed and passed as the task; it may span
  multiple lines. Empty input shows usage and starts nothing.
- The command returns once the child is published. The result arrives through
  the normal subagent completion notice.
- Only plain-text prompts are accepted; attachments are not supported.

## Usage records

Open the **用量记录** tab of the Subagent delegation settings (**Plugins → 子智能体委派 → 设置**) to see:

- the current default model for each available provider (Codex reads `~/.codex/config.toml`; Antigravity reads its provider config or the current selection in the `agy` log);
- recent completed notices: model, total tokens, input / cache read / output / reasoning tokens, context window, account limits and duration.

The data comes from `subagent-settled` notices in Session history: the Host listens on `session/event`, parses notices carrying a `Usage:` line, and writes a local ledger (default `$DSH_HOME/subagent-usage.json`, up to 200 entries). The page reads it through the owner-only `GET /api/subagent-usage` route; nothing leaves this machine. Codex fork and Antigravity currently report usage; ZCode / pi show a model hint when config provides one and otherwise "No model information".

The ledger starts recording when this plugin is enabled; earlier notices are not backfilled. Use the Refresh button in the tab to load the latest records.

## Custom task types & Agent management

- In the **路由** tab, choose **新增任务类型** to define a name, stable ID, scope, delegation hint, trigger keywords, group and order; set primary/backup and enabled state in the routing table afterwards. Built-in task types keep their IDs, can have names/descriptions/hints/keywords edited and can be disabled, but cannot be deleted.
- Saving submits a batch of `operations` with a `revision`; if settings changed elsewhere, the API returns `REVISION_CONFLICT`, the draft stays in the page and must be retried after refreshing.
- `delegation_router_get({ task_type?, include_disabled?, include_providers? })` returns the current `revision`, task types, routes, trigger switches, permissions and optional provider registration status.
- `delegation_router_update({ expected_revision, operations, dry_run?, reason? })` is restricted to the main Agent; it supports `set_route`, `set_enabled`, `set_triggers`, `create_task_type`, `update_task_type`, `delete_task_type` and `reset_task_type`. `agentRouterManagement` accepts `off` / `read` / `routes` / `manage` (default `manage`); `routes` only allows routes and enable switches, `manage` adds task types and triggers. Deleting task types additionally requires `agentRouterAllowDelete=true`.
- `delegate({ task_type, task, provider? })` starts a routed subagent: it tries the primary provider first and falls back automatically on start failure; if the primary fails mid-run, retry the same delegation with `provider` set to the route's backup provider key. Failed settlement notices update the task state and store a safe diagnostic (for example `Product subagent failure (product: Codex; stage: turn; category: product-error)`).
- Router state lives in `$DSH_HOME/delegation-router-state.json` (schema v2, override with `stateFile`). A v1 file is backed up as `.v1.bak` before the first write; corrupt or future-version files become read-only and are never overwritten automatically.

## Configuration

| Field | Default | Meaning |
|---|---|---|
| `codexProvider` | `codex` | Subagent provider name used by `/codex` |
| `antigravityProvider` | `antigravity` | Subagent provider name used by `/antigravity` |
| `zcodeProvider` | `zcode` | Subagent provider name used by `/zcode` |
| `piProvider` | `pi` | Subagent provider name used by `/pi` |
| `usageLedgerFile` | `''` | Optional JSON path for the usage ledger; empty uses `$DSH_HOME/subagent-usage.json` |
| `stateFile` | `''` | Optional JSON path for the router state; empty uses `$DSH_HOME/delegation-router-state.json` |
| `agentRouterManagement` | `manage` | Main Agent management permission: `off` / `read` / `routes` / `manage` |
| `agentRouterAllowDelete` | `false` | Whether the main Agent may delete custom task types in `manage` mode |

Override by row id in the profile's `cordis.patch.yml` (restate both fields):

```yaml
- id: subagent-router
  config:
    codexProvider: codex
    antigravityProvider: antigravity
    zcodeProvider: zcode
    piProvider: pi
    usageLedgerFile: ''
    stateFile: ''
    agentRouterManagement: manage
    agentRouterAllowDelete: false
```

## Permissions & data

- This plugin starts no process, makes no network request and stores no credentials by itself. It writes subagent usage records to `usageLedgerFile` (default `$DSH_HOME/subagent-usage.json`) and router settings plus recent tasks (titles and task text up to 2,000 characters) to `stateFile` (default `$DSH_HOME/delegation-router-state.json`).
- Pi is no longer assumed to be a local model: whether `/pi` or its routes use local inference depends on Pi's own configuration; the plugin no longer guesses "local" from the model name or forces backups off for Pi.
- Child permissions, model and cwd policy come from the provider plugin; they
  are the same as using `subagent_codex` / `subagent_antigravity` / `subagent_zcode` /
  `subagent_pi` directly.
- Command arguments are recorded in the session log as `command/run` by the
  command registry's default `recordInput` behavior.
- The parent model does not see the command as chat input; it receives only
  the completion notice when the child finishes.
- Concurrency follows DSH's `maxActiveSubagents` limit; provider-specific
  timeouts and permissions still apply.

## Troubleshooting

- **Commands are missing**: confirm `dsh-subagent-router` is enabled in the
  profile bundles, then reload or restart DSH.
- **"没有注册名为 … 的子代理提供方"**: confirm the matching Codex, Antigravity,
  ZCode or pi provider plugin is enabled and its name matches the config.
- **`/zcode` or `/pi` reports a missing provider**: install and enable
  `dsh-subagent-zcode` / `dsh-subagent-pi`.
- **Codex returns `product-error`**: inspect recent `ERROR`/`WARN` rows in
  `~/.codex/logs_2.sqlite`; `gpt-6.3-astra` needs `@openai/codex` `0.180.0`
  in the profile (`pnpm-workspace.yaml` `overrides`).
- **No completion notice**: the creating parent session must stay online.
  Check the subagent list or host logs if the child failed or was cancelled.
- **Command from a blank new conversation stays on the welcome page**: the
  plugin adds a kickoff user message to start turn 1; if you see a
  `could not start the blank-session turn` warning, check that the `agents`
  service is available.
- **Child name conflict**: retry; names have a random suffix and rarely clash.

## Development

```bash
npm test --workspace dsh-subagent-router
```

Tests use a fake `ctx` and isolated temporary state files and never launch a real child. `lib/index.js` is the runtime entry; the settings page source is `src/ui.jsx` and `npm run build:client` regenerates `lib/client.js` after edits. Add a provider command by extending `SPECS` and `Config` in `lib/index.js`.

## License & security

MIT — see [LICENSE](LICENSE). The plugin embeds no secrets, reads no
credential files, and only calls DSH's public services.
