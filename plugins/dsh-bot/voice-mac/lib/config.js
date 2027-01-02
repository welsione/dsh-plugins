/**
 * Voice engine configuration. Local-first: no cloud voice API is required.
 *
 * @module dsh-bot/voice-mac/config
 */

import { homedir } from 'node:os'
import { join } from 'node:path'
import { resolveLlmProfiles } from './models/profiles.js'
import { resolveBotOverrides } from './models/voices.js'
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
  const llmProfiles = resolveLlmProfiles(input.llmProfiles)
  const fastBrainProfile = String(input.fastBrainProfile || process.env.DSH_VOICE_FAST_PROFILE || 'mock')
  const activeProfile = llmProfiles[fastBrainProfile] ?? llmProfiles.mock
  return {
    dataDir,
    audioBackend,
    sampleRate: finiteNumber(input.sampleRate, 'sampleRate', 16000),
    frameMs: finiteNumber(input.frameMs, 'frameMs', 20),
    bargeInMinSpeechMs: finiteNumber(input.bargeInMinSpeechMs, 'bargeInMinSpeechMs', 180),
    bargeInBudgetMs: finiteNumber(input.bargeInBudgetMs, 'bargeInBudgetMs', 150),
    vadSpeechStartMs: finiteNumber(input.vadSpeechStartMs, 'vadSpeechStartMs', 180),
    vadSpeechEndMs: finiteNumber(input.vadSpeechEndMs, 'vadSpeechEndMs', 420),
    vadThreshold: finiteNumber(input.vadThreshold, 'vadThreshold', 0.08),
    interruptSensitivity: finiteNumber(input.interruptSensitivity, 'interruptSensitivity', 0.62),
    interruptUrgent: input.interruptUrgent !== false,
    interruptSafety: input.interruptSafety !== false,
    interruptBackchannel: input.interruptBackchannel === true,
    asrPartialMs: finiteNumber(input.asrPartialMs, 'asrPartialMs', 150),
    ttsMsPerChar: finiteNumber(input.ttsMsPerChar, 'ttsMsPerChar', 42),
    fastBrainProfile: activeProfile.id,
    llmProfiles,
    fastBrainEndpoint: String(input.fastBrainEndpoint || activeProfile.baseUrl || process.env.DSH_VOICE_FAST_BRAIN || DEFAULT_FAST_BRAIN_ENDPOINT),
    fastBrainModel: String(input.fastBrainModel || activeProfile.model || process.env.DSH_VOICE_FAST_MODEL || 'local'),
    fastBrainApiKey: String(input.fastBrainApiKey || process.env.DSH_VOICE_FAST_KEY || ''),
    keepAlive: input.keepAlive !== false,
    dshBotHost: String(input.dshBotHost || DEFAULT_DSH_BOT_HOST),
    dshBotPort: finiteNumber(input.dshBotPort, 'dshBotPort', DEFAULT_DSH_BOT_PORT),
    dshBotToken: String(input.dshBotToken || ''),
    dshBotDataDir: String(input.dshBotDataDir || dataDir),
    asrAdapter: String(input.asrAdapter || 'mock'),
    ttsAdapter: String(input.ttsAdapter || 'mock'),
    vadAdapter: String(input.vadAdapter || 'auto'),
    voiceId: String(input.voiceId || 'default'),
    botOverrides: resolveBotOverrides(input.botOverrides),
    voiceMap: input.voiceMap && typeof input.voiceMap === 'object' ? input.voiceMap : {},
    livekitUrl: String(input.livekitUrl || process.env.LIVEKIT_URL || ''),
    sherpaModelDir: String(input.sherpaModelDir || process.env.SHERPA_ONNX_MODEL_DIR || ''),
    sherpaParaformerDir: String(input.sherpaParaformerDir || process.env.SHERPA_PARAFORMER_DIR || ''),
    sherpaSensevoiceDir: String(input.sherpaSensevoiceDir || process.env.SHERPA_SENSEVOICE_DIR || ''),
    whisperBin: String(input.whisperBin || process.env.WHISPER_BIN || ''),
    whisperModel: String(input.whisperModel || 'base'),
    asrEndpoint: String(input.asrEndpoint || process.env.DSH_VOICE_ASR || ''),
    ttsEndpoint: String(input.ttsEndpoint || process.env.DSH_VOICE_TTS || ''),
    ttsModel: String(input.ttsModel || 'tts-1'),
    funasrEndpoint: String(input.funasrEndpoint || process.env.FUNASR_ENDPOINT || ''),
    kokoroEndpoint: String(input.kokoroEndpoint || process.env.KOKORO_ENDPOINT || ''),
    breezeEndpoint: String(input.breezeEndpoint || process.env.BREEZE_TTS_ENDPOINT || ''),
    sherpaTtsEndpoint: String(input.sherpaTtsEndpoint || process.env.SHERPA_TTS_ENDPOINT || ''),
    cosyvoiceEndpoint: String(input.cosyvoiceEndpoint || process.env.COSYVOICE_ENDPOINT || ''),
    enableAec: input.enableAec !== false,
    modelsDir: String(input.modelsDir || process.env.VOICE_MODELS_DIR || '/Volumes/Data/models'),
  }
}

export { requireNonEmptyString }
