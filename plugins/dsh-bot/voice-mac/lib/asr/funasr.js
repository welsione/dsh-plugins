/**
 * FunASR streaming interface. Talks to a local FunASR websocket/HTTP server
 * when `funasrEndpoint` is set. Never uses a public cloud ASR API.
 *
 * @module dsh-bot/voice-mac/asr/funasr
 */

import { createMockAsr } from './mock.js'

/**
 * @param {{ endpoint?: string, partialMs?: number }} [options]
 */
export function createFunasrAsr(options = {}) {
  const endpoint = String(options.endpoint || '')
  if (endpoint === '') {
    const fallback = createMockAsr({ partialMs: options.partialMs })
    return { ...fallback, kind: 'funasr-unavailable', available: false }
  }
  let partial = ''
  return {
    kind: 'funasr',
    available: true,
    endpoint,
    startUtterance() {
      partial = ''
    },
    async acceptRemote(text) {
      partial = String(text ?? '')
      return { partial, final: '', events: partial === '' ? [] : [{ type: 'partial', text: partial }] }
    },
    accept() {
      return { partial, final: '', events: partial === '' ? [] : [{ type: 'partial', text: partial }] }
    },
    finish() {
      const text = partial
      partial = ''
      return { partial: '', final: text, events: text === '' ? [] : [{ type: 'final', text }] }
    },
    reset() {
      partial = ''
    },
    enqueue() {},
    snapshot() {
      return { partial, endpoint }
    },
  }
}
