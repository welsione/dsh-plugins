/**
 * Pluggable audio I/O contract.
 *
 * Implementations:
 * - mock: deterministic PCM for automated tests
 * - macos: Apple Silicon capture/playback via a local helper
 * - webrtc: optional LiveKit/WebRTC room transport
 *
 * Every implementation must support concurrent capture and playback
 * (full duplex) and instant playback flush for barge-in.
 *
 * @module dsh-bot/voice-mac/audio/interfaces
 */

import { VoiceError } from '../errors.js'

export const AUDIO_IO_METHODS = Object.freeze([
  'kind',
  'start',
  'stop',
  'play',
  'flushPlayback',
  'playbackQueuedMs',
  'onCapture',
])

/**
 * @param {unknown} io
 */
export function assertAudioIo(io) {
  if (io === null || typeof io !== 'object') {
    throw new VoiceError('INVALID_AUDIO_IO', 'audio I/O adapter is required')
  }
  for (const method of AUDIO_IO_METHODS) {
    if (method === 'kind') {
      if (typeof io.kind !== 'string' || io.kind === '') {
        throw new VoiceError('INVALID_AUDIO_IO', 'audio I/O must declare kind')
      }
      continue
    }
    if (typeof io[method] !== 'function') {
      throw new VoiceError('INVALID_AUDIO_IO', 'audio I/O missing method: ' + method)
    }
  }
  return io
}
