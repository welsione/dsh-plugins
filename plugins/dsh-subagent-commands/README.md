# dsh-subagent-commands

Two explicit subagent slash commands for DeepSeek Harness: `/codex <task>` and
`/antigravity <task>`. They bypass the parent model's tool-selection step and
hand the task straight to the matching registered subagent provider.

[中文](README.zh.md) | English

## Overview

- `/codex <task>` starts the `codex` provider (registered by the official
  `@deepseek-ai/dsh-subagent-codex` bundle) via `ctx.subagents.startActivation`.
- `/antigravity <task>` starts the `antigravity` provider (registered by
  `dsh-subagent-antigravity`).
- One command starts one one-shot child run: the task text becomes its plain
  text prompt and it works in the parent session's working directory.
- The command returns immediately with a "started" message. When the child
  finishes, DSH delivers the usual subagent completion notice to the session.
- It does not modify any subagent provider plugin; it only uses the public
  `commands` and `subagents` services.
- In the slash-command menu `/codex` and `/antigravity` rows carry localized titles
  and line icons (for example "Codex subagent", "Antigravity subagent"). DSH 0.3/0.4
  only hardcodes icons and localized titles for built-in commands; this bundle's
  browser half `lib/client.js` decorates the candidate rows from
  `ctx.commandUi.candidates()` for these two host commands without changing their
  registration, argument claim, or lifecycle.

## Compatibility

| Component | Notes |
|---|---|
| DeepSeek Harness | Verified on `0.3.0-rc.5`, `0.4.0-alpha.1`, `0.4.0-alpha.2`, `0.4.0-alpha.3` and `0.4.0-rc.1` (pack/install/boot smoke); `engines.dsh` covers the 0.3 line from `0.3.0-rc.5` and the 0.4 line from `0.4.0-alpha.1` |
| Node.js | `^22.19.0` or `>=24.0.0` |
| Web GUI | the client half uses the `dsh-client-ui-commands` candidate and `dsh-client-locale` locale interfaces on `0.3.0-rc.5`; it entered the client module graph after re-enabling the bundle, and the menu face appears after a page reload or reopening the `/` menu |
| Providers | `/codex` requires the Codex subagent plugin; `/antigravity` requires the Antigravity subagent plugin |

## Installation & Uninstall

From the `dsh-plugins` repository root:

```bash
npm pack --workspace dsh-subagent-commands
dsh plugin --profile desktop add ./dsh-subagent-commands-0.1.0.tgz
```

You can also add the `plugins/dsh-subagent-commands` directory from the DSH
Desktop **Plugins** page. The installer adds `dsh-subagent-commands` to the
profile's `dsh.profile.bundles`; once enabled, `/codex` and `/antigravity` show
up in the slash-command list.

Uninstall:

```bash
dsh plugin --profile desktop remove dsh-subagent-commands
```

## Quick start

Type either line in the chat composer:

```text
/codex Plan a safe refactor for this repository and list its verification steps.
```

```text
/antigravity Independently review this implementation for edge cases and regressions.
```

- Text after the command name is trimmed and passed as the task; it may span
  multiple lines. Empty input shows usage and starts nothing.
- The command returns once the child is published. The result arrives through
  the normal subagent completion notice.
- Only plain-text prompts are accepted; attachments are not supported.

## Configuration

| Field | Default | Meaning |
|---|---|---|
| `codexProvider` | `codex` | Subagent provider name used by `/codex` |
| `antigravityProvider` | `antigravity` | Subagent provider name used by `/antigravity` |

Override by row id in the profile's `cordis.patch.yml` (restate both fields):

```yaml
- id: subagent-commands
  config:
    codexProvider: codex
    antigravityProvider: antigravity
```

## Permissions & data

- This plugin starts no process, makes no network request and stores no
  credentials by itself.
- Child permissions, model and cwd policy come from the provider plugin; they
  are the same as using `subagent_codex` / `subagent_antigravity` directly.
- Command arguments are recorded in the session log as `command/run` by the
  command registry's default `recordInput` behavior.
- The parent model does not see the command as chat input; it receives only
  the completion notice when the child finishes.
- Concurrency follows DSH's `maxActiveSubagents` limit; provider-specific
  timeouts and permissions still apply.

## Troubleshooting

- **Commands are missing**: confirm `dsh-subagent-commands` is enabled in the
  profile bundles, then reload or restart DSH.
- **"没有注册名为 … 的子代理提供方"**: confirm the matching provider plugin is
  enabled and its provider name matches the config.
- **Codex returns `product-error`**: inspect recent `ERROR`/`WARN` rows in
  `~/.codex/logs_2.sqlite`; `gpt-6.3-astra` needs `@openai/codex` `0.180.0`
  in the profile (`pnpm-workspace.yaml` `overrides`).
- **No completion notice**: the creating parent session must stay online.
  Check the subagent list or host logs if the child failed or was cancelled.
- **Child name conflict**: retry; names have a random suffix and rarely clash.

## Development

```bash
npm test --workspace dsh-subagent-commands
```

Tests use a fake `ctx` and never launch a real child. `lib/index.js` is the
runtime entry; there is no build step. Add a provider command by extending
`SPECS` and `Config` in `lib/index.js`.

## License & security

MIT — see [LICENSE](LICENSE). The plugin embeds no secrets, reads no
credential files, and only calls DSH's public services.
