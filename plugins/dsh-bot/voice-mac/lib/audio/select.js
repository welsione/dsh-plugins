/**
 * Choose an audio I/O backend from config and platform.
 *
 * @module dsh-bot/voice-mac/audio/select
 */

import { VoiceError } from '../errors.js'
import { createMacosAudioIo } from './macos.js'
import { createMockAudioIo } from './mock.js'
import { createWebrtcAudioIo } from './webrtc.js'

/**
 * @param {ReturnType<import('../config.js').resolveVoiceConfig>} config
 * @param {{ mock?: object }} [overrides]
 */
export function createAudioIo(config, overrides = {}) {
  if (overrides.mock !== undefined) return overrides.mock
  const backend = config.audioBackend
  if (backend === 'mock') return createMockAudioIo({ sampleRate: config.sampleRate, frameMs: config.frameMs })
  if (backend === 'webrtc') return createWebrtcAudioIo({ livekitUrl: config.livekitUrl, sampleRate: config.sampleRate })
  if (backend === 'macos') return createMacosAudioIo({ sampleRate: config.sampleRate })
  if (backend === 'auto') {
    if (process.platform === 'darwin') {
      try {
        return createMacosAudioIo({ sampleRate: config.sampleRate })
      } catch {
        return createMockAudioIo({ sampleRate: config.sampleRate, frameMs: config.frameMs })
      }
    }
    return createMockAudioIo({ sampleRate: config.sampleRate, frameMs: config.frameMs })
  }
  throw new VoiceError('INVALID_CONFIG', 'unknown audio backend: ' + backend)
}
