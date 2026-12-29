# Changelog

All notable changes to this fork are documented in this file.

## [0.4.0-rc.1-dsh.1] - 2026-12-27

### Added

- Forked from `@deepseek-ai/dsh-subagent-codex@0.3.0-rc.5`.
- Capture the model and reasoning effort from the app-server's `thread/start` response.
- Track `thread/tokenUsage/updated` token totals and `account/rateLimits/updated` quota snapshots.
- Return a compact `Usage:` diagnostic on completed runs (model, tokens, context window, account limits, duration) so the DSH completion notice shows what was spent.
- Depend on `@openai/codex@0.180.0` so native model defaults such as `gpt-6.3-astra` work.
