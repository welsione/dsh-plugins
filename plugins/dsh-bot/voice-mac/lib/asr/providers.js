/**
 * Real local ASR adapters. Mock is never marked available for production providers.
 *
 * @module dsh-bot/voice-mac/asr/providers
 */

import { spawn, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { pcmToWav } from '../pcm.js'
import { createMockAsr } from './mock.js'

const WORKERS = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'workers')

function binaryExists(name) {
  if (typeof name !== 'string' || name.trim() === '') return false
  const result = spawnSync(name, ['--help'], { encoding: 'utf8' })
  return result.error === undefined
}

function pythonImport(name) {
  const result = spawnSync('python3', ['-c', 'import ' + name], { encoding: 'utf8' })
  return result.error === undefined && result.status === 0
}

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

function createSherpaWorkerAsr(kind, options) {
  const modelDir = options.modelDir ?? ''
  if (modelDir === '' || !existsSync(modelDir)) {
    return wrapUnavailable(kind, options, 'model directory missing')
  }
  if (!pythonImport('sherpa_onnx')) {
    return wrapUnavailable(kind, options, 'Python package sherpa_onnx is not installed')
  }
  let child
  let partial = ''
  let finalText = ''
  let pending = ''
  const workerKind = kind.includes('sensevoice') ? 'sensevoice' : 'paraformer'

  function ensure() {
    if (child) return
    child = spawn('python3', [join(WORKERS, 'sherpa_stream.py')], { stdio: ['pipe', 'pipe', 'pipe'] })
    child.stdout.on('data', (chunk) => {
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
    })
    child.stdin.write('START ' + workerKind + ' ' + modelDir + '\n')
  }

  return {
    kind,
    available: true,
    provider: kind,
    modelDir,
    startUtterance() {
      partial = ''
      finalText = ''
      ensure()
    },
    writePcm(frame) {
      ensure()
      const bytes = Buffer.from(frame.buffer, frame.byteOffset, frame.byteLength)
      child.stdin.write('PCM ' + bytes.length + '\n')
      child.stdin.write(bytes)
    },
    accept() {
      return { partial, final: '', events: partial === '' ? [] : [{ type: 'partial', text: partial }] }
    },
    finish() {
      try { child?.stdin?.write('END\n') } catch { /* worker may have exited */ }
      const text = finalText || partial
      partial = ''
      return { partial: '', final: text, events: text === '' ? [] : [{ type: 'final', text }] }
    },
    reset() {
      try { child?.stdin?.write('QUIT\n') } catch { /* ignore */ }
      child?.kill('SIGTERM')
      child = undefined
      partial = ''
      finalText = ''
    },
    enqueue() {},
    snapshot() { return { partial, finalText, running: child !== undefined } },
  }
}

export function createParaformerAsr(options = {}) {
  return createSherpaWorkerAsr('sherpa-onnx-paraformer', options)
}

export function createSenseVoiceAsr(options = {}) {
  return createSherpaWorkerAsr('sherpa-onnx-sensevoice', options)
}

export function createWhisperAsr(options = {}) {
  const binary = options.binary && options.binary.trim() !== ''
    ? options.binary
    : (binaryExists('mlx_whisper') ? 'mlx_whisper' : (binaryExists('whisper-cli') ? 'whisper-cli' : 'whisper'))
  if (!binaryExists(binary)) {
    return wrapUnavailable('whisper', options, 'mlx_whisper / whisper-cli / whisper is not installed')
  }
  const chunks = []
  let partial = ''
  return {
    kind: 'whisper',
    available: true,
    provider: 'whisper',
    binary,
    startUtterance() { chunks.length = 0; partial = '' },
    writePcm(frame) { chunks.push(Buffer.from(frame.buffer, frame.byteOffset, frame.byteLength)) },
    accept() { return { partial, final: '', events: [] } },
    finish() {
      const pcm = Buffer.concat(chunks)
      const wav = pcmToWav(pcm)
      const result = spawnSync(binary, ['--output-txt', '-'], { input: wav, encoding: 'utf8' })
      const text = String(result.stdout || '').trim()
      chunks.length = 0
      return { partial: '', final: text, events: text === '' ? [] : [{ type: 'final', text }] }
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
