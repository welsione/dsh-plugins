<p align="center">
  <img src="./icon.svg" width="56" height="56" alt="dsh-subagent-zcode icon">
</p>

<h1 align="center">dsh-subagent-zcode</h1>

<p align="center"><strong>Run the ZCode CLI as a one-shot DSH subagent.</strong></p>

<p align="center">
  <a href="package.json"><img src="https://img.shields.io/badge/version-0.1.0-4D6BFE?style=flat-square" alt="version 0.1.0"></a>
  <a href="#compatibility"><img src="https://img.shields.io/badge/DSH-0.3%20%2F%200.4-4D6BFE?style=flat-square" alt="DSH 0.3 / 0.4"></a>
  <img src="https://img.shields.io/badge/Node-22.19%2B-2AB67B?style=flat-square" alt="Node 22.19+">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-6E7781?style=flat-square" alt="MIT License"></a>
</p>

<p align="center">English · <a href="README.zh.md">简体中文</a></p>

Adds a **ZCode subagent** to DeepSeek Harness: the parent model calls `subagent_zcode`, a fresh ZCode CLI
(`zcode`) process works inside the parent workspace with its own models and tools, and only the final
answer returns to the parent conversation.

## Overview

- One delegation = one fresh `zcode --prompt <task> --json` process. ZCode prints one JSON result object
  at the end; the plugin returns its `response` field as the final answer.
- Reuses your existing ZCode login, model, MCP servers and tools; no separate API key or model config in DSH.
- Omits `--mode` by default, inheriting ZCode's default for `--prompt` (`yolo`). Set `mode` explicitly to
  `build`, `edit`, `plan`, `yolo` or `guarded` when desired.
- With `dsh-subagent-router` (or `dsh-subagent-suite`) the provider can be bound and delegated to through `delegate`.

## Compatibility

| Component | Verified |
|---|---|
| DeepSeek Harness | `0.3.0-rc.5`: real desktop-profile install and `subagent_zcode` delegation; `0.4.0-alpha.1` / `0.4.0-rc.2` / `0.4.1-alpha.1` / `0.4.1-alpha.2`: pack, install, `--dump-config` layer and web profile boot smoke pass (`validate.mjs`); `engines.dsh` also accepts the 0.4 lines from `0.4.0-alpha.1`, `0.4.1-alpha.1` and `0.4.1-alpha.2` |
| ZCode CLI | `0.18.4` on macOS (runtime 4.2.0); `zcode --prompt ... --json` emits one JSON object |
| Node.js | `^22.19.0` or `>=24.0.0` |
| Platforms | macOS tested; Linux expected to work; Windows lookup is best-effort and untested |

Does not support DSH 0.2.x. The CLI must support `--prompt` and `--json`.

## Installation & Uninstall

Make sure ZCode CLI works and is signed in:

```bash
zcode --version
zcode --prompt "Reply with: PONG" --json   # should print JSON containing response
zcode login                                # if not signed in yet
```

From the `dsh-plugins` repository root:

```bash
npm run pack:zcode
dsh plugin --profile desktop add ./dsh-subagent-zcode-0.1.0.tgz
```

You can also use **Plugins → Add plugin** in DSH Desktop with the local package or directory. Restart or
re-apply in the Plugins page; new model requests then see the `subagent_zcode` tool. There is no build step.

Uninstall with:

```bash
dsh plugin --profile desktop remove dsh-subagent-zcode
```

## Quick start

The parent model calls the tool directly, or delegates through `dsh-subagent-router` once the provider is bound:

```json
{
  "name": "subagent_zcode",
  "arguments": {
    "description": "Fix the login timeout",
    "prompt": "In the workspace change the login request timeout from 5s to 15s, run the relevant tests, and reply only with the changes and test results."
  }
}
```

The tool returns the child's name first; DSH delivers a completion notice to the parent when the run ends.
A delegation is one-shot and **cannot be continued or resumed**. Make `prompt` self-contained with goals,
constraints, and acceptance criteria.

## Configuration

Override the config of the `subagent-zcode` row in the profile's `cordis.patch.yml` (whole-row replacement):

```yaml
- id: subagent-zcode
  config:
    mode: guarded
    timeoutMs: 1200000
```

| Field | Default | Meaning |
|---|---|---|
| `providerName` | `zcode` | Provider name on `ctx.subagents`; pair with `zcodeProvider` in the commands plugin |
| `command` | `''` | `zcode` path or name; empty searches `PATH`, `~/.local/bin`, `/opt/homebrew/bin`, `/usr/local/bin`, etc. |
| `mode` | `''` | `''` (omit, CLI default), `build`, `edit`, `plan`, `yolo`, `guarded` |
| `timeoutMs` | `900000` | Whole-delegation timeout in ms; must be positive and ≤ 2147483647 |
| `disposeGraceMs` | `5000` | Grace for managed-range termination tiers in ms |
| `env` | `{}` | Environment values handed to `ctx.subprocess.spawn` (string values) |
| `extraArgs` | `[]` | Extra arguments appended to `zcode`, for forward compatibility |

## Permissions & data

- ZCode is an **external coding agent**: its file edits and command execution are governed by ZCode's own
  permission mode, not DSH's tool approvals. The default `--prompt` mode is `yolo` and edits without asking;
  use only trusted workspaces and review `git diff` afterwards. For a more conservative setup set
  `mode: plan`/`guarded`, keeping in mind there is no human prompt in headless mode.
- The child is started through `ctx.subprocess.spawn`; the prompt is one argv element and never passes through
  a shell. ZCode manages its own credentials, sessions and logs (`~/.zcode`); this plugin neither reads nor
  stores them.
- Only the final `response` becomes model-visible output. stderr, raw JSON errors, usernames and paths are used
  only for host-side classification and never copied into diagnostics. Diagnostics are fixed text beginning
  `Product subagent failure (product: ZCode; ...)`.

## Troubleshooting

- **`ZCode CLI (zcode) was not found`**: verify `zcode --version` in a terminal, or set `command` to an absolute
  path in the config, then reload the profile.
- **`category: auth`**: run `zcode login` in a terminal and check the account in use.
- **`category: quota` / `timeout`**: wait for quota or raise `timeoutMs`; narrow the task.
- **`category: invalid-result`**: ZCode exited 0 but `--json` output could not be parsed or `response` was empty;
  first run `zcode --prompt "Reply with: PONG" --json` in a terminal.
- **Tool missing**: verify both `subagent-zcode` and `tool-subagent-zcode` patch rows are active and no other
  layer replaced `providerName`.

## Development

```bash
npm test --workspace dsh-subagent-zcode
npm run pack:check --workspace dsh-subagent-zcode
```

`lib/` contains `config.js` (Schemastery config and argv), `resolve.js` (executable lookup), `run.js` (child
lifecycle, JSON parsing, timeout/cancel), `seam.js` (minimal self-contained out-of-process seam helpers matching
DSH), and `index.js` (provider registration). `test/fixtures/fake-zcode.mjs` simulates success and failure JSON
outputs; tests require no network or real account.

## License & security

MIT. The plugin only starts the installed `zcode` CLI; it embeds no credentials, makes no network requests, and
does not execute arbitrary shell strings. Treat its file/command permissions like running ZCode in a terminal.
