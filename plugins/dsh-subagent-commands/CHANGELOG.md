# Changelog

All notable changes to this project are documented in this file.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org).

## [Unreleased]

### Verified

- Audited against DSH `0.4.0-rc.1` (no plugin code change): the target upgrade guide adds only the TypeScript-only `@deepseek-ai/dsh-llm/types` declaration move, and package-by-package source comparison against `0.4.0-alpha.3` shows `ctx.commands.register()`, `ctx.subagents.getProvider()` / `ctx.subagents.startActivation()` (`delivery: 'parent'`, `label`, `name`, `parent`, `signal`) and the client `ctx.commandUi.candidates()` / `ctx.locale` interfaces are unchanged; there are no TypeScript declarations, so no migration is required.
- `node scripts/dsh-upgrade/validate.mjs --only dsh-subagent-commands` passes pack, install, bundle registration, `--dump-config` layer and web profile boot smoke on DSH `0.3.0-rc.5`, `0.4.0-alpha.1`, `0.4.0-alpha.3` and `0.4.0-rc.1`.
- Audited against DSH `0.4.0-alpha.3`: the upgrade guide only moves LLM map declarations to `@deepseek-ai/dsh-llm/types` (TypeScript-only); `ctx.commands`, `ctx.subagents.startActivation` (`delivery: 'parent'`) and the `ctx.commandUi.candidates()` client decoration remain unchanged from `0.4.0-alpha.2`; no plugin code change required.
- `node scripts/dsh-upgrade/validate.mjs --only dsh-subagent-commands` passes pack, install, bundle registration, `--dump-config` layer and web profile boot smoke on DSH `0.3.0-rc.5`, `0.4.0-alpha.1`, `0.4.0-alpha.2` and `0.4.0-alpha.3`.
- Audited against DSH `0.4.0-alpha.2`: Host command registration (`ctx.commands`) and external subagent activation (`ctx.subagents.startActivation` with `delivery: 'parent'`) are unchanged from `0.4.0-alpha.1`; the browser half still decorates `ctx.commandUi.candidates()` rows while `dsh-client-ui-commands` now extends the `CommandUi` service definition from `@deepseek-ai/dsh-client-commands`. No plugin code change required.
- `node scripts/dsh-upgrade/validate.mjs --only dsh-subagent-commands` passes pack, install, bundle registration, `--dump-config` layer and web profile boot smoke on DSH `0.3.0-rc.5`, `0.4.0-alpha.1` and `0.4.0-alpha.2`.

## [0.1.0] - 2026-12-25

### Added

- Localized slash-menu titles, descriptions and line icons for `/codex` and
  `/antigravity` through the browser half (`lib/client.js`, `dsh.client`): DSH
  only hardcodes those faces for built-in commands, so the client decorates the
  `ctx.commandUi.candidates()` rows for these two host commands.
- `/codex <task>` and `/antigravity <task>` slash commands that explicitly start
  the matching subagent provider through `ctx.subagents.startActivation`
  (`delivery: 'parent'`) without a model tool call.
- Configurable provider names (`codexProvider`, `antigravityProvider`).
- Plugin-lifetime abort signal for children started from commands.
- Unit tests covering command registration, provider selection, usage errors,
  provider-name configuration, disposal, naming, and labels.

### Verified

- `npm test --workspace dsh-subagent-commands` — 17/17 unit tests pass (12 host + 5 client).
- Installed into the desktop profile; the live command runtime executed `/codex` and `/antigravity`; both started their subagent and returned a real answer.
- Re-enabling the bundle put the `dsh-subagent-commands` client entry into the host `clientModules` graph.
