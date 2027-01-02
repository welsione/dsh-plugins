/**
 * @module dsh-bot/voice-mac/tts/select
 */

import { createTtsRegistry } from '../models/registry.js'
import { createMockTts } from './mock.js'
import { createRemoteTts } from './remote.js'
import { createSayTts } from './say.js'

/**
 * @param {ReturnType<import('../config.js').resolveVoiceConfig>} config
 * @param {{ tts?: object }} [overrides]
 */
export function createTts(config, overrides = {}) {
  if (overrides.tts !== undefined) return overrides.tts
  if (['kokoro', 'breeze-tts', 'sherpa-onnx-tts', 'cosyvoice', 'macos-say', 'openai-compatible', 'say'].includes(config.ttsAdapter)) {
    return createTtsRegistry(config).adapter
  }
  if (config.ttsAdapter === 'mock') return createMockTts({ msPerChar: config.ttsMsPerChar, sampleRate: config.sampleRate })
  if (config.ttsAdapter === 'kokoro') return createRemoteTts({ kind: 'kokoro', endpoint: config.kokoroEndpoint, msPerChar: config.ttsMsPerChar })
  if (config.ttsAdapter === 'cosyvoice') return createRemoteTts({ kind: 'cosyvoice', endpoint: config.cosyvoiceEndpoint, msPerChar: config.ttsMsPerChar })
  if (config.ttsAdapter === 'sherpa') return createRemoteTts({ kind: 'sherpa', endpoint: config.sherpaModelDir, msPerChar: config.ttsMsPerChar })
  if (config.ttsAdapter === 'say') return createSayTts({ msPerChar: config.ttsMsPerChar })
  if (process.platform === 'darwin') return createSayTts({ msPerChar: config.ttsMsPerChar })
  return createMockTts({ msPerChar: config.ttsMsPerChar, sampleRate: config.sampleRate })
}
