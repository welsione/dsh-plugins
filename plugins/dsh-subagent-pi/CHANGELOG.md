# Changelog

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
