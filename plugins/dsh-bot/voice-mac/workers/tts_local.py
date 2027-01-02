#!/usr/bin/env python3
"""Local Kokoro / Breeze TTS worker. Writes 16-bit mono PCM to stdout."""

from __future__ import annotations

import sys


def fail(message: str) -> None:
    sys.stderr.write(message + "\n")
    raise SystemExit(2)


def synth_kokoro(text: str, voice: str) -> bytes:
    try:
        from kokoro import KPipeline
    except Exception:
        try:
            from kokoro_onnx import Kokoro
        except Exception as exc:
            fail("Python package kokoro or kokoro_onnx is not installed")
            raise exc
        kokoro = Kokoro("kokoro-v1.0.onnx", "voices.bin")
        samples, _ = kokoro.create(text, voice=voice or "af_heart")
        import numpy as np
        pcm = (np.clip(samples, -1, 1) * 32767).astype("int16")
        return pcm.tobytes()
    pipeline = KPipeline(lang_code="a")
    chunks = []
    for _, _, audio in pipeline(text, voice=voice or "af_heart"):
        chunks.append(audio)
    import numpy as np
    audio = np.concatenate(chunks) if chunks else np.zeros(1, dtype="float32")
    pcm = (np.clip(audio, -1, 1) * 32767).astype("int16")
    return pcm.tobytes()


def main() -> int:
    if len(sys.argv) < 3:
        fail("usage: tts_local.py <kokoro|breeze-tts> <text> [voice]")
    kind = sys.argv[1]
    text = sys.argv[2]
    voice = sys.argv[3] if len(sys.argv) > 3 else ""
    if kind == "kokoro":
        sys.stdout.buffer.write(synth_kokoro(text, voice))
        return 0
    fail("breeze-tts runtime is not installed; start a local Breeze server or install the Python package")
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
