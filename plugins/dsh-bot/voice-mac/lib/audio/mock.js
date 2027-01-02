/**
 * Deterministic full-duplex mock audio for automated tests.
 *
 * Capture frames are injected by the test. Playback is queued and advanced
 * either immediately (`realtime: false`) or by `advance(ms)`.
 *
 * @module dsh-bot/voice-mac/audio/mock
 */

import { FRAME_MS, FRAME_SAMPLES, SAMPLE_RATE, requirePcmFrame, silentFrame, toneFrame } from '../validate.js'
import { assertAudioIo } from './interfaces.js'

/**
 * @param {{ sampleRate?: number, frameMs?: number, realtime?: boolean, now?: () => number }} [options]
 */
export function createMockAudioIo(options = {}) {
  const sampleRate = options.sampleRate ?? SAMPLE_RATE
  const frameMs = options.frameMs ?? FRAME_MS
  const frameSamples = Math.round((sampleRate * frameMs) / 1000) || FRAME_SAMPLES
  const realtime = options.realtime === true
  const now = options.now ?? (() => Date.now())
  /** @type {Set<(frame: Int16Array, meta: object) => void>} */
  const listeners = new Set()
  /** @type {{ pcm: Int16Array, text: string, chars: number, startedAt: number, durationMs: number }[]} */
  let queue = []
  let playing = false
  let started = false
  let playedMs = 0
  let flushed = 0
  let lastFlushAt = 0
  const played = []

  function emitCapture(frame, meta = {}) {
    const pcm = requirePcmFrame(frame)
    for (const listener of listeners) listener(pcm, { at: now(), sampleRate, ...meta })
  }

  const io = {
    kind: 'mock',
    sampleRate,
    frameMs,
    frameSamples,
    async start() {
      started = true
    },
    async stop() {
      started = false
      queue = []
      playing = false
    },
    onCapture(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    /**
     * Inject a capture frame as if the microphone produced it.
     * @param {Int16Array | Buffer} frame
     * @param {object} [meta]
     */
    inject(frame, meta) {
      if (!started) throw new Error('mock audio is not started')
      emitCapture(frame, meta)
    },
    injectSilence(frames = 1) {
      for (let i = 0; i < frames; i += 1) this.inject(silentFrame(frameSamples), { silence: true })
    },
    injectTone({ frames = 10, amplitude = 0.45, hz = 180, echoOfPlayback = false } = {}) {
      for (let i = 0; i < frames; i += 1) {
        this.inject(toneFrame(frameSamples, amplitude, hz, sampleRate), { tone: true, echoOfPlayback })
      }
    },
    /**
     * Mix the most recently played PCM back into capture to simulate speaker echo.
     */
    injectEchoFromLastPlayback(gain = 0.9) {
      const last = played[played.length - 1]
      if (last === undefined) {
        this.injectSilence(1)
        return
      }
      const frame = new Int16Array(frameSamples)
      const n = Math.min(frameSamples, last.pcm.length)
      for (let i = 0; i < n; i += 1) frame[i] = Math.round(last.pcm[i] * gain)
      this.inject(frame, { echo: true })
    },
    play(chunk) {
      const pcm = requirePcmFrame(chunk.pcm ?? chunk)
      const durationMs = chunk.durationMs ?? Math.round((pcm.length / sampleRate) * 1000)
      const item = {
        pcm,
        text: typeof chunk.text === 'string' ? chunk.text : '',
        chars: typeof chunk.text === 'string' ? chunk.text.length : 0,
        startedAt: now(),
        durationMs,
      }
      queue.push(item)
      playing = true
      played.push(item)
      if (realtime) {
        // Live path: caller/engine advances time; keep the queue until flushed or drained.
      }
      return { queued: queue.length, durationMs }
    },
    flushPlayback() {
      const dropped = queue.length
      queue = []
      playing = false
      flushed += 1
      lastFlushAt = now()
      return { dropped, at: lastFlushAt }
    },
    playbackQueuedMs() {
      return queue.reduce((sum, item) => sum + item.durationMs, 0)
    },
    advance(ms) {
      let remaining = ms
      while (remaining > 0 && queue.length > 0) {
        const head = queue[0]
        if (head.durationMs <= remaining) {
          remaining -= head.durationMs
          playedMs += head.durationMs
          queue.shift()
        } else {
          head.durationMs -= remaining
          playedMs += remaining
          remaining = 0
        }
      }
      playing = queue.length > 0
      return this.playbackQueuedMs()
    },
    snapshot() {
      return {
        started,
        playing,
        queued: queue.length,
        playedMs,
        flushed,
        lastFlushAt,
        playedTexts: played.map((item) => item.text),
      }
    },
  }

  return assertAudioIo(io)
}
