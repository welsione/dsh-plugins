/**
 * Local HTTP streaming TTS adapters (Kokoro / Sherpa / CosyVoice).
 * Endpoints must be loopback or otherwise local; no cloud voice vendor is required.
 *
 * @module dsh-bot/voice-mac/tts/remote
 */

import { createMockTts } from './mock.js'

/**
 * @param {{ kind: string, endpoint?: string, msPerChar?: number }} options
 */
export function createRemoteTts(options) {
  const endpoint = String(options.endpoint || '')
  const fallback = createMockTts({ msPerChar: options.msPerChar })
  if (endpoint === '') {
    return { ...fallback, kind: options.kind + '-unavailable', available: false }
  }
  return {
    ...fallback,
    kind: options.kind,
    available: true,
    endpoint,
    async *stream(text) {
      const response = await fetch(endpoint.replace(/\/+$/u, '') + '/tts', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text }),
      })
      if (!response.ok) {
        for await (const chunk of fallback.stream(text)) yield chunk
        return
      }
      const buffer = Buffer.from(await response.arrayBuffer())
      const pcm = new Int16Array(buffer.buffer, buffer.byteOffset, Math.floor(buffer.byteLength / 2))
      yield { text: String(text), pcm, durationMs: Math.round((pcm.length / 16000) * 1000), chars: String(text).length }
    },
  }
}
