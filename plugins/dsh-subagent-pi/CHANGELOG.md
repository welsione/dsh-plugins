# Changelog

## [Unreleased]

### Verified

- Audited against DSH `0.4.1-alpha.2` (no plugin code change): the `@deepseek-ai/dsh-subagent` out-of-process seam (`NO_START_CAPABILITIES`, `assertUsableCwd`, `settleRunResult`, `subprocessRunHandle`, `SubagentProvider.start`), the `@deepseek-ai/dsh-subprocess` spawn contract and `@deepseek-ai/dsh-tool-subagent` (`maxDepth: provider-managed`) and `lib/seam.js` are unchanged from `0.4.1-alpha.1`; alpha2 only changes Cordis internals (`fiber.inject` getter, function-effect dispatch, symbol hosts) and unrelated Host features, and the plugin writes no files through `ctx.fs`. `npm test` passes; `validate.mjs` passes on all five matrix versions (`0.3.0-rc.5`, `0.4.0-alpha.1`, `0.4.0-rc.2`, `0.4.1-alpha.1`, `0.4.1-alpha.2`).
- Audited against DSH `0.4.1-alpha.1` (no plugin code change): the `@deepseek-ai/dsh-subagent` out-of-process seam (`NO_START_CAPABILITIES`, `assertUsableCwd`, `settleRunResult`, `subprocessRunHandle`, `SubagentProvider.start`), the `@deepseek-ai/dsh-subprocess` spawn contract and `@deepseek-ai/dsh-tool-subagent` (`maxDepth: provider-managed`) are unchanged from `0.4.0-rc.2`; the 0.4.1 changes are Cordis lifecycle/event internals (`bail`/`serial`, `FiberError`, fiber liveness/signal) and features this provider does not use (`agentPresets`, workspace installation directory, binary browser results, session inbox/admitting, `ctx.fs` write creation modes); `lib/seam.js` still matches `0.4.1-alpha.1`, and the plugin writes no files through `ctx.fs`.
- `node scripts/dsh-upgrade/validate.mjs --only dsh-subagent-pi` passes pack, install, bundle registration, `--dump-config` layer and web profile boot smoke on DSH `0.3.0-rc.5`, `0.4.0-alpha.1`, `0.4.0-rc.2` and `0.4.1-alpha.1`; the target startup log confirms the provider registers and the plugin reports ready.
- Audited against DSH `0.4.0-rc.2` (no plugin code change): the target upgrade guide only changes the POSIX mode of new text files from `write`/`apply_patch`/`ctx.fs.writeText` to `0644`; the `@deepseek-ai/dsh-subagent` out-of-process seam, `@deepseek-ai/dsh-subprocess` spawn contract and `@deepseek-ai/dsh-tool-subagent` (`maxDepth: provider-managed`) are unchanged from `0.4.0-rc.1`, `lib/seam.js` still matches `0.4.0-rc.2`, and the plugin creates no files through `ctx.fs`.
- `node scripts/dsh-upgrade/validate.mjs --only dsh-subagent-pi` passes pack, install, bundle registration, `--dump-config` layer and web profile boot smoke on DSH `0.3.0-rc.5`, `0.4.0-alpha.1` and `0.4.0-rc.2`.

## [0.1.0] - 2026-12-27

### Added

- pi CLI subagent provider for DeepSeek Harness: `subagent_pi` tool via
  `ctx.subagents.registerProvider` and `@deepseek-ai/dsh-tool-subagent`.
- One-shot `pi --print --mode json --no-session -- <task>` execution in the parent workspace; parses strict
  JSONL events and returns the final assistant text after `agent_settled`.
- Config surface: `providerName`, `command`, `model`, `provider`, `thinking`, `ephemeral`, `timeoutMs`,
  `disposeGraceMs`, `env`, `extraArgs`.
- Safe failure diagnostics and abort/timeout/dispose handling aligned with the DSH out-of-process seam.
- DSH 0.3.0-rc.5 and 0.4 alpha engine union; macOS pi 1.11.0 verified; 45 unit tests.
