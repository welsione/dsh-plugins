/**
 * Real local ASR adapters. Mock is never marked available for production providers.
 *
 * @module dsh-bot/voice-mac/asr/providers
 */

import { spawn, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { pcmToWav } from '../pcm.js'
import { createMockAsr } from './mock.js'
import { inspectSherpaModel, inspectWhisperModel, probeSherpaRuntime, probeWhisperRuntime } from './runtime.js'

const WORKERS = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'workers')

function wrapUnavailable(kind, options, detail) {
  const fallback = createMockAsr(options)
  return {
    ...fallback,
    kind: kind + '-unavailable',
    available: false,
    provider: kind,
    detail,
    writePcm() {},
  }
}

function transcribeSherpaCli(runtime, kind, modelDir, wavPath) {
  const model = inspectSherpaModel(modelDir, kind)
  if (!model.ok) return ''
  const binary = runtime.binary ?? 'sherpa-onnx-offline'
  const args = ['--tokens=' + model.tokens]
  if (kind === 'sensevoice') args.push('--sense-voice-model=' + model.model)
  else if (model.encoder && model.decoder) {
    args.push('--paraformer-encoder=' + model.encoder, '--paraformer-decoder=' + model.decoder)
  } else if (model.model) {
    args.push('--paraformer=' + model.model)
  }
  args.push(wavPath)
  const result = spawnSync(binary, args, { encoding: 'utf8' })
  const text = String(result.stdout || '')
  const match = text.match(/"text"\s*:\s*"([^"]*)"/) || text.match(/^\s*(.+)$/m)
  return (match?.[1] ?? text).replace(/^\s+|\s+$/g, '')
}

