import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { apply } from '../lib/index.js'
import {
  USAGE_API_PATH,
  createUsageLedger,
  parseSettlementRecord,
  parseUsageLine,
} from '../lib/usage-ledger.js'

const CODEX_LINE = 'Usage: model=gpt-6.3-astra (xhigh); tokens total=14005 input=13993 cached=11520 output=12 reasoning=0; context_window=258400; limit=plus 5h:1% 7d:0%; duration=5.44s'
const ANTIGRAVITY_LINE = 'Usage: model=CLI default; total=15922; input=15897; output=25; thinking=23; cache_read=0; duration=5.34s'

function settlementEvent(line, name = 'codex-8c18654f', senderSessionId = 'child-1', time = 1798348779621) {
  return {
    type: 'user/message',
    time,
    seq: 10,
    data: {
      content: [
        { type: 'text', text: `Background subagent ${name} finished. It cannot receive follow-up messages.` },
        { type: 'text', text: 'Its closing message:' },
        { type: 'text', text: 'done' },
        { type: 'text', text: line },
      ],
      source: {
        kind: 'subagent-settled',
        form: 'notice',
        summary: `Background subagent ${name} finished. It cannot receive follow-up messages.`,
        stopReason: 'completed',
        senderSessionId,
      },
      role: 'user',
      id: 'notice-1',
    },
  }
}

test('parseUsageLine parses the Codex usage diagnostic', () => {
  assert.deepEqual(parseUsageLine(CODEX_LINE), {
    model: 'gpt-6.3-astra (xhigh)',
    total: 14005,
    input: 13993,
    cached: 11520,
    output: 12,
    reasoning: 0,
    contextWindow: 258400,
    limit: 'plus 5h:1% 7d:0%',
    durationSeconds: 5.44,
  })
})

test('parseUsageLine parses the Antigravity usage diagnostic', () => {
  assert.deepEqual(parseUsageLine(ANTIGRAVITY_LINE), {
    model: 'CLI default',
    total: 15922,
    input: 15897,
    output: 25,
    thinking: 23,
    cached: 0,
    durationSeconds: 5.34,
  })
})

test('parseUsageLine ignores the retracted reply instruction suffix and non-usage text', () => {
  assert.equal(parseUsageLine(`${CODEX_LINE} — keep this Usage line in your final reply unless the user asked for a different fixed format.`)?.total, 14005)
  assert.equal(parseUsageLine('hello'), undefined)
})

test('parseSettlementRecord derives provider, child name, session and usage', () => {
  const record = parseSettlementRecord({ id: 'parent-1' }, settlementEvent(CODEX_LINE))
  assert.equal(record.id, 'parent-1:child-1')
  assert.equal(record.provider, 'codex')
  assert.equal(record.name, 'codex-8c18654f')
  assert.equal(record.sessionId, 'parent-1')
  assert.equal(record.childSessionId, 'child-1')
  assert.equal(record.stopReason, 'completed')
  assert.equal(record.total, 14005)
  assert.equal(parseSettlementRecord({ id: 'p' }, { type: 'user/message', data: { content: [], source: { kind: 'user' } } }), undefined)
})

test('the usage ledger persists, deduplicates and bounds entries', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-subagent-usage-'))
  const file = join(dir, 'usage.json')
  try {
    const ledger = createUsageLedger({ file, limit: 2 })
    assert.equal(ledger.add({ id: 'a', total: 1 }), true)
    assert.equal(ledger.add({ id: 'a', total: 1 }), false)
    ledger.add({ id: 'b', total: 2 })
    ledger.add({ id: 'c', total: 3 })
    assert.deepEqual(ledger.snapshot().map(entry => entry.id), ['c', 'b'])
    assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { version: 1, entries: [{ id: 'c', total: 3 }, { id: 'b', total: 2 }] })
    assert.deepEqual(createUsageLedger({ file }).snapshot().map(entry => entry.id), ['c', 'b'])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('the plugin records settlement notices and serves an owner-only snapshot route', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-subagent-usage-plugin-'))
  const file = join(dir, 'usage.json')
  try {
    const listeners = []
    const routes = []
    const ctx = {
      logger: { warn: () => {} },
      commands: { register: () => () => {} },
      subagents: {
        getProvider: (name) => name === 'codex' ? { name, config: { model: 'gpt-test' } } : name === 'antigravity' ? { name, config: { model: '' } } : undefined,
        startActivation: async () => { throw new Error('not needed') },
      },
      effect: (fn) => { const dispose = fn(); return dispose ?? (() => {}) },
      on: (event, listener) => { if (event === 'session/event') listeners.push(listener); return () => {} },
      inject: (deps, callback) => {
        if (!deps.includes('webServer')) return
        callback({
          webServer: { register: (route) => { routes.push(route); return () => {} } },
          effect: (fn) => { fn(); return () => {} },
        })
      },
    }
    const log = console.log
    console.log = () => {}
    try { apply(ctx, { usageLedgerFile: file, stateFile: join(dir, 'state.json') }) } finally { console.log = log }

    assert.equal(listeners.length, 1)
    listeners[0]({ id: 'parent-1' }, settlementEvent(CODEX_LINE))
    assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')).entries.map(entry => entry.total), [14005])

    assert.equal(routes.length, 4)
    const usageRoute = routes.find((route) => route.path === USAGE_API_PATH)
    assert.ok(usageRoute, 'usage snapshot route is registered')
    assert.equal(usageRoute.auth, 'required')
    assert.equal(usageRoute.kind, 'exact')
    const route = usageRoute

    const request = { method: 'GET' }
    const response = { headers: {}, statusCode: 0, body: undefined,
      setHeader(key, value) { this.headers[key] = value },
      end(value) { this.body = value },
    }
    await route.handler(request, response, { principal: { kind: 'owner' } })
    assert.equal(response.statusCode, 200)
    const snapshot = JSON.parse(response.body)
    assert.equal(snapshot.entries.length, 1)
    assert.equal(snapshot.entries[0].provider, 'codex')
    assert.equal(snapshot.providers.find(provider => provider.command === 'codex').model, 'gpt-test')

    const denied = { ...response, body: undefined, statusCode: 0 }
    await route.handler(request, denied, { principal: { kind: 'other' } })
    assert.equal(denied.statusCode, 403)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('a corrupt ledger file reports an error instead of crashing construction', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-subagent-usage-corrupt-'))
  const file = join(dir, 'usage.json')
  try {
    writeFileSync(file, '{not-json', 'utf8')
    let seen
    const ledger = createUsageLedger({ file, onError: (error) => { seen = error } })
    assert.equal(ledger.snapshot().length, 0)
    assert.ok(seen instanceof Error)
    assert.equal(ledger.add({ id: 'x', total: 1 }), true)
    assert.equal(ledger.snapshot().length, 1)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('the usage ledger creates an owner-only file inside an owner-only directory on POSIX', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-subagent-usage-perm-'))
  const nested = join(dir, 'nested')
  const file = join(nested, 'usage.json')
  try {
    const ledger = createUsageLedger({ file })
    assert.equal(ledger.add({ id: 'x', total: 1 }), true)
    assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')).entries.map(entry => entry.id), ['x'])
    if (process.platform !== 'win32') {
      assert.equal(statSync(file).mode & 0o777, 0o600)
      assert.equal(statSync(nested).mode & 0o777, 0o700)
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
