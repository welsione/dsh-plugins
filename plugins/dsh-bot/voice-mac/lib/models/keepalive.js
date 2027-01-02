/**
 * Optional keep-alive heartbeat so local servers such as Splash do not
 * unload weights via `--idle-release`.
 *
 * `/v1/models` is a cheap frontend health probe. Splash can answer it without
 * touching the native inference engine, so a periodic `max_tokens: 1`
 * completion is required to keep `--idle-release` from unloading weights.
 *
 * @module dsh-bot/voice-mac/models/keepalive
 */

/**
 * @param {{
 *   baseUrl: string,
 *   path?: string,
 *   intervalMs?: number,
 *   warmupIntervalMs?: number,
 *   headers?: Record<string, string>,
 *   fetchImpl?: typeof fetch,
 *   setIntervalImpl?: typeof setInterval,
 *   clearIntervalImpl?: typeof clearInterval,
 *   warmup?: boolean,
 *   model?: string,
 * }} options
 */
export function createKeepAlive(options) {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch
  const setIntervalImpl = options.setIntervalImpl ?? setInterval
  const clearIntervalImpl = options.clearIntervalImpl ?? clearInterval
  const intervalMs = options.intervalMs ?? 20000
  const warmupIntervalMs = options.warmupIntervalMs ?? 270000
  const path = options.path ?? '/models'
  let timer
  let warmupTimer
  let beats = 0
  let warmups = 0
  let lastOk = false
  let lastError = ''
  let warmed = false
  let warmupInflight
  let startupWarmup

  async function beat() {
    if (typeof fetchImpl !== 'function' || !options.baseUrl) return false
    const url = options.baseUrl.replace(/\/+$/u, '') + (path.startsWith('/') ? path : '/' + path)
    try {
      const response = await fetchImpl(url, { method: 'GET', headers: options.headers ?? {} })
      lastOk = response.ok
      lastError = response.ok ? '' : 'status ' + response.status
      if (response.ok) beats += 1
      return response.ok
    } catch (error) {
      lastOk = false
      lastError = error instanceof Error ? error.message : String(error)
      return false
    }
  }

  async function warmup() {
    if (options.warmup !== true || typeof fetchImpl !== 'function' || !options.baseUrl) return false
    if (warmupInflight) return warmupInflight
    const url = options.baseUrl.replace(/\/+$/u, '') + '/chat/completions'
    warmupInflight = (async () => {
      try {
        const response = await fetchImpl(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json', ...(options.headers ?? {}) },
          body: JSON.stringify({
            model: options.model || 'local',
            stream: false,
            max_tokens: 1,
            messages: [{ role: 'user', content: 'ping' }],
          }),
        })
        warmed = response.ok
        if (response.ok) warmups += 1
        if (!response.ok) lastError = 'warmup status ' + response.status
        return response.ok
      } catch (error) {
        lastError = error instanceof Error ? error.message : String(error)
        return false
      } finally {
        warmupInflight = undefined
      }
    })()
    return warmupInflight
  }

  return {
    beat,
    warmup,
    start() {
      if (timer !== undefined) return
      void beat()
      if (options.warmup === true) startupWarmup = warmup()
      timer = setIntervalImpl(() => { void beat() }, intervalMs)
      if (typeof timer?.unref === 'function') timer.unref()
      if (options.warmup === true) {
        warmupTimer = setIntervalImpl(() => { void warmup() }, warmupIntervalMs)
        if (typeof warmupTimer?.unref === 'function') warmupTimer.unref()
      }
    },
    async startAndWait() {
      this.start()
      await beat()
      if (startupWarmup) await startupWarmup
    },
    stop() {
      if (timer !== undefined) clearIntervalImpl(timer)
      if (warmupTimer !== undefined) clearIntervalImpl(warmupTimer)
      timer = undefined
      warmupTimer = undefined
    },
    snapshot() {
      return {
        running: timer !== undefined,
        beats,
        warmups,
        lastOk,
        lastError,
        intervalMs,
        warmupIntervalMs,
        path,
        warmed,
      }
    },
  }
}
