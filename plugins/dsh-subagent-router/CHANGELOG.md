# Changelog

All notable changes to this project are documented in this file.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org).

## [Unreleased]

### Changed

- `plan`（规划与架构）默认描述和提示词现在明确包含下一步规划、路线与优先级建议，并说明这类问题不要当作简单问答直接回答；同时补充 `下一步`、`接下来`、`优先级`、`路线`、`安排建议` 等兜底提醒关键词。升级时只自动更新仍保持旧版默认值的 `plan` 配置，用户自定义内容不变。
- `delegate` 新增可选 `provider` 参数（仅允许当前任务路由的首选/备选提供方 key），用于首选中途失败后的备选重试；系统提示与工具描述同步说明该重试路径仍走 router，保证任务账本和用量记录连续。

### Fixed

- 子代理失败结算通知（如 `Background subagent <name> failed before it finished.`）现在会正确匹配对应 attempt/task，记录安全失败诊断并将任务从 `running` 收敛为 `failed`。
- `delegation_router_get` 不再返回带 `undefined` 的 `store.error` 字段，修复 DSH PTC 会话中的 `value is not lossless JSON` 错误。

### Verified

- Audited against DSH `0.4.1-alpha.1` (no plugin code change): the Host and Client APIs used here (`ctx.commands.register`, `ctx.subagents.getProvider` / `startActivation`, `ctx.tools.register` + `defineTool`, `ctx.systemPrompt.section`, `ctx.on('agent/pre-step'|'session/event')`, `ctx.inject(['webServer'])`, `ctx.commandUi.candidates()`, `ctx.slots`, `ctx.locale`) are unchanged from `0.4.0-rc.2`; `dsh-tool-subagent`'s new optional `allowParentModel` setting keeps the existing `cordis.patch.yml` rows (`provider`, `toolName`, `maxDepth: provider-managed`) valid; Cordis `bail`/`serial` false handling, `FiberError`, fiber liveness/signal and the unrelated `agentPresets.select`, DeepSeek account split, binary browser results, session inbox/admitting, sidebar preview and workspace installation-directory changes do not require edits. `@deepseek-ai/dsh-tools`/`dsh-llm` imported helpers are unchanged, and the plugin does not use `ctx.fs`; the target startup log confirms commands, tools and settings routes register and the plugin reports ready.
- `node scripts/dsh-upgrade/validate.mjs --only dsh-subagent-router` passes pack, install, bundle registration, `--dump-config` layer and web profile boot smoke on DSH `0.3.0-rc.5`, `0.4.0-alpha.1`, `0.4.0-rc.2` and `0.4.1-alpha.1`.
- Audited against DSH `0.4.0-rc.2`: the target upgrade guide only changes POSIX new-text-file permissions from `0600` to `0644` for `write`/`apply_patch`/`ctx.fs.writeText`; the Host and Client APIs used here (`ctx.commands`, `ctx.subagents`, `ctx.tools`, `ctx.systemPrompt`, `ctx.on('agent/pre-step'|'session/event'|'loader/volatile-update')`, `ctx.inject(['webServer'])`, `ctx.commandUi.candidates()`, `ctx.slots`, `ctx.locale`) are unchanged from `0.4.0-rc.1`, and the plugin does not use `ctx.fs`. Persisted router state, migration backups and usage ledger now use owner-only permissions (`0600` files, `0700` newly created directories) to follow the rc.2 guidance.
- `node scripts/dsh-upgrade/validate.mjs --only dsh-subagent-router` passes pack, install, bundle registration, `--dump-config` layer and web profile boot smoke on DSH `0.3.0-rc.5`, `0.4.0-alpha.1`, `0.4.0-rc.1` and `0.4.0-rc.2`.
- Audited against DSH `0.4.0-rc.1` (no plugin code change): the target upgrade guide adds only the TypeScript-only `@deepseek-ai/dsh-llm/types` declaration move, and package-by-package source comparison against `0.4.0-alpha.3` shows `ctx.commands.register()`, `ctx.subagents.getProvider()` / `ctx.subagents.startActivation()` (`delivery: 'parent'`, `label`, `name`, `parent`, `signal`) and the client `ctx.commandUi.candidates()` / `ctx.locale` interfaces are unchanged; there are no TypeScript declarations, so no migration is required.
- `node scripts/dsh-upgrade/validate.mjs --only dsh-subagent-router` passes pack, install, bundle registration, `--dump-config` layer and web profile boot smoke on DSH `0.3.0-rc.5`, `0.4.0-alpha.1`, `0.4.0-alpha.3` and `0.4.0-rc.1`.
- Audited against DSH `0.4.0-alpha.3`: the upgrade guide only moves LLM map declarations to `@deepseek-ai/dsh-llm/types` (TypeScript-only); `ctx.commands`, `ctx.subagents.startActivation` (`delivery: 'parent'`) and the `ctx.commandUi.candidates()` client decoration remain unchanged from `0.4.0-alpha.2`; no plugin code change required.
- `node scripts/dsh-upgrade/validate.mjs --only dsh-subagent-router` passes pack, install, bundle registration, `--dump-config` layer and web profile boot smoke on DSH `0.3.0-rc.5`, `0.4.0-alpha.1`, `0.4.0-alpha.2` and `0.4.0-alpha.3`.
- Audited against DSH `0.4.0-alpha.2`: Host command registration (`ctx.commands`) and external subagent activation (`ctx.subagents.startActivation` with `delivery: 'parent'`) are unchanged from `0.4.0-alpha.1`; the browser half still decorates `ctx.commandUi.candidates()` rows while `dsh-client-ui-commands` now extends the `CommandUi` service definition from `@deepseek-ai/dsh-client-commands`. No plugin code change required.
- `node scripts/dsh-upgrade/validate.mjs --only dsh-subagent-router` passes pack, install, bundle registration, `--dump-config` layer and web profile boot smoke on DSH `0.3.0-rc.5`, `0.4.0-alpha.1` and `0.4.0-alpha.2`.

