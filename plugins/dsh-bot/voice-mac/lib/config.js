/**
 * Voice engine configuration. Local-first: no cloud voice API is required.
 *
 * @module dsh-bot/voice-mac/config
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { resolveLlmProfiles } from './models/profiles.js'
import { resolveBotOverrides } from './models/voices.js'
import { finiteNumber, requireNonEmptyString } from './validate.js'

export const DEFAULT_FAST_BRAIN_ENDPOINT = 'http://127.0.0.1:8080/v1'
export const DEFAULT_DSH_BOT_HOST = '127.0.0.1'
export const DEFAULT_DSH_BOT_PORT = 17890
export const DEFAULT_WAKE_WORDS = Object.freeze(['圆球', '小D'])

function resolveWakeWords(raw) {
  if (Array.isArray(raw)) {
    const list = raw.map((item) => String(item ?? '').trim()).filter(Boolean)
    if (list.length > 0) return [...new Set(list)]
  } else if (typeof raw === 'string') {
    const list = raw.split(/[,，、;；]+/u).map((item) => item.trim()).filter(Boolean)
    if (list.length > 0) return [...new Set(list)]
  }
  return [...DEFAULT_WAKE_WORDS]
}

/**
 * Match dsh-bot data dir resolution:
 * explicit → DSH_BOT_DATA_DIR → newest $DSH_HOME/profiles/<profile>/dsh-bot → $DSH_HOME/dsh-bot → ~/.dsh/dsh-bot
 * @param {{ dataDir?: string, env?: NodeJS.ProcessEnv }} [options]
 */
export function resolveVoiceDataDir(options = {}) {
  const env = options.env ?? process.env
  const explicit = String(options.dataDir || '').trim()
  if (explicit !== '') return explicit
  if (typeof env.DSH_BOT_DATA_DIR === 'string' && env.DSH_BOT_DATA_DIR.trim() !== '') {
    return env.DSH_BOT_DATA_DIR.trim()
  }
  const dshHome = typeof env.DSH_HOME === 'string' && env.DSH_HOME.trim() !== ''
    ? env.DSH_HOME.trim()
    : join(homedir(), '.dsh')
  const profile = typeof env.DSH_PROFILE === 'string' && env.DSH_PROFILE.trim() !== ''
    ? env.DSH_PROFILE.trim()
    : newestProfileName(dshHome)
  if (profile) {
    const profileDir = join(dshHome, 'profiles', profile, 'dsh-bot')
    if (existsSync(profileDir) || env.DSH_PROFILE) return profileDir
  }
  const shared = join(dshHome, 'dsh-bot')
  if (existsSync(shared)) return shared
  return join(homedir(), '.dsh', 'dsh-bot')
}

function newestProfileName(dshHome) {
  const profiles = join(dshHome, 'profiles')
  if (!existsSync(profiles)) return undefined
  const preferred = ['desktop', 'web', 'bot']
  let best
  for (const name of readdirSync(profiles)) {
    const dir = join(profiles, name, 'dsh-bot')
    if (!existsSync(dir)) continue
    const stamp = statSync(dir).mtimeMs
    const rank = preferred.includes(name) ? preferred.indexOf(name) : preferred.length
    if (best === undefined || stamp > best.stamp || (stamp === best.stamp && rank < best.rank)) {
      best = { name, stamp, rank }
    }
  }
  return best?.name
}

/**
 * @param {string} dataDir
 */
export function loadSavedVoiceConfig(dataDir) {
  const file = join(dataDir, 'voice-config.json')
  if (!existsSync(file)) return undefined
  return JSON.parse(readFileSync(file, 'utf8'))
}

/**
 * @param {unknown} raw
 */
export function resolveVoiceConfig(raw = {}) {
  const input = raw === null || raw === undefined ? {} : raw
  if (typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('voice config must be an object')
  }
  const dataDir = resolveVoiceDataDir({ dataDir: input.dataDir, env: input.env })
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
    asrPrerollMs: finiteNumber(input.asrPrerollMs, 'asrPrerollMs', 360),
    vadSpeechEndMs: finiteNumber(input.vadSpeechEndMs, 'vadSpeechEndMs', 700),
    playbackTailMs: finiteNumber(input.playbackTailMs, 'playbackTailMs', 600),
    vadThreshold: finiteNumber(input.vadThreshold, 'vadThreshold', 0.12),
    wakeWords: resolveWakeWords(input.wakeWords ?? input.wakeWord),
    requireWakeWord: input.requireWakeWord !== false,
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
    asrAdapter: String(input.asrAdapter || 'auto'),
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
    whisperModel: String(input.whisperModel || process.env.WHISPER_MODEL || ''),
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
