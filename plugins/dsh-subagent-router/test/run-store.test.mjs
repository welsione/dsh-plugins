import test from 'node:test'
import assert from 'node:assert/strict'
import { createRunStore } from '../src/run-store.js'

function createClock() {
  let now = 100000
  let nextId = 1
  const timers = new Map()
  return {
    now: () => now,
    setTimeout(fn, ms) {
      const id = nextId
      nextId += 1
      timers.set(id, { fn, at: now + ms })
      return id
    },
    clearTimeout(id) { timers.delete(id) },
    pending: () => timers.size,
    async advance(ms) {
      now += ms
      while (true) {
        const due = [...timers.entries()].filter(([, entry]) => entry.at <= now).sort((a, b) => a[1].at - b[1].at)
        if (due.length === 0) break
        const [id, entry] = due[0]
        timers.delete(id)
        entry.fn()
        await flush()
      }
    },
  }
}

const flush = () => new Promise((resolve) => setImmediate(resolve))

function response(body, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body }
}

function payload(sessionId, runs, instanceId = 'i1') {
  return { ok: true, version: 1, instanceId, sessionId, serverTime: Date.now(), runningCount: runs.filter((run) => run.status === 'running').length, runs }
}

function makeStore(handlers) {
  const clock = createClock()
  const calls = []
  const fetchImpl = async (url, init) => {
    calls.push(url)
    return handlers(url, init, calls.length)
  }
  const store = createRunStore({
    fetchImpl,
    now: clock.now,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    documentRef: {},
    windowRef: {},
  })
  return { store, clock, calls }
}

test('observable fetches immediately, polls running at 2s, shares a single loop and stops cleanly', async () => {
  const runs = [{ id: 'r1', status: 'running', startedAt: 99000, providerLabel: 'Codex', title: 'Task' }]
  const { store, clock, calls } = makeStore((url) => response(payload('s1', runs)))
  const source = store.observe('s1')
  const a = () => {}
  const b = () => {}
  const offA = source.subscribe(a)
  const offB = source.subscribe(b)
  await flush()
  assert.equal(calls.length, 1)
  assert.equal(calls[0], '/api/delegation-router/runs?sessionId=s1')
  assert.equal(source.getSnapshot().loaded, true)
  assert.equal(source.getSnapshot().runs.length, 1)
  const stable = source.getSnapshot()

  await clock.advance(1999)
  await flush()
  assert.equal(calls.length, 1)
  await clock.advance(1)
  await flush()
  assert.equal(calls.length, 2)
  // Identical payloads keep the snapshot reference stable.
  assert.equal(source.getSnapshot(), stable)

  offA()
  await clock.advance(2000)
  await flush()
  assert.equal(calls.length, 3)
  offB()
  assert.equal(clock.pending(), 0)
  await clock.advance(60000)
  await flush()
  assert.equal(calls.length, 3)
})

test('terminal runs poll fast for 15s and then idle; separate sessions poll independently', async () => {
  const endedAt = 100000
  const handlers = (url) => {
    const sessionId = new URL(url, 'http://localhost').searchParams.get('sessionId')
    if (sessionId === 'done') return response(payload('done', [{ id: 'd1', status: 'done', startedAt: endedAt - 5000, endedAt }]))
    return response(payload('other', [{ id: 'o1', status: 'running', startedAt: 90000 }]))
  }
  const { store, clock, calls } = makeStore(handlers)
  const source = store.observe('done')
  const off = source.subscribe(() => {})
  await flush()
  assert.equal(calls.length, 1)
  assert.equal(source.getSnapshot().runs[0].status, 'done')
  await clock.advance(5000)
  await flush()
  assert.equal(calls.length, 2)
  const other = store.observe('other')
  const offOther = other.subscribe(() => {})
  await flush()
  assert.equal(calls.length, 3)
  assert.equal(other.getSnapshot().runs.length, 1)
  await clock.advance(15000)
  await flush()
  // After the 15s terminal window, 'done' switches to the idle interval.
  const before = calls.length
  await clock.advance(15000)
  await flush()
  assert.ok(calls.length > before)
  off()
  offOther()
  assert.equal(clock.pending(), 0)
})

