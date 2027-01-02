/**
 * Deterministic streaming TTS. Each character occupies `msPerChar` of audio
 * so spoken-offset truncation is exact.
 *
 * @module dsh-bot/voice-mac/tts/mock
 */

import { SAMPLE_RATE, toneFrame } from '../validate.js'
import { chunkUtterance } from './chunker.js'

/**
 * @param {{ msPerChar?: number, sampleRate?: number }} [options]
 */
export function createMockTts(options = {}) {
  const msPerChar = options.msPerChar ?? 42
  const sampleRate = options.sampleRate ?? SAMPLE_RATE
  let cancelled = false
  let spokenChars = 0
  let fullText = ''

  function synthesizeChunk(text) {
    const chars = String(text)
    const durationMs = Math.max(msPerChar, chars.length * msPerChar)
    const samples = Math.max(1, Math.round((durationMs / 1000) * sampleRate))
    return {
      text: chars,
      pcm: toneFrame(samples, 0.35, 240, sampleRate),
      durationMs,
      chars: chars.length,
    }
  }

  return {
    kind: 'mock',
    msPerChar,
    async *stream(text) {
      cancelled = false
      spokenChars = 0
      fullText = String(text ?? '')
      const chunks = chunkUtterance(fullText)
      for (const chunk of chunks) {
        if (cancelled) return
        yield synthesizeChunk(chunk)
      }
    },
    synthesizeChunk,
    markSpoken(chars) {
      spokenChars = Math.max(0, Math.min(fullText.length, chars))
    },
    cancel() {
      cancelled = true
    },
    spokenOffset() {
      return spokenChars
    },
    spokenText() {
      return fullText.slice(0, spokenChars)
    },
    snapshot() {
      return { cancelled, spokenChars, fullText }
    },
    reset() {
      cancelled = false
      spokenChars = 0
      fullText = ''
    },
  }
}
