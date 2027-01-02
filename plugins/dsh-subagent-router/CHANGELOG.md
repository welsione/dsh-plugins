# Changelog

All notable changes to this project are documented in this file.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org).

## [Unreleased]

### Verified

- Audited against DSH `0.4.1-alpha.2` (no plugin code change): alpha2 changes Cordis internals (`fiber.inject` getter, function-effect dispatch, symbol hosts), session `before-append`, workspace deletion precondition and unrelated Host/Client features; the router's Host services (`subagents`, `tools`, `systemPrompt`), events (`session/event`, `agent/pre-step`, `subagent/*`) and client `slots`/`plugins.bundle.config` registration are unchanged and compatible. `npm test` passes; `validate.mjs` passes on all five matrix versions (`0.3.0-rc.5`, `0.4.0-alpha.1`, `0.4.0-rc.2`, `0.4.1-alpha.1`, `0.4.1-alpha.2`), and alpha2 startup logs confirm the router activates.

## [0.6.2] - 2026-12-30

### Changed

- Route primary/backup selectors are now single-line and show only the official Provider icon + Agent name. Registration/verification status remains on the 接入 Agent page instead of repeating under every route row.
- Package version is `0.6.2`; README install/pack references updated.

### Verified

- `npm test --workspace dsh-subagent-router`: 39/39 passed.
- `npm run test:upgrade`: 19/19 passed.
- `node scripts/dsh-upgrade/validate.mjs --version 0.4.0-rc.2 --dsh <DSH CLI> --only dsh-subagent-router`: pack, isolated-profile install, bundle registration, config layer and web boot smoke passed on real DSH 0.4.0-rc.2.


## [0.6.1] - 2026-12-30

### Changed

- Route selector labels now show only the truthful Agent status; the model is appended only when reported, removing the repeated “· 未上报” suffix from every dropdown option.
- Agent cards, route selectors and task/usage cells now show official provider icons for Codex, Antigravity, ZCode and Pi (matched by `providerName`); unknown Providers keep the initials fallback.
- Package version is `0.6.1`; README install/pack references updated.

### Verified

- `npm test --workspace dsh-subagent-router`: 39/39 passed.
- `npm run test:upgrade`: 19/19 passed.
- `node scripts/dsh-upgrade/validate.mjs --version 0.4.0-rc.2 --dsh <DSH CLI> --only dsh-subagent-router`: pack, isolated-profile install, bundle registration, config layer and web boot smoke passed on real DSH 0.4.0-rc.2.


## [0.6.0] - 2026-12-30

### Added

- **Main-Agent agent management**: in `agentRouterManagement=manage` mode the main Agent can now call `delegation_agent_update` to bind a registered Provider, rename, enable/disable, change `allowMainAgentRouting`, and remove an unreferenced instance when `agentRouterAllowDelete=true`. Binding still validates Provider registration/compatibility before writing.
- The main Agent can bind with `allow_main_agent_routing=true` and configure routes in the next revision through `delegation_router_update`, enabling end-to-end automatic subagent setup without a separate onboarding job.
- `delegation_router_get.permissions` now reports `canManageAgents` and `canRemoveAgents`.

### Changed

- The Agent empty state no longer shows the long manual-instructions paragraph, and the Routing tab no longer shows the blue “尚未接入可参与路由的子智能体” guidance banner.
- Settings-page and tool share one agent-operation path and revision rules; Owner HTTP APIs require Owner + CSRF, while main-Agent tools require the manage mode and a root Agent.
- Package version is `0.6.0`; READMEs, locales, plan addendum and test coverage updated for main-Agent auto-configuration.

### Verified

- `npm test --workspace dsh-subagent-router`: 39/39 passed (including main-Agent bind/authorize/route, management permission boundaries and allowDelete removal gating).
- `npm run test:upgrade`: 19/19 passed.
- `npm run build:client --workspace dsh-subagent-router`: client bundle built.
- `node scripts/dsh-upgrade/validate.mjs --version 0.4.0-rc.2 --dsh <DSH CLI> --only dsh-subagent-router`: pack, isolated-profile install, bundle registration, config layer and web boot smoke passed on real DSH 0.4.0-rc.2.


## [0.5.0] - 2026-12-30

### Breaking

