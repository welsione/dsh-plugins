# Changelog

## [Unreleased]

### Fixed

- Direct chat and delegated tasks now wait for the DSH agent turn (`followup` + `whenIdle`) and return the Session assistant text. The plugin no longer echoes user input as a fake model reply.
- Standalone CLI/server reports that no DSH model runtime is available instead of fabricating a response.

## [0.1.0] - 2027-01-01

### Added

- First-class Bot registry: one global root Bot and one or more workspace Bots per directory, with CRUD, enable/disable, isolated memory, and atomic persistence.
- Text-first switchboard: default focus is root; switch by id/name/alias or natural phrases; idle fallback to root.
- Standalone DSH text experience via tools, `/bot` commands, CLI (`serve` / `chat` / `send`), and WebSocket text clients. The orb is optional.
- Async `dispatch_to_bot` / `check_bot_task` / `stop_bot_task` with root callbacks and optional summary sync.
- Safety confirmation gate with audit log.
- Local WebSocket protocol for state, streaming text, confirmations, and task events.
- DSH session grouping: every Bot and delegated-task session is created with the owning workspace directory and attached through `workspaceRegistry` so it never lands in 「未分组会话」.
- Optional Mac SwiftUI floating orb and HTML/Canvas preview clients.