function createSherpaCliAsr(kind, options, runtime) {
  const modelDir = options.modelDir ?? ''
  const chunks = []
  let partial = ''
  return {
    kind,
    available: true,
    provider: kind,
    modelDir,
    runtime: runtime.kind,
    startUtterance() { chunks.length = 0; partial = '' },
    writePcm(frame) { chunks.push(Buffer.from(frame.buffer, frame.byteOffset, frame.byteLength)) },
    accept() { return { partial, final: '', events: [] } },
    finish() {
      const pcm = Buffer.concat(chunks)
      const dir = mkdtempSync(join(tmpdir(), 'dsh-sherpa-'))
      const wav = join(dir, 'utt.wav')
      try {
        writeFileSync(wav, pcmToWav(pcm))
        const workerKind = kind.includes('sensevoice') ? 'sensevoice' : 'paraformer'
        const text = transcribeSherpaCli(runtime, workerKind, modelDir, wav)
        chunks.length = 0
        return { partial: '', final: text, events: text === '' ? [] : [{ type: 'final', text }] }
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
    },
    reset() { chunks.length = 0; partial = '' },
    enqueue() {},
    snapshot() { return { bytes: chunks.reduce((n, c) => n + c.length, 0) } },
  }
}

function createSherpaWorkerAsr(kind, options) {
  const modelDir = options.modelDir ?? ''
  const workerKind = kind.includes('sensevoice') ? 'sensevoice' : 'paraformer'
  const model = inspectSherpaModel(modelDir, workerKind)
  if (!model.ok) return wrapUnavailable(kind, options, model.detail)
  const runtime = probeSherpaRuntime()
  if (!runtime.available) return wrapUnavailable(kind, options, runtime.detail)
  if (runtime.kind === 'cli') return createSherpaCliAsr(kind, options, runtime)

  const python = runtime.python || 'python3'
  const streamingNative = Boolean(model.encoder && model.decoder)
  let child
  let partial = ''
  let finalText = ''
  let pending = ''
  let bytes = 0
  let lastPartialAt = 0
  const chunks = []
  const partialEveryBytes = Math.max(3200, Math.round(((options.partialMs ?? 400) / 1000) * 16000 * 2))

  function onStdout(chunk) {
    pending += String(chunk)
    const lines = pending.split('\n')
    pending = lines.pop() ?? ''
    for (const line of lines) {
      if (line.trim() === '') continue
      try {
        const payload = JSON.parse(line)
        if (typeof payload.partial === 'string') partial = payload.partial
        if (typeof payload.final === 'string') finalText = payload.final
      } catch { /* ignore malformed worker lines */ }
    }
  }

  function ensure() {
    if (child) return
    child = spawn(python, [join(WORKERS, 'sherpa_stream.py')], { stdio: ['pipe', 'pipe', 'pipe'] })
    child.stdout.on('data', onStdout)
    child.stdin.write('START ' + workerKind + ' ' + modelDir + '\n')
  }

  function transcribeOnce() {
    const dir = mkdtempSync(join(tmpdir(), 'dsh-sherpa-'))
    const wav = join(dir, 'utt.wav')
    try {
      writeFileSync(wav, pcmToWav(Buffer.concat(chunks)))
      const result = spawnSync(python, [join(WORKERS, 'sherpa_stream.py'), '--once', workerKind, modelDir, wav], {
        encoding: 'utf8',
      })
      for (const line of String(result.stdout || '').split('\n')) {
        if (line.trim() === '') continue
        try {
          const payload = JSON.parse(line)
          if (typeof payload.final === 'string' && payload.final !== '') return payload.final
        } catch { /* ignore malformed worker lines */ }
      }
      return ''
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }

  return {
    kind,
    available: true,
    provider: kind,
    modelDir,
    runtime: 'python',
    python,
    partialMode: streamingNative ? 'streaming' : 'chunked-offline',
    startUtterance() {
      partial = ''
      finalText = ''
      bytes = 0
      lastPartialAt = 0
      chunks.length = 0
      ensure()
    },
    writePcm(frame) {
      ensure()
      const buf = Buffer.from(frame.buffer, frame.byteOffset, frame.byteLength)
      chunks.push(buf)
      bytes += buf.length
      child.stdin.write('PCM ' + buf.length + '\n')
      child.stdin.write(buf)
      if (!streamingNative && bytes - lastPartialAt >= partialEveryBytes) {
        lastPartialAt = bytes
        child.stdin.write('PARTIAL\n')
      }
    },
    accept() {
      return { partial, final: '', events: partial === '' ? [] : [{ type: 'partial', text: partial }] }
    },
    finish() {
      try { child?.stdin?.write('END\n') } catch { /* worker may have exited */ }
      const text = transcribeOnce() || finalText || partial
      partial = ''
      finalText = ''
      bytes = 0
      chunks.length = 0
      return { partial: '', final: text, events: text === '' ? [] : [{ type: 'final', text }] }
    },
    reset() {
      try { child?.stdin?.write('QUIT\n') } catch { /* ignore */ }
      child?.kill('SIGTERM')
      child = undefined
      partial = ''
      finalText = ''
      bytes = 0
      chunks.length = 0
    },
    enqueue() {},
    snapshot() { return { partial, bytes, partialMode: streamingNative ? 'streaming' : 'chunked-offline' } },
  }
}

export function createParaformerAsr(options = {}) {
  return createSherpaWorkerAsr('sherpa-onnx-paraformer', options)
}

export function createSenseVoiceAsr(options = {}) {
  return createSherpaWorkerAsr('sherpa-onnx-sensevoice', options)
}

function whisperArgs(binary, modelPath, wavPath) {
  if (binary.includes('mlx')) return ['--model', modelPath, wavPath]
  if (binary === 'whisper' || binary.endsWith('/whisper')) {
    return [wavPath, '--model', modelPath, '--output_format', 'txt', '--output_dir', '-']
  }
  return ['-m', modelPath, '-f', wavPath, '-nt', '-np']
}

function cleanWhisperText(stdout) {
  return String(stdout || '')
    .split('\n')
    .map((line) => line.replace(/^\[[^\]]+\]\s*/, '').trim())
    .filter((line) => line !== '' && !line.startsWith('whisper_') && !line.startsWith('system_info'))
    .join(' ')
    .trim()
}

export function createWhisperAsr(options = {}) {
  const probe = probeWhisperRuntime({ binary: options.binary, model: options.model })
  if (!probe.available) {
    return wrapUnavailable('whisper', options, probe.detail)
  }
  const chunks = []
  let partial = ''
  return {
    kind: 'whisper',
    available: true,
    provider: 'whisper',
    binary: probe.binary,
    model: probe.model,
    startUtterance() { chunks.length = 0; partial = '' },
    writePcm(frame) { chunks.push(Buffer.from(frame.buffer, frame.byteOffset, frame.byteLength)) },
    accept() { return { partial, final: '', events: [] } },
    finish() {
      const pcm = Buffer.concat(chunks)
      const dir = mkdtempSync(join(tmpdir(), 'dsh-whisper-'))
      const wav = join(dir, 'utt.wav')
      try {
        writeFileSync(wav, pcmToWav(pcm))
        const result = spawnSync(probe.binary, whisperArgs(probe.binary, probe.model, wav), { encoding: 'utf8' })
        const text = cleanWhisperText(result.stdout)
        chunks.length = 0
        return { partial: '', final: text, events: text === '' ? [] : [{ type: 'final', text }] }
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
    },
    reset() { chunks.length = 0; partial = '' },
    enqueue() {},
    snapshot() { return { bytes: chunks.reduce((n, c) => n + c.length, 0) } },
  }
}

export function createOpenaiAsr(options = {}) {
  const endpoint = String(options.endpoint || '')
  if (endpoint === '') return wrapUnavailable('openai-compatible', options, 'ASR endpoint missing')
  const chunks = []
  let partial = ''
  return {
    kind: 'openai-compatible',
    available: true,
    endpoint,
    provider: 'openai-compatible',
    startUtterance() { chunks.length = 0; partial = '' },
    writePcm(frame) { chunks.push(Buffer.from(frame.buffer, frame.byteOffset, frame.byteLength)) },
    accept() { return { partial, final: '', events: partial === '' ? [] : [{ type: 'partial', text: partial }] } },
    async finishAsync() {
      const wav = pcmToWav(Buffer.concat(chunks))
      const fetchImpl = options.fetchImpl ?? globalThis.fetch
      const response = await fetchImpl(endpoint.replace(/\/+$/u, '') + '/audio/transcriptions', {
        method: 'POST',
        headers: {
          'content-type': 'audio/wav',
          ...(options.apiKey ? { authorization: 'Bearer ' + options.apiKey } : {}),
        },
        body: wav,
      })
      if (!response.ok) return { partial: '', final: '', events: [] }
      const payload = await response.json()
      const text = typeof payload.text === 'string' ? payload.text : ''
      chunks.length = 0
      return { partial: '', final: text, events: text === '' ? [] : [{ type: 'final', text }] }
    },
    finish() {
      return { partial: '', final: partial, events: [] }
    },
    reset() { chunks.length = 0; partial = '' },
    enqueue() {},
    snapshot() { return { bytes: chunks.reduce((n, c) => n + c.length, 0) } },
  }
}

export { inspectWhisperModel, probeSherpaRuntime, probeWhisperRuntime }
