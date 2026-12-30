import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  ROUTER_STATE_VERSION, RouterError, applyOperations, createRouterStore, defaultSettings,
  resolveStateFile, TASK_TYPES, validateSettings,
} from '../lib/router-store.js'

function tempDir(prefix = 'dsh-store-') {
  return mkdtempSync(join(tmpdir(), prefix))
}

function agent(overrides = {}) {
  return { id: 'agent-1', displayName: 'Agent One', providerName: 'acme', enabled: true, origin: 'manual', allowMainAgentRouting: false, bindingBurst: 1, ...overrides }
}

function validAgent(overrides = {}) {
  return { id: 'agent-1', displayName: 'Agent One', providerName: 'acme', enabled: true, origin: 'manual', allowMainAgentRouting: false, bindingEpoch: 1, ...overrides }
}

function v3State({ agents = [], routes = {}, tasks = [], revision = 0, retiredAgentIds = [] } = {}) {
  const base = defaultSettings()
  const mergedRoutes = {}
  for (const type of base.taskTypes) mergedRoutes[type.id] = { ...base.routes[type.id], ...(routes[type.id] ?? {}) }
  return {
    version: 3,
    revision,
    settings: { agents, taskTypes: base.taskTypes, groups: base.groups, routes: mergedRoutes, triggers: { ...base.triggers } },
    tasks,
    retiredAgentIds,
  }
}

function task(id, status = 'done', overrides = {}) {
  return { id, title: 'Task ' + id, type: 'plan', status, createdAt: 1, updatedAt: 2, attempts: [{ id: 'A-' + id, at: 1, status: status === 'done' ? 'success' : 'failed', provider: 'codex' }], ...overrides }
}

test('default settings are agentless and have no implicit provider routes', () => {
  const defaults = defaultSettings()
  assert.deepEqual(Object.keys(defaults.routes).sort(), [...TASK_TYPES].sort())
  assert.deepEqual(defaults.agents, [])
  for (const route of Object.values(defaults.routes)) {
    assert.equal(route.primary, null)
    assert.equal(route.backup, 'none')
    assert.equal(route.enabled, false)
  }
  assert.deepEqual(defaults.triggers, { systemPrompt: true, reminder: true })
  validateSettings(defaults)
})

test('validates Agent identity, uniqueness and route structure', () => {
  const settings = defaultSettings()
  settings.agents = [validAgent(), validAgent({ id: 'agent-2', providerName: 'other', displayName: 'Other' })]
  settings.routes.plan = { primary: 'agent-1', backup: 'agent-2', enabled: true }
  validateSettings(settings)
  assert.throws(() => validateSettings({ ...settings, agents: [validAgent(), validAgent()] }), /Agent ID 重复/)
  assert.throws(() => validateSettings({ ...settings, agents: [validAgent(), validAgent({ id: 'agent-2' })] }), /Provider 标识已被绑定/)
  assert.throws(() => validateSettings({ ...settings, agents: [validAgent({ origin: 'builtin' })] }), /来源/)
  assert.throws(() => validateSettings({ ...settings, agents: [validAgent({ bindingEpoch: 0 })] }), /bindingEpoch/)
  assert.throws(() => validateSettings({ ...settings, routes: { ...settings.routes, plan: { primary: null, backup: 'none', enabled: true } } }), /启用的路由必须有首选/)
  validateSettings({ ...settings, routes: { ...settings.routes, plan: { primary: 'ghost', backup: 'none', enabled: true } } })
})

