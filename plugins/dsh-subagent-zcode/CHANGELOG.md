# Changelog

## [0.1.0] - 2026-12-27

### Added

- ZCode CLI (`zcode`) subagent provider for DeepSeek Harness: `subagent_zcode` tool via
  `ctx.subagents.registerProvider` and `@deepseek-ai/dsh-tool-subagent`.
- One-shot `zcode --prompt <task> --json` execution using the parent workspace as cwd; final
  `response` returned as one text block.
- Config surface: `providerName`, `command`, `mode`, `timeoutMs`, `disposeGraceMs`, `env`, `extraArgs`.
- Safe failure diagnostics and abort/timeout/dispose handling aligned with the DSH out-of-process seam.
- DSH 0.3.0-rc.5 and 0.4 alpha engine union; macOS CLI 0.18.4 verified; 46 unit tests.
