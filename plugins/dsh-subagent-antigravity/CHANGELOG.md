# Changelog

All notable changes to this project are documented in this file.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org).

## [Unreleased]

### Verified

- Audited against DSH `0.4.1-alpha.2` (no plugin code change): the `@deepseek-ai/dsh-subagent` provider seam (`NO_START_CAPABILITIES`, `assertUsableCwd`, `settleRunResult`, `subprocessRunHandle`, `SubagentProvider.start`), `dsh-subprocess`, `dsh-sdk-protocol`, `dsh-tool-subagent` (`maxDepth: provider-managed`) and `lib/seam.js` are unchanged from `0.4.1-alpha.1`; alpha2 only changes Cordis internals (`fiber.inject` getter, function-effect dispatch, symbol hosts) plus unrelated Host features. `npm test` passes; `validate.mjs` passes on all five matrix versions (`0.3.0-rc.5`, `0.4.0-alpha.1`, `0.4.0-rc.2`, `0.4.1-alpha.1`, `0.4.1-alpha.2`).

### Added

- Successful results now append a compact `Usage:` diagnostic built from the terminal `result.usage` and `duration_seconds` (model when configured, total/input/output/thinking/cache_read tokens, duration). DSH appends it to the completion notice so model and token spend are visible.
- `startAntigravityRun` accepts the configured model name (passed from provider config) so the usage line shows the model when pinned.

### Fixed

- `engines.dsh` now also accepts DSH `0.3.0-rc.5` (`>=0.3.0-rc.5 <0.4.0-0 || >=0.4.0-alpha.1 <0.5.0-0`) so the desktop profile keeps loading after the 0.4 compatibility update.

### Changed

- Replaced the placeholder `icon.svg` with the official Google Antigravity vector mark from `antigravity.google/favicon.svg` (gradient mesh "A" on a transparent background).
- DSH 0.4 compatibility: `engines.dsh` now accepts `>=0.4.0-alpha.1 <0.5.0-0` (updated by the repository upgrade flow).
- Updated local seam helpers (`lib/seam.js`) to match `@deepseek-ai/dsh-subagent` 0.4.0-alpha.1: `NO_START_CAPABILITIES` no longer advertises the removed `outputSchema` capability, `assertUsableCwd` throws a `SubagentError` with code `INVALID_CWD`, and returned/collected diagnostics are normalized to the 4096-byte UTF-8 limit without splitting multi-byte characters.
- Updated documentation and comments for DSH 0.4.0-alpha.1. `cordis.patch.yml` keeps `maxDepth: provider-managed`, still supported by `@deepseek-ai/dsh-tool-subagent`.

### Verified

- Audited against DSH `0.4.1-alpha.1` (no plugin code change): the `@deepseek-ai/dsh-subagent` out-of-process seam (`NO_START_CAPABILITIES`, `assertUsableCwd`, `settleRunResult`, `subprocessRunHandle`, `SubagentProvider.start`), the `@deepseek-ai/dsh-subprocess` spawn contract and `@deepseek-ai/dsh-tool-subagent` (`maxDepth: provider-managed`) are unchanged from `0.4.0-rc.2`; the 0.4.1 changes are Cordis lifecycle/event internals (`bail`/`serial`, `FiberError`, fiber liveness/signal) and features this provider does not use (`agentPresets`, workspace installation directory, binary browser results, session inbox/admitting, `ctx.fs` write creation modes); `lib/seam.js` still matches `0.4.1-alpha.1`, and the plugin writes no files through `ctx.fs`.
- `node scripts/dsh-upgrade/validate.mjs --only dsh-subagent-antigravity` passes pack, install, bundle registration, `--dump-config` layer and web profile boot smoke on DSH `0.3.0-rc.5`, `0.4.0-alpha.1`, `0.4.0-rc.2` and `0.4.1-alpha.1`; the target startup log confirms the provider registers and the plugin reports ready.
- Audited against DSH `0.4.0-rc.2` (no plugin code change): the target upgrade guide only changes the POSIX mode of new text files from `write`/`apply_patch`/`ctx.fs.writeText` to `0644`; the `@deepseek-ai/dsh-subagent` out-of-process seam (`NO_START_CAPABILITIES`, `assertUsableCwd`, `settleRunResult`, `subprocessRunHandle`, `SubagentProvider.start`), the `@deepseek-ai/dsh-subprocess` spawn contract and `@deepseek-ai/dsh-tool-subagent` (`maxDepth: provider-managed`) are unchanged from `0.4.0-rc.1`, `lib/seam.js` still matches `0.4.0-rc.2`, and the plugin creates no files through `ctx.fs`.
- `node scripts/dsh-upgrade/validate.mjs --only dsh-subagent-antigravity` passes pack, install, bundle registration, `--dump-config` layer and web profile boot smoke on DSH `0.3.0-rc.5`, `0.4.0-alpha.1`, `0.4.0-rc.1` and `0.4.0-rc.2`.
- Audited against DSH `0.4.0-rc.1` (no plugin code change): the target upgrade guide adds only the TypeScript-only `@deepseek-ai/dsh-llm/types` declaration move, and package-by-package source comparison against `0.4.0-alpha.3` shows the `@deepseek-ai/dsh-subagent` provider seam (`NO_START_CAPABILITIES`, `assertUsableCwd`, `settleRunResult`, `subprocessRunHandle`, `SubagentProvider.start`), the `@deepseek-ai/dsh-subprocess` spawn contract and `dsh-tool-subagent` (`maxDepth: provider-managed`) are unchanged; `lib/seam.js` still matches `0.4.0-rc.1`.
- `node scripts/dsh-upgrade/validate.mjs --only dsh-subagent-antigravity` passes pack, install, bundle registration, `--dump-config` layer and web profile boot smoke on DSH `0.3.0-rc.5`, `0.4.0-alpha.1`, `0.4.0-alpha.3` and `0.4.0-rc.1`.
- Audited against DSH `0.4.0-alpha.3`: the upgrade guide only moves LLM map declarations to `@deepseek-ai/dsh-llm/types` (TypeScript-only) and the `@deepseek-ai/dsh-subagent` provider seam plus `dsh-tool-subagent` (`maxDepth: provider-managed`) are unchanged from `0.4.0-alpha.2`; no plugin code change required.
- `node scripts/dsh-upgrade/validate.mjs --only dsh-subagent-antigravity` passes pack, install, bundle registration, `--dump-config` layer and web profile boot smoke on DSH `0.3.0-rc.5`, `0.4.0-alpha.1`, `0.4.0-alpha.2` and `0.4.0-alpha.3`.
- Audited against DSH `0.4.0-alpha.2`: `@deepseek-ai/dsh-subagent` provider seam (`NO_START_CAPABILITIES`, `assertUsableCwd`, `settleRunResult`, `subprocessRunHandle`, `SubagentProvider.start`) and `dsh-tool-subagent` (`maxDepth: provider-managed`) are unchanged from `0.4.0-alpha.1`; no plugin code change required.
- `node scripts/dsh-upgrade/validate.mjs --only dsh-subagent-antigravity` passes pack, install, bundle registration, `--dump-config` layer and web profile boot smoke on DSH `0.3.0-rc.5`, `0.4.0-alpha.1` and `0.4.0-alpha.2`.
- `npm test` — 48/48 unit tests passing (including the usage diagnostic cases).
- `node scripts/dsh-upgrade/validate.mjs --version 0.4.0-alpha.1 --dsh <target>` — pack, install, bundle registration, `--dump-config` layer and web profile boot smoke all PASS.

