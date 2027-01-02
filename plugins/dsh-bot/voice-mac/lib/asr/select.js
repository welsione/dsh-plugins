/**
 * @module dsh-bot/voice-mac/asr/select
 */

import { createAsrRegistry } from '../models/registry.js'
import { createFunasrAsr } from './funasr.js'
import { createMockAsr } from './mock.js'
import { createSherpaAsr } from './sherpa.js'

/**
 * @param {ReturnType<import('../config.js').resolveVoiceConfig>} config
 * @param {{ asr?: object }} [overrides]
 */
export function createAsr(config, overrides = {}) {
  if (overrides.asr !== undefined) return overrides.asr
  if (config.asrAdapter && config.asrAdapter !== 'auto' && config.asrAdapter !== 'sherpa' && config.asrAdapter !== 'funasr') {
    return createAsrRegistry(config).adapter
  }
  if (config.asrAdapter === 'mock') return createMockAsr({ partialMs: config.asrPartialMs, frameMs: config.frameMs })
  if (config.asrAdapter === 'funasr') return createFunasrAsr({ endpoint: config.funasrEndpoint, partialMs: config.asrPartialMs })
  if (config.asrAdapter === 'sherpa' || config.asrAdapter === 'auto') {
    if (config.sherpaModelDir !== '') return createSherpaAsr({ modelDir: config.sherpaModelDir, partialMs: config.asrPartialMs })
    if (config.funasrEndpoint !== '') return createFunasrAsr({ endpoint: config.funasrEndpoint, partialMs: config.asrPartialMs })
    return createMockAsr({ partialMs: config.asrPartialMs, frameMs: config.frameMs })
  }
  return createMockAsr({ partialMs: config.asrPartialMs, frameMs: config.frameMs })
}
