/**
 * Optional keep-alive heartbeat so local servers such as Splash do not
 * unload weights via `--idle-release`.
 *
 * @module dsh-bot/voice-mac/models/keepalive
 */

/**
 * @param {{
 *   baseUrl: string,
 *   path?: string,
 *   intervalMs?: number,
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
  const path = options.path ?? '/models'
  let timer
  let beats = 0
  let lastOk = false
  let lastError = ''
  let warmed = false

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
    const url = options.baseUrl.replace(/\/+$/u, '') + '/chat/completions'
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
      if (!response.ok) lastError = 'warmup status ' + response.status
      return response.ok
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error)
      return false
    }
  }

  return {
    beat,
    warmup,
    start() {
      if (timer !== undefined) return
      void beat()
      if (options.warmup === true) void warmup()
      timer = setIntervalImpl(() => { void beat() }, intervalMs)
      if (typeof timer?.unref === 'function') timer.unref()
    },
    async startAndWait() {
      this.start()
      await beat()
      if (options.warmup === true) await warmup()
    },
    stop() {
      if (timer !== undefined) clearIntervalImpl(timer)
      timer = undefined
    },
    snapshot() {
      return { running: timer !== undefined, beats, lastOk, lastError, intervalMs, path, warmed }
    },
  }
}
