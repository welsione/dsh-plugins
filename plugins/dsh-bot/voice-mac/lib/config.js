/**
 * Voice engine configuration. Local-first: no cloud voice API is required.
 *
 * @module dsh-bot/voice-mac/config
 */

import { homedir } from 'node:os'
import { join } from 'node:path'
import { finiteNumber, requireNonEmptyString } from './validate.js'

export const DEFAULT_FAST_BRAIN_ENDPOINT = 'http://127.0.0.1:8080/v1'
export const DEFAULT_DSH_BOT_HOST = '127.0.0.1'
export const DEFAULT_DSH_BOT_PORT = 17890

/**
 * @param {unknown} raw
 */
export function resolveVoiceConfig(raw = {}) {
  const input = raw === null || raw === undefined ? {} : raw
  if (typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('voice config must be an object')
  }
  const dataDir = String(input.dataDir || '').trim() || join(homedir(), '.dsh', 'dsh-bot')
  const audioBackend = String(input.audioBackend || 'auto')
  if (!['auto', 'mock', 'macos', 'webrtc'].includes(audioBackend)) {
    throw new Error('audioBackend must be auto, mock, macos, or webrtc')
  }
  return {
    dataDir,
    audioBackend,
    sampleRate: finiteNumber(input.sampleRate, 'sampleRate', 16000),
    frameMs: finiteNumber(input.frameMs, 'frameMs', 20),
    bargeInMinSpeechMs: finiteNumber(input.bargeInMinSpeechMs, 'bargeInMinSpeechMs', 180),
    bargeInBudgetMs: finiteNumber(input.bargeInBudgetMs, 'bargeInBudgetMs', 150),
    vadSpeechStartMs: finiteNumber(input.vadSpeechStartMs, 'vadSpeechStartMs', 180),
    vadSpeechEndMs: finiteNumber(input.vadSpeechEndMs, 'vadSpeechEndMs', 420),
    asrPartialMs: finiteNumber(input.asrPartialMs, 'asrPartialMs', 150),
    ttsMsPerChar: finiteNumber(input.ttsMsPerChar, 'ttsMsPerChar', 42),
    fastBrainEndpoint: String(input.fastBrainEndpoint || process.env.DSH_VOICE_FAST_BRAIN || DEFAULT_FAST_BRAIN_ENDPOINT),
    fastBrainModel: String(input.fastBrainModel || process.env.DSH_VOICE_FAST_MODEL || 'local'),
    fastBrainApiKey: String(input.fastBrainApiKey || process.env.DSH_VOICE_FAST_KEY || ''),
    dshBotHost: String(input.dshBotHost || DEFAULT_DSH_BOT_HOST),
    dshBotPort: finiteNumber(input.dshBotPort, 'dshBotPort', DEFAULT_DSH_BOT_PORT),
    dshBotToken: String(input.dshBotToken || ''),
    dshBotDataDir: String(input.dshBotDataDir || dataDir),
    asrAdapter: String(input.asrAdapter || 'auto'),
    ttsAdapter: String(input.ttsAdapter || 'auto'),
    vadAdapter: String(input.vadAdapter || 'auto'),
    livekitUrl: String(input.livekitUrl || process.env.LIVEKIT_URL || ''),
    sherpaModelDir: String(input.sherpaModelDir || process.env.SHERPA_ONNX_MODEL_DIR || ''),
    funasrEndpoint: String(input.funasrEndpoint || process.env.FUNASR_ENDPOINT || ''),
    kokoroEndpoint: String(input.kokoroEndpoint || process.env.KOKORO_ENDPOINT || ''),
    cosyvoiceEndpoint: String(input.cosyvoiceEndpoint || process.env.COSYVOICE_ENDPOINT || ''),
    enableAec: input.enableAec !== false,
  }
}

export { requireNonEmptyString }
