/**
 * macOS `say` fallback for zero-setup smoke testing. Local only.
 *
 * @module dsh-bot/voice-mac/tts/say
 */

import { spawn } from 'node:child_process'
import { VoiceError } from '../errors.js'
import { createMockTts } from './mock.js'

/**
 * @param {{ voice?: string, msPerChar?: number }} [options]
 */
export function createSayTts(options = {}) {
  if (process.platform !== 'darwin') {
    const fallback = createMockTts(options)
    return { ...fallback, kind: 'say-unavailable' }
  }
  const inner = createMockTts(options)
  let current
  return {
    ...inner,
    kind: 'say',
    async *stream(text) {
      inner.reset()
      current = spawn('say', options.voice ? ['-v', options.voice, String(text)] : [String(text)], {
        stdio: ['ignore', 'ignore', 'pipe'],
      })
      for await (const chunk of inner.stream(text)) {
        yield chunk
      }
    },
    cancel() {
      inner.cancel()
      current?.kill('SIGTERM')
      current = undefined
    },
  }
}

export function sayAvailable() {
  return process.platform === 'darwin'
}

export function assertSay() {
  if (!sayAvailable()) throw new VoiceError('TTS_UNAVAILABLE', 'macOS say is not available on this platform')
}
