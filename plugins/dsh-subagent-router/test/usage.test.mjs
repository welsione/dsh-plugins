import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { apply } from '../lib/index.js'
import { USAGE_API_PATH, createUsageLedger, parseSettlementRecord, parseUsageLine } from '../lib/usage-ledger.js'
import { CODEX_LINE, callRoute, cleanup, createRouterContext, mountRouter, settlementEvent } from './helpers.mjs'

const AGY_LINE = 'Usage: model=CLI default; total=15922; input=15897; output=25; thinking=23; cache_read=0; duration=5.34s'

test('parseUsageLine parses compact provider usage reports', () => {
  assert.deepEqual(parseUsageLine(CODEX_LINE), {
    model: 'gpt-test', total: 100, input: 80, cached: 20, output: 20, reasoning: 0, contextWindow: 1000, limit: 'plus 5h:20% 7d:10%', durationSeconds: 1.2,
  })
  assert.deepEqual(parseUsageLine(AGY_LINE), { model: 'CLI default', total: 15922, input: 15897, output: 25, thinking: 23, cached: 0, durationSeconds: 5.34 })
  assert.equal(parseUsageLine('hello'), undefined)
})

test('parseSettlementRecord derives stable child identity and usage but never infers Provider from names', () => {
  const record = parseSettlementRecord({ id: 'parent-1' }, settlementEvent(CODEX_LINE, 'codex-8c18654f', 'completed', 'child-1', 1798348779621))
  assert.equal(record.id, 'parent-1:child-1')
  assert.equal(record.provider, undefined)
  assert.equal(record.name, 'codex-8c18654f')
  assert.equal(record.sessionId, 'parent-1')
  assert.equal(record.childSessionId, 'child-1')
  assert.equal(record.stopReason, 'completed')
  assert.equal(record.total, 100)
  assert.equal(parseSettlementRecord({ id: 'p' }, { type: 'user/message', data: { content: [], source: { kind: 'user' } } }), undefined)
})

test('usage ledger re-reads under lock, deduplicates, and never silently truncates history', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-subagent-usage-'))
  const file = join(dir, 'usage.json')
  try {
    const first = createUsageLedger({ file, limit: 2 })
    assert.equal(first.add({ id: 'a', total: 1 }), true)
    assert.equal(first.add({ id: 'a', total: 1 }), false)
    assert.equal(first.add({ id: 'b', total: 2 }), true)
    const second = createUsageLedger({ file })
    assert.equal(second.add({ id: 'c', total: 3 }), true)
    assert.deepEqual(second.snapshot().map((entry) => entry.id), ['c', 'b', 'a'])
    assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { version: 1, entries: [{ id: 'c', total: 3 }, { id: 'b', total: 2 }, { id: 'a', total: 1 }] })
    assert.deepEqual(createUsageLedger({ file }).snapshot().map((entry) => entry.id), ['c', 'b', 'a'])
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('plugin records a settlement without a start event as unassigned, never guessing provider from child name', async () => {
  const context = createRouterContext({ providers: ['codex'] })
  const mounted = mountRouter(context)
  try {
    context.emit('session/event', { id: 'parent-1' }, settlementEvent(CODEX_LINE, 'codex-8c18654f', 'completed', 'child-1', 1798348779621))
    const snapshot = JSON.parse(readFileSync(mounted.usageLedgerFile, 'utf8'))
    assert.equal(snapshot.entries.length, 1)
    assert.equal(snapshot.entries[0].total, 100)
    assert.equal(snapshot.entries[0].agentId, undefined)
    assert.equal(snapshot.entries[0].provider, undefined)
    const usage = await callRoute(context.routes, USAGE_API_PATH)
    assert.equal(usage.status, 200)
    assert.equal(usage.body.entries.length, 1)
    const denied = await callRoute(context.routes, USAGE_API_PATH, { peer: { principal: { kind: 'other' } } })
    assert.equal(denied.status, 403)
  } finally { cleanup(mounted.dir) }
})

test('a corrupt ledger reports an error, starts empty, and can be rebuilt', () => {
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
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('usage ledger files are owner-only inside an owner-only directory', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-subagent-usage-perm-'))
  const nested = join(dir, 'nested')
  const file = join(nested, 'usage.json')
  try {
    const ledger = createUsageLedger({ file })
    assert.equal(ledger.add({ id: 'x', total: 1 }), true)
    assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')).entries.map((entry) => entry.id), ['x'])
    if (process.platform !== 'win32') {
      assert.equal(statSync(file).mode & 0o777, 0o600)
      assert.equal(statSync(nested).mode & 0o777, 0o700)
    }
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('two processes adding usage serialize so both records survive', async () => {
  const { spawn } = await import('node:child_process')
  const { fileURLToPath } = await import('node:url')
  const dir = mkdtempSync(join(tmpdir(), 'dsh-subagent-usage-race-'))
  const file = join(dir, 'usage.json')
  const script = fileURLToPath(new URL('./fixtures/usage-writer.mjs', import.meta.url))
  const run = (args) => new Promise((resolve) => {
    const child = spawn(process.execPath, [script, ...args], { stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    child.stdout.on('data', (chunk) => { out += chunk })
    child.on('close', (code) => resolve({ code, out: out.trim() }))
  })
  try {
    const [a, b] = await Promise.all([run([file, 'race-a', '1']), run([file, 'race-b', '2'])])
    assert.equal(JSON.parse(a.out.split('\n').pop()).ok, true, a.out)
    assert.equal(JSON.parse(b.out.split('\n').pop()).ok, true, b.out)
    const entries = JSON.parse(readFileSync(file, 'utf8')).entries
    assert.deepEqual(entries.map((entry) => entry.id).sort(), ['race-a', 'race-b'])
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
