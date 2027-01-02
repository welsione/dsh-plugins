/**
 * Named model profiles for the fast-brain LLM, ASR, and TTS layers.
 * Profiles are data: switching them never changes the duplex engine.
 *
 * @module dsh-bot/voice-mac/models/profiles
 */

import { VoiceError } from '../errors.js'
import { isRecord } from '../validate.js'

export const DEFAULT_LLM_PROFILES = Object.freeze({
  'splash-fast': {
    id: 'splash-fast',
    provider: 'openai-compatible',
    baseUrl: 'http://127.0.0.1:18463/v1',
    model: 'local',
    apiKeyEnv: 'SPLASH_API_KEY',
    headers: {},
    params: {},
    keepAlive: { enabled: true, intervalMs: 4000, path: '/models', warmup: true, warmupIntervalMs: 270000 },
  },
  'splash-vision': {
    id: 'splash-vision',
    provider: 'openai-compatible',
    baseUrl: 'http://127.0.0.1:8320/v1',
    model: 'local',
    apiKeyEnv: 'SPLASH_API_KEY',
    headers: {},
    params: {},
    keepAlive: { enabled: true, intervalMs: 4000, path: '/models', warmup: true, warmupIntervalMs: 270000 },
  },
  'mlx-local': {
    id: 'mlx-local',
    provider: 'openai-compatible',
    baseUrl: 'http://127.0.0.1:8080/v1',
    model: 'local',
    apiKeyEnv: 'DSH_VOICE_FAST_KEY',
    headers: {},
    params: {},
    keepAlive: { enabled: false, intervalMs: 30000, path: '/models' },
  },
  ollama: {
    id: 'ollama',
    provider: 'openai-compatible',
    baseUrl: 'http://127.0.0.1:11434/v1',
    model: 'llama3.2',
    apiKeyEnv: 'OLLAMA_API_KEY',
    headers: {},
    params: {},
    keepAlive: { enabled: false, intervalMs: 30000, path: '/models' },
  },
  'openai-compatible': {
    id: 'openai-compatible',
    provider: 'openai-compatible',
    baseUrl: 'http://127.0.0.1:8080/v1',
    model: 'local',
    apiKeyEnv: 'DSH_VOICE_FAST_KEY',
    headers: {},
    params: {},
    keepAlive: { enabled: false, intervalMs: 30000, path: '/models' },
  },
  deepseek: {
    id: 'deepseek',
    provider: 'openai-compatible',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
    apiKeyEnv: 'DEEPSEEK_API_KEY',
    headers: {},
    params: {},
    keepAlive: { enabled: false, intervalMs: 60000, path: '/models' },
  },
  mock: {
    id: 'mock',
    provider: 'mock',
    baseUrl: '',
    model: 'mock',
    apiKeyEnv: '',
    headers: {},
    params: {},
    keepAlive: { enabled: false, intervalMs: 30000, path: '/models' },
  },
})

export const ASR_PROVIDERS = Object.freeze([
  'sherpa-onnx-paraformer',
  'sherpa-onnx-sensevoice',
  'whisper',
  'openai-compatible',
  'mock',
  'auto',
])

export const TTS_PROVIDERS = Object.freeze([
  'kokoro',
  'breeze-tts',
  'sherpa-onnx-tts',
  'cosyvoice',
  'macos-say',
  'openai-compatible',
  'mock',
  'auto',
  'say',
])

/**
 * @param {unknown} raw
 * @param {string} id
 */
export function normalizeLlmProfile(raw, id) {
  const input = raw === undefined || raw === null ? {} : raw
  if (!isRecord(input)) throw new VoiceError('INVALID_CONFIG', 'LLM profile must be an object: ' + id)
  const keepAliveRaw = isRecord(input.keepAlive) ? input.keepAlive : {}
  return {
    id,
    provider: String(input.provider || 'openai-compatible'),
    baseUrl: String(input.baseUrl || input.endpoint || '').replace(/\/+$/u, ''),
    model: String(input.model || id),
    apiKey: String(input.apiKey || ''),
    apiKeyEnv: String(input.apiKeyEnv || ''),
    headers: isRecord(input.headers) ? { ...input.headers } : {},
    params: isRecord(input.params) ? { ...input.params } : {},
    keepAlive: {
      enabled: keepAliveRaw.enabled === true,
      intervalMs: Number.isFinite(Number(keepAliveRaw.intervalMs)) ? Number(keepAliveRaw.intervalMs) : 20000,
      path: String(keepAliveRaw.path || '/models'),
      warmup: keepAliveRaw.warmup === true,
      warmupIntervalMs: Number.isFinite(Number(keepAliveRaw.warmupIntervalMs)) ? Number(keepAliveRaw.warmupIntervalMs) : 270000,
    },
  }
}

/**
 * @param {Record<string, unknown>} [overrides]
 */
export function resolveLlmProfiles(overrides = {}) {
  const profiles = {}
  for (const [id, profile] of Object.entries(DEFAULT_LLM_PROFILES)) {
    profiles[id] = normalizeLlmProfile(profile, id)
  }
  if (isRecord(overrides)) {
    for (const [id, profile] of Object.entries(overrides)) {
      profiles[id] = normalizeLlmProfile({ ...profiles[id], ...profile, id }, id)
    }
  }
  return profiles
}

/**
 * @param {Record<string, ReturnType<typeof normalizeLlmProfile>>} profiles
 * @param {string} id
 */
export function requireProfile(profiles, id) {
  const profile = profiles[id]
  if (profile === undefined) throw new VoiceError('MODEL_NOT_FOUND', 'unknown LLM profile: ' + id)
  return profile
}

export function resolveApiKey(profile, env = process.env) {
  if (profile.apiKey) return profile.apiKey
  if (profile.apiKeyEnv && typeof env[profile.apiKeyEnv] === 'string') return env[profile.apiKeyEnv]
  return ''
}
