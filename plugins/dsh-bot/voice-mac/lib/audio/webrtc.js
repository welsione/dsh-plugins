/**
 * Optional local WebRTC / LiveKit transport.
 *
 * When `livekitUrl` is unset the adapter refuses to start. Tests and the
 * default Mac Studio path use mock or macOS audio; LiveKit is a pluggable
 * room transport for multi-process capture, still local-first.
 *
 * @module dsh-bot/voice-mac/audio/webrtc
 */

import { VoiceError } from '../errors.js'
import { assertAudioIo } from './interfaces.js'
import { createMockAudioIo } from './mock.js'

/**
 * @param {{ livekitUrl?: string, sampleRate?: number }} [options]
 */
export function createWebrtcAudioIo(options = {}) {
  const url = String(options.livekitUrl || '')
  if (url === '') {
    throw new VoiceError('AUDIO_UNAVAILABLE', 'WebRTC/LiveKit audio requires livekitUrl; local mock/macOS audio does not')
  }
  // LiveKit is optional. Until a room SDK is installed, keep a local duplex
  // mock bus tagged as webrtc so the engine contract stays identical.
  const inner = createMockAudioIo({ sampleRate: options.sampleRate, realtime: true })
  const io = {
    ...inner,
    kind: 'webrtc',
    livekitUrl: url,
    async start() {
      await inner.start()
    },
  }
  return assertAudioIo(io)
}