test('hidden documents pause polling and becoming visible resumes immediately', async () => {
  const clock = createClock()
  const calls = []
  const docListeners = new Map()
  const winListeners = new Map()
  const doc = {
    visibilityState: 'hidden',
    addEventListener(type, fn) { docListeners.set(type, fn) },
    removeEventListener(type, fn) { if (docListeners.get(type) === fn) docListeners.delete(type) },
  }
  const win = {
    addEventListener(type, fn) { winListeners.set(type, fn) },
    removeEventListener(type, fn) { if (winListeners.get(type) === fn) winListeners.delete(type) },
  }
  const store = createRunStore({
    fetchImpl: async (url) => { calls.push(url); return response(payload('s1', [{ id: 'r1', status: 'running', startedAt: 90000 }])) },
    now: clock.now,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    documentRef: doc,
    windowRef: win,
  })
  const source = store.observe('s1')
  const off = source.subscribe(() => {})
  await flush()
  assert.equal(calls.length, 0)
  doc.visibilityState = 'visible'
  docListeners.get('visibilitychange')()
  await flush()
  assert.equal(calls.length, 1)
  await clock.advance(2000)
  await flush()
  assert.equal(calls.length, 2)
  doc.visibilityState = 'hidden'
  docListeners.get('visibilitychange')()
  await clock.advance(60000)
  await flush()
  assert.equal(calls.length, 2)
  doc.visibilityState = 'visible'
  docListeners.get('visibilitychange')()
  await flush()
  assert.equal(calls.length, 3)
  off()
  assert.equal(clock.pending(), 0)
  assert.equal(docListeners.size, 0)
  assert.equal(winListeners.size, 0)
  store.dispose()
})

test('network failures back off and keep stale data; 401 stops polling until refreshNow', async () => {
  const clock = createClock()
  let mode = 'fail'
  let calls = 0
  const store = createRunStore({
    fetchImpl: async () => {
      calls += 1
      if (mode === 'fail') throw new Error('offline')
      if (mode === '401') return response({ ok: false }, 401)
      return response(payload('s1', [{ id: 'r1', status: 'running', startedAt: 90000 }]))
    },
    now: clock.now,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    documentRef: {},
    windowRef: {},
  })
  const source = store.observe('s1')
  const off = source.subscribe(() => {})
  await flush()
  assert.equal(calls, 1)
  assert.equal(source.getSnapshot().stale, false)
  await clock.advance(5000)
  await flush()
  assert.equal(calls, 2)
  await clock.advance(9999)
  await flush()
  assert.equal(calls, 2)
  await clock.advance(1)
  await flush()
  assert.equal(calls, 3)
  mode = 'ok'
  // Successful poll happens after the third failure's 20s backoff.
  await clock.advance(20000)
  await flush()
  assert.equal(calls, 4)
  assert.equal(source.getSnapshot().loaded, true)
  assert.equal(source.getSnapshot().stale, false)

  mode = 'fail'
  await clock.advance(2000)
  await flush()
  assert.equal(calls, 5)
  assert.equal(source.getSnapshot().stale, true)
  assert.equal(source.getSnapshot().runs.length, 1)
  await clock.advance(5000)
  await flush()
  assert.equal(calls, 6)

  mode = '401'
  await clock.advance(10000)
  await flush()
  assert.equal(calls, 7)
  assert.equal(source.getSnapshot().error, 'unauthorized')
  await clock.advance(600000)
  await flush()
  assert.equal(calls, 7)
  mode = 'ok'
  store.refreshNow('s1')
  await flush()
  assert.equal(calls, 8)
  assert.equal(source.getSnapshot().error, undefined)
  assert.equal(source.getSnapshot().stale, false)
  off()
  store.dispose()
})

test('request timeout aborts the in-flight fetch and counts as a failure', async () => {
  const clock = createClock()
  let calls = 0
  const store = createRunStore({
    fetchImpl: async (_url, init) => {
      calls += 1
      return new Promise((resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const error = new Error('aborted')
          error.name = 'AbortError'
          reject(error)
        })
      })
    },
    now: clock.now,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    documentRef: {},
    windowRef: {},
    intervals: { requestTimeout: 50 },
  })
  const source = store.observe('s1')
  const off = source.subscribe(() => {})
  await flush()
  assert.equal(calls, 1)
  await clock.advance(50)
  await flush()
  assert.equal(source.getSnapshot().error, 'unavailable')
  await clock.advance(5000)
  await flush()
  assert.equal(calls, 2)
  off()
  store.dispose()
  assert.equal(clock.pending(), 0)
})

test('dispose stops every session and clears timers and listeners', async () => {
  const { store, clock, calls } = makeStore((url) => {
    const sessionId = new URL(url, 'http://localhost').searchParams.get('sessionId')
    return response(payload(sessionId, [{ id: 'r1', status: 'running', startedAt: 90000 }]))
  })
  const a = store.observe('s1')
  const b = store.observe('s2')
  a.subscribe(() => {})
  b.subscribe(() => {})
  await flush()
  assert.equal(calls.length, 2)
  store.dispose()
  assert.equal(clock.pending(), 0)
  await clock.advance(60000)
  await flush()
  assert.equal(calls.length, 2)
})
