<p align="center">
  <img src="./icon.svg" width="56" height="56" alt="dsh-subagent-antigravity icon">
</p>

<h1 align="center">dsh-subagent-antigravity</h1>

<p align="center"><strong>Run the Google Antigravity CLI as a one-shot DSH subagent.</strong></p>

<p align="center">
  <a href="package.json"><img src="https://img.shields.io/badge/version-0.2.0-4D6BFE?style=flat-square" alt="version 0.2.0"></a>
  <a href="#compatibility"><img src="https://img.shields.io/badge/DSH-0.3%20%2F%200.4-4D6BFE?style=flat-square" alt="DSH 0.3 / 0.4"></a>
  <img src="https://img.shields.io/badge/Node-22.19%2B-2AB67B?style=flat-square" alt="Node 22.19+">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-6E7781?style=flat-square" alt="MIT License"></a>
</p>

<p align="center">English · <a href="README.zh.md">简体中文</a></p>

Give DeepSeek Harness 0.4 an **Antigravity subagent**: the parent model calls `subagent_antigravity`
and a fresh Google Antigravity CLI (`agy`) process works in the parent workspace with its own tools,
then returns only its final answer.

This is the **0.2.0 line** of
[PipeDream941/dsh-subagent-antigravity](https://github.com/PipeDream941/dsh-subagent-antigravity) 0.1.0,
built for both DSH `0.3.0-rc.5` and the 0.4 line from `0.4.0-alpha.1` (`engines.dsh`: `>=0.3.0-rc.5 <0.4.0-0 || >=0.4.0-alpha.1 <0.5.0-0 || >=0.4.1-alpha.1 <0.5.0-0`).
It lives at `plugins/dsh-subagent-antigravity` in
[welsione/dsh-plugins](https://github.com/welsione/dsh-plugins/tree/main/plugins/dsh-subagent-antigravity),
the monorepo that manages our DSH plugins.

## Overview

- One delegation = one fresh `agy --print --output-format stream-json` process, one turn, final answer.
  A successful result also carries a compact `Usage:` diagnostic from `result.usage` / `duration_seconds` (model, tokens, duration) which DSH appends to the completion notice. The child's reasoning, tool activity, and stderr never enter the parent conversation.
- Uses your signed-in Antigravity account, models, and tools. No separate Gemini API key.
- **No model is hard-coded by default**: the CLI chooses its own selected model. The old default
  `gemini-4-argon-medium` no longer exists in `agy` 1.6.4, so every 0.1.0 delegation failed with
  `product-error` there. Run `agy models` to see the live list (e.g. `gemini-4-neon-high`).
- Compatibility fixes in the 0.2.0 line:
  - `engines.dsh` accepts both DSH 0.3.0-rc.5 and the 0.4 minor lines
    (`>=0.3.0-rc.5 <0.4.0-0 || >=0.4.0-alpha.1 <0.5.0-0 || >=0.4.1-alpha.1 <0.5.0-0`); older manifests were
    rejected at install time by the plugin manager;
  - the stale model default was removed (`model: ''` omits `--model`);
  - cancellation and disposal follow the DSH 0.4 out-of-process seam: `dispose()` settles as `aborted`,
    timeout/process exits produce safe diagnostics, and teardown waits for the managed range;
  - local seam helpers mirror `@deepseek-ai/dsh-subagent` `0.4.0-alpha.1`: `NO_START_CAPABILITIES` no
    longer advertises the removed `outputSchema` capability, `assertUsableCwd` raises a `SubagentError`
    with code `INVALID_CWD`, and diagnostics are capped at 4096 UTF-8 bytes;
  - configuration is strictly validated with Schemastery (enums, types, timer bounds).

## Compatibility

| Component | Verified |
|---|---|
| DeepSeek Harness | `0.3.0-rc.5`: desktop-profile install and real `agy` delegation passed (verified through the legacy `/antigravity` command of the earlier router generation); `0.4.0-alpha.1` / `0.4.0-alpha.2` / `0.4.0-alpha.3` / `0.4.0-rc.1` / `0.4.0-rc.2` / `0.4.1-alpha.1` / `0.4.1-alpha.2`: pack, install, `--dump-config` layer and web profile boot smoke pass (`validate.mjs`; `0.4.0-rc.2` only changes DSH's default file-write permissions; `0.4.1-alpha.1` / `0.4.1-alpha.2` keep the subagent seam unchanged and only change Cordis internals/features this provider does not use) |
| Antigravity CLI (`agy`) | `1.6.4` on macOS; stream-json events `init` / `step_update` / `result` |
| Node.js | `^22.19.0` or `>=24.0.0` |
| Platform | macOS tested; Linux expected to work; Windows lookup is best-effort and untested |

DSH 0.2.x is not accepted by this build's `engines.dsh` (the lower bound is `0.3.0-rc.5`).

## Installation & uninstall

First make sure Antigravity CLI is installed and signed in:

```bash
agy --version   # 1.6.4 tested
agy models      # list models available to your account
agy login       # if not signed in yet
```

Install this local build (not published to npm separately). Run from the `dsh-plugins` repository root:

```bash
npm run pack:antigravity
dsh plugin --profile desktop add ./dsh-subagent-antigravity-0.2.0.tgz
```

You can also run `npm pack` inside `plugins/dsh-subagent-antigravity`.

In DSH Desktop you can also use **Plugins → Add plugin** with this local package or directory.
The installer adds `dsh-subagent-antigravity` to `dsh.profile.bundles`; after a restart or
recomposition, new model requests see the global `subagent_antigravity` tool.
There is no build step: `lib/` is the runnable entry.

Uninstall:

```bash
dsh plugin --profile desktop remove dsh-subagent-antigravity
```

Also remove `dsh-subagent-antigravity` from the profile's `dsh.profile.bundles` if it is still listed.

## Quick start

The parent model calls:

```json
{
  "name": "subagent_antigravity",
  "arguments": {
    "description": "Fix login timeout",
    "prompt": "In the workspace raise the login request timeout from 5s to 15s, run the relevant tests, and reply only with what changed and the test result."
  }
}
```

The tool returns the child task name and a completion notice arrives when it finishes. Delegation is
one-shot: no follow-up input and no resume. The `prompt` must be self-contained (paths, constraints,
acceptance criteria) because the child cannot see the parent conversation.

## Configuration

Override the `subagent-antigravity` row's `config` by id in the profile's `cordis.patch.yml`:

```yaml
- id: subagent-antigravity
  config:
    model: gemini-4-neon-high
    mode: plan
    skipPermissions: false
    timeoutMs: 900000
```

| Field | Default | Meaning |
|---|---|---|
| `providerName` | `antigravity` | `ctx.subagents` provider name; unique per layer |
| `command` | `''` | `agy` path or bare name; empty searches `PATH`, `~/.local/bin`, `/opt/homebrew/bin`, `/usr/local/bin`, etc. |
| `model` | `''` | Empty omits `--model` and keeps the CLI default; use `agy models` for live ids |
| `effort` | `''` | `''`, `none`, `low`, `medium`, `high`, `xhigh`, `max` |
| `mode` | `''` | `''`, `accept-edits`, `auto`, `plan` (`plan` is read-only) |
| `skipPermissions` | `true` | Passes `--dangerously-skip-permissions`; headless mode has no human approval channel |
| `sandbox` | `false` | Passes `--sandbox` to use the CLI's own terminal sandbox |
| `timeoutMs` | `900000` | Overall delegation budget in ms; positive and ≤ 2147483647 |
| `disposeGraceMs` | `5000` | Grace between managed termination tiers in ms |
| `env` | `{}` | Extra child environment entries (string values only) |
| `extraArgs` | `[]` | Extra CLI arguments appended verbatim for forward compatibility |

## Permissions & data

- `skipPermissions: true` is unattended: the child may edit files and run commands. Use it only in a
  trusted workspace and review `git diff` afterwards. For read-only work use `mode: plan` with
  `skipPermissions: false`; headless mode cannot prompt, so denied operations fail with category `permission`.
- The child is spawned through DSH `ctx.subprocess.spawn`: DSH scrubs inherited credentials from the
  environment, and only explicit `env` entries are added. Leave credentials to Antigravity's own login state.
- The plugin has no telemetry and does not read, log, or return credentials. Failure diagnostics include
  only fixed stage/category facts and fixed guidance; raw `result.error` and stderr never reach the parent.

## Troubleshooting

| Symptom | Fix |
|---|---|
| `Antigravity CLI (agy) was not found` | Install the official CLI, or set `command` to the absolute `agy` path |
| Diagnostic `category: auth` | Run `agy login` in a terminal; confirm `agy models` works |
| Diagnostic `category: configuration` | `model` is not in `agy models`; use a listed id or clear `model` |
| Diagnostic `category: permission` | Headless cannot approve prompts: keep `skipPermissions: true` or use `mode: plan` |
| Diagnostic `category: timeout` | Increase `timeoutMs` or split the task |
| Delegation ends with no final text | Run `npm run smoke` to verify `agy` itself works; inspect the local `agy` logs |
| Tool not visible after install | Confirm the bundle is enabled in `dsh.profile.bundles`; retry from a new request/session |

`npm run smoke` makes one tiny real `agy` request and checks for `PONG`; add `--json` for a machine report.

## Development

Run from the `dsh-plugins` repository root (the only runtime dependency is `@deepseek-ai/schemastery`):

```bash
npm install
npm test                                      # run every plugin's tests
npm run smoke -w dsh-subagent-antigravity     # real agy smoke; expects PONG
```

- `lib/index.js` — plugin entry (`name` / `inject` / `Config` / `apply`), registers the `antigravity` provider
- `lib/config.js` — Schemastery config and argv construction
- `lib/resolve.js` — locate the `agy` executable
- `lib/run.js` — NDJSON parsing, terminal mapping, timeout/cancellation/teardown
- `lib/seam.js` — minimal local copies of `@deepseek-ai/dsh-subagent` 0.4.0-alpha.1 seam helpers
- `cordis.patch.yml` — inserts the provider row and the `subagent_antigravity` tool row

Verification against DSH `0.4.0-alpha.1`: `npm test` passes (46/46 unit tests) and
`node scripts/dsh-upgrade/validate.mjs --version 0.4.0-alpha.1 --dsh <target>` passes pack, install,
bundle registration, `--dump-config` layer and web profile boot smoke. DSH `0.3.0-rc.5` also returned a real `agy` 1.6.4 answer end-to-end through the legacy `/antigravity` command of the earlier router generation.

## License & security

MIT (see [LICENSE](LICENSE)). Based on PipeDream941/dsh-subagent-antigravity (MIT), with the out-of-process
seam conventions from the official `@deepseek-ai/dsh-subagent-codex`. Antigravity and Google are trademarks
of their respective owners; this project is not affiliated with Google.
