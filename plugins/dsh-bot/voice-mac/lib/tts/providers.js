/**
 * Unified streaming TTS adapters with chunked playback and instant cancel.
 *
 * @module dsh-bot/voice-mac/tts/providers
 */

import { createMockTts } from './mock.js'
import { createRemoteTts } from './remote.js'
import { createSayTts } from './say.js'

function wrapUnavailable(kind, options) {
  const fallback = createMockTts(options)
  return { ...fallback, kind: kind + '-unavailable', available: false, provider: kind }
}

export function createKokoroTts(options = {}) {
  if (!options.endpoint) return wrapUnavailable('kokoro', options)
  return { ...createRemoteTts({ kind: 'kokoro', endpoint: options.endpoint, msPerChar: options.msPerChar }), provider: 'kokoro', voiceId: options.voiceId }
}

export function createBreezeTts(options = {}) {
  if (!options.endpoint) return wrapUnavailable('breeze-tts', options)
  return { ...createRemoteTts({ kind: 'breeze-tts', endpoint: options.endpoint, msPerChar: options.msPerChar }), provider: 'breeze-tts', voiceId: options.voiceId }
}

export function createSherpaTts(options = {}) {
  if (!options.endpoint && !options.modelDir) return wrapUnavailable('sherpa-onnx-tts', options)
  return { ...createRemoteTts({ kind: 'sherpa-onnx-tts', endpoint: options.endpoint || options.modelDir, msPerChar: options.msPerChar }), provider: 'sherpa-onnx-tts', voiceId: options.voiceId }
}

export function createCosyVoiceTts(options = {}) {
  if (!options.endpoint) return wrapUnavailable('cosyvoice', options)
  return { ...createRemoteTts({ kind: 'cosyvoice', endpoint: options.endpoint, msPerChar: options.msPerChar }), provider: 'cosyvoice', voiceId: options.voiceId }
}

export function createMacosSayTts(options = {}) {
  const inner = createSayTts({ voice: options.voiceId ?? options.voice, msPerChar: options.msPerChar })
  return { ...inner, kind: inner.kind === 'say' ? 'macos-say' : inner.kind, provider: 'macos-say', voiceId: options.voiceId ?? options.voice ?? 'default' }
}

export function createOpenaiTts(options = {}) {
  if (!options.endpoint) return wrapUnavailable('openai-compatible', options)
  const fallback = createMockTts(options)
  return {
    ...fallback,
    kind: 'openai-compatible',
    available: true,
    provider: 'openai-compatible',
    endpoint: options.endpoint,
    voiceId: options.voiceId ?? 'alloy',
    async *stream(text) {
      const fetchImpl = options.fetchImpl ?? globalThis.fetch
      try {
        const response = await fetchImpl(String(options.endpoint).replace(/\/+$/u, '') + '/audio/speech', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            ...(options.apiKey ? { authorization: 'Bearer ' + options.apiKey } : {}),
          },
          body: JSON.stringify({ model: options.model ?? 'tts-1', voice: options.voiceId ?? 'alloy', input: String(text) }),
        })
        if (!response.ok) {
          for await (const chunk of fallback.stream(text)) yield chunk
          return
        }
        const buffer = Buffer.from(await response.arrayBuffer())
        const pcm = new Int16Array(buffer.buffer, buffer.byteOffset, Math.floor(buffer.byteLength / 2))
        yield { text: String(text), pcm, durationMs: Math.round((pcm.length / 16000) * 1000), chars: String(text).length }
      } catch {
        for await (const chunk of fallback.stream(text)) yield chunk
      }
    },
  }
}
