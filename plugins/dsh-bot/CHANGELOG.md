# Changelog

## [Unreleased]

### Changed

- **DSH 0.4.1-alpha.2 兼容审计**：`isCordisContext` 改为优先识别 Cordis 4.3.1 的 `Symbol.for('cordis.services')` / `Symbol.for('cordis.components')` 符号宿主，同时保留旧版 `ctx.reflect` 回退；核对其余 Host/Client 使用的会话、Agent、命令、工作区与 `sessions`/`sidebarRight`/slots 接口，在 `0.4.0-rc.2` 与 `0.4.1-alpha.2` 矩阵无需进一步代码变更。`npm test` 通过，`validate.mjs` 两个矩阵版本全部 PASS，启动日志无插件未激活告警。

### Added

- Phase 2 local full-duplex voice engine in `voice-mac/`: AEC, streaming ASR/VAD adapters, sentence-chunked TTS, fast/slow brains, user barge-in with spoken-offset truncation, and AI proactive interrupt.
- WebSocket `voice_telemetry`, `audio_level`, and `interrupt` events, plus orb states `interrupted` and `ai_interrupting`.
- Mac Studio `voice:setup` / `voice:check` doctor commands.
- Pluggable Fast Brain / ASR / TTS registries with named profiles, Splash keep-alive, model discovery, and per-Bot voice overrides.
- Visual-first Settings page at `/settings` and inside the Bot switchboard panel, persisted through authenticated `/api/dsh-bot/settings`.

### Fixed

- Fast brain now reads served model ids from `/v1/models`, streams SSE tokens, and fails closed instead of echoing user text.
- `voice-mac run` loads `voice-config.json` and resolves `DSH_HOME` the same way as `dsh-bot`.
- macOS audio requires the native AVAudioEngine helper and fails loudly when it is missing.
- ASR receives PCM frames; production ASR/TTS adapters no longer report mock wrappers as available.
- Native macOS capture downmixes 3-channel voice-processing input before resampling and fails loudly if conversion silences a live microphone.
- Whisper availability requires a loadable ggml/MLX model path; Sherpa adapters report the exact missing runtime or model file.
- Fast brain keeps an explicit served model id and fails closed on unknown ids instead of rewriting them to `local`.
- `npm pack` excludes `voice-mac/native/macos-audio/.build`.
- Speech ASR tests use `say` or a bundled wav instead of ffmpeg flite.
- Production voice runs look for a project-local Sherpa venv and refuse mock ASR.
- Offline Sherpa models emit chunked partials; Splash keep-alive warms the model and probes every 4 s.
- Voice capture keeps a pre-roll ring buffer so ASR receives the opening syllables.
- Streamed TTS clauses play through one ordered turn queue and record the full assistant reply.
- Splash keep-alive periodically sends a 1-token inference request; `/v1/models` stays a cheap health probe.
- Barge-in `spokenOffset` follows actual clause playback, and late LLM deltas cannot restart a cancelled turn.
- Startup Splash warmup runs once even if keep-alive start is awaited.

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
