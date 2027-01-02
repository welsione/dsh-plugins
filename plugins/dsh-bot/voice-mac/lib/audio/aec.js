/**
 * Local acoustic echo cancellation.
 *
 * The canceller keeps a ring of recently played frames and subtracts the
 * best-correlated delayed playback from the capture frame. Residual energy
 * after AEC is what VAD sees, so the assistant does not self-trigger on TTS.
 *
 * @module dsh-bot/voice-mac/audio/aec
 */

import { FRAME_SAMPLES, frameLevel, requirePcmFrame } from '../validate.js'

// 50 frames of 20 ms = a one-second search window. Bluetooth speakers can add
// several hundred milliseconds of latency, and the reference ring must still
// hold the frame that the microphone is now hearing.
const MAX_DELAY_FRAMES = 50

/**
 * @param {{ enabled?: boolean, maxDelayFrames?: number }} [options]
 */
export function createEchoCanceller(options = {}) {
  const enabled = options.enabled !== false
  const maxDelay = options.maxDelayFrames ?? MAX_DELAY_FRAMES
  /** @type {Int16Array[]} */
  const playbackRing = []

  function rememberPlayback(frame) {
    playbackRing.push(Int16Array.from(requirePcmFrame(frame)))
    if (playbackRing.length > maxDelay) playbackRing.shift()
  }

  function correlate(capture, playback) {
    const n = Math.min(capture.length, playback.length)
    if (n === 0) return { score: 0, gain: 0 }
    let dot = 0
    let playEnergy = 0
    let capEnergy = 0
    for (let i = 0; i < n; i += 1) {
      dot += capture[i] * playback[i]
      playEnergy += playback[i] * playback[i]
      capEnergy += capture[i] * capture[i]
    }
    if (playEnergy === 0 || capEnergy === 0) return { score: 0, gain: 0 }
    const score = dot / Math.sqrt(playEnergy * capEnergy)
    const gain = dot / playEnergy
    return { score, gain }
  }

  return {
    rememberPlayback,
    /**
     * @param {Int16Array | Buffer} captureFrame
     * @returns {{ frame: Int16Array, echoLikely: boolean, residualLevel: number, captureLevel: number }}
     */
    process(captureFrame) {
      const capture = requirePcmFrame(captureFrame)
      const captureLevel = frameLevel(capture)
      if (!enabled || playbackRing.length === 0) {
        return { frame: Int16Array.from(capture), echoLikely: false, residualLevel: captureLevel, captureLevel }
      }
      let best = { score: 0, gain: 0, delay: 0 }
      for (let delay = 0; delay < playbackRing.length; delay += 1) {
        const played = playbackRing[playbackRing.length - 1 - delay]
        const { score, gain } = correlate(capture, played)
        if (score > best.score) best = { score, gain, delay }
      }
      const output = new Int16Array(capture.length)
      const echoLikely = best.score >= 0.55 && best.gain > 0.15
      if (!echoLikely) {
        output.set(capture.subarray(0, output.length))
      } else {
        const played = playbackRing[playbackRing.length - 1 - best.delay]
        const n = Math.min(output.length, played.length, capture.length)
        for (let i = 0; i < n; i += 1) {
          const cancelled = capture[i] - best.gain * played[i]
          output[i] = Math.max(-32768, Math.min(32767, Math.round(cancelled)))
        }
      }
      return {
        frame: output,
        echoLikely,
        residualLevel: frameLevel(output),
        captureLevel,
        delayFrames: best.delay,
        correlation: best.score,
      }
    },
    reset() {
      playbackRing.length = 0
    },
    playbackDepth() {
      return playbackRing.length
    },
  }
}

export { FRAME_SAMPLES }
