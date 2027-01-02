<p align="center">
  <img src="./icon.svg" width="56" height="56" alt="dsh-subagent-pi icon">
</p>

<h1 align="center">dsh-subagent-pi</h1>

<p align="center"><strong>Run the pi CLI as a one-shot DSH subagent.</strong></p>

<p align="center">
  <a href="package.json"><img src="https://img.shields.io/badge/version-0.1.0-4D6BFE?style=flat-square" alt="version 0.1.0"></a>
  <a href="#compatibility"><img src="https://img.shields.io/badge/DSH-0.3%20%2F%200.4-4D6BFE?style=flat-square" alt="DSH 0.3 / 0.4"></a>
  <img src="https://img.shields.io/badge/Node-22.19%2B-2AB67B?style=flat-square" alt="Node 22.19+">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-6E7781?style=flat-square" alt="MIT License"></a>
</p>

<p align="center">English · <a href="README.zh.md">简体中文</a></p>

Adds a **Pi subagent** to DeepSeek Harness: the parent model calls `subagent_pi`, a fresh
[pi](https://pi.dev) CLI process works in the parent workspace with its own models and tools, and only the
final answer returns to the parent conversation.

## Overview

- One delegation = one fresh `pi --print --mode json --no-session -- <task>` process. The plugin reads the
  strict JSONL event stream, settles at `agent_settled`, and returns the last non-empty assistant text.
- Reuses pi's own `~/.pi` login, model catalog and extensions. By default no model is specified, so pi's
  currently selected model is used.
- Passes `--no-session` by default, so the run is ephemeral and does not enter pi's session history. Set
  `ephemeral: false` to keep pi's normal persisted session for this one-shot `--print` run.
- With `dsh-subagent-router` (or `dsh-subagent-suite`) the provider can be bound and delegated to through `delegate`.

## Compatibility

| Component | Verified |
|---|---|
| DeepSeek Harness | `0.3.0-rc.5`: real desktop-profile install and `subagent_pi` delegation; `0.4.0-alpha.1` / `0.4.0-rc.2` / `0.4.1-alpha.1` / `0.4.1-alpha.2`: pack, install, `--dump-config` layer and web profile boot smoke pass (`validate.mjs`); `engines.dsh` also accepts the 0.4 lines from `0.4.0-alpha.1`, `0.4.1-alpha.1` and `0.4.1-alpha.2` |
| pi CLI | `1.11.0` on macOS; `--print --mode json` JSONL includes `turn_end` / `agent_settled` |
| Node.js | `^22.19.0` or `>=24.0.0` |
| Platforms | macOS tested; Linux expected to work; Windows lookup is best-effort and untested |

Does not support DSH 0.2.x. The pi CLI must support `--print`, `--mode json` and `--no-session`.

## Installation & Uninstall

Make sure the pi CLI works with an available model/credential:

```bash
pi --version
pi -p "Reply with four letters: PONG" --mode json   # should end with agent_settled
pi auth check --json                                # inspect credential status
```

From the `dsh-plugins` repository root:

```bash
npm run pack:pi
dsh plugin --profile desktop add ./dsh-subagent-pi-0.1.0.tgz
```

You can also use **Plugins → Add plugin** in DSH Desktop with the local package or directory. Restart or
re-apply in the Plugins page; new model requests then see the `subagent_pi` tool. There is no build step.

Uninstall with:

```bash
dsh plugin --profile desktop remove dsh-subagent-pi
```

## Quick start

The parent model calls the tool directly, or delegates through `dsh-subagent-router` once the provider is bound:

```json
{
  "name": "subagent_pi",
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

Override the config of the `subagent-pi` row in the profile's `cordis.patch.yml` (whole-row replacement):

```yaml
- id: subagent-pi
  config:
    model: "magpie/opencode-go/deepseek-v4.1-flash"
    thinking: high
    timeoutMs: 1200000
```

| Field | Default | Meaning |
|---|---|---|
| `providerName` | `pi` | Provider name on `ctx.subagents`; pair with `piProvider` in the commands plugin |
| `command` | `''` | `pi` path or name; empty searches `PATH`, `~/.local/bin`, `/opt/homebrew/bin`, `/usr/local/bin`, etc. |
| `model` | `''` | Optional `--model` pattern or `provider/id`; empty uses pi's configured default model |
| `provider` | `''` | Optional `--provider <name>` (requires `model`) |
| `thinking` | `''` | Optional `--thinking`: `''` (omit), `off`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max` |
| `ephemeral` | `true` | Pass `--no-session` (do not save a pi session); false omits the flag |
| `timeoutMs` | `900000` | Whole-delegation timeout in ms; must be positive and ≤ 2147483647 |
| `disposeGraceMs` | `5000` | Grace for managed-range termination tiers in ms |
| `env` | `{}` | Environment values handed to `ctx.subprocess.spawn` (string values) |
| `extraArgs` | `[]` | Extra arguments appended to `pi` (before `--` and the task text) |

## Permissions & data

- pi is an **external coding agent**: its tools (bash, edit, write, …) run with the child process's system
  permissions and are not governed by DSH tool approvals or a DSH sandbox. Use only trusted workspaces. pi
  project-trust options can be passed through `extraArgs`, e.g. `extraArgs: ['--approve']`.
- Ephemeral runs are the default (`--no-session`). pi's credentials, settings, extensions and logs stay under
  its own control (`~/.pi`); this plugin never reads or stores them. With `ephemeral: false` (or extra flags
  such as `--continue`) persistence is controlled by pi.
- The child is started through `ctx.subprocess.spawn`; the prompt follows `--` as one argv element and never
  passes through a shell.
- Only the final assistant text becomes model-visible output. System messages, tool-call arguments, stderr and
  raw error strings from the event stream are not echoed to the parent; diagnostics are fixed text beginning
  `Product subagent failure (product: Pi; ...)` and never contain those raw contents.

## Troubleshooting

- **`pi CLI (pi) was not found`**: verify `pi --version` in a terminal, or set `command` to an absolute path,
  then reload the profile.
- **Exit code 127**: usually `#!/usr/bin/env node` cannot find node. Ensure the PATH seen by DSH includes node,
  or set `command` to a working pi entry.
- **`category: auth`**: run `pi auth login <provider>` in a terminal or configure the model; check readiness with
  `pi auth check --json`.
- **`category: configuration`**: check `model`/`provider`/`thinking` against `pi --list-models`.
- **`category: quota` / `timeout`**: wait for quota or raise `timeoutMs`; narrow the task.
- **`category: invalid-result`**: pi finished but the last assistant message had no text; verify the same model
  in a terminal first.

## Development

```bash
npm test --workspace dsh-subagent-pi
npm run pack:check --workspace dsh-subagent-pi
```

`lib/` contains `config.js` (Schemastery config and argv), `resolve.js` (executable lookup), `run.js` (JSONL
parsing, event state, timeout/cancel), `seam.js` (minimal self-contained out-of-process seam helpers matching
DSH), and `index.js` (provider registration). `test/fixtures/fake-pi.mjs` simulates success, multi-turn tool
use, failures and retry failures in the JSONL protocol; tests require no network or real account.

## License & security

MIT. The plugin only starts the installed `pi` CLI; it embeds no credentials, makes no network requests, and
does not execute arbitrary shell strings. Treat its file/command permissions like running pi in a terminal.
