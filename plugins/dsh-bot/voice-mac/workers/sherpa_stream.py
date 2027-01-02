#!/usr/bin/env python3
"""Streaming sherpa-onnx worker for Paraformer / SenseVoice.

Protocol (stdin):
  START <paraformer|sensevoice> <model_dir>
  PCM <nbytes>
  <raw int16le bytes>
  END
  QUIT

Protocol (stdout JSON lines):
  {"partial":"..."}
  {"final":"..."}
  {"error":"..."}
"""

from __future__ import annotations

import json
import os
import sys


def emit(payload: dict) -> None:
    sys.stdout.write(json.dumps(payload, ensure_ascii=False) + "\n")
    sys.stdout.flush()


def load_recognizer(kind: str, model_dir: str):
    try:
        import sherpa_onnx
    except Exception as exc:  # pragma: no cover - runtime probe
        raise RuntimeError("Python package sherpa_onnx is not installed") from exc

    if kind == "sensevoice":
        model = os.path.join(model_dir, "model.int8.onnx")
        if not os.path.exists(model):
            model = os.path.join(model_dir, "model.onnx")
        tokens = os.path.join(model_dir, "tokens.txt")
        return sherpa_onnx.OfflineRecognizer.from_sense_voice(
            model=model,
            tokens=tokens,
            use_itn=True,
        )
    encoder = os.path.join(model_dir, "encoder.onnx")
    decoder = os.path.join(model_dir, "decoder.onnx")
    tokens = os.path.join(model_dir, "tokens.txt")
    return sherpa_onnx.OnlineRecognizer.from_paraformer(
        tokens=tokens,
        encoder=encoder,
        decoder=decoder,
        num_threads=2,
        sample_rate=16000,
        feature_dim=80,
        decoding_method="greedy_search",
    )


def main() -> int:
    recognizer = None
    stream = None
    kind = "paraformer"
    pcm = bytearray()
    while True:
        line = sys.stdin.buffer.readline()
        if not line:
            break
        text = line.decode("utf-8", "replace").strip()
        if text.startswith("START "):
            _, kind, model_dir = text.split(" ", 2)
            recognizer = load_recognizer(kind, model_dir)
            stream = recognizer.create_stream() if hasattr(recognizer, "create_stream") else None
            pcm = bytearray()
            emit({"ready": True, "kind": kind})
            continue
        if text.startswith("PCM "):
            nbytes = int(text.split(" ", 1)[1])
            chunk = sys.stdin.buffer.read(nbytes)
            pcm.extend(chunk)
            if stream is not None:
                import array
                samples = array.array("h")
                samples.frombytes(chunk)
                stream.accept_waveform(16000, [s / 32768.0 for s in samples])
                while recognizer.is_ready(stream):
                    recognizer.decode_stream(stream)
                emit({"partial": recognizer.get_result(stream)})
            continue
        if text == "END":
            if recognizer is None:
                emit({"final": ""})
                continue
            if stream is not None:
                emit({"final": recognizer.get_result(stream)})
            else:
                import array
                samples = array.array("h")
                samples.frombytes(bytes(pcm))
                offline = recognizer.create_stream()
                offline.accept_waveform(16000, [s / 32768.0 for s in samples])
                recognizer.decode_stream(offline)
                emit({"final": offline.result.text})
            pcm = bytearray()
            continue
        if text == "QUIT":
            break
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:
        emit({"error": str(exc)})
        raise SystemExit(1)