- **Legacy compatibility removed**: the plugin no longer detects, mentions or imports the old shared `$DSH_HOME/delegation-router-state.json`, and no longer imports `$DSH_HOME/subagent-usage.json`. Old shared files are left untouched but ignored.
- Removed v1/v2 state migration, `.v1.bak`/`.v2.bak` migration backups, migration conflict handling, legacy import actions/endpoints and legacy usage import.
- Removed legacy Provider config fields (`codexProvider`, `antigravityProvider`, `zcodeProvider`, `piProvider`), legacy command presets, `/codex`, `/antigravity`, `/zcode`, `/pi` slash commands, their command-menu decorations/locales, and legacy brand icon assets.
- State accepts **schema v3 only**. An old-schema state file in the current profile enters the read-only `unsupported` state with its bytes untouched; it is never migrated or overwritten.
- Agent model display now comes only from that instance's reported Usage data and shows “未上报 / Not reported” until reported; local Codex/AGY config and log probing is removed.

### Changed

- The plugin is dynamic-only: bind registered Providers under **接入 Agent**, route to stable `agentId`s, and delegate through the `delegate` tool. The client only registers the plugin settings page (`inject: ['slots']`) and loads React/ReactDOM from the host module table.
- Package metadata and locales were cleaned (0.5.0, no legacy keywords/client injectors/assets, `prepack` rebuilds `lib/client.js`); README/README.zh.md rewritten for the clean model.
- Router tests were rewritten around the dynamic-only surface: 37 tests, including old-schema read-only behavior and checks that no slash commands or legacy import endpoints are registered.

### Verified

- `npm test --workspace dsh-subagent-router`: 37/37 passed.
- `npm run test:upgrade`: 19/19 passed.
- `npm run build:client --workspace dsh-subagent-router`: client bundle built; tests confirm React/ReactDOM resolve from the host module table.
- `node scripts/dsh-upgrade/validate.mjs --version 0.4.0-rc.2 --dsh <DSH CLI> --only dsh-subagent-router`: pack, isolated-profile install, bundle registration, config layer and web boot smoke passed on real DSH 0.4.0-rc.2.


## [0.4.0] - 2026-12-30

### Added

- **Generic Agent onboarding**: first settings tab `接入 Agent` with manual Provider binding, rename, enable/disable, recheck, remove (unreferenced only), truthful Agent/status views, legacy import banner, and conflict resolver. No Provider list is hard-coded in routing.
- **Dynamic routing and execution**: route targets use stable `agentId`s; no default Codex routes; only deterministic pre-start failures fall back; post-start failures never retry; prompt/tool descriptions and pre-step reminders use the same eligibility and no longer encourage mid-run retry.
- **State v3 + object**: `settings.agents`, `allowMainAgentRouting`, `bindingEpoch`, `primary: null` unconfigured routes, retired ID tracking; strict read validation allows preserved dangling refs while validating changed targets; all settings writes require `expectedRevision`.
- **Stable task/usage attribution**: tasks and attempts are persisted before start; childId/runId/senderSessionId lifecycle linkage; native-tool runs; usage ledger no longer infers Provider from child names or silently truncates history.
- **Owner APIs and security**: `/agents/check`, `/agents/update`, `/migrate`; Owner + strict same-origin + per-process CSRF token; safe error projections and no raw Provider failures persisted.
- **Profile dataset**: state/usage are scoped to `profileContext.dir`; cross-process lock with re-read/merge; explicit legacy shared import; versioned v1/v2 migration with `.v1.bak`/`.v2.bak` and unique suffix on differing backups.
- **Tests**: 49 tests including state/migration, process-race locks, security, route fallback, event races, concurrency, native usage, legacy import and headless.

### Changed

- **Breaking**: State v2 upgrades to State v3 on first write; profile-scoped default paths replace shared `$DSH_HOME` defaults; fresh profiles start with zero agents and disabled routes; old four Provider config fields are migration inputs only; fresh manual bindings do not restore `/codex` etc.; the old settings content model is folded into four tabs (`接入 Agent / 路由 / 任务 / 用量记录`), with `#models` redirected to `#agents`.
- Removed auto catch-all backup on start failures; minimal fallback is limited to deterministic prechecks. Router stop/delete/reload no longer aborts accepted activations.
- `delegation_router_update` refuses Agent management and unauthorized targets; `delegate(provider)` requires route membership and `allowMainAgentRouting`; `lib/client.js` is rebuilt by `prepack`; package version is `0.4.0`.
- `engines.dsh` narrowed to `>=0.4.0-rc.2 <0.5.0-0`; Docs rewritten for V1.0; V1.1 linked deletion and V2 AI onboarding are explicitly out of scope.

### Fixed

