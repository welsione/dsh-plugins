/**
 * Deterministic streaming ASR for tests.
 *
 * The test scripts an utterance. As voiced frames arrive, the adapter emits
 * incremental partial transcripts about every `partialMs`.
 *
 * @module dsh-bot/voice-mac/asr/mock
 */

import { FRAME_MS } from '../validate.js'

/**
 * @param {{
 *   partialMs?: number,
 *   frameMs?: number,
 *   script?: string[],
 * }} [options]
 */
export function createMockAsr(options = {}) {
  const partialMs = options.partialMs ?? 150
  const frameMs = options.frameMs ?? FRAME_MS
  /** @type {string[]} */
  const script = [...(options.script ?? [])]
  let current = ''
  let consumedMs = 0
  let lastPartialAt = 0
  let cursor = 0
  let active = false

  function nextUtterance() {
    current = script.shift() ?? ''
    cursor = 0
    consumedMs = 0
    lastPartialAt = 0
    active = current !== ''
    return current
  }

  return {
    kind: 'mock',
    enqueue(text) {
      script.push(String(text))
    },
    startUtterance(text) {
      if (typeof text === 'string' && text !== '') current = text
      else if (current === '') nextUtterance()
      active = current !== ''
      cursor = 0
      consumedMs = 0
      lastPartialAt = 0
    },
    /**
     * @param {{ speaking: boolean, voiced: boolean }} vad
     */
    accept(vad) {
      const events = []
      if (!active && vad.speaking) nextUtterance()
      if (!active) return { partial: '', final: '', events }
      if (vad.voiced) consumedMs += frameMs
      if (consumedMs - lastPartialAt >= partialMs || (vad.speaking && cursor === 0)) {
        lastPartialAt = consumedMs
        const step = Math.max(1, Math.ceil(current.length / 6))
        cursor = Math.min(current.length, cursor + step)
        const partial = current.slice(0, cursor)
        events.push({ type: 'partial', text: partial, atMs: consumedMs })
      }
      return { partial: current.slice(0, cursor), final: '', events }
    },
    finish() {
      const text = current
      const events = text === '' ? [] : [{ type: 'final', text }]
      current = ''
      cursor = 0
      active = false
      consumedMs = 0
      return { partial: '', final: text, events }
    },
    reset() {
      current = ''
      cursor = 0
      active = false
      consumedMs = 0
      lastPartialAt = 0
    },
    writePcm(frame) {
      const copy = frame instanceof Int16Array
        ? Int16Array.from(frame)
        : Int16Array.from(new Int16Array(frame.buffer, frame.byteOffset, Math.floor((frame.byteLength ?? frame.length ?? 0) / 2)))
      this.pcmLog = this.pcmLog ?? []
      this.pcmLog.push(copy)
      this.lastPcmBytes = (this.lastPcmBytes ?? 0) + (frame?.byteLength ?? frame?.length ?? 0)
      this.pcmFrames = (this.pcmFrames ?? 0) + 1
    },
    snapshot() {
      return { current, cursor, active, queued: script.length, pcmFrames: this.pcmFrames ?? 0, pcmLog: this.pcmLog ?? [] }
    },
  }
}
