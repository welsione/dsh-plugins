import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { Config, apply, inject, name } from '../lib/index.js'
import { NO_START_CAPABILITIES } from '../lib/seam.js'

/** Build a minimal plugin context that records provider registration. */
function createContext() {
  const registered = []
  const debug = []
  const warnings = []
  const ctx = {
    logger: {
      debug: (message) => debug.push(message),
      warn: (message) => warnings.push(message),
    },
    subagents: {
      registerProvider(provider) {
        registered.push(provider)
        return () => {}
      },
    },
    subprocess: {
      spawn() {
        throw new Error('spawn must not be called by these tests')
      },
    },
  }
  return { ctx, registered, debug, warnings }
}

/** Run apply() without leaking its readiness line to the test output. */
function mountPlugin(ctx, config) {
  const logs = []
  const original = console.log
  console.log = (...args) => logs.push(args.join(' '))
  try {
    apply(ctx, config)
  } finally {
    console.log = original
  }
  return logs
}

test('plugin entry exports the DSH plugin surface', () => {
  assert.equal(name, 'subagent-antigravity')
  assert.deepEqual(inject, ['subagents', 'subprocess'])
  assert.equal(typeof Config, 'function')
  assert.equal(typeof apply, 'function')
})

test('apply registers an out-of-process provider with DSH 0.4 capabilities', () => {
  const { ctx, registered, debug, warnings } = createContext()
  const logs = mountPlugin(ctx, { providerName: 'antigravity-test', command: process.execPath })
  assert.equal(registered.length, 1)
  const provider = registered[0]
  assert.equal(provider.name, 'antigravity-test')
  assert.equal(provider.inheritsParentContext, false)
  assert.equal(provider.continuable, undefined)
  assert.equal(typeof provider.start, 'function')
  assert.deepEqual(provider.capabilities, NO_START_CAPABILITIES)
  assert.equal(Object.hasOwn(provider.capabilities, 'outputSchema'), false)
  assert.equal(warnings.length, 0)
  assert.equal(debug.some(line => line.includes(process.execPath)), true)
  assert.equal(logs.length, 1)
  assert.match(logs[0], /provider: antigravity-test/)
})

test('provider.start rejects an invalid cwd with a safe startup error before spawning', async () => {
  const { ctx, registered } = createContext()
  mountPlugin(ctx, { providerName: 'antigravity-test', command: process.execPath })
  const provider = registered[0]
  await assert.rejects(
    provider.start({
      cwd: 'relative/path',
      prompt: [{ type: 'text', text: 'x' }],
      signal: new AbortController().signal,
    }),
    (error) => {
      assert.match(error.message, /failed to start the Antigravity CLI child/)
      assert.equal(error.cause?.code, 'INVALID_CWD')
      return true
    },
  )
})

test('provider.start rejects an already aborted request before spawning', async () => {
  const { ctx, registered } = createContext()
  mountPlugin(ctx, { providerName: 'antigravity-test', command: process.execPath })
  const provider = registered[0]
  const root = mkdtempSync(join(tmpdir(), 'dsh-agy-index-'))
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(
    provider.start({ cwd: root, prompt: [{ type: 'text', text: 'x' }], signal: controller.signal }),
    /aborted before the child started/,
  )
})
