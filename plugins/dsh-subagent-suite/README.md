<p align="center">
  <img src="./icon.svg" width="56" height="56" alt="dsh-subagent-suite icon">
</p>

<h1 align="center">dsh-subagent-suite</h1>

<p align="center"><strong>One installation for your subagent providers and delegation routing.</strong></p>

<p align="center">
  <a href="package.json"><img src="https://img.shields.io/badge/version-0.1.0-4D6BFE?style=flat-square" alt="version 0.1.0"></a>
  <a href="#compatibility"><img src="https://img.shields.io/badge/DSH-0.4-4D6BFE?style=flat-square" alt="DSH 0.4"></a>
  <img src="https://img.shields.io/badge/Node-22.19%2B-2AB67B?style=flat-square" alt="Node 22.19+">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-6E7781?style=flat-square" alt="MIT License"></a>
</p>

<p align="center">English · <a href="README.zh.md">简体中文</a></p>

<p align="center">
  <img src="./assets/readme/hero.en.svg" width="100%" alt="dsh-subagent-suite: four subagent providers routed through the Suite hub to the delegate tool; providers are off by default">
</p>

## Overview

A unified subagent suite for DeepSeek Harness (DSH): **one installation that internally manages modular subagent providers and delegate routing**.

This suite contains **no side chat or group chat**. `dsh-sidechat-pro` remains a separate bundle; installing both provides multi-agent group chat composition.

The suite stays modular internally rather than collapsing into one giant file:

- **ProviderManager** (`lib/provider-manager.js`): manages Codex / Antigravity / Pi / ZCode adapters. All providers are **disabled by default**; only `enabled: true` loads and registers one. Codex is loaded lazily so a missing `@openai/codex` affects only Codex. An externally registered provider with the same `providerName` is reused, never registered twice.
- **Router** (`lib/router/`): ported as internal modules from `dsh-subagent-router` 0.6.2 (`delegate`, dynamic provider binding, State v3, tasks, usage, settings APIs). It still calls any registered provider through `ctx.subagents`.
- **One Client entry / settings page** (`lib/client.js`): shows suite provider health (providerName, enabled/registered/compatible/source/issue) above the router agents/routing/tasks/usage pages.
- **State API**: `GET /api/subagent-suite/state` (authenticated) returns provider and router status.
- **No implicit authorization**: installing the suite never enables external CLIs; enable them explicitly in the profile.

## Compatibility

| Dependency | Version |
|---|---|
| DeepSeek Harness | `0.4.0-rc.2` / `0.4.1-alpha.2` (`validate.mjs` matrix PASS; 0.4.1-alpha.2 fixes Cordis 4.3.1 function-plugin effect return) |
| Node.js | `^22.19.0 || >=24.0.0` |

Provider adapters and router modules are copied/adapted from the repository's MIT-licensed standalone plugins (`dsh-subagent-antigravity`, `dsh-subagent-pi`, `dsh-subagent-zcode`, `dsh-subagent-codex`, `dsh-subagent-router`). Standalone plugins remain available and are not modified.

## Installation

From the repository root:

```bash
npm pack --workspace dsh-subagent-suite
dsh plugin --profile desktop add ./dsh-subagent-suite-0.1.0.tgz
```

You can also add it via **Plugins → Add plugin** in DSH Desktop, or with `plugin_manager` `install_bundle`. **Restart DSH after installing/updating.**

### Example profile `cordis.patch.yml`

```yaml
- id: subagent-suite
  name: dsh-subagent-suite
  config:
    routerEnabled: true
    routerMode: managed # managed | external | auto; external skips the suite router
    providers:
      codex:
        enabled: false
      antigravity:
        enabled: false
      pi:
        enabled: false
      zcode:
        enabled: false
```

Set the desired `enabled` to `true` and keep that provider's original config keys (for example `model`, `command`, `mode`, `timeoutMs`; see the standalone plugin READMEs).

## Quick start

1. Install and restart DSH; open **Plugins → Subagent suite** to see provider health. Everything is disabled by default.
2. In the profile's `cordis.patch.yml`, set `enabled: true` for the providers you explicitly want, then restart.
3. Configure agent bindings and routing in the suite settings page; the main agent delegates through `delegate` and tasks/usage appear there.
4. Coexistence with standalone providers/router:
   - Existing same-name providers are reused and shown as external providers.
   - If an external router already registers `delegate`, the suite does not register a second router and reports the conflict.
   - Do not run both routers as state writers at the same time; disable the old router before enabling the suite router.

## Configuration

- `routerEnabled` (default `true`): mount the suite router.
- `routerMode`: `managed` mounts the suite router; `external` skips it; `auto` currently checks for an existing `delegate` tool.
- `providers.<id>.enabled` (default `false`): explicitly enable a provider; remaining fields are passed through.
- Codex is lazy-loaded: missing `@openai/codex` or related packages become a Codex-only issue.
- Router options keep `dsh-subagent-router` names under `config.router` (`stateFile`, `usageLedgerFile`, `agentRouterManagement`, `agentRouterAllowDelete`).

## Permissions & data

- External providers are off by default; the suite never auto-enables execution just because a CLI exists.
- Once enabled, each adapter starts its local CLI as before with its own permission model.
- `installed` and `login` may remain `unknown`: the suite never treats registered/command-present as logged-in or quota-available.
- The router keeps using `delegation-router-state.json` and the usage ledger in the profile; existing State v3 data is not rewritten automatically.
- No side-chat or group-chat code is included.

## Troubleshooting

- **Provider not registered**: confirm `providers.<id>.enabled: true` and restart; inspect the issue text.
- **Provider shown as external**: a standalone plugin owns that providerName; reuse it or disable the standalone plugin first.
- **Router inactive/conflict**: inspect router issue; with a standalone router use `routerMode: external` or disable one router.
- **Some providers fail**: adapters are isolated; check each issue and the provider CLI's own configuration.

## Development

```bash
npm test --workspace dsh-subagent-suite
npm run build:client --workspace dsh-subagent-suite
npm pack --workspace dsh-subagent-suite --dry-run
```

- Host: `lib/index.js` → `lib/provider-manager.js` + `lib/router/index.js`.
- Providers: `lib/providers/{codex,antigravity,pi,zcode}/` (modular; Codex lazy).
- Client: `src/client.jsx` + `src/providers.jsx` + reused router `src/ui.jsx`, built by `scripts/build-client.mjs`.
- Tests: `test/suite.test.mjs`.

## License

MIT. Provider/router code is reused from the same repository's MIT-licensed plugins with attribution.
