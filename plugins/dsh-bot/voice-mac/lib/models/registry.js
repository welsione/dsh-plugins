/**
 * Runtime registries for ASR and TTS providers.
 *
 * @module dsh-bot/voice-mac/models/registry
 */

import { createMockAsr } from '../asr/mock.js'
import { createOpenaiAsr, createParaformerAsr, createSenseVoiceAsr, createWhisperAsr } from '../asr/providers.js'
import { VoiceError } from '../errors.js'
import { createMockTts } from '../tts/mock.js'
import {
  createBreezeTts,
  createCosyVoiceTts,
  createKokoroTts,
  createMacosSayTts,
  createOpenaiTts,
  createSherpaTts,
} from '../tts/providers.js'
import { ASR_PROVIDERS, TTS_PROVIDERS } from './profiles.js'

/**
 * @param {ReturnType<import('../config.js').resolveVoiceConfig>} config
 */
export function createAsrRegistry(config) {
  let activeId = config.asrAdapter === 'auto' ? 'mock' : config.asrAdapter
  let adapter = buildAsr(activeId, config)

  function buildAsr(id, cfg) {
    if (id === 'mock' || id === 'auto') return createMockAsr({ partialMs: cfg.asrPartialMs, frameMs: cfg.frameMs })
    if (id === 'sherpa-onnx-paraformer' || id === 'sherpa') {
      return createParaformerAsr({ modelDir: cfg.sherpaParaformerDir || cfg.sherpaModelDir, partialMs: cfg.asrPartialMs, frameMs: cfg.frameMs })
    }
    if (id === 'sherpa-onnx-sensevoice') {
      return createSenseVoiceAsr({ modelDir: cfg.sherpaSensevoiceDir || cfg.sherpaModelDir, partialMs: cfg.asrPartialMs, frameMs: cfg.frameMs })
    }
    if (id === 'whisper') return createWhisperAsr({ binary: cfg.whisperBin, model: cfg.whisperModel, partialMs: cfg.asrPartialMs, frameMs: cfg.frameMs })
    if (id === 'openai-compatible') return createOpenaiAsr({ endpoint: cfg.asrEndpoint, partialMs: cfg.asrPartialMs, frameMs: cfg.frameMs })
    if (id === 'funasr') return createOpenaiAsr({ endpoint: cfg.funasrEndpoint, partialMs: cfg.asrPartialMs, frameMs: cfg.frameMs })
    throw new VoiceError('MODEL_NOT_FOUND', 'unknown ASR provider: ' + id)
  }

  return {
    providers: ASR_PROVIDERS,
    active() { return { id: activeId, adapter } },
    get adapter() { return adapter },
    switchTo(id) {
      adapter = buildAsr(id, config)
      activeId = id
      return this.active()
    },
  }
}

/**
 * @param {ReturnType<import('../config.js').resolveVoiceConfig>} config
 */
export function createTtsRegistry(config) {
  let activeId = config.ttsAdapter === 'auto' ? (process.platform === 'darwin' ? 'macos-say' : 'mock') : config.ttsAdapter
  if (activeId === 'say') activeId = 'macos-say'
  let adapter = buildTts(activeId, config, config.voiceId)

  function buildTts(id, cfg, voiceId) {
    const options = { msPerChar: cfg.ttsMsPerChar, sampleRate: cfg.sampleRate, voiceId }
    if (id === 'mock' || id === 'auto') return createMockTts(options)
    if (id === 'kokoro') return createKokoroTts({ ...options, endpoint: cfg.kokoroEndpoint })
    if (id === 'breeze-tts') return createBreezeTts({ ...options, endpoint: cfg.breezeEndpoint })
    if (id === 'sherpa-onnx-tts' || id === 'sherpa') return createSherpaTts({ ...options, endpoint: cfg.sherpaTtsEndpoint, modelDir: cfg.sherpaModelDir })
    if (id === 'cosyvoice') return createCosyVoiceTts({ ...options, endpoint: cfg.cosyvoiceEndpoint })
    if (id === 'macos-say' || id === 'say') return createMacosSayTts(options)
    if (id === 'openai-compatible') return createOpenaiTts({ ...options, endpoint: cfg.ttsEndpoint, model: cfg.ttsModel })
    throw new VoiceError('MODEL_NOT_FOUND', 'unknown TTS provider: ' + id)
  }

  return {
    providers: TTS_PROVIDERS,
    active() { return { id: activeId, adapter } },
    get adapter() { return adapter },
    switchTo(id, voiceId) {
      adapter = buildTts(id, config, voiceId ?? config.voiceId)
      activeId = id === 'say' ? 'macos-say' : id
      return this.active()
    },
    withVoice(voiceId) {
      adapter = buildTts(activeId, config, voiceId)
      return this.active()
    },
  }
}