- Failed settlements and no-Usage settlements still finish tasks; late/out-of-order start/end events cannot misattribute concurrent runs; raw Provider errors and secret canaries do not enter Router state/log/API.
- Corrupt or future state files stay read-only with original bytes intact; bad existing migration backups are never overwritten; settings updates cannot drop agents/tasks.

### Verified

- `npm test --workspace dsh-subagent-router`: 49/49 passed.
- `node scripts/dsh-upgrade/validate.mjs --version 0.4.0-rc.2 --dsh <DSH CLI> --only dsh-subagent-router`: pack, isolated-profile install, bundle registration, config layer and web boot smoke passed on real DSH 0.4.0-rc.2.
- `npm run build:client` and `prepack` rebuild the 1.1 MB client bundle; client module tests 8/8 passed.


## [0.3.0] - 2026-12-29

### Added

- **Merged delegation router**: one plugin now owns the slash commands, the `delegate` tool and a single Ant Design settings page (**Plugins → 子智能体委派 → 设置**).
- `delegate({ task_type, task })` tool with routing for `plan`, `review`, `hard_debug`, `second_opinion`, `summarize`, `extract`, `boilerplate`. Defaults: planning/review/debug → Codex with Antigravity backup; second opinion → Antigravity with Codex backup; summary/extraction/boilerplate → local Pi with no backup.
- Preferred/backup routing is editable from the settings page and persisted in `$DSH_HOME/delegation-router-state.json` (configurable via `stateFile`). Backup is attempted only when the primary provider fails to start; runtime failures return to the main Agent and are never silently retried.
- Task and attempt journal for every `delegate` call (and started slash commands), matched to settlement notices so the read-only **任务** tab shows status, attempts, errors, tokens and duration.
- System prompt section `delegation-router` generated from the current routes; the 会话触发 switch on the page toggles it through `POST /api/delegation-router/settings`.
- Owner-only state API `GET /api/delegation-router/state`: settings, providers/models, provider-reported quota windows, read-only tasks and usage records.
- Provider-reported quota windows are derived only from each subagent's own `Usage:` completion diagnostics (5h/7d limits when reported); providers without a reported limit show 「未上报」.
- Ant Design 5.29.3 settings UI bundled into `lib/client.js` (React and React DOM stay external from the DSH client module table): routes editor, provider/quota table with detail Drawer, read-only tasks with attempt timeline, usage filtering/export and provider/record Drawers. Command menu faces and icons from 0.2.0 are preserved.
- Settings page is a `plugins.bundle.config` entry keyed `dsh-subagent-router`, shown directly in the plugin detail page's **设置** tab. Plugin-specific configuration is kept out of DSH's global Settings navigation (no `settings.section` entry is registered). The old separate “Subagent usage” section is replaced by the 用量记录 tab in the unified page.
- New host tests for routing defaults, fallback, settings validation/prompt refresh, provider-reported quota parsing, pre-step reminder injection and slash-command task linkage; client tests cover the host-module-table imports and bundle settings registration; `npm test` 45/45 pass.

### Changed

- Plugin display metadata: **Subagent delegation / 子智能体委派** (package name was `dsh-subagent-commands` at 0.3.0, renamed to `dsh-subagent-router` in Unreleased).
- `inject` now declares `['commands', 'subagents', 'tools', 'systemPrompt']`; `@deepseek-ai/dsh-tools` is a dependency.
- Client build: `npm run build:client` bundles `src/client.jsx` + `src/ui.jsx` with esbuild into the DSH `window.__ModuleLoader__` format; build-only devDependencies are antd, @ant-design/icons, react-dom, react, esbuild.
- Removed the Orca integration and every local Orca CLI read (`orca account list --json`, bucket mapping, Orca onboarding hints, `ORCA_CLI_COMMAND`); quota information now comes only from subagent completion notices. The settings page onboarding drawer now only explains installing subagent provider plugins.
- **More proactive delegation**: the default system prompt now tells the main model to call `delegate` first for planning/architecture, code/design review, hard debugging, second opinions and summary/extraction/boilerplate requests, with per-type examples; simple one-off edits, tests, docs and Q&A still stay with the main model. An experimental `规划与评审提醒` trigger (`triggers.reminder`, default on) uses a Host `agent/pre-step` listener to detect matching direct user requests and append a collapsed `delegation-reminder` context notice with the current route mapping. It never starts a subagent by itself.
- **Settings page visual overhaul (host-integrated)**: transparent page surface using DSH host CSS tokens (light/dark aware), neutral primary buttons and switches, `Segmented` secondary navigation, single-line compact route table on wide containers with a stacked rule editor below 600 px, provider model/availability moved into Select option rendering, corrected AntD middle-table padding tokens, friendlier copy and status badges in provider details.

