/**
 * Persisted visual settings for the Bot switchboard and local voice engine.
 * Secrets stay in env refs; this file never stores raw API keys.
 *
 * @module dsh-bot/settings-store
 */

import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { atomicWriteFileSync } from './atomic-write.js'
import { BotError } from './errors.js'
import { isRecord } from './validate.js'

export const SETTINGS_FILE = 'voice-config.json'

export const DEFAULT_SETTINGS = Object.freeze({
  fastBrainProfile: 'mock',
  asrAdapter: 'mock',
  ttsAdapter: 'mock',
  keepAlive: true,
  vadThreshold: 0.08,
  bargeInMinSpeechMs: 180,
  interruptSensitivity: 0.62,
  interruptUrgent: true,
  interruptSafety: true,
  interruptBackchannel: false,
  safetyLevel: 'standard',
  previewState: 'idle',
  botOverrides: {},
  voiceMap: {
    default: { tts: 'mock', voiceId: 'default' },
  },
})

const LLM_IDS = ['splash-fast', 'splash-vision', 'mlx-local', 'ollama', 'openai-compatible', 'deepseek', 'mock']
const ASR_IDS = ['sherpa-onnx-paraformer', 'sherpa-onnx-sensevoice', 'whisper', 'openai-compatible', 'mock', 'auto']
const TTS_IDS = ['kokoro', 'breeze-tts', 'sherpa-onnx-tts', 'cosyvoice', 'macos-say', 'openai-compatible', 'mock', 'auto', 'say']
const SAFETY = ['strict', 'standard', 'open']

function clamp01(value, fallback) {
  const number = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(number)) return fallback
  return Math.max(0, Math.min(1, number))
}

function clampMs(value, fallback, min, max) {
  const number = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(number)) return fallback
  return Math.max(min, Math.min(max, Math.round(number)))
}

/**
 * @param {unknown} raw
 */
export function normalizeSettings(raw = {}) {
  const input = isRecord(raw) ? raw : {}
  const fastBrainProfile = LLM_IDS.includes(input.fastBrainProfile) ? input.fastBrainProfile : DEFAULT_SETTINGS.fastBrainProfile
  const asrAdapter = ASR_IDS.includes(input.asrAdapter) ? input.asrAdapter : DEFAULT_SETTINGS.asrAdapter
  const ttsAdapter = TTS_IDS.includes(input.ttsAdapter) ? input.ttsAdapter : DEFAULT_SETTINGS.ttsAdapter
  const safetyLevel = SAFETY.includes(input.safetyLevel) ? input.safetyLevel : DEFAULT_SETTINGS.safetyLevel
  return {
    fastBrainProfile,
    asrAdapter,
    ttsAdapter: ttsAdapter === 'say' ? 'macos-say' : ttsAdapter,
    keepAlive: input.keepAlive !== false,
    vadThreshold: clamp01(input.vadThreshold, DEFAULT_SETTINGS.vadThreshold),
    bargeInMinSpeechMs: clampMs(input.bargeInMinSpeechMs, DEFAULT_SETTINGS.bargeInMinSpeechMs, 80, 800),
    interruptSensitivity: clamp01(input.interruptSensitivity, DEFAULT_SETTINGS.interruptSensitivity),
    interruptUrgent: input.interruptUrgent !== false,
    interruptSafety: input.interruptSafety !== false,
    interruptBackchannel: input.interruptBackchannel === true,
    safetyLevel,
    previewState: typeof input.previewState === 'string' ? input.previewState : 'idle',
    botOverrides: isRecord(input.botOverrides) ? input.botOverrides : {},
    voiceMap: isRecord(input.voiceMap) ? input.voiceMap : { ...DEFAULT_SETTINGS.voiceMap },
  }
}

/**
 * @param {string} dataDir
 */
export function createSettingsStore(dataDir) {
  mkdirSync(dataDir, { recursive: true, mode: 0o700 })
  const file = join(dataDir, SETTINGS_FILE)

  function load() {
    if (!existsSync(file)) return normalizeSettings(DEFAULT_SETTINGS)
    try {
      return normalizeSettings(JSON.parse(readFileSync(file, 'utf8')))
    } catch {
      throw new BotError('INVALID_CONFIG', 'voice-config.json is not valid JSON')
    }
  }

  function save(patch) {
    const next = normalizeSettings({ ...load(), ...(isRecord(patch) ? patch : {}) })
    atomicWriteFileSync(file, JSON.stringify(next, null, 2) + '\n')
    return next
  }

  return { file, load, save }
}

export function catalog() {
  return {
    llm: LLM_IDS.map((id) => ({
      id,
      layer: 'llm',
      locality: id === 'deepseek' ? 'remote' : 'local',
    })),
    asr: ASR_IDS.filter((id) => id !== 'auto').map((id) => ({
      id,
      layer: 'asr',
      locality: id === 'openai-compatible' ? 'local' : 'local',
    })),
    tts: TTS_IDS.filter((id) => id !== 'auto' && id !== 'say').map((id) => ({
      id,
      layer: 'tts',
      locality: 'local',
    })),
  }
}
