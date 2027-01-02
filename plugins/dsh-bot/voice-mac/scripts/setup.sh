#!/usr/bin/env bash
# Local-first setup for the DSH Mac Studio voice engine.
# Does not install cloud voice SDKs. Optional MLX / Sherpa / LiveKit steps
# run only on Darwin arm64 when the matching package manager is present.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
echo "dsh-bot voice-mac setup"
echo "engine root: $ROOT"

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js 22.19+ is required" >&2
  exit 1
fi

echo "node: $(node -v)"

OS="$(uname -s)"
ARCH="$(uname -m)"
echo "platform: $OS $ARCH"

if [[ "$OS" == "Darwin" && "$ARCH" == "arm64" ]]; then
  echo "Apple Silicon detected."
  if command -v brew >/dev/null 2>&1; then
    echo "Homebrew found. Optional packages (sox, python) can be installed with:"
    echo "  brew install python sox"
  fi
  if command -v python3 >/dev/null 2>&1; then
    echo "python3: $(python3 --version)"
    echo "Optional local models:"
    echo "  python3 -m pip install mlx-lm"
    echo "  # Sherpa-ONNX streaming models: set SHERPA_ONNX_MODEL_DIR"
    echo "  # Silero VAD ONNX: set SILERO_VAD_MODEL"
  fi
  echo "Start a local OpenAI-compatible server (mlx-lm or equivalent) on :8080"
  echo "Zero-setup TTS fallback: macOS say"
else
  echo "This host is not Apple Silicon Mac Studio."
  echo "Automated tests use the deterministic mock audio/ASR/TTS adapters."
  echo "Hardware capture, AEC, MLX, and say require a real Mac."
fi

node "$ROOT/scripts/check.mjs"
echo "setup complete"
