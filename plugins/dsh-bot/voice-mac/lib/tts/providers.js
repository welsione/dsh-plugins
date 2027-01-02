/**
 * Unified streaming TTS adapters with honest availability and instant cancel.
 *
 * @module dsh-bot/voice-mac/tts/providers
 */

import { spawn, spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createMockTts } from './mock.js'
import { createSayTts } from './say.js'

const WORKERS = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'workers')

function pythonImport(name) {
  const result = spawnSync('python3', ['-c', 'import ' + name], { encoding: 'utf8' })
  return result.error === undefined && result.status === 0
}

function wrapUnavailable(kind, options, detail) {
  const fallback = createMockTts(options)
  return { ...fallback, kind: kind + '-unavailable', available: false, provider: kind, detail }
}

function createWorkerTts(kind, options, ready, missing) {
  if (!ready) return wrapUnavailable(kind, options, missing)
  let current
  let cancelled = false
  return {
    kind,
    available: true,
    provider: kind,
    voiceId: options.voiceId,
    async *stream(text) {
      cancelled = false
      const pcm = await new Promise((resolve, reject) => {
        current = spawn('python3', [join(WORKERS, 'tts_local.py'), kind, String(text), options.voiceId ?? ''], {
          stdio: ['ignore', 'pipe', 'pipe'],
        })
        const chunks = []
        let err = ''
        current.stdout.on('data', (chunk) => chunks.push(chunk))
        current.stderr.on('data', (chunk) => { err += String(chunk) })
        current.on('close', (code) => {
          current = undefined
          if (cancelled) {
            resolve(new Int16Array())
            return
          }
          if (code !== 0) {
            reject(new Error(err.trim() || (kind + ' worker exited ' + code)))
            return
          }
          const buffer = Buffer.concat(chunks)
          resolve(new Int16Array(buffer.buffer, buffer.byteOffset, Math.floor(buffer.byteLength / 2)))
        })
      })
      if (cancelled) return
      yield { text: String(text), pcm, durationMs: Math.max(1, Math.round((pcm.length / 16000) * 1000)), chars: String(text).length }
    },
    cancel() {
      cancelled = true
      current?.kill('SIGTERM')
      current = undefined
    },
    markSpoken() {},
    snapshot() { return { cancelled } },
    reset() { cancelled = false },
  }
}

export function createKokoroTts(options = {}) {
  const ready = pythonImport('kokoro') || pythonImport('kokoro_onnx')
  return createWorkerTts('kokoro', options, ready, 'Python package kokoro or kokoro_onnx is not installed')
}

export function createBreezeTts(options = {}) {
  if (options.endpoint) {
    return createWorkerTts('breeze-tts', options, false, 'use local HTTP only when a Breeze server is running')
  }
  return wrapUnavailable('breeze-tts', options, 'breeze-tts runtime is not installed; start a local Breeze server or install the Python package')
}

export function createSherpaTts(options = {}) {
  if (!pythonImport('sherpa_onnx')) {
    return wrapUnavailable('sherpa-onnx-tts', options, 'Python package sherpa_onnx is not installed')
  }
  return wrapUnavailable('sherpa-onnx-tts', options, 'sherpa-onnx TTS worker is not configured')
}

export function createCosyVoiceTts(options = {}) {
  if (!options.endpoint) return wrapUnavailable('cosyvoice', options, 'cosyvoice needs a running local HTTP server')
  return wrapUnavailable('cosyvoice', options, 'cosyvoice endpoint was set but this build requires a live local server check at runtime')
}

export function createMacosSayTts(options = {}) {
  const inner = createSayTts({ voice: options.voiceId ?? options.voice, msPerChar: options.msPerChar })
  return { ...inner, kind: inner.kind === 'say' ? 'macos-say' : inner.kind, provider: 'macos-say', voiceId: options.voiceId ?? options.voice ?? 'default' }
}

export function createOpenaiTts(options = {}) {
  if (!options.endpoint) return wrapUnavailable('openai-compatible', options, 'TTS endpoint missing')
  let cancelled = false
  return {
    kind: 'openai-compatible',
    available: true,
    provider: 'openai-compatible',
    endpoint: options.endpoint,
    voiceId: options.voiceId ?? 'alloy',
    async *stream(text) {
      cancelled = false
      const fetchImpl = options.fetchImpl ?? globalThis.fetch
      const response = await fetchImpl(String(options.endpoint).replace(/\/+$/u, '') + '/audio/speech', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(options.apiKey ? { authorization: 'Bearer ' + options.apiKey } : {}),
        },
        body: JSON.stringify({ model: options.model ?? 'tts-1', voice: options.voiceId ?? 'alloy', input: String(text) }),
      })
      if (!response.ok) throw new Error('openai-compatible TTS failed with HTTP ' + response.status)
      if (cancelled) return
      const buffer = Buffer.from(await response.arrayBuffer())
      const pcm = new Int16Array(buffer.buffer, buffer.byteOffset, Math.floor(buffer.byteLength / 2))
      yield { text: String(text), pcm, durationMs: Math.round((pcm.length / 16000) * 1000), chars: String(text).length }
    },
    cancel() { cancelled = true },
    markSpoken() {},
    snapshot() { return { cancelled } },
    reset() { cancelled = false },
  }
}
