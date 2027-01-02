/**
 * Fast brain: local OpenAI-compatible endpoint with SSE streaming.
 * Production profiles fail closed. Mock/scripted replies stay available for tests.
 *
 * @module dsh-bot/voice-mac/brains/fast
 */

import { VoiceError } from '../errors.js'
import { detectBotIntent, detectSafetyPartial } from './router.js'

/**
 * @param {unknown} payload
 * @returns {string[]}
 */
export function listServedModelIds(payload) {
  const rows = Array.isArray(payload?.data) ? payload.data : Array.isArray(payload) ? payload : []
  return rows.map((row) => (typeof row === 'string' ? row : row?.id)).filter((id) => typeof id === 'string' && id !== '')
}

/**
 * Prefer `local`, otherwise the first served model id.
 * Used only when the caller did not name a model.
 * @param {unknown} payload
 * @returns {string | undefined}
 */
export function pickServedModelId(payload) {
  const ids = listServedModelIds(payload)
  if (ids.includes('local')) return 'local'
  return ids[0]
}

/**
 * @param {string} endpoint
 * @param {typeof fetch} fetchImpl
 * @param {Record<string, string>} headers
 * @returns {Promise<string[]>}
 */
export async function listServedModels(endpoint, fetchImpl, headers = {}) {
  if (endpoint === '' || typeof fetchImpl !== 'function') return []
  const response = await fetchImpl(endpoint.replace(/\/+$/u, '') + '/models', { method: 'GET', headers })
  if (!response.ok) {
    throw new VoiceError('FAST_BRAIN_MODELS', 'fast brain /v1/models failed with HTTP ' + response.status)
  }
  return listServedModelIds(await response.json())
}

/**
 * @param {string} endpoint
 * @param {typeof fetch} fetchImpl
 * @param {Record<string, string>} headers
 */
export async function resolveServedModelId(endpoint, fetchImpl, headers = {}) {
  const ids = await listServedModels(endpoint, fetchImpl, headers)
  if (ids.includes('local')) return 'local'
  return ids[0]
}

async function* iterateSse(response) {
  if (response.body && typeof response.body.getReader === 'function') {
    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      const parts = buffer.split('\n')
      buffer = parts.pop() ?? ''
      for (const line of parts) yield line
    }
    if (buffer !== '') yield buffer
    return
  }
  const text = await response.text()
  for (const line of text.split('\n')) yield line
}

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
 *   failClosed?: boolean,
 * }} [options]
 */
export function createFastBrain(options = {}) {
  const endpoint = String(options.endpoint || '').replace(/\/+$/u, '')
  const requestedModel = options.model === undefined || options.model === null ? '' : String(options.model).trim()
  let model = requestedModel
  const apiKey = options.apiKey || ''
  const fetchImpl = options.fetchImpl ?? globalThis.fetch
  const mock = options.provider === 'mock' || options.profileId === 'mock'
  const failClosed = options.failClosed ?? !mock

  function headers() {
    const out = { 'content-type': 'application/json', ...(options.headers ?? {}) }
    if (apiKey !== '') out.authorization = 'Bearer ' + apiKey
    return out
  }

  async function ensureModel() {
    if (mock || endpoint === '') return model
    let ids
    try {
      ids = await listServedModels(endpoint, fetchImpl, headers())
    } catch (error) {
      if (failClosed) throw error
      return model
    }
    const auto = requestedModel === '' || requestedModel === 'auto'
    if (auto) {
      const picked = ids.includes('local') ? 'local' : ids[0]
      if (typeof picked !== 'string' || picked === '') {
        throw new VoiceError('FAST_BRAIN_MODEL', 'fast brain /v1/models returned no model ids')
      }
      model = picked
      return model
    }
    if (!ids.includes(requestedModel)) {
      throw new VoiceError(
        'FAST_BRAIN_MODEL',
        'fast brain model ' + requestedModel + ' is not served; available: ' + (ids.join(', ') || '(none)'),
      )
    }
    model = requestedModel
    return model
  }

  async function completeRemote(messages, signal, onDelta) {
    if (endpoint === '' || typeof fetchImpl !== 'function' || mock) {
      if (failClosed) throw new VoiceError('FAST_BRAIN_UNAVAILABLE', 'fast brain endpoint is not configured')
      return undefined
    }
    await ensureModel()
    const response = await fetchImpl(endpoint + '/chat/completions', {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({ model, messages, stream: true, temperature: 0.4, ...(options.params ?? {}) }),
      signal,
    })
    if (!response.ok) {
      throw new VoiceError('FAST_BRAIN_HTTP', 'fast brain chat failed with HTTP ' + response.status + ' for model ' + model)
    }
    let assembled = ''
    for await (const line of iterateSse(response)) {
      const trimmed = line.trim()
      if (trimmed === '' || trimmed.startsWith(':')) continue
      const payload = trimmed.startsWith('data:') ? trimmed.slice(5).trim() : trimmed
      if (payload === '[DONE]') break
      let json
      try { json = JSON.parse(payload) } catch { continue }
      const delta = json?.choices?.[0]?.delta?.content ?? json?.choices?.[0]?.message?.content
      if (typeof delta === 'string' && delta !== '') {
        assembled += delta
        onDelta?.(delta, assembled)
      }
    }
    return assembled
  }

  return {
    kind: 'fast',
    profileId: options.profileId ?? 'mock',
    provider: options.provider ?? 'openai-compatible',
    endpoint,
    get model() { return model },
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
        ], input.signal, input.onDelta)
        if (typeof remote === 'string' && remote.trim() !== '') {
          return { intent, safety, reply: remote.trim(), source: 'local-llm', model }
        }
        if (failClosed) {
          throw new VoiceError('FAST_BRAIN_EMPTY', 'fast brain returned no assistant text')
        }
      } catch (error) {
        if (failClosed) {
          if (error instanceof VoiceError) throw error
          throw new VoiceError('FAST_BRAIN_FAILED', error instanceof Error ? error.message : String(error))
        }
      }
      if (failClosed) {
        throw new VoiceError('FAST_BRAIN_FAILED', 'fast brain produced no reply')
      }
      const reply = text === '' ? '' : 'I heard you. ' + text
      return { intent, safety, reply, source: 'local-policy' }
    },
    detectBotIntent,
    detectSafetyPartial,
  }
}
