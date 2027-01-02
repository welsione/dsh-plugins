#!/usr/bin/env python3
"""Streaming sherpa-onnx worker for Paraformer / SenseVoice.

Protocol (stdin):
  START <paraformer|sensevoice> <model_dir>
  PCM <nbytes>
  <raw int16le bytes>
  PARTIAL
  END
  QUIT

Offline Paraformer / SenseVoice have no native partials. PARTIAL re-decodes
the audio accumulated so far and returns that text as a chunked partial.

One-shot:
  python3 sherpa_stream.py --once <paraformer|sensevoice> <model_dir> <wav>

Protocol (stdout JSON lines):
  {"partial":"..."}
  {"final":"..."}
  {"error":"..."}
"""

from __future__ import annotations

import json
import os
import sys
import wave


def emit(payload: dict) -> None:
    sys.stdout.write(json.dumps(payload, ensure_ascii=False) + "\n")
    sys.stdout.flush()


def first_existing(model_dir: str, names: list[str]) -> str:
    for name in names:
        path = os.path.join(model_dir, name)
        if os.path.exists(path):
            return path
    return ""


def load_recognizer(kind: str, model_dir: str):
    try:
        import sherpa_onnx
    except Exception as exc:  # pragma: no cover - runtime probe
        raise RuntimeError("Python package sherpa_onnx is not installed") from exc

    tokens = os.path.join(model_dir, "tokens.txt")
    if kind == "sensevoice":
        model = first_existing(model_dir, ["model.int8.onnx", "model.onnx"])
        if model == "":
            raise RuntimeError("SenseVoice model.int8.onnx or model.onnx missing in " + model_dir)
        return sherpa_onnx.OfflineRecognizer.from_sense_voice(
            model=model,
            tokens=tokens,
            use_itn=True,
        )

    encoder = first_existing(model_dir, ["encoder.int8.onnx", "encoder.onnx"])
    decoder = first_existing(model_dir, ["decoder.int8.onnx", "decoder.onnx"])
    if encoder and decoder:
        return sherpa_onnx.OnlineRecognizer.from_paraformer(
            tokens=tokens,
            encoder=encoder,
            decoder=decoder,
            num_threads=2,
            sample_rate=16000,
            feature_dim=80,
            decoding_method="greedy_search",
        )

    model = first_existing(model_dir, ["model.int8.onnx", "model.onnx"])
    if model == "":
        raise RuntimeError("Paraformer encoder/decoder or model.onnx missing in " + model_dir)
    return sherpa_onnx.OfflineRecognizer.from_paraformer(
        paraformer=model,
        tokens=tokens,
        num_threads=2,
        sample_rate=16000,
        feature_dim=80,
        decoding_method="greedy_search",
    )


def decode_offline(recognizer, samples) -> str:
    stream = recognizer.create_stream()
    stream.accept_waveform(16000, samples)
    recognizer.decode_stream(stream)
    result = stream.result
    return result.text if hasattr(result, "text") else str(result)


def samples_from_pcm(pcm: bytes):
    import array
    samples = array.array("h")
    samples.frombytes(pcm)
    return [s / 32768.0 for s in samples]


def samples_from_wav(path: str):
    with wave.open(path, "rb") as wav:
        frames = wav.readframes(wav.getnframes())
        if wav.getsampwidth() != 2:
            raise RuntimeError("expected 16-bit wav")
        return samples_from_pcm(frames)


def transcribe_once(kind: str, model_dir: str, wav_path: str) -> str:
    recognizer = load_recognizer(kind, model_dir)
    samples = samples_from_wav(wav_path)
    if hasattr(recognizer, "is_ready"):
        stream = recognizer.create_stream()
        stream.accept_waveform(16000, samples)
        while recognizer.is_ready(stream):
            recognizer.decode_stream(stream)
        return recognizer.get_result(stream)
    return decode_offline(recognizer, samples)


def main() -> int:
    if len(sys.argv) >= 5 and sys.argv[1] == "--once":
        text = transcribe_once(sys.argv[2], sys.argv[3], sys.argv[4])
        emit({"final": text})
        return 0

    recognizer = None
    stream = None
    online = False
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
            online = type(recognizer).__name__ == "OnlineRecognizer"
            stream = recognizer.create_stream() if online else None
            pcm = bytearray()
            emit({"ready": True, "kind": kind, "online": online})
            continue
        if text.startswith("PCM "):
            nbytes = int(text.split(" ", 1)[1])
            chunk = sys.stdin.buffer.read(nbytes)
            pcm.extend(chunk)
            if online and stream is not None:
                stream.accept_waveform(16000, samples_from_pcm(chunk))
                while recognizer.is_ready(stream):
                    recognizer.decode_stream(stream)
                emit({"partial": recognizer.get_result(stream), "mode": "streaming"})
            continue
        if text == "PARTIAL":
            if recognizer is None or len(pcm) < 3200:
                emit({"partial": "", "mode": "chunked-offline"})
                continue
            if online and stream is not None:
                emit({"partial": recognizer.get_result(stream), "mode": "streaming"})
            else:
                emit({"partial": decode_offline(recognizer, samples_from_pcm(bytes(pcm))), "mode": "chunked-offline"})
            continue
        if text == "END":
            if recognizer is None:
                emit({"final": ""})
                continue
            if online and stream is not None:
                emit({"final": recognizer.get_result(stream)})
            else:
                emit({"final": decode_offline(recognizer, samples_from_pcm(bytes(pcm)))})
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
