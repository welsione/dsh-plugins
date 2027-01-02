<p align="center">
  <img src="./icon.svg" width="56" height="56" alt="dsh-model-router icon">
</p>

<h1 align="center">dsh-model-router</h1>

<p align="center"><strong>One logical ModelID, many providers, automatic failover.</strong></p>

<p align="center">
  <a href="https://www.npmjs.com/package/@welsione/dsh-model-router"><img src="https://img.shields.io/npm/v/@welsione%2Fdsh-model-router?style=flat-square" alt="npm version"></a>
  <a href="https://www.npmjs.com/package/@welsione/dsh-model-router"><img src="https://img.shields.io/npm/dm/@welsione%2Fdsh-model-router?style=flat-square" alt="npm downloads"></a>
  <img src="https://img.shields.io/badge/DSH-0.1%20%E2%80%93%200.4-4D6BFE?style=flat-square" alt="DSH 0.1 to 0.4">
  <img src="https://img.shields.io/badge/Node-%E2%89%A522-2AB67B?style=flat-square" alt="Node &gt;= 22">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-6E7781?style=flat-square" alt="MIT License"></a>
  <a href="https://awesome-dsh-plugin.com"><img src="https://awesome-dsh-plugin.com/badge.svg" alt="Awesome DSH Plugin"></a>
</p>

<p align="center">English · <a href="README.md">简体中文</a></p>

<p align="center">
  <img src="./assets/readme/hero.en.svg" width="100%" alt="dsh-model-router: one logical ModelID over multiple providers, three-tier candidate chains with automatic failover">
</p>

> Unified model routing plugin: one logical **ModelID** backed by multiple providers' equivalent models, organized into **plans** (each with three tiers `tier1/2/3`) — first-token failover with cooldown, health-aware ranking, per-candidate reasoning effort; manual per-session tier picking in the chat window, and a settings panel that **auto-saves every change** to routes and model capabilities.

## Screenshots

| Chat window · plan & manual tier picker | Settings panel · route management |
|---|---|
| ![Chat tier picker](assets/readme/screenshot-chat-tier-picker.png) | ![Settings route panel](assets/readme/screenshot-settings-panel.png) |

Left: the chat-window "plan · tier" picker — per-plan custom tier names (e.g. 穷鬼套餐: 夯 / NPC / 拉完了), click to **pick a tier manually**, and the current `provider/model + reasoning effort` shown at the bottom.
Right: the "统一模型路由" settings panel — candidate chains per plan with per-candidate **failure/success counts** (health), reasoning effort, switch stats (280 requests · 9 switches), cooldown and model-capability editing, all auto-saved.

## Overview

| Capability | One line |
|---|---|
| Multi-plan routing | Multiple plans (Route Groups) coexist, each with its own three-tier candidate chain and tier names |
| Auto failover | Pre-first-token failures (rate limit / quota / auth / network / unknown model / empty response) switch to the next candidate; the failed one enters **graded cooldown** (short for rate-limit, medium for server, long for auth) with **exponential backoff** (capped at 30 min) |
| Health-aware ranking | Sliding-window **time-decayed, error-code-weighted** scores reorder chains — recent results weigh more, server-class failures cost more than rate-limit ones; toggle off in one click |
| Three tiers + manual tier | Per-plan `tier1` light · `tier2` standard · `tier3` powerful, auto-selected by `purpose` with downgrade; per-session manual tier in the chat window |
| Reasoning effort | Per-candidate `reasoningEffort`, prechecked with a real request at save time — only host-accepted levels allowed |
| Tier names | Per-plan custom tier display names (`routes.<id>.tierNames`), click-to-rename colored capsules, synced to the chat plan menu |
| Model capability write-back | Edit custom-provider model capabilities (reasoning effort / contextWindow / maxTokens) in the panel, written back to the host `llm-pi-ai`, hot-reloaded |
| Management panel | Built-in 模型路由 card in DSH Settings with route stats / cooldown / health / capability editing, auto-save; live routing status in the chat toolbar |
| UI language | Panel copy goes through the host locale registry (`model-router` namespace) with shipped zh/en dictionaries and reload-free switching; third-party language packs can register more languages for the same namespace |
| Session safety | Recoverable route events, automatic `replayState` sanitization across providers |

