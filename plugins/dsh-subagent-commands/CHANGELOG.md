# Changelog

All notable changes to this project are documented in this file.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org).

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
