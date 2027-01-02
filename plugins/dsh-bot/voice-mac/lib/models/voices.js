/**
 * Per-Bot voice and model overrides. Root and workspace Bots can sound distinct.
 *
 * @module dsh-bot/voice-mac/models/voices
 */

import { isRecord } from '../validate.js'

/**
 * @param {unknown} raw
 */
export function resolveBotOverrides(raw = {}) {
  if (!isRecord(raw)) return {}
  const out = {}
  for (const [botId, value] of Object.entries(raw)) {
    if (!isRecord(value)) continue
    out[botId] = {
      fastBrain: typeof value.fastBrain === 'string' ? value.fastBrain : undefined,
      asr: typeof value.asr === 'string' ? value.asr : undefined,
      tts: typeof value.tts === 'string' ? value.tts : undefined,
      voiceId: typeof value.voiceId === 'string' ? value.voiceId : undefined,
    }
  }
  return out
}

/**
 * @param {{
 *   bot?: { id?: string, voiceId?: string },
 *   overrides?: ReturnType<typeof resolveBotOverrides>,
 *   defaults: { fastBrain: string, asr: string, tts: string, voiceId?: string },
 *   voiceMap?: Record<string, { tts?: string, voiceId?: string }>,
 * }} input
 */
export function resolveBotModels(input) {
  const botId = input.bot?.id ?? 'root'
  const override = input.overrides?.[botId] ?? {}
  const mapped = input.voiceMap?.[input.bot?.voiceId ?? ''] ?? {}
  return {
    botId,
    fastBrain: override.fastBrain ?? input.defaults.fastBrain,
    asr: override.asr ?? input.defaults.asr,
    tts: override.tts ?? mapped.tts ?? input.defaults.tts,
    voiceId: override.voiceId ?? mapped.voiceId ?? input.bot?.voiceId ?? input.defaults.voiceId ?? 'default',
  }
}
