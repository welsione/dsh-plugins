/**
 * Fast-brain LLM registry. Named profiles can be swapped at runtime.
 *
 * @module dsh-bot/voice-mac/brains/registry
 */

import { createKeepAlive } from '../models/keepalive.js'
import { requireProfile, resolveApiKey, resolveLlmProfiles } from '../models/profiles.js'
import { createFastBrain } from './fast.js'

/**
 * @param {{
 *   profiles?: Record<string, object>,
 *   active?: string,
 *   fetchImpl?: typeof fetch,
 *   replyFor?: Function,
 *   env?: NodeJS.ProcessEnv,
 * }} [options]
 */
export function createFastBrainRegistry(options = {}) {
  const profiles = resolveLlmProfiles(options.profiles)
  let activeId = options.active && profiles[options.active] ? options.active : (profiles.mock ? 'mock' : Object.keys(profiles)[0])
  const initialModel = typeof options.model === 'string' ? options.model.trim() : ''
  let keepAlive
  let brain = build(activeId, true)

  function build(id, useOverride = false) {
    const profile = requireProfile(profiles, id)
    keepAlive?.stop()
    keepAlive = undefined
    if (profile.keepAlive.enabled && profile.baseUrl) {
      keepAlive = createKeepAlive({
        baseUrl: profile.baseUrl,
        path: profile.keepAlive.path,
        intervalMs: profile.keepAlive.intervalMs,
        warmup: profile.keepAlive.warmup === true,
        warmupIntervalMs: profile.keepAlive.warmupIntervalMs,
        model: useOverride && initialModel !== '' ? initialModel : profile.model,
        headers: {
          ...profile.headers,
          ...(resolveApiKey(profile, options.env) ? { authorization: 'Bearer ' + resolveApiKey(profile, options.env) } : {}),
        },
        fetchImpl: options.fetchImpl,
      })
    }
    const model = useOverride && initialModel !== '' ? initialModel : profile.model
    return createFastBrain({
      endpoint: profile.baseUrl,
      model,
      apiKey: resolveApiKey(profile, options.env),
      headers: profile.headers,
      params: profile.params,
      fetchImpl: options.fetchImpl,
      replyFor: options.replyFor,
      profileId: profile.id,
      provider: profile.provider,
      failClosed: profile.provider !== 'mock' && profile.id !== 'mock',
    })
  }

  return {
    list() {
      return Object.values(profiles).map((profile) => ({ ...profile }))
    },
    active() {
      return { id: activeId, profile: requireProfile(profiles, activeId), brain }
    },
    get brain() { return brain },
    get keepAlive() { return keepAlive },
    switchTo(id) {
      requireProfile(profiles, id)
      activeId = id
      brain = build(id)
      return this.active()
    },
    startKeepAlive() {
      keepAlive?.start()
    },
    async startKeepAliveAndWait() {
      await keepAlive?.startAndWait?.()
    },
    stopKeepAlive() {
      keepAlive?.stop()
    },
    decide(input) {
      return brain.decide(input)
    },
  }
}
