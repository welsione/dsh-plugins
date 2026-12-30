/**
 * Shared per-session polling store for route-scoped live subagent runs.
 *
 * One observable poll loop exists per observed session; the composer dock and
 * the Session panel activity share it. Polling is lazy (only while subscribed),
 * pauses while the document is hidden, backs off on failure, and stops
 * scheduling on 401/403 until a visibility/projection refresh re-enables it.
 */

const DEFAULT_INTERVALS = Object.freeze({
  running: 2000,
  terminal: 5000,
  terminalWindow: 15000,
  idle: 15000,
  backoff: Object.freeze([5000, 10000, 20000, 40000, 60000]),
  requestTimeout: 8000,
})

function safeListenerCall(listener) {
  try { listener() } catch (error) { console.error('[dsh-subagent-router] run store listener failed:', error) }
}

export function createRunStore(options = {}) {
  const fetchImpl = options.fetchImpl !== undefined
    ? options.fetchImpl
    : (typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : undefined)
  const now = typeof options.now === 'function' ? options.now : Date.now
  const setTimeoutFn = typeof options.setTimeout === 'function'
    ? options.setTimeout
    : ((fn, ms) => setTimeout(fn, ms))
  const clearTimeoutFn = typeof options.clearTimeout === 'function'
    ? options.clearTimeout
    : ((id) => clearTimeout(id))
  const doc = options.documentRef !== undefined
    ? options.documentRef
    : (typeof document !== 'undefined' ? document : undefined)
  const win = options.windowRef !== undefined
    ? options.windowRef
    : (typeof window !== 'undefined' ? window : undefined)
  const intervals = {
    ...DEFAULT_INTERVALS,
    ...(options.intervals ?? {}),
    backoff: options.intervals?.backoff ?? DEFAULT_INTERVALS.backoff,
  }
  const sessions = new Map()
  let disposed = false
  let globalListenersAttached = false

  function isHidden() {
    return doc?.visibilityState === 'hidden' || doc?.hidden === true
  }

  function attachGlobalListeners() {
    if (globalListenersAttached) return
    globalListenersAttached = true
    if (typeof doc?.addEventListener === 'function') doc.addEventListener('visibilitychange', onVisibilityChange)
    if (typeof win?.addEventListener === 'function') win.addEventListener('online', onOnline)
  }

  function detachGlobalListeners() {
    if (!globalListenersAttached) return
    globalListenersAttached = false
    if (typeof doc?.removeEventListener === 'function') doc.removeEventListener('visibilitychange', onVisibilityChange)
    if (typeof win?.removeEventListener === 'function') win.removeEventListener('online', onOnline)
  }

  function onVisibilityChange() {
    if (isHidden()) {
      for (const state of sessions.values()) clearTimer(state)
      return
    }
    for (const state of sessions.values()) pollNow(state)
  }

  function onOnline() {
    for (const state of sessions.values()) pollNow(state)
  }

  function clearTimer(state) {
    if (state.timer !== undefined) {
      clearTimeoutFn(state.timer)
      state.timer = undefined
    }
  }

  function notify(state) {
    for (const listener of [...state.listeners]) safeListenerCall(listener)
  }

  function publishRuns(state, data) {
    const runs = data.runs
      .filter((run) => run !== null && typeof run === 'object' && typeof run.id === 'string' && typeof run.status === 'string')
      .map((run) => ({ ...run }))
    const candidate = {
      sessionId: state.sessionId,
      runs,
      loaded: true,
      stale: false,
      instanceId: typeof data.instanceId === 'string' ? data.instanceId : undefined,
      serverTime: typeof data.serverTime === 'number' ? data.serverTime : undefined,
    }
    const previous = state.snapshot
    if (previous.loaded === true && previous.stale === false && previous.instanceId === candidate.instanceId
      && JSON.stringify(previous.runs) === JSON.stringify(candidate.runs)) {
      return
    }
    state.snapshot = candidate
    notify(state)
  }

  function publishError(state, error) {
    const unauthorized = error?.status === 401 || error?.status === 403
    const message = unauthorized ? 'unauthorized' : 'unavailable'
    const previous = state.snapshot
    const nextStale = previous.loaded === true
    if (previous.error === message && previous.stale === nextStale) return
    state.snapshot = { ...previous, stale: nextStale, error: message }
    notify(state)
  }

  function nextInterval(state) {
    const runs = state.snapshot.runs
    if (runs.some((run) => run.status === 'running')) return intervals.running
    const current = now()
    if (runs.some((run) => typeof run.endedAt === 'number' && current - run.endedAt <= intervals.terminalWindow)) return intervals.terminal
    return intervals.idle
  }

  function scheduleNext(state) {
    if (!state.active || disposed) return
    if (state.disabled) return
    clearTimer(state)
    const delay = state.failures > 0
      ? intervals.backoff[Math.min(state.failures - 1, intervals.backoff.length - 1)]
      : nextInterval(state)
    state.timer = setTimeoutFn(() => {
      state.timer = undefined
      if (!state.active || disposed || isHidden()) return
      pollNow(state)
    }, delay)
  }

  function pollNow(state) {
    if (!state.active || disposed) return
    if (state.inFlight) {
      state.force = true
      return
    }
    if (isHidden()) {
      clearTimer(state)
      return
    }
    clearTimer(state)
    if (typeof fetchImpl !== 'function') {
      state.failures += 1
      publishError(state, new Error('fetch unavailable'))
      scheduleNext(state)
      return
    }
    const controller = typeof AbortController === 'function' ? new AbortController() : undefined
    state.controller = controller
    state.inFlight = true
    let timedOut = false
    const timeoutId = setTimeoutFn(() => {
      timedOut = true
      try { controller?.abort() } catch { /* best effort */ }
    }, intervals.requestTimeout)
    state.requestTimeoutId = timeoutId
    const requestUrl = '/api/delegation-router/runs?sessionId=' + encodeURIComponent(state.sessionId)
    void (async () => {
      try {
        const response = await fetchImpl(requestUrl, {
          credentials: 'same-origin',
          cache: 'no-store',
          headers: { accept: 'application/json' },
          ...(controller === undefined ? {} : { signal: controller.signal }),
        })
        if (!response || typeof response !== 'object') throw new Error('invalid response')
        if (!response.ok) {
          const error = new Error('HTTP ' + response.status)
          error.status = response.status
          throw error
        }
        const data = await response.json()
        if (data === null || typeof data !== 'object' || data.ok !== true
          || data.sessionId !== state.sessionId || !Array.isArray(data.runs)) {
          throw new Error('invalid payload')
        }
        if (!state.active || disposed) return
        state.failures = 0
        state.disabled = false
        publishRuns(state, data)
      } catch (error) {
        if (!state.active || disposed) return
        if (timedOut) {
          const timeoutError = new Error('request timed out')
          state.failures += 1
          publishError(state, timeoutError)
          return
        }
        if (error?.status === 401 || error?.status === 403) state.disabled = true
        state.failures += 1
        publishError(state, error)
      } finally {
        clearTimeoutFn(timeoutId)
        if (state.requestTimeoutId === timeoutId) state.requestTimeoutId = undefined
        if (state.controller === controller) {
          state.controller = undefined
          state.inFlight = false
        }
        if (state.active && !disposed) {
          if (state.force) {
            state.force = false
            pollNow(state)
          } else {
            scheduleNext(state)
          }
        }
      }
    })()
  }

  function start(state) {
    if (disposed || state.active) return
    state.active = true
    // A released observable may be subscribed again (for example React's
    // StrictMode effect replay); restore its session slot before polling.
    sessions.set(state.sessionId, state)
    state.failures = 0
    state.disabled = false
    attachGlobalListeners()
    pollNow(state)
  }

  function stop(state) {
    state.active = false
    clearTimer(state)
    if (state.controller !== undefined) {
      try { state.controller.abort() } catch { /* best effort */ }
    }
    if (state.requestTimeoutId !== undefined) {
      clearTimeoutFn(state.requestTimeoutId)
      state.requestTimeoutId = undefined
    }
    state.controller = undefined
    state.inFlight = false
    state.force = false
    for (const listener of [...state.listeners]) state.listeners.delete(listener)
    if (sessions.get(state.sessionId) === state) sessions.delete(state.sessionId)
    if (sessions.size === 0) detachGlobalListeners()
  }

  function stateFor(sessionId) {
    let state = sessions.get(sessionId)
    if (state !== undefined) return state
    state = {
      sessionId,
      snapshot: Object.freeze({ sessionId, runs: [], loaded: false, stale: false, instanceId: undefined }),
      listeners: new Set(),
      timer: undefined,
      controller: undefined,
      requestTimeoutId: undefined,
      inFlight: false,
      force: false,
      active: false,
      failures: 0,
      disabled: false,
    }
    sessions.set(sessionId, state)
    return state
  }

  function observe(sessionId) {
    const state = stateFor(sessionId)
    return {
      getSnapshot: () => state.snapshot,
      subscribe: (listener) => {
        if (disposed || typeof listener !== 'function') return () => {}
        state.listeners.add(listener)
        if (state.listeners.size === 1 && !state.active) start(state)
        let released = false
        return () => {
          if (released) return
          released = true
          state.listeners.delete(listener)
          if (state.listeners.size === 0 && state.active) stop(state)
        }
      },
    }
  }

  function refreshNow(sessionId) {
    const state = sessions.get(sessionId)
    if (state === undefined || !state.active) return
    if (state.disabled) state.disabled = false
    pollNow(state)
  }

  function dispose() {
    if (disposed) return
    disposed = true
    for (const state of [...sessions.values()]) stop(state)
    sessions.clear()
    detachGlobalListeners()
  }

  return { observe, refreshNow, dispose }
}
