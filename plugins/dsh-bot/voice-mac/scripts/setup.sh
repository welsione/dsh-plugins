#!/usr/bin/env bash
# Local-first setup for the DSH Mac Studio voice engine.
# Does not install cloud voice SDKs. Creates a project-local Python venv for
# sherpa-onnx so system python 3.9 is not required.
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

pick_python() {
  for candidate in python3.12 python3.11 /opt/homebrew/bin/python3.12 /opt/homebrew/bin/python3.11 python3; do
    if command -v "$candidate" >/dev/null 2>&1; then
      echo "$candidate"
      return
    fi
  done
}

PYTHON="$(pick_python || true)"
if [[ -n "${PYTHON}" ]]; then
  echo "python: $PYTHON ($("$PYTHON" --version 2>&1))"
  VENV="$ROOT/.venv"
  if [[ ! -x "$VENV/bin/python" ]]; then
    echo "creating $VENV"
    "$PYTHON" -m venv "$VENV"
  fi
  echo "installing sherpa-onnx into $VENV"
  "$VENV/bin/python" -m pip install --upgrade pip >/dev/null
  if "$VENV/bin/python" -m pip install 'sherpa-onnx'; then
    echo "sherpa_onnx ready: $VENV/bin/python"
  else
    echo "sherpa-onnx install failed. ASR will stay unavailable until this succeeds." >&2
  fi
else
  echo "No Python 3 found. Install Python 3.11+ and re-run setup." >&2
fi

if [[ "$OS" == "Darwin" && "$ARCH" == "arm64" ]]; then
  echo "Apple Silicon detected."
  echo "Build native audio:"
  echo "  cd $ROOT/native/macos-audio && swift build -c release"
  echo "Downloaded Sherpa models are discovered under VOICE_MODELS_DIR or /Volumes/Data/models:"
  echo "  sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2025-09-09"
  echo "  sherpa-onnx-paraformer-zh-2025-10-07"
  echo "Those two models are offline. The engine emits chunked partials by re-decoding audio so far."
  echo "True streaming partials need a streaming model such as sherpa-onnx-streaming-paraformer-bilingual-zh-en."
  echo "Zero-setup TTS fallback: macOS say"
else
  echo "This host is not Apple Silicon Mac Studio."
  echo "Automated tests use the deterministic mock audio/ASR/TTS adapters."
  echo "Hardware capture, AEC, MLX, and say require a real Mac."
fi

node "$ROOT/scripts/check.mjs"
echo "setup complete"