## [0.2.0] - 2026-12-25

### Fixed

- DSH 0.3 compatibility: `engines.dsh` is now `>=0.3.0-rc.4 <0.4.0-0`; 0.1.0's `<0.3.0-0` was rejected at install time by the 0.3 plugin manager.
- Removed the stale default model `gemini-4-argon-medium` (not present in `agy` 1.6.4's `agy models` output). The default is now an empty `model`, which omits `--model` and lets the CLI use its own selected model. Delegations no longer fail with `product-error` on a fresh install.
- Reworked the run handle for the DSH 0.3 out-of-process seam: `dispose()` settles the run as `aborted`, the abort listener and timeout timer are released, teardown waits for `waitForExit`, and the public result never rejects after publication.
- Strict configuration validation: effort/mode are enums (including `effort: none`), types are enforced, and `timeoutMs` / `disposeGraceMs` must be positive and no greater than 2147483647.
- Failure diagnostics now classify an invalid-model error as `configuration` and attach fixed, actionable hints without leaking raw error text.

### Added

- Local seam helpers (`lib/seam.js`) copied from `@deepseek-ai/dsh-subagent` 0.3.0-rc.5 so unit tests run without the DSH host and the bundle has only one runtime dependency (`@deepseek-ai/schemastery`).
- Localized bundle metadata (`locale/en.json`, `locale/zh.json`) and an original `icon.svg`.
- Tests: 36 unit tests covering config validation, executable discovery, NDJSON parsing, terminal mapping, timeout, abort, disposal, startup failures, and diagnostics.

### Verified

- `npm test` — 36/36 passing.
- `npm run smoke` against real `agy` 1.6.4 — `completed`, answer `PONG`.
- DSH 0.3.0-rc.5 headless profile — parent model called `subagent_antigravity` once and received `PONG`.
- 0.1.0 against the same host (engine range patched only) failed on the stale default model with `status: ERROR` / `category: product-error`.

## [0.1.0] - 2026-10-19

### Added

- `subagent_antigravity` delegation tool: runs the official Google Antigravity
  CLI (`agy --print --output-format stream-json`) as a one-shot, out-of-process
  coding subagent in the parent workspace.
- Provider registered as `antigravity` on `ctx.subagents`; out-of-process
  capability advertisement, no inherited parent context.
- Automatic `agy` discovery: configured path, `PATH`, and the official installer
  location `~/.local/bin` plus Homebrew/npm-global fallbacks; Windows candidate
  names (`agy.exe`, `agy.cmd`, `agy.bat`).
- Configuration schema with defaults: `providerName`, `command`, `model`,
  `effort`, `mode`, `skipPermissions`, `sandbox`, `timeoutMs`,
  `disposeGraceMs`, `env`, `extraArgs`.
- Run layer: NDJSON event parsing (`init` / `step_update` / `result`), final
  answer selection, terminal status mapping, timeout and cancellation handling,
  permission-denied detection, and fixed safe diagnostics that never carry
  stderr, paths or credentials.
- Bilingual documentation (English / 中文), `npm run smoke` end-to-end check
  against a real Antigravity CLI, and 34 unit tests.