## Compatibility

- `engines.dsh`: `>=0.1.5-rc.2 <0.2.0-0 || >=0.2.2-rc.5 <0.3.0-0 || >=0.3.0-rc.5 <0.4.0-0 || >=0.4.0-alpha.1 <0.5.0-0 || >=0.4.1-alpha.1 <0.5.0-0`.
- Verified in this repository against DSH `0.1.5-rc.2` / `0.2.2-rc.5` / `0.3.0-rc.5` / `0.4.0-alpha.1` / `0.4.0-alpha.2` / `0.4.0-alpha.3` / `0.4.0-rc.1` / `0.4.0-rc.2` / `0.4.1-alpha.1` / `0.4.1-alpha.2`: isolated pack, install, config loading, web-profile boot smoke and `/api/model-router/*` endpoint/settings-save checks. `0.4.0-rc.1` / `0.4.0-rc.2` / `0.4.1-alpha.1` / `0.4.1-alpha.2` passed `validate.mjs`; the plugin-facing interfaces have not changed since `0.4.0-alpha.3` (`0.4.0-rc.2` only changes DSH's default file-write permissions, and `0.4.1-alpha.1` / `0.4.1-alpha.2` only change Cordis internals unrelated to this plugin).
- Node.js ≥ 22 (React 18/19); compatible with both the 0.1.x `SettingsProvider.installSection` API and 0.2+ `SettingsForms` (exported `Config` with top-level volatile fields + profile entry id).

## Install / Uninstall

From the repository root, pack and install into the `desktop` profile (substitute your profile name when different):

```sh
npm run pack:model-router
dsh plugin --profile desktop add ./welsione-dsh-model-router-0.0.10.tgz
```

The version published on npm can also be installed directly:

```sh
dsh plugin --profile desktop add @welsione/dsh-model-router      # install
dsh plugin --profile desktop remove @welsione/dsh-model-router   # uninstall
```

After install, a 模型路由 card appears in Settings; the chat model picker becomes a plan picker with tier switching. See [docs/usage.md](docs/usage.md).

## Quick start

Open **Settings → 模型路由**, add a unified ModelID (e.g. `deepseek-v4-flash`) and configure `tier1/2/3` candidates — **any change auto-saves instantly**. Minimal config and full examples: [docs/usage.md](docs/usage.md#快速开始).

## Configuration

Visual editing for `enabled / cooldownMs / maxSwitchesPerStep / healthRanking / reasoningEffortsFallback / routes` (including per-plan `tierNames`). Full config table, `llm-pi-ai` capability write-back and panel API: [docs/usage.md](docs/usage.md#配置).

## Permissions & data

No outbound calls, no workspace file access, no telemetry, no API-key handling; runtime state is in-memory, manual tiers persist to host settings.

## Troubleshooting

Missing 模型路由 card / candidate not in catalog / auto-save failed / constant switching / session stuck at step 1 → quick checklist: [docs/usage.md](docs/usage.md#故障排查).

## Development

This plugin now lives in [welsione/dsh-plugins](https://github.com/welsione/dsh-plugins) under `plugins/dsh-model-router`. Run from the repository root:

```sh
npm run test:model-router   # unit tests (node:test, zero deps)
npm run pack:model-router   # packs welsione-dsh-model-router-0.0.10.tgz
```

Pure logic in `lib/core.mjs` + wiring in `lib/index.js` + Web UI in `lib/client.js`; compliance evidence: [docs/self-check.md](docs/self-check.md).

### Publishing a new version

Follow the workspace conventions in the repository root [README](../../README.md): update `package.json` and `CHANGELOG.md`, then run `npm publish --workspace @welsione/dsh-model-router` from the repository root when an npm release is needed (npm credentials required).

## License

MIT. Report security issues privately through the repository.
