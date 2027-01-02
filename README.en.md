<p align="center">
  <img src="./assets/logo.svg" width="96" height="96" alt="dsh-plugins logo">
</p>

<h1 align="center">dsh-plugins</h1>

<p align="center">
  <strong>A plugin collection for DeepSeek Harness</strong><br>
  Subagents, model routing, multimodal tools and side chat — all in one place for DSH.
</p>

<p align="center">
  <a href="https://github.com/deepseek-ai/deepseek-harness"><img src="https://img.shields.io/badge/DSH-Plugin%20Collection-4D6BFE?style=flat-square" alt="DSH Plugin Collection"></a>
  <img src="https://img.shields.io/badge/Node-%5E22.19%20%7C%20%3E%3D24-2AB67B?style=flat-square" alt="Node ^22.19 or >=24">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-6E7781?style=flat-square" alt="MIT License"></a>
</p>

<p align="center">
  English · <a href="README.md">简体中文</a>
</p>

<p align="center">
  <img src="./assets/readme/hero.en.svg" width="100%" alt="dsh-plugins: a collection of DeepSeek Harness plugins, with a prompt hub connected to subagent, routing, multimodal, side chat and suite modules">
</p>

**dsh-plugins** is a growing collection of independently installable plugins for DeepSeek Harness (DSH): coding subagents, delegation routing, model routing, multimodal bridging and side chat. Every plugin is a standalone Cordis bundle that can be installed on its own, while the repository tests them together and migrates them automatically as DSH evolves.

## Plugins

| Plugin | Version | Type | What it does |
|---|---|---|---|
| <img src="plugins/dsh-subagent-codex/icon.svg" width="28" height="28" align="center" alt=""> [dsh-subagent-codex](plugins/dsh-subagent-codex/README.md) | `0.4.0-rc.1-dsh.1` | Subagent | Fork of the official Codex provider: discovers a host Codex CLI (falling back to bundled 0.180.0 when compatible), and appends model, tokens, context window, account limits and duration to completion notices |
| <img src="plugins/dsh-subagent-antigravity/icon.svg" width="28" height="28" align="center" alt=""> [dsh-subagent-antigravity](plugins/dsh-subagent-antigravity/README.md) | `0.2.0` | Subagent | Runs the Google Antigravity CLI (`agy`) as a one-shot coding subagent with your existing login, models and tools |
| <img src="plugins/dsh-subagent-zcode/icon.svg" width="28" height="28" align="center" alt=""> [dsh-subagent-zcode](plugins/dsh-subagent-zcode/README.md) | `0.1.0` | Subagent | Runs the ZCode CLI (`zcode`) as a one-shot coding subagent with your existing login, models, MCP servers and tools |
| <img src="plugins/dsh-subagent-pi/icon.svg" width="28" height="28" align="center" alt=""> [dsh-subagent-pi](plugins/dsh-subagent-pi/README.md) | `0.1.0` | Subagent | Runs the pi CLI as a one-shot coding subagent with your `~/.pi` login, models and extensions |
| <img src="plugins/dsh-subagent-router/icon.svg" width="28" height="28" align="center" alt=""> [dsh-subagent-router](plugins/dsh-subagent-router/README.md) | `0.6.2` | Delegation routing | Bind any registered provider and route tasks across stable instances with pre-start fallback; four-tab settings page, task and usage records, and constrained main-agent management |
| <img src="plugins/dsh-model-router/icon.svg" width="28" height="28" align="center" alt=""> [dsh-model-router](plugins/dsh-model-router/README.en.md) | `0.0.10` | Model routing | One logical ModelID over multiple providers: three-tier candidate chains, pre-first-token failover, health ranking and cooldowns |
| <img src="plugins/dsh-mmx-bridge/icon.svg" width="28" height="28" align="center" alt=""> [dsh-mmx-bridge](plugins/dsh-mmx-bridge/README.en.md) | `1.0.10` | Multimodal bridge | One `mmx_bridge` tool for MiniMax modalities: vision, image generation, video, speech, music, covers, web search and quota checks |
| <img src="plugins/dsh-sidechat-pro/icon.svg" width="28" height="28" align="center" alt=""> [dsh-sidechat-pro](plugins/dsh-sidechat-pro/README.md) | `0.2.0` | Side chat | Native side chat in the right sidebar: automatic direct/group switching, `@member` and `@main` routing, a read-only main-conversation snapshot, and send-to-main replies |
| <img src="plugins/dsh-subagent-suite/icon.svg" width="28" height="28" align="center" alt=""> [dsh-subagent-suite](plugins/dsh-subagent-suite/README.md) | `0.1.0` | Subagent suite | One installation for the Codex / Antigravity / Pi / ZCode providers and `delegate` routing; providers are off by default, with one unified settings page |
| <img src="plugins/dsh-bot/icon.svg" width="28" height="28" align="center" alt=""> [dsh-bot](plugins/dsh-bot/README.md) | `0.1.0` | Bot switchboard | First-class root and workspace Bots: text chat and switching, async delegation, safety confirmation, local WebSocket, sidebar orb panel, optional Mac orb, and a local full-duplex voice engine |

