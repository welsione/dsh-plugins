# Changelog

All notable changes to this fork are documented in this file.

## [Unreleased]

### Added

- Host Codex CLI auto-discovery: explicit `command` / `DSH_CODEX_COMMAND` -> `PATH` -> common user/package-manager directories (including Windows `.exe/.cmd/.bat`) -> bundled `@openai/codex@0.180.0` fallback. Host CLI versions below 0.180.0 or failing `--version` are ignored for auto-detection; explicit commands fail loudly; `allowBundledFallback` can disable the bundled fallback. Added resolver unit tests (`npm test --workspace @deepseek-ai/dsh-subagent-codex`).

### Verified

- Audited against DSH `0.4.1-alpha.2` (no plugin code change): the `@deepseek-ai/dsh-subagent` provider seam (`NO_START_CAPABILITIES`, `assertUsableCwd`, `settleRunResult`, `subprocessRunHandle`, `SubagentProvider.start`), `dsh-subprocess`, `dsh-sdk-protocol`, `dsh-brand`, `dsh-error`, `dsh-timeout` and `dsh-tool-subagent` (`maxDepth: provider-managed`) surfaces used by this provider are unchanged from `0.4.1-alpha.1`; alpha2 only changes Cordis internals (`fiber.inject` getter, function-effect dispatch, symbol hosts) plus unrelated Host features, and the plugin writes only to the inherited stderr fd (no `ctx.fs` writes). `npm test` passes; `validate.mjs` passes on all four matrix versions (`0.4.0-rc.1`, `0.4.0-rc.2`, `0.4.1-alpha.1`, `0.4.1-alpha.2`).
- Audited against DSH `0.4.1-alpha.1` (no plugin code change): the `@deepseek-ai/dsh-subagent` provider seam (`NO_START_CAPABILITIES`, `assertUsableCwd`, `settleRunResult`, `subprocessRunHandle`, `SubagentProvider.start`), `dsh-subprocess`, `dsh-sdk-protocol`, `dsh-brand`, `dsh-error`, `dsh-timeout` and `dsh-tool-subagent` (`maxDepth: provider-managed`) surfaces used by this provider are unchanged from `0.4.0-rc.2`; the 0.4.1 changes are Cordis lifecycle/event internals (`bail`/`serial`, `FiberError`, fiber liveness/signal) plus unrelated features (`agentPresets.select`, DeepSeek account split, browser Binary results, file-creation modes, inbox/admitting projection, workspace installation directory, sidebar preview), and the plugin writes only to the inherited stderr fd (no `ctx.fs` writes). `npm test` passes; `node scripts/dsh-upgrade/validate.mjs --only @deepseek-ai/dsh-subagent-codex` passes pack, install, bundle registration, `--dump-config` layer and web profile boot smoke on DSH `0.4.0-rc.1`, `0.4.0-rc.2` and `0.4.1-alpha.1`.
- Audited against DSH `0.4.0-rc.2` (no plugin code change): the target upgrade guide only changes the POSIX mode of new text files written through `write`/`apply_patch`/`ctx.fs.writeText` from `0600` to `0644`; package-by-package comparison against `0.4.0-rc.1` shows the `@deepseek-ai/dsh-subagent`, `dsh-subprocess`, `dsh-sdk-protocol`, `dsh-brand`, `dsh-error`, `dsh-timeout` and `dsh-tool-subagent` surfaces used by this provider are unchanged, and this fork writes only to the inherited stderr fd (no `ctx.fs` writes). `npm pack` and `node scripts/dsh-upgrade/validate.mjs --only @deepseek-ai/dsh-subagent-codex` pass on DSH `0.4.0-rc.1` and `0.4.0-rc.2`.

## [0.4.0-rc.1-dsh.1] - 2026-12-27

### Added

- Forked from `@deepseek-ai/dsh-subagent-codex@0.3.0-rc.5`.
- Capture the model and reasoning effort from the app-server's `thread/start` response.
- Track `thread/tokenUsage/updated` token totals and `account/rateLimits/updated` quota snapshots.
- Return a compact `Usage:` diagnostic on completed runs (model, tokens, context window, account limits, duration) so the DSH completion notice shows what was spent.
- Depend on `@openai/codex@0.180.0` so native model defaults such as `gpt-6.3-astra` work.
