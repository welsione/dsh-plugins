/**
 * Fast brain: local MLX / OpenAI-compatible endpoint for low-latency replies,
 * routing intent, and interrupt decisions. Falls back to a deterministic
 * local policy when the endpoint is unreachable so tests never need a model.
 *
 * @module dsh-bot/voice-mac/brains/fast
 */

import { detectBotIntent, detectSafetyPartial } from './router.js'

/**
 * @param {{
 *   endpoint?: string,
 *   model?: string,
 *   apiKey?: string,
 *   fetchImpl?: typeof fetch,
 *   replyFor?: (text: string, ctx: object) => string | Promise<string>,
 *   headers?: Record<string, string>,
 *   params?: Record<string, unknown>,
 *   profileId?: string,
 *   provider?: string,
 * }} [options]
 */
export function createFastBrain(options = {}) {
  const endpoint = String(options.endpoint || '').replace(/\/+$/u, '')
  const model = options.model || 'local'
  const apiKey = options.apiKey || ''
  const fetchImpl = options.fetchImpl ?? globalThis.fetch

  async function completeRemote(messages, signal) {
    if (endpoint === '' || typeof fetchImpl !== 'function' || options.provider === 'mock') return undefined
    const headers = { 'content-type': 'application/json', ...(options.headers ?? {}) }
    if (apiKey !== '') headers.authorization = 'Bearer ' + apiKey
    const response = await fetchImpl(endpoint + '/chat/completions', {
      method: 'POST',
      headers,
      body: JSON.stringify({ model, messages, stream: false, temperature: 0.4, ...(options.params ?? {}) }),
      signal,
    })
    if (!response.ok) return undefined
    const payload = await response.json()
    const text = payload?.choices?.[0]?.message?.content
    return typeof text === 'string' ? text : undefined
  }

  return {
    kind: 'fast',
    profileId: options.profileId ?? 'mock',
    provider: options.provider ?? 'openai-compatible',
    endpoint,
    async decide(input) {
      const text = String(input.text ?? '')
      const intent = detectBotIntent(text, input.bots ?? [])
      const safety = detectSafetyPartial(text)
      if (typeof options.replyFor === 'function') {
        const reply = await options.replyFor(text, { ...input, intent, safety })
        return { intent, safety, reply, source: 'script' }
      }
      if (safety.unsafe) {
        return { intent, safety, reply: safety.interjection, source: 'safety' }
      }
      if (intent.kind === 'switch' || intent.kind === 'return_root' || intent.kind === 'dispatch') {
        return { intent, safety, reply: '', source: 'route', forward: true }
      }
      try {
        const remote = await completeRemote([
          { role: 'system', content: 'You are the DSH voice fast brain. Reply in one or two short spoken sentences.' },
          { role: 'user', content: text },
        ], input.signal)
        if (typeof remote === 'string' && remote.trim() !== '') {
          return { intent, safety, reply: remote.trim(), source: 'local-llm' }
        }
      } catch {
        // Endpoint missing: stay local.
      }
      const reply = text === '' ? '' : 'I heard you. ' + text
      return { intent, safety, reply, source: 'local-policy' }
    },
    detectBotIntent,
    detectSafetyPartial,
  }
}