Every plugin ships a bilingual README; switch languages from the top of each document. Compatibility, configuration, permissions, uninstall steps and troubleshooting live in those READMEs. Everything under `plugins/*` is automatically covered by `npm test` and the DSH auto-upgrade workflow.

## Choose a plugin

- **You just need one coding subagent** → install the matching `dsh-subagent-codex` / `dsh-subagent-antigravity` / `dsh-subagent-zcode` / `dsh-subagent-pi`.
- **You want tasks routed across multiple subagents** → `dsh-subagent-router` plus the providers above, or `dsh-subagent-suite` to manage all adapters and routing at once.
- **You want one model ID to fail over across providers** → `dsh-model-router`.
- **You want a text-only model to see, draw, speak or generate video** → `dsh-mmx-bridge`.
- **You want a native side chat, or a multi-agent group chat with `@` routing** → `dsh-sidechat-pro`.
- **You want a root / workspace Bot switchboard, or an optional floating orb** → `dsh-bot`.

> `dsh-sidechat-pro` discovers providers dynamically through `ctx.subagents`, so it works with the standalone subagent plugins or with `dsh-subagent-suite`.

## Quick start

You need DSH and Node.js (the repository develops on `^22.19.0` or `>=24.0.0`; see each README for plugin-specific compatibility). Run the commands below from the repository root. `desktop` is used as the example profile — swap in your own profile name.

**From DSH Desktop**: open **Plugins → Add plugin** and pick `plugins/<plugin-directory>` or a packed `.tgz`.

**From the command line**:

```bash
npm pack --workspace <package-name>              # build the .tgz
dsh plugin --profile desktop add ./<package-name>-<version>.tgz
```

`<package-name>` is the npm package name (usually the directory name under `plugins/`). Restart DSH when prompted after installing or updating. `dsh-mmx-bridge` and `@welsione/dsh-model-router` are published on npm, so they can also be installed directly with `dsh plugin --profile desktop add <package-name>`.

<details>
<summary><strong>Pack-and-install shortcuts for every plugin</strong> (desktop profile)</summary>

```bash
npm run pack:antigravity    && dsh plugin --profile desktop add ./dsh-subagent-antigravity-0.2.0.tgz
npm run pack:codex          && dsh plugin --profile desktop add ./deepseek-ai-dsh-subagent-codex-0.4.0-rc.1-dsh.1.tgz
npm run pack:zcode          && dsh plugin --profile desktop add ./dsh-subagent-zcode-0.1.0.tgz
npm run pack:pi             && dsh plugin --profile desktop add ./dsh-subagent-pi-0.1.0.tgz
npm run pack:subagent-router && dsh plugin --profile desktop add ./dsh-subagent-router-0.6.2.tgz
npm run pack:model-router   && dsh plugin --profile desktop add ./welsione-dsh-model-router-0.0.10.tgz
npm run pack:mmx-bridge     && dsh plugin --profile desktop add ./dsh-mmx-bridge-1.0.10.tgz
npm run pack:sidechat-pro   && dsh plugin --profile desktop add ./dsh-sidechat-pro-0.2.0.tgz
npm run pack:subagent-suite && dsh plugin --profile desktop add ./dsh-subagent-suite-0.1.0.tgz
```

</details>

