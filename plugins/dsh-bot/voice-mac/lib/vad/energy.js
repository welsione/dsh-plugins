/**
 * Deterministic energy VAD with hangover. Used in tests and as the Silero
 * fallback when the ONNX model is not installed.
 *
 * Speech start requires sustained energy so brief coughs and clicks do not
 * open a turn or trigger barge-in.
 *
 * @module dsh-bot/voice-mac/vad/energy
 */

import { FRAME_MS, frameLevel, requirePcmFrame } from '../validate.js'

/**
 * @param {{
 *   frameMs?: number,
 *   startMs?: number,
 *   endMs?: number,
 *   threshold?: number,
 *   now?: () => number
 * }} [options]
 */
export function createEnergyVad(options = {}) {
  const frameMs = options.frameMs ?? FRAME_MS
  const startMs = options.startMs ?? 180
  const endMs = options.endMs ?? 420
  let threshold = options.threshold ?? 0.12
  const now = options.now ?? (() => Date.now())
  let speaking = false
  let voicedMs = 0
  let silentMs = 0
  let speechStartedAt = 0

  return {
    kind: 'energy',
    /**
     * @param {Int16Array | Buffer} frame
     */
    accept(frame) {
      const pcm = requirePcmFrame(frame)
      const level = frameLevel(pcm)
      const voiced = level >= threshold
      const events = []
      if (voiced) {
        voicedMs += frameMs
        silentMs = 0
        if (!speaking && voicedMs >= startMs) {
          speaking = true
          speechStartedAt = now() - voicedMs
          events.push({ type: 'speech_start', at: speechStartedAt, level, voicedMs })
        }
      } else {
        silentMs += frameMs
        if (!speaking) voicedMs = 0
        if (speaking && silentMs >= endMs) {
          speaking = false
          const endedAt = now()
          events.push({ type: 'speech_end', at: endedAt, level, silentMs, durationMs: endedAt - speechStartedAt })
          voicedMs = 0
        }
      }
      return {
        speaking,
        voiced,
        level,
        voicedMs,
        silentMs,
        events,
      }
    },
    snapshot() {
      return { speaking, voicedMs, silentMs, speechStartedAt }
    },
    reset() {
      speaking = false
      voicedMs = 0
      silentMs = 0
      speechStartedAt = 0
    },
    setThreshold(value) {
      const next = Number(value)
      if (Number.isFinite(next) && next >= 0) threshold = next
      return threshold
    },
  }
}
