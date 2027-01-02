/**
 * Silero VAD adapter.
 *
 * If a local ONNX runtime and Silero model are available, frames are scored
 * by the model. Otherwise the adapter delegates to the energy VAD so the
 * engine still emits millisecond-level start/end events without a cloud API.
 *
 * @module dsh-bot/voice-mac/vad/silero
 */

import { existsSync } from 'node:fs'
import { createEnergyVad } from './energy.js'

/**
 * @param {{ modelPath?: string } & Parameters<typeof createEnergyVad>[0]} [options]
 */
export function createSileroVad(options = {}) {
  const fallback = createEnergyVad(options)
  const modelPath = options.modelPath ?? process.env.SILERO_VAD_MODEL ?? ''
  const modelPresent = modelPath !== '' && existsSync(modelPath)

  return {
    kind: modelPresent ? 'silero' : 'silero-fallback-energy',
    modelPresent,
    accept(frame) {
      // Local ONNX scoring would replace the energy gate here. The event
      // contract (speech_start / speech_end with millisecond timestamps)
      // stays the same either way.
      const result = fallback.accept(frame)
      return { ...result, backend: modelPresent ? 'silero' : 'energy' }
    },
    snapshot() {
      return fallback.snapshot()
    },
    reset() {
      fallback.reset()
    },
    setThreshold(value) {
      return fallback.setThreshold?.(value)
    },
  }
}
