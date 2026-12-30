import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { ROUTER_STATE_VERSION, RouterError, createRouterStore, defaultSettings, resolveStateFile, TASK_TYPES, validateSettings } from '../lib/router-store.js'

function tempDir() { return mkdtempSync(join(tmpdir(), 'dsh-store-')) }
function validAgent(overrides = {}) { return { id: 'agent-1', displayName: 'Agent One', providerName: 'acme', enabled: true, allowMainAgentRouting: false, bindingEpoch: 1, ...overrides } }
function v3State({ agents = [], routes = {}, tasks = [], revision = 0, retiredAgentIds = [] } = {}) {
  const base = defaultSettings()
  const mergedRoutes = {}
  for (const type of base.taskTypes) mergedRoutes[type.id] = { ...base.routes[type.id], ...(routes[type.id] ?? {}) }
  return { version: 3, revision, settings: { agents, taskTypes: base.taskTypes, groups: base.groups, routes: mergedRoutes, triggers: { ...base.triggers } }, tasks, retiredAgentIds }
}
function task(id, status = 'done') { return { id, title: 'Task ' + id, type: 'plan', status, createdAt: 1, updatedAt: 2, attempts: [{ id: 'A-' + id, at: 1, status: status === 'done' ? 'success' : 'failed', slot: 'primary' }] } }

test('default settings are agentless and have no implicit provider routes', () => {
  const defaults = defaultSettings()
  assert.deepEqual(Object.keys(defaults.routes).sort(), [...TASK_TYPES].sort())
  assert.deepEqual(defaults.agents, [])
  for (const route of Object.values(defaults.routes)) { assert.equal(route.primary, null); assert.equal(route.backup, 'none'); assert.equal(route.enabled, false) }
  validateSettings(defaults)
})

test('validates Agent identity, uniqueness and route structure', () => {
  const settings = defaultSettings()
  settings.agents = [validAgent(), validAgent({ id: 'agent-2', providerName: 'other', displayName: 'Other' })]
  settings.routes.plan = { primary: 'agent-1', backup: 'agent-2', enabled: true }
  validateSettings(settings)
  assert.throws(() => validateSettings({ ...settings, agents: [validAgent(), validAgent()] }), /Agent ID 重复/)
  assert.throws(() => validateSettings({ ...settings, agents: [validAgent(), validAgent({ id: 'agent-2' })] }), /Provider 标识已被绑定/)
  assert.throws(() => validateSettings({ ...settings, agents: [validAgent({ bindingEpoch: 0 })] }), /bindingEpoch/)
  assert.throws(() => validateSettings({ ...settings, routes: { ...settings.routes, plan: { primary: null, backup: 'none', enabled: true } } }), /启用的路由必须有首选/)
  validateSettings({ ...settings, routes: { ...settings.routes, plan: { primary: 'ghost', backup: 'none', enabled: true } } })
})