test('v3 keeps dangling references while saving unrelated settings and validates changed targets', () => {
  const dir = tempDir()
  try {
    const file = join(dir, 'state.json')
    const a = validAgent()
    const state = v3State({
      agents: [a],
      routes: {
        plan: { primary: 'ghost-agent', backup: 'none', enabled: true },
        summarize: { primary: null, backup: 'none', enabled: false },
      },
    })
    writeFileSync(file, JSON.stringify(state), 'utf8')
    const store = createRouterStore({ file })
    assert.equal(store.getSettings().routes.plan.primary, 'ghost-agent')
    store.updateSettings({ triggers: { reminder: false } }, { expectedRevision: 0 })
    assert.equal(store.getSettings().routes.plan.primary, 'ghost-agent')
    store.updateSettings({ routes: { summarize: { primary: 'agent-1', backup: 'none', enabled: true } } }, { expectedRevision: 1 })
    assert.equal(store.getSettings().routes.summarize.primary, 'agent-1')
    assert.throws(() => store.updateSettings({ routes: { summarize: { primary: 'nobody', enabled: true } } }, { expectedRevision: 2 }), /UNKNOWN_AGENT|不存在/)
    assert.throws(() => store.updateSettings({ routes: { plan: { primary: null, enabled: true } } }, { expectedRevision: 2 }), /VALIDATION_ERROR|必须有首选/)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('migrates v2 into v3, creates referenced and registered legacy agents, backs up once and preserves history', () => {
  const dir = tempDir()
  try {
    const file = join(dir, 'state.json')
    const legacy = {
      version: 2,
      revision: 6,
      settings: {
        routes: {
          plan: { primary: 'codex', backup: 'antigravity', enabled: true },
          summarize: { primary: 'pi', backup: 'none', enabled: false },
        },
        triggers: { systemPrompt: true, reminder: false },
      },
      tasks: [{ id: 'T-1', title: 'old task', type: 'plan', status: 'running', provider: 'codex', createdAt: 1, updatedAt: 2, attempts: [{ id: 'A-1', status: 'failed', provider: 'codex', slot: 'main' }] }],
    }
    const legacyText = JSON.stringify(legacy)
    writeFileSync(file, legacyText, 'utf8')
    const store = createRouterStore({
      file,
      legacyProviders: { codex: 'company-codex', antigravity: 'antigravity', pi: 'personal-pi', zcode: 'zcode' },
      providerRegistered: (name) => name === 'zcode',
    })
    const info = store.getStateInfo()
    assert.equal(info.state, 'migrated')
    assert.equal(info.sourceVersion, 2)
    assert.equal(info.writable, true)
    const settings = store.getSettings()
    const byId = new Map(settings.agents.map((a) => [a.id, a]))
    assert.deepEqual([...byId.keys()].sort(), ['antigravity', 'codex', 'pi', 'zcode'])
    assert.equal(byId.get('codex').providerName, 'company-codex')
    assert.equal(byId.get('pi').providerName, 'personal-pi')
    assert.equal(byId.get('zcode').providerName, 'zcode')
    assert.equal(settings.routes.plan.primary, 'codex')
    assert.equal(settings.routes.summarize.primary, 'pi')
    const task = store.getSettings() && store.snapshotTasks()[0]
    assert.equal(task.attempts[0].provider, 'codex')
    assert.equal(task.attempts[0].legacyProvider, 'codex')
    assert.equal(task.attempts[0].agentId, 'codex')
    assert.equal(existsSync(file + '.v2.bak'), false)
    store.applyOperations([{ op: 'set_enabled', task_type: 'summarize', enabled: true }], { expectedRevision: 6 })
    assert.equal(store.getRevision(), 7)
    assert.equal(existsSync(file + '.v2.bak'), true)
    assert.equal(readFileSync(file + '.v2.bak', 'utf8'), legacyText)
    if (process.platform !== 'win32') assert.equal(statSync(file + '.v2.bak').mode & 0o777, 0o600)
    const persisted = JSON.parse(readFileSync(file, 'utf8'))
    assert.equal(persisted.version, 3)
    assert.equal(persisted.settings.agents.length, 4)
    assert.equal(persisted.tasks.length, 1)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('migration fills old default routes but preserves explicit unknown route targets and conflicts require Owner mapping', () => {
  const dir = tempDir()
  try {
    const file = join(dir, 'state.json')
    writeFileSync(file, JSON.stringify({ version: 2, revision: 2, settings: { routes: { plan: { primary: 'ghost', backup: 'none', enabled: true }, summarize: { primary: 'codex', backup: 'none', enabled: true } } }, tasks: [] }), 'utf8')
    const conflictStore = createRouterStore({
      file,
      legacyProviders: { codex: 'acme', antigravity: 'antigravity', pi: 'acme', zcode: 'zcode' },
      providerRegistered: () => false,
    })
    const info = conflictStore.getStateInfo()
    assert.equal(info.state, 'migration_conflict')
    assert.equal(info.writable, false)
    assert.equal(info.migrationConflicts.length, 1)
    assert.deepEqual(info.migrationConflicts[0].keys.sort(), ['codex', 'pi'])
    assert.equal(conflictStore.getSettings().agents.length, 0)
    assert.throws(() => conflictStore.applyOperations([{ op: 'set_triggers', reminder: false }], { expectedRevision: 2 }), /MIGRATION_CONFLICT|冲突/)
    const rawBefore = readFileSync(file, 'utf8')
    const resolved = conflictStore.resolveMigrationConflicts({ pi: 'codex' }, { expectedRevision: 2 })
    assert.equal(resolved.settings.routes.plan.primary, 'ghost')
    const ids = resolved.settings.agents.map((a) => a.id).sort()
    assert.deepEqual(ids, ['antigravity', 'codex'])
    assert.equal(resolved.settings.routes.summarize.primary, 'codex')
    assert.equal(existsSync(file + '.v2.bak'), true)
    assert.equal(readFileSync(file + '.v2.bak', 'utf8'), rawBefore)
    assert.equal(conflictStore.getStateInfo().state, 'loaded')
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('migration backup never overwrites a differing older backup', () => {
  const dir = tempDir()
  try {
    const file = join(dir, 'state.json')
    const legacy = JSON.stringify({ version: 2, revision: 1, settings: { routes: {} }, tasks: [] })
    writeFileSync(file, legacy, 'utf8')
    writeFileSync(file + '.v2.bak', 'OLDER BACKUP', 'utf8')
    const store = createRouterStore({ file, providerRegistered: () => false })
    store.applyOperations([{ op: 'set_triggers', reminder: false }], { expectedRevision: 1 })
    assert.equal(readFileSync(file + '.v2.bak', 'utf8'), 'OLDER BACKUP')
    const backups = readdirSync(dir).filter((name) => name.startsWith('state.json.v2.') && name.endsWith('.bak'))
    assert.equal(backups.length >= 1, true)
    const newest = backups.map((name) => join(dir, name)).filter((path) => readFileSync(path, 'utf8') === legacy)
    assert.equal(newest.length >= 1, true)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('read-only states: corrupt, future version and structurally invalid JSON never get overwritten', () => {
  const dir = tempDir()
  try {
    const corrupt = join(dir, 'corrupt.json')
    writeFileSync(corrupt, '{not-json', 'utf8')
    const c = createRouterStore({ file: corrupt, onError: () => {} })
    assert.equal(c.getStateInfo().writable, false)
    assert.equal(c.getStateInfo().state, 'corrupt')
    assert.throws(() => c.applyOperations([{ op: 'set_triggers', reminder: false }], { expectedRevision: 0 }), error => error.code === 'STATE_UNAVAILABLE')
    assert.equal(readFileSync(corrupt, 'utf8'), '{not-json')
    const future = join(dir, 'future.json')
    writeFileSync(future, JSON.stringify({ version: 99 }), 'utf8')
    const f = createRouterStore({ file: future, passive: true, onError: () => {} })
    assert.equal(f.getStateInfo().state, 'unsupported')
    assert.equal(f.getStateInfo().writable, false)
    assert.throws(() => f.applyOperations([{ op: 'set_triggers', reminder: false }], { expectedRevision: 0 }), error => error.code === 'UNSUPPORTED_STATE_VERSION')
    assert.equal(readFileSync(future, 'utf8'), JSON.stringify({ version: 99 }))
    const structural = join(dir, 'structural.json')
    const bad = v3State({ agents: 'not-an-array' })
    writeFileSync(structural, JSON.stringify(bad), 'utf8')
    const bytes = readFileSync(structural, 'utf8')
    const s = createRouterStore({ file: structural, onError: () => {} })
    assert.equal(s.getStateInfo().writable, false)
    assert.throws(() => s.updateSettings({ triggers: { reminder: false } }, { expectedRevision: 0 }))
    assert.equal(readFileSync(structural, 'utf8'), bytes)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('task writes preserve agents and do not mutate settings revision', () => {
  const dir = tempDir()
  try {
    const file = join(dir, 'state.json')
    const state = v3State({ agents: [validAgent()], revision: 4 })
    writeFileSync(file, JSON.stringify(state), 'utf8')
    const store = createRouterStore({ file })
    const created = store.createTask({ title: 't', type: 'plan' })
    store.addAttempt(created.id, { agentId: 'agent-1', providerName: 'acme', bindingEpoch: 1, slot: 'primary' })
    assert.equal(store.getRevision(), 4)
    assert.equal(store.getSettings().agents[0].providerName, 'acme')
    const raw = JSON.parse(readFileSync(file, 'utf8'))
    assert.equal(raw.revision, 4)
    assert.equal(raw.settings.agents.length, 1)
    assert.equal(raw.tasks[0].title, 't')
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('migration and retained histories are not truncated at 200 tasks', () => {
  const dir = tempDir()
  try {
    const file = join(dir, 'state.json')
    const many = Array.from({ length: 240 }, (_, i) => task('T-' + i))
    writeFileSync(file, JSON.stringify(v3State({ tasks: many })), 'utf8')
    const store = createRouterStore({ file })
    assert.equal(store.snapshotTasks().length, 240)
    store.createTask({ title: 'new', type: 'plan' })
    assert.equal(store.snapshotTasks().length, 241)
    const legacyFile = join(dir, 'legacy.json')
    writeFileSync(legacyFile, JSON.stringify({ version: 2, revision: 1, settings: { routes: {} }, tasks: many }), 'utf8')
    const legacy = createRouterStore({ file: legacyFile, providerRegistered: () => false })
    assert.equal(legacy.snapshotTasks().length, 240)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('agent lifecycle: duplicate binding, unreferenced removal, non-reuse and reference protection', () => {
  const dir = tempDir()
  try {
    const file = join(dir, 'state.json')
    const store = createRouterStore({ file })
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

test('old shared file is only an explicit migration source and never auto-loaded as profile authority', () => {
  const dir = tempDir()
  try {
    const profile = join(dir, 'profile')
    mkdirSync(profile)
    const legacyFile = join(dir, 'shared-state.json')
    const original = JSON.stringify({ version: 2, revision: 3, settings: { routes: { plan: { primary: 'codex', backup: 'none', enabled: true } } }, tasks: [] })
    writeFileSync(legacyFile, original, 'utf8')
    const profileFile = resolveStateFile({}, profile)
    assert.equal(profileFile, join(profile, 'state.json'.replace('state.json', 'delegation-router-state.json')))
    const store = createRouterStore({ file: profileFile, legacyFile, providerRegistered: () => false })
    assert.equal(store.getSettings().agents.length, 0)
    assert.equal(store.getStateInfo().legacyImportAvailable, true)
    const imported = store.importLegacy()
    assert.equal(imported.imported, true)
    assert.equal(existsSync(profileFile), true)
    assert.equal(existsSync(legacyFile), true)
    assert.equal(readFileSync(legacyFile, 'utf8'), original)
    assert.equal(store.getSettings().agents[0].id, 'codex')
    assert.equal(existsSync(profileFile + '.v2.bak'), true)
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
    const [a, b] = await Promise.all([
      run([file, '0', 'trigger', 'reminder']),
      run([file, '0', 'trigger', 'system']),
    ])
    const resultA = JSON.parse(a.out.split('\n').pop())
    const resultB = JSON.parse(b.out.split('\n').pop())
    assert.equal([resultA, resultB].filter((r) => r.ok === true).length, 1)
    assert.equal([resultA, resultB].filter((r) => r.code === 'REVISION_CONFLICT').length, 1)
    const raw = JSON.parse(readFileSync(file, 'utf8'))
    assert.equal(raw.revision, 1)
    assert.equal(raw.settings.agents.length, 0)
    const triggers = raw.settings.triggers
    assert.equal(Number(triggers.systemPrompt === false) + Number(triggers.reminder === false), 1)
    assert.equal(raw.settings.agents.length, 0)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('resolveStateFile uses profileDir by default and legacy DSH_HOME only when no profile is available', () => {
  assert.equal(resolveStateFile({}, '/tmp/profile-x'), '/tmp/profile-x/delegation-router-state.json')
  assert.equal(resolveStateFile({ stateFile: '/tmp/explicit.json' }, '/tmp/profile-x'), '/tmp/explicit.json')
  assert.equal(resolveStateFile({}, undefined, { DSH_HOME: '/tmp/dsh-home' }, '/tmp/home'), '/tmp/dsh-home/delegation-router-state.json')
})