- **Delegation**: after installing `dsh-subagent-router`, bind registered providers and configure routes in **Plugins → Subagent delegation → Onboard agent** (or use the unified settings page of `dsh-subagent-suite`). The router delegates only through `delegate`, registers no legacy slash commands, and never reads legacy state.
- **File and command permissions**: by default external subagents may modify files and run commands on their own — use them in trusted workspaces ([Antigravity](plugins/dsh-subagent-antigravity/README.md#permissions--data) · [ZCode](plugins/dsh-subagent-zcode/README.md#permissions--data) · [pi](plugins/dsh-subagent-pi/README.md#permissions--data)).
- **Side chat**: after restarting DSH, open any non-empty main conversation and click the **Side chat** card on the right-sidebar Start page.

## Auto-upgrade

<p align="center">
  <img src="./assets/readme/flow.svg" width="100%" alt="DSH auto-upgrade flow: release → detect → migrate → gates → merge">
</p>

[DSH Upgrade](.github/workflows/dsh-upgrade.yml) checks the `latest`, `next` and `alpha` channels of `@deepseek-ai/dsh` every 6 hours. For every plugin under `plugins/*` (including future additions) it updates `engines.dsh`, lets a DSH headless upgrade agent read the upgrade guide and migrate the plugin, verifies the result with `npm test` and an isolated boot, then opens and merges a PR into `main`. Failures open an issue and pause retries for that version.

- Run history: [`state.json`](scripts/dsh-upgrade/state.json) · [Actions logs](https://github.com/welsione/dsh-plugins/actions/workflows/dsh-upgrade.yml) · [Upgrade PRs](https://github.com/welsione/dsh-plugins/pulls?q=is%3Apr+%22support+DSH%22) · [Failure issues](https://github.com/welsione/dsh-plugins/issues?q=is%3Aissue+%22dsh-upgrade%22)
- Plugin changelogs live in each `CHANGELOG.md`. For OpenCode Go multi-key configuration, GitHub App identity, manual retries and local commands, see the [DSH auto-upgrade guide](docs/dsh-auto-upgrade.md).

## Development

```bash
npm install   # install all workspace dependencies
npm test      # all plugin tests + upgrade-script tests
```

- Per-plugin tests and packs: `npm run test:<name>` / `npm run pack:<name>` — see [package.json](package.json) and each plugin README for the complete list.
- `npm run smoke:antigravity` makes a real `agy` call (expects `PONG`, requires a login) and is not part of `npm test`.
- For new-plugin conventions, pre-commit checks, versioning and the CI template, see [CONTRIBUTING.md](CONTRIBUTING.md) and the [unified CI template](docs/github-actions-ci.yml) (not enabled yet).

## Credits & license

- `dsh-subagent-antigravity`: MIT fix-up of [PipeDream941/dsh-subagent-antigravity](https://github.com/PipeDream941/dsh-subagent-antigravity) 0.1.0; the [standalone fork](https://github.com/welsione/dsh-subagent-antigravity) preserves the upstream relationship and PRs, while new features and fixes live in this repository.
- `dsh-subagent-codex`: fork of the official `@deepseek-ai/dsh-subagent-codex` 0.4.0-rc.1; host-CLI discovery and the `Usage:` diagnostic are maintained here.
- `dsh-subagent-zcode`, `dsh-subagent-pi`, `dsh-subagent-router`, `dsh-subagent-suite`: new in this repository. The suite reuses the repository's MIT-licensed provider and router modules internally; the standalone plugins remain available. The suite contains no side chat or group chat.
- `dsh-model-router`: originally [welsione/dsh-model-router](https://github.com/welsione/dsh-model-router), now merged here; MIT, npm package `@welsione/dsh-model-router`.
- `dsh-mmx-bridge`: originally [welsione/dsh-mmx-bridge](https://github.com/welsione/dsh-mmx-bridge), now merged here; MIT, npm package `dsh-mmx-bridge`.
- `dsh-sidechat-pro`: new in this repository. Request-time snapshots were inspired by the MIT-licensed community plugins [YuanX1a0/dsh-side-chat](https://github.com/YuanX1a0/dsh-side-chat) and [rannyrjjy/dsh-sidechat](https://github.com/rannyrjjy/dsh-sidechat); native sidebar/Start-page integration follows the official `@deepseek-ai/dsh-client-ui-sidechat` 0.4.0-rc.2.

The repository is licensed under the [MIT License](LICENSE). Each plugin directory keeps its own `LICENSE` and upstream attribution. The Codex, Antigravity, ZCode and pi names and icons belong to their respective owners (the ZCode icon comes from the ZCode app, and the pi icon from the official pi.dev logo); logos and first-party plugin icons drawn for this repository are provided under MIT with the repository.