### Added

- Custom task types: router state schema v2 stores user-defined task types (id, label, description, delegation hint, trigger keywords, group, order) alongside built-in presets; the settings page can add, edit, disable and delete custom types, with per-type primary/backup routes. Built-in IDs stay stable and cannot be deleted.
- Main Agent route management: `delegation_router_get` and `delegation_router_update` tools share the same validation/persistence layer as the settings page. Supports `set_route`, `set_enabled`, `set_triggers`, `create_task_type`, `update_task_type`, `delete_task_type` and `reset_task_type`, with batch atomicity, `dry_run`, `revision` optimistic locking and request-level permission checks. Config: `agentRouterManagement` (default `manage`), `agentRouterAllowDelete` (default `false`).
- `POST /api/delegation-router/preview` for side-effect-free draft validation and prompt preview; settings API now accepts `operations` + `revision` and returns structured error codes (`REVISION_CONFLICT`, `UNKNOWN_TASK_TYPE`, `INVALID_PROVIDER`, `PERSIST_FAILED`, ...).

### Changed

- Persisted router state, migration backups and the usage ledger are written owner-only (`0600`; newly created parent directories `0700`), and existing router state files are replaced atomically with those private permissions. This is compatible across the whole DSH matrix because it uses Node's `fs` directly and does not depend on DSH's `ctx.fs.writeText` defaults.
- **Renamed plugin**: `dsh-subagent-commands` → `dsh-subagent-router`. The package name, plugin directory, Cordis row id (`subagent-router`), server plugin name, client module id, locale namespace, bundle settings key and root scripts were updated. Existing profiles must replace the old dependency/bundle and any `cordis.patch.yml` override row id; `delegation-router-state.json` is unchanged.
- System prompt, delegate tool validation and pre-step reminders are generated from the current task-type definitions; custom trigger keywords use literal matching.
- Provider Pi is no longer guessed as local from model-name substrings and is no longer forced to have no backup; the settings page no longer labels Pi as local or disables its backup selector.
- Router state writes are transactional: failed persistence now throws and leaves memory unchanged; persisted state includes `revision`; mutations reload from disk first so concurrent instances do not clobber newer settings or tasks. Corrupt or future-version files become read-only instead of being overwritten; v1 files are backed up as `.v1.bak` before the first v2 write.

### Fixed

- `createUsageLedger` no longer throws a temporal-dead-zone ReferenceError when the ledger file is corrupt or unreadable.
- Settings saves no longer leave the `delegate` tool description stale; the tool description is now route-agnostic and dynamic routing is validated at execution time.
- Per-type route edits no longer read or overwrite a group's first task type (the old 「摘要、提取与样板」 grouping bug).
- Plugin tests now isolate `stateFile` and `usageLedgerFile` in temporary directories and no longer touch the real `~/.dsh` state.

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
