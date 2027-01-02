# DSH Bot Mac Studio voice engine

Local-first, full-duplex real-time voice for Apple Silicon Mac Studio. No cloud voice API is required.

The engine sits beside `dsh-bot`:

- **Fast brain** talks to a named local profile (`splash-fast`, `splash-vision`, `mlx-local`, `ollama`, `openai-compatible`, `deepseek`, `mock`) for short spoken replies, bot routing, and interrupt decisions. Splash profiles send a keep-alive heartbeat so `--idle-release` does not unload weights.
- **Slow brain** connects to the authenticated `dsh-bot` WebSocket (`local-auth.token`, loopback Host/Origin) for real tasks, switches, `barge_in`, `confirm_action`, streaming deltas, and delegation events.
- Capture stays live while the assistant speaks. AEC + VAD implement user barge-in and AI proactive interrupt.
- Live `inputLevel` / `outputLevel` and orb states `interrupted` / `ai_interrupting` go out on the existing WebSocket so `orb-mac` and `/orb` stay visual-only.

Automated tests use deterministic mock audio, ASR, VAD, and TTS. Hardware capture, MLX, Sherpa-ONNX, Silero, LiveKit, and `say` need a real Mac.

## Requirements

- macOS 13+ on Apple Silicon for hardware I/O
- Node.js `^22.19.0 || >=24.0.0`
- `dsh-bot` listening on `ws://127.0.0.1:17890`
- Optional: Python 3, `mlx-lm`, Sherpa-ONNX, Silero VAD ONNX, LiveKit, Swift (orb), `sox`

## Setup and doctor

From the repository root:

```bash
npm run voice:setup --workspace dsh-bot
npm run voice:check --workspace dsh-bot
npm run voice:models --workspace dsh-bot
```

`setup` creates `plugins/dsh-bot/voice-mac/.venv` with Python 3.11+ when available and installs `sherpa-onnx` there. The engine looks for that venv, `$DSH_HOME/dsh-bot/voice-venv`, `SHERPA_PYTHON`, then Homebrew `python3.12` / `python3.11`. System `python3` 3.9 without `sherpa_onnx` is not treated as a working ASR runtime.

`check` fails only when Node is missing. Mac-only tools are warnings unless you pass `--strict-mac`.

A normal `voice-mac run` refuses mock ASR. Offline SenseVoice / Paraformer models emit chunked partials by re-decoding audio so far. Native streaming partials need a streaming model such as `sherpa-onnx-streaming-paraformer-bilingual-zh-en`.

## Run on Mac Studio

1. Start `dsh-bot` (plugin inside DSH, or `npm run serve --workspace dsh-bot` for the local protocol host).
2. Optionally start a local OpenAI-compatible server on `http://127.0.0.1:8080/v1`.
3. Start the voice engine:

```bash
npm run voice:run --workspace dsh-bot -- --audio macos
```

Zero-setup TTS fallback is macOS `say`. Set `DSH_VOICE_FAST_BRAIN` to override the fast-brain endpoint.

4. Open the orb:

```bash
cd plugins/dsh-bot/orb-mac
swift build -c release
.build/release/DSHOrb
```

Or browse `http://127.0.0.1:17890/orb`.

## Architecture

```
mic PCM ─► AEC ─► Silero/energy VAD ─► streaming ASR partials
                      │
                      ├─ user barge-in (<150ms flush) ─► dsh-bot barge_in + spoken truncation
                      └─ interrupt controller ◄─ dsh-bot task/safety events
                                                │
                                     fast brain / slow brain
                                                │
                                     sentence-chunked TTS ─► speaker
                                                │
                                     voice_telemetry ─► orb amplitude + interrupt states
```

Full-duplex states: `idle`, `listening`, `user_speaking`, `endpointing`, `thinking`, `speaking`, `interrupted`, `ai_interrupting`, `confirming`.

## Tests

```bash
npm test --workspace dsh-bot
```

Phase 1 tests stay in `plugins/dsh-bot/test`. Phase 2 tests live in `voice-mac/test` and cover the duplex state machine, AEC, cough filtering, barge-in truncation, AI interrupt, TTS cancellation, authenticated bridge round-trip, amplitude forwarding, and the doctor command.

`macos-say` still synthesizes a real WAV before playback. The adapter prewarms `say` and uses an 8-character lead-in. Mac Studio first-chunk latency was still about 580–690 ms, above the 150 ms target. Cancellation stays immediate. A faster local TTS is used only when Kokoro or another real runtime is actually available.

Splash keep-alive probes `/v1/models` every 4 s and sends a `max_tokens: 1` inference warmup every 4.5 minutes (`keepAlive.warmupIntervalMs`). `/v1/models` alone does not reset Splash `--idle-release`.

## Hardware still to verify on Mac Studio

- `downmix-self-test` builds a 3-channel buffer and keeps channel 0 signal
- `npm test --workspace dsh-bot` on Mac, including the speech fixture without ffmpeg flite
- Project venv `sherpa_onnx` is discovered and production run selects SenseVoice or Paraformer
- Chunked offline partials are non-empty during a live utterance
- Splash stays warm across idle gaps with periodic inference warmup
- Opening Chinese syllables are preserved by the ASR pre-roll buffer
- Multi-clause streamed replies play in order and record the full assistant turn
- `macos-say` first-chunk latency after prewarm
- Real microphone/speaker AEC, orb amplitude, and Open Settings from the Mac menu