### Fixed

- Client runtime alignment: the client build previously bundled ReactDOM 18 while consuming the host's React 19. Both are now 19.3.1 in devDependencies, and esbuild keeps `react`, `react/jsx-runtime`, `react-dom` and `react-dom/client` external so the DSH Web module table supplies one shared React runtime.
- Settings draft handling: dirty state is derived from saved versus draft settings; Cancel/Save appears only while dirty and only on the routing panel; read-only panel refreshes no longer overwrite unsaved edits; the prompt preview marks a disabled rule or draft state.
- Local Pi is local-only: neither the UI nor `normalizeSettings` / the settings API allows a backup for a Pi primary route. Historical usage records, details and CSV export no longer substitute the provider's current model when a past record has no reported model; task and usage tables paginate at 20 rows.
- Plugin detail **设置** tab showed only 「包含的组件」: DSH's plugin manager attributes a bundle's `settings.section` to the detail page of a component row when the bundle also owns a row with that module, leaving the bundle-level settings tab empty. The client now registers the page only as `plugins.bundle.config` keyed `dsh-subagent-router`, so it renders directly at the top of 插件详情 → 设置 without occupying DSH's global Settings navigation. Verified in a real DSH `0.4.0-rc.1` Web UI (isolated profile) with all four tabs switched and no console errors; route table columns were narrowed to fit next to the version sidebar.

## [0.2.0] - 2026-12-27

### Added

- `/zcode <task>` and `/pi <task>` slash commands backed by the `zcode` and `pi`
  subagent providers, with configurable `zcodeProvider` and `piProvider` names.
- Localized menu rows and official brand icons for ZCode (app icon white Z) and
  pi (pi.dev three-colour logo). Brand sources are recorded in `assets/README.md`.
- Start acknowledgement (and blank-session kickoff) now shows the model hint: Codex reads provider config or native `~/.codex/config.toml`; Antigravity reads provider config or the selected label from its local CLI log.
- `Usage:` diagnostics from supporting providers (Codex fork, Antigravity) are carried into the subagent completion notice and summarized by the new **Settings → Subagent usage** page (current models + recent runs). The page reads a local ledger filled from `subagent-settled` Session events through the owner-only `GET /api/subagent-usage` route.
- Configurable `usageLedgerFile` for the local usage ledger.
- Tests for the two new commands, config fields, labels, icons, model hints and the usage page data path: 36/36 unit tests pass (29 host + 7 client).

### Changed

- `dsh-subagent-router` 0.2.0 supersedes 0.1.0 by adding the two providers; existing
  `/codex` and `/antigravity` commands and config fields are unchanged.
- DSH `0.4.0-rc.1` compatibility: the usage API route follows `ctx.inject(['webServer'], …)`, so it registers even when this plugin activates before the web server service; the page returns live data again after restart.

## [0.1.0] - 2026-12-25

### Added

- HMR-safe client face decoration: the wrapper and shared page state survive module reloads, and a newer generation always replaces stale labels/icons in place.
- Localized slash-menu titles, descriptions and official brand icons for
  `/codex` and `/antigravity` through the browser half (`lib/client.js`,
  `dsh.client`): DSH only hardcodes those faces for built-in commands, so the
  client decorates the `ctx.commandUi.candidates()` rows for these two host
  commands. Icons: official Google Antigravity press-kit symbol and the OpenAI
  Codex app mark (see `assets/README.md`).
- `/codex <task>` and `/antigravity <task>` slash commands that explicitly start
  the matching subagent provider through `ctx.subagents.startActivation`
  (`delivery: 'parent'`) without a model tool call.
- Configurable provider names (`codexProvider`, `antigravityProvider`).
- Plugin-lifetime abort signal for children started from commands.
- Unit tests covering command registration, provider selection, usage errors,
  provider-name configuration, disposal, naming, and labels.

### Verified

- `npm test --workspace dsh-subagent-router` — 22/22 unit tests pass (16 host + 6 client).
- Installed into the desktop profile; the live command runtime executed `/codex` and `/antigravity`; both started their subagent and returned a real answer.
- Re-enabling the bundle put the `dsh-subagent-router` client entry into the host `clientModules` graph.
- A fresh headless Chrome window on the running Web GUI showed localized labels and icons for both `/codex` and `/antigravity` in the slash menu.