test('v3 keeps dangling references while saving unrelated settings and validates changed targets', () => {
  const dir = tempDir()
  try {
    const file = join(dir, 'state.json')
    writeFileSync(file, JSON.stringify(v3State({ agents: [validAgent()], routes: { plan: { primary: 'ghost-agent', backup: 'none', enabled: true }, summarize: { primary: null, backup: 'none', enabled: false } } })), 'utf8')
    const store = createRouterStore({ file })
    assert.equal(store.getSettings().routes.plan.primary, 'ghost-agent')
    store.updateSettings({ triggers: { reminder: false } }, { expectedRevision: 0 })
    assert.equal(store.getSettings().routes.plan.primary, 'ghost-agent')
    store.updateSettings({ routes: { summarize: { primary: 'agent-1', backup: 'none', enabled: true } } }, { expectedRevision: 1 })
    assert.equal(store.getSettings().routes.summarize.primary, 'agent-1')
    assert.throws(() => store.updateSettings({ routes: { summarize: { primary: 'nobody', enabled: true } } }, { expectedRevision: 2 }), error => error.code === 'UNKNOWN_AGENT')
    assert.throws(() => store.updateSettings({ routes: { plan: { primary: null, enabled: true } } }, { expectedRevision: 2 }), /必须有首选/)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('old schema versions and damaged state files stay read-only and never get overwritten', () => {
  const dir = tempDir()
  try {
    const old = join(dir, 'old.json')
    writeFileSync(old, JSON.stringify({ version: 2, revision: 7, settings: {}, tasks: [] }), 'utf8')
    const oldBytes = readFileSync(old, 'utf8')
    const oldStore = createRouterStore({ file: old, onError: () => {} })
    assert.equal(oldStore.getStateInfo().state, 'unsupported')
    assert.equal(oldStore.getStateInfo().writable, false)
    assert.throws(() => oldStore.applyOperations([{ op: 'set_triggers', reminder: false }], { expectedRevision: 7 }), error => error.code === 'UNSUPPORTED_STATE_VERSION')
    assert.equal(readFileSync(old, 'utf8'), oldBytes)
    const corrupt = join(dir, 'corrupt.json')
    writeFileSync(corrupt, '{not-json', 'utf8')
    const c = createRouterStore({ file: corrupt, onError: () => {} })
    assert.equal(c.getStateInfo().state, 'corrupt')
    assert.throws(() => c.applyOperations([{ op: 'set_triggers', reminder: false }], { expectedRevision: 0 }), error => error.code === 'STATE_UNAVAILABLE')
    assert.equal(readFileSync(corrupt, 'utf8'), '{not-json')
    const future = join(dir, 'future.json')
    writeFileSync(future, JSON.stringify({ version: 99 }), 'utf8')
    const f = createRouterStore({ file: future, onError: () => {} })
    assert.equal(f.getStateInfo().state, 'unsupported')
    assert.equal(readFileSync(future, 'utf8'), JSON.stringify({ version: 99 }))
    const structural = join(dir, 'structural.json')
    writeFileSync(structural, JSON.stringify(v3State({ agents: 'not-an-array' })), 'utf8')
    const bytes = readFileSync(structural, 'utf8')
    const s = createRouterStore({ file: structural, onError: () => {} })
    assert.equal(s.getStateInfo().writable, false)
    assert.throws(() => s.updateSettings({ triggers: { reminder: false } }, { expectedRevision: 0 }))
    assert.equal(readFileSync(structural, 'utf8'), bytes)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('task writes preserve agents, do not mutate settings revision, and history is never truncated', () => {
  const dir = tempDir()
  try {
    const file = join(dir, 'state.json')
    const many = Array.from({ length: 240 }, (_, i) => task('T-' + i))
    writeFileSync(file, JSON.stringify(v3State({ agents: [validAgent()], tasks: many, revision: 4 })), 'utf8')
    const store = createRouterStore({ file })
    assert.equal(store.snapshotTasks().length, 240)
    const created = store.createTask({ title: 't', type: 'plan' })
    store.addAttempt(created.id, { agentId: 'agent-1', providerName: 'acme', bindingEpoch: 1, slot: 'primary' })
    assert.equal(store.getRevision(), 4)
    assert.equal(store.getSettings().agents[0].providerName, 'acme')
    assert.equal(store.snapshotTasks().length, 241)
    const raw = JSON.parse(readFileSync(file, 'utf8'))
    assert.equal(raw.revision, 4)
    assert.equal(raw.settings.agents.length, 1)
    assert.equal(raw.tasks[0].title, 't')
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('agent lifecycle: duplicate binding, unreferenced removal, non-reuse and reference protection', () => {
  const dir = tempDir()
  try {
    const store = createRouterStore({ file: join(dir, 'state.json') })
    const first = store.bindAgent({ providerName: 'acme', displayName: 'Acme' }, { expectedRevision: 0 })
    assert.equal(first.agent.id.startsWith('agent-'), true)
    assert.equal(first.agent.allowMainAgentRouting, false)
    assert.throws(() => store.bindAgent({ providerName: 'acme' }, { expectedRevision: 1 }), error => error.code === 'DUPLICATE_BINDING')
    const second = store.bindAgent({ providerName: 'other', displayName: 'Other', allowMainAgentRouting: true }, { expectedRevision: 1 })
    assert.equal(second.agent.allowMainAgentRouting, true)
    store.updateSettings({ routes: { plan: { primary: first.agent.id, backup: 'none', enabled: true } } }, { expectedRevision: 2 })
    assert.throws(() => store.removeAgent(first.agent.id, { expectedRevision: 3 }), error => error.code === 'AGENT_IN_USE')
    store.removeAgent(second.agent.id, { expectedRevision: 3 })
    assert.deepEqual(store.getRetiredAgentIds(), [second.agent.id])
    const third = store.bindAgent({ providerName: 'other', displayName: 'Other 2' }, { expectedRevision: 4 })
    assert.notEqual(third.agent.id, second.agent.id)
    assert.equal(store.getSettings().agents.length, 2)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('revision is mandatory for writes, conflicts return REVISION_CONFLICT and dry-run does not persist', () => {
  const dir = tempDir()
  try {
    const file = join(dir, 'state.json')
    const a = createRouterStore({ file })
    const b = createRouterStore({ file })
    assert.throws(() => a.updateSettings({ triggers: { reminder: false } }), error => error.code === 'EXPECTED_REVISION_REQUIRED')
    const dry = a.updateSettings({ triggers: { reminder: false } }, { dryRun: true, expectedRevision: 0 })
    assert.equal(dry.triggers.reminder, false)
    assert.equal(a.getSettings().triggers.reminder, true)
    const out = a.applyOperations([{ op: 'set_triggers', reminder: false }], { expectedRevision: 0 })
    assert.equal(out.applied, true)
    assert.equal(out.revision, 1)
    assert.throws(() => b.applyOperations([{ op: 'set_triggers', systemPrompt: false }], { expectedRevision: 0 }), error => error.code === 'REVISION_CONFLICT')
    assert.equal(JSON.parse(readFileSync(file, 'utf8')).revision, 1)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('two processes racing the same settings revision serialize and one gets REVISION_CONFLICT', async () => {
  const { spawn } = await import('node:child_process')
  const { fileURLToPath } = await import('node:url')
  const dir = tempDir()
  const file = join(dir, 'state.json')
  writeFileSync(file, JSON.stringify(v3State()), 'utf8')
  const script = fileURLToPath(new URL('./fixtures/store-writer.mjs', import.meta.url))
  const run = (args) => new Promise((resolve) => {
    const child = spawn(process.execPath, [script, ...args], { stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    child.stdout.on('data', (chunk) => { out += chunk })
    child.on('close', (code) => resolve({ code, out: out.trim() }))
  })
  try {
    const [a, b] = await Promise.all([run([file, '0', 'trigger', 'reminder']), run([file, '0', 'trigger', 'system'])])
    const ra = JSON.parse(a.out.split('\n').pop()), rb = JSON.parse(b.out.split('\n').pop())
    assert.equal([ra, rb].filter((r) => r.ok === true).length, 1)
    assert.equal([ra, rb].filter((r) => r.code === 'REVISION_CONFLICT').length, 1)
    const raw = JSON.parse(readFileSync(file, 'utf8'))
    assert.equal(raw.revision, 1)
    const triggers = raw.settings.triggers
    assert.equal(Number(triggers.systemPrompt === false) + Number(triggers.reminder === false), 1)
    assert.equal(raw.settings.agents.length, 0)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('resolveStateFile prefers an explicit path, then profileDir, then the non-profile shared default path', () => {
  assert.equal(resolveStateFile({ stateFile: '/tmp/explicit.json' }, '/tmp/profile-x'), '/tmp/explicit.json')
  assert.equal(resolveStateFile({}, '/tmp/profile-x'), '/tmp/profile-x/delegation-router-state.json')
  assert.equal(resolveStateFile({}, undefined, { DSH_HOME: '/tmp/dsh-home' }, '/tmp/home'), '/tmp/dsh-home/delegation-router-state.json')
})
