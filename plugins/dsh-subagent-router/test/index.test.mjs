import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { Config, SPECS, apply, inject, modelHint, name, readAntigravityCliModel, readCodexModelInfo, resolveConfig, taskLabel } from '../lib/index.js'
import { defaultSettings } from '../lib/router-store.js'
import { USAGE_API_PATH } from '../lib/usage-ledger.js'
import {
  CODEX_LINE, bindAgent, callRoute, cleanup, createRouterContext, csrfFor, execFor, makeProvider,
  mountRouter, rootAgent, settlementEvent, stateRequest, toolByName, writeRoute,
} from './helpers.mjs'

function writeState(file, { agents = [], routes = {}, tasks = [], revision = 0 } = {}) {
  const settings = defaultSettings()
  settings.agents = agents
  for (const [id, route] of Object.entries(routes)) settings.routes[id] = { ...settings.routes[id], ...route }
  writeFileSync(file, JSON.stringify({ version: 3, revision, settings, tasks, retiredAgentIds: [] }), 'utf8')
}

function legacyAgent(id, providerName = id, extra = {}) {
  return { id, displayName: id === 'codex' ? 'Codex' : id === 'pi' ? 'Pi' : id, providerName, enabled: true, origin: 'legacy', allowMainAgentRouting: true, bindingEpoch: 1, ...extra }
}

test('plugin entry exports expected configuration and legacy command specs', () => {
  assert.equal(name, 'subagent-router')
  assert.deepEqual([...inject].sort(), ['commands', 'subagents', 'systemPrompt', 'tools'])
  assert.equal(typeof Config, 'function')
  assert.equal(typeof apply, 'function')
  assert.equal(typeof resolveConfig, 'function')
  assert.equal(SPECS.length, 4)
  assert.equal(taskLabel('  first line\nsecond'), 'first line')
})

test('apply registers four legacy commands, dynamic tooling, owner APIs and capability gates', async () => {
  const context = createRouterContext()
  const mounted = mountRouter(context)
  try {
    assert.deepEqual(context.commands.map((command) => command.name).sort(), ['antigravity', 'codex', 'pi', 'zcode'])
    assert.ok(context.tools.some((tool) => tool.name === 'delegate'))
    assert.ok(context.tools.some((tool) => tool.name === 'delegation_router_get'))
    assert.ok(context.tools.some((tool) => tool.name === 'delegation_router_update'))
    for (const path of ['/api/delegation-router/state', '/api/delegation-router/settings', '/api/delegation-router/agents/check', '/api/delegation-router/agents/update', '/api/delegation-router/migrate', '/api/delegation-router/preview', USAGE_API_PATH]) {
      assert.ok(context.routes.some((route) => route.path === path), path)
    }
    const state = await stateRequest(context)
    assert.equal(state.version, 3)
    assert.deepEqual(state.agents, [])
    assert.deepEqual(state.capabilities, { aiOnboarding: false, controlledInstall: false })
    assert.equal(typeof state.csrfToken, 'string')
  } finally { cleanup(mounted.dir) }
})

test('judgment: fresh profile has no default provider routes or delegation prompt', async () => {
  const context = createRouterContext()
  const mounted = mountRouter(context)
  try {
    const state = await stateRequest(context)
    assert.equal(state.promptPreview, '')
    assert.equal(state.store.writable, true)
    assert.equal('plan' in state.taskTypes, true)
    assert.equal(state.tasks.length, 0)
    assert.equal(context.starts.length, 0)
  } finally { cleanup(mounted.dir) }
})

test('owner APIs require owner, CSRF and same-origin; missing revision is rejected', async () => {
  const context = createRouterContext()
  const mounted = mountRouter(context)
  try {
    const token = await csrfFor(context)
    const noOwner = await callRoute(context.routes, '/api/delegation-router/state', { peer: { principal: { kind: 'user' } } })
    assert.equal(noOwner.status, 403)
    const noCsrf = await callRoute(context.routes, '/api/delegation-router/settings', { method: 'POST', body: { operations: [] } })
    assert.equal(noCsrf.status, 403)
    assert.equal(noCsrf.body.code, 'FORBIDDEN')
    const wrongCsrf = await callRoute(context.routes, '/api/delegation-router/settings', { method: 'POST', body: { operations: [] }, headers: { 'x-dsh-router-csrf': 'wrong' } })
    assert.equal(wrongCsrf.status, 403)
    const noRev = await callRoute(context.routes, '/api/delegation-router/settings', { method: 'POST', body: { operations: [{ op: 'set_triggers', reminder: false }] }, headers: { 'x-dsh-router-csrf': token } })
    assert.equal(noRev.status, 400)
    assert.equal(noRev.body.code, 'EXPECTED_REVISION_REQUIRED')
    const cross = await callRoute(context.routes, '/api/delegation-router/settings', { method: 'POST', body: { revision: 0, operations: [{ op: 'set_triggers', reminder: false }] }, headers: { 'x-dsh-router-csrf': token, origin: 'https://evil.example', host: 'router.test' } })
    assert.equal(cross.status, 403)
    const ok = await callRoute(context.routes, '/api/delegation-router/settings', { method: 'POST', body: { revision: 0, operations: [{ op: 'set_triggers', reminder: false }] }, headers: { 'x-dsh-router-csrf': token, origin: 'http://router.test', host: 'router.test' } })
    assert.equal(ok.status, 200)
    assert.equal(ok.body.revision, 1)
  } finally { cleanup(mounted.dir) }
})

test('manual binding validates registration, compatibility, duplicates and carries allowMainAgentRouting=false by default', async () => {
  const spawn = makeProvider('spawn', { continuable: true })
  const context = createRouterContext({ providers: ['codex', makeProvider('acme'), spawn] })
  const mounted = mountRouter(context)
  try {
    const token = await csrfFor(context)
    const state = await stateRequest(context)
    const post = async (providerName, extra = {}) => {
      const rev = (await stateRequest(context)).revision
      return writeRoute(context, '/api/delegation-router/agents/update', { expectedRevision: rev, operation: { type: 'bind', providerName, ...extra } })
    }
    const missing = await post('missing-agent')
    assert.equal(missing.status, 400)
    assert.equal(missing.body.code, 'PROVIDER_NOT_REGISTERED')
    const cont = await post('spawn')
    assert.equal(cont.status, 400)
    assert.equal(cont.body.code, 'UNSUPPORTED_CONTINUABLE_PROVIDER')
    const bound = await post('acme', { displayName: 'Acme', allowMainAgentRouting: false })
    assert.equal(bound.status, 200)
    assert.equal(bound.body.agent.id.startsWith('agent-'), true)
    assert.equal(bound.body.agent.allowMainAgentRouting, false)
    const duplicate = await post('acme', { displayName: 'Again' })
    assert.equal(duplicate.status, 409)
    assert.equal(duplicate.body.code, 'DUPLICATE_BINDING')
    const state2 = await stateRequest(context)
    const view = state2.agents.find((entry) => entry.providerName === 'acme')
    assert.equal(view.status, 'unverified')
    assert.equal(view.registration, 'registered')
    assert.equal(view.compatible, true)
    assert.equal(view.routable, true)
    assert.equal(view.allowMainAgentRouting, false)
    assert.equal(state2.settings.agents.length, 1)
    assert.equal(state.csrfToken === token, true)
  } finally { cleanup(mounted.dir) }
})

test('state view separates missing observations from availability', async () => {
  const context = createRouterContext({ providers: ['codex'], providerInfo: { codex: { model: 'gpt-test' } } })
  const holder = mkdtempSync(join(tmpdir(), 'dsh-router-observations-'))
  const stateFile = join(holder, 'state.json')
  writeState(stateFile, { agents: [legacyAgent('codex')] })
  const mounted = mountRouter(context, { dir: holder, stateFile })
  try {
    const state = await stateRequest(context)
    const view = state.agents[0]
    assert.equal(view.status, 'unverified')
    assert.equal(view.statusLabel, '已注册·待验证')
    assert.equal(view.routable, true)
    assert.equal(view.modelState.status, 'reported')
    assert.deepEqual(view.auth, { status: 'unreported', label: '未上报' })
    assert.equal(view.quota.summary, '未上报')
    assert.equal(view.usage7.count, 0)
    assert.equal(view.usage7.unreportedCount, 0)
  } finally { cleanup(holder) }
})

test('legacy /codex works only with a legacy binding and can be disabled without aborting accepted work', async () => {
  const context = createRouterContext({ providers: ['codex'] })
  const holder = mkdtempSync(join(tmpdir(), 'dsh-router-legacy-'))
  const stateFile = join(holder, 'state.json')
  writeState(stateFile, {
    agents: [legacyAgent('codex')],
    routes: { plan: { primary: 'codex', backup: 'none', enabled: true } },
  })
  const mounted = mountRouter(context, { dir: holder, stateFile })
  try {
    const command = context.commands.find((entry) => entry.name === 'codex')
    const first = await command.handler({ rawInput: '', agent: rootAgent(), signal: new AbortController().signal })
    assert.equal(first.kind, 'error')
    assert.match(first.text, /用法：\/codex/)
    const result = await command.handler({ rawInput: 'say hi', agent: rootAgent(), signal: new AbortController().signal })
    assert.equal(result.kind, 'success')
    assert.equal(context.starts.length, 1)
    assert.equal(context.starts[0].provider, 'codex')
    assert.match(context.starts[0].name, /^sa-[0-9a-f]{8}$/)
    const state = await stateRequest(context)
    assert.equal(state.tasks[0].status, 'running')
    assert.equal(state.tasks[0].attempts[0].status, 'running')
    const signal = context.starts[0].signal
    assert.equal(signal.aborted, false)
    for (const dispose of context.disposers) dispose()
    assert.equal(signal.aborted, false)
  } finally { cleanup(holder) }
})

test('new manual legacy-style binding does not silently restore /codex shortcut', async () => {
  const context = createRouterContext({ providers: ['codex'] })
  const mounted = mountRouter(context)
  try {
    await bindAgent(context, { providerName: 'codex', displayName: 'Codex' })
    const command = context.commands.find((entry) => entry.name === 'codex')
    const result = await command.handler({ rawInput: 'say hi', agent: rootAgent(), signal: new AbortController().signal })
    assert.equal(result.kind, 'error')
    assert.match(result.text, /没有已接入的兼容旧实例/)
    assert.equal(context.starts.length, 0)
  } finally { cleanup(mounted.dir) }
})

test('delegate starts the preferred route, records an attempt, and settles via events with stable identity', async () => {
  const context = createRouterContext({ providers: ['codex'] })
  const holder = mkdtempSync(join(tmpdir(), 'dsh-router-delegate-'))
  const stateFile = join(holder, 'state.json')
  writeState(stateFile, {
    agents: [legacyAgent('codex')],
    routes: { plan: { primary: 'codex', backup: 'none', enabled: true } },
  })
  const mounted = mountRouter(context, { dir: holder, stateFile })
  try {
    const delegate = toolByName(context, 'delegate')
    const result = await delegate.execute({ task_type: 'plan', task: 'do the thing' }, execFor())
    assert.equal(result.provider, 'codex')
    assert.equal(result.fallback, false)
    const state = await stateRequest(context)
    assert.equal(state.tasks[0].status, 'running')
    assert.equal(state.tasks[0].attempts[0].status, 'running')
    assert.equal(state.tasks[0].attempts[0].agentId, 'codex')
    assert.equal(state.tasks[0].attempts[0].providerName, 'codex')
    const childId = context.starts[0].name
    assert.equal(state.tasks[0].attempts[0].childId, 'child-1')
    context.emit('subagent/end', { id: 'child-1', runId: 'run-1', provider: 'codex', parentSessionId: 'parent-session', stopReason: 'completed' })
    const done = await stateRequest(context)
    assert.equal(done.tasks[0].status, 'done')
    assert.equal(done.tasks[0].attempts[0].status, 'success')
    assert.equal(done.agents[0].status, 'ready')
    context.emit('session/event', { id: 'parent-session' }, settlementEvent(CODEX_LINE, childId, 'completed', 'child-1'))
    const withUsage = await stateRequest(context)
    assert.equal(withUsage.records.length, 1)
    assert.equal(withUsage.records[0].agentId, 'codex')
    assert.equal(withUsage.records[0].providerName, 'codex')
    assert.equal(withUsage.records[0].total, 100)
    assert.equal(withUsage.records[0].source, 'router')
    assert.equal(withUsage.records[0].agentLabel, 'Codex')
  } finally { cleanup(holder) }
})

test('auto route falls back only on pre-start deterministic precheck failures, never after startActivation throws', async () => {
  const context = createRouterContext({ providers: ['codex', 'pi'], providerInfo: { pi: { model: 'pi-model' } } })
  const holder = mkdtempSync(join(tmpdir(), 'dsh-router-fallback-'))
  const stateFile = join(holder, 'state.json')
  const agents = [legacyAgent('codex', 'codex', { enabled: false }), legacyAgent('pi')]
  writeState(stateFile, { agents, routes: { plan: { primary: 'codex', backup: 'pi', enabled: true } } })
  const mounted = mountRouter(context, { dir: holder, stateFile })
  try {
    const delegate = toolByName(context, 'delegate')
    const result = await delegate.execute({ task_type: 'plan', task: 'try pi' }, execFor())
    assert.equal(result.provider, 'pi')
    assert.equal(result.fallback, true)
    const state = await stateRequest(context)
    assert.equal(state.tasks[0].attempts.length, 2)
    assert.equal(state.tasks[0].attempts[0].status, 'failed')
    assert.equal(state.tasks[0].attempts[1].status, 'running')
    // Explicitly selecting a disabled target rejects and does not fall back.
    await assert.rejects(() => delegate.execute({ task_type: 'plan', task: 'x', provider: 'codex' }, execFor()), /FORBIDDEN|停用|provider/)
    assert.equal(context.starts.length, 1)
  } finally { cleanup(holder) }
})

test('startActivation failure after call never retries the backup and does not leak raw errors', async () => {
  let failOnce = true
  const context = createRouterContext({
    providers: ['codex', 'pi'],
    startActivation: async (spec, ctx) => {
      context.starts.push(spec)
      if (failOnce) throw new Error('SECRET_RAW_ERROR_TOKEN')
      return { childId: 'child-ok', name: spec.name, result: Promise.resolve({ stopReason: 'completed', output: [] }), dispose: async () => {} }
    },
  })
  // The helper already pushes starts on custom start; keep a single count by resetting.
  const holder = mkdtempSync(join(tmpdir(), 'dsh-router-startfail-'))
  const stateFile = join(holder, 'state.json')
  writeState(stateFile, { agents: [legacyAgent('codex'), legacyAgent('pi')], routes: { plan: { primary: 'codex', backup: 'pi', enabled: true } } })
  const mounted = mountRouter(context, { dir: holder, stateFile })
  try {
    context.starts.length = 0
    const delegate = toolByName(context, 'delegate')
    await assert.rejects(() => delegate.execute({ task_type: 'plan', task: 'x' }, execFor()), error => !String(error.message).includes('SECRET_RAW_ERROR_TOKEN'))
    const state = await stateRequest(context)
    assert.equal(state.tasks[0].status, 'failed')
    assert.equal(state.tasks[0].attempts.length, 1)
    assert.equal(state.tasks[0].attempts[0].status, 'failed')
    assert.equal(state.tasks[0].attempts[0].error.includes('SECRET_RAW_ERROR_TOKEN'), false)
    assert.equal(context.starts.length, 1)
    assert.equal(state.agents.find((a) => a.id === 'codex').status, 'not_ready')
  } finally { cleanup(holder) }
})

test('explicit provider requires route membership and allowMainAgentRouting; router update cannot target unauthorized agents', async () => {
  const context = createRouterContext({ providers: ['codex', 'pi'] })
  const holder = mkdtempSync(join(tmpdir(), 'dsh-router-perm-'))
  const stateFile = join(holder, 'state.json')
  writeState(stateFile, {
    agents: [legacyAgent('codex'), legacyAgent('pi', 'pi', { allowMainAgentRouting: false })],
    routes: { plan: { primary: 'codex', backup: 'pi', enabled: true } },
  })
  const mounted = mountRouter(context, { dir: holder, stateFile })
  try {
    const delegate = toolByName(context, 'delegate')
    await assert.rejects(() => delegate.execute({ task_type: 'plan', task: 'x', provider: 'pi' }, execFor()), /FORBIDDEN/)
    const update = toolByName(context, 'delegation_router_update')
    await assert.rejects(() => update.execute({ expected_revision: 0, operations: [{ op: 'set_route', task_type: 'plan', primary: 'pi' }] }, execFor()), /FORBIDDEN/)
    const add = await assert.rejects(() => update.execute({ expected_revision: 0, operations: [{ op: 'add_agent', providerName: 'pi' }] }, execFor()), /FORBIDDEN|未知/)
    const ok = await update.execute({ expected_revision: 0, operations: [{ op: 'set_route', task_type: 'plan', primary: 'codex', backup: 'none', enabled: true }] }, execFor())
    assert.equal(ok.updated, true)
    assert.equal(ok.revision, 1)
  } finally { cleanup(holder) }
})

test('event race: start before startActivation returns is matched by childId/runId and no Usage still completes task', async () => {
  const options = { providers: ['codex'], startActivation: undefined }
  const context = createRouterContext(options)
  options.startActivation = async (spec, ctx) => {
    context.starts.push(spec)
    ctx.emit('subagent/start', { id: 'child-race', runId: 'run-race', provider: 'codex', parentSessionId: 'parent-session', local: false })
    return { childId: 'child-race', name: spec.name, result: Promise.resolve({ stopReason: 'completed', output: [] }), dispose: async () => {} }
  }
  const holder = mkdtempSync(join(tmpdir(), 'dsh-router-race-'))
  const stateFile = join(holder, 'state.json')
  writeState(stateFile, { agents: [legacyAgent('codex')], routes: { plan: { primary: 'codex', backup: 'none', enabled: true } } })
  const mounted = mountRouter(context, { dir: holder, stateFile })
  try {
    context.starts.length = 0
    const delegate = toolByName(context, 'delegate')
    await delegate.execute({ task_type: 'plan', task: 'race' }, execFor())
    const started = await stateRequest(context)
    assert.equal(started.tasks[0].attempts[0].childId, 'child-race')
    assert.equal(started.tasks[0].attempts[0].runId, 'run-race')
    context.emit('session/event', { id: 'parent-session' }, settlementEvent(null, 'sa-race', 'completed', 'child-race'))
    const done = await stateRequest(context)
    assert.equal(done.tasks[0].status, 'done')
    assert.equal(done.tasks[0].attempts[0].status, 'success')
    assert.equal(done.records.length, 0)
  } finally { cleanup(holder) }
})

test('two concurrent runs on the same provider stay separately attributed by child session', async () => {
  let seq = 0
  const options = { providers: ['codex'], startActivation: undefined }
  const context = createRouterContext(options)
  options.startActivation = async (spec, ctx) => {
    context.starts.push(spec)
    seq += 1
    const childId = 'child-' + seq
    return { childId, name: spec.name, result: Promise.resolve({ stopReason: 'completed', output: [] }), dispose: async () => {} }
  }
  const holder = mkdtempSync(join(tmpdir(), 'dsh-router-concurrent-'))
  const stateFile = join(holder, 'state.json')
  writeState(stateFile, { agents: [legacyAgent('codex')], routes: { plan: { primary: 'codex', backup: 'none', enabled: true } } })
  const mounted = mountRouter(context, { dir: holder, stateFile })
  try {
    context.starts.length = 0
    const delegate = toolByName(context, 'delegate')
    await delegate.execute({ task_type: 'plan', task: 'one' }, execFor())
    await delegate.execute({ task_type: 'plan', task: 'two' }, execFor())
    const s = await stateRequest(context)
    assert.equal(s.tasks[0].attempts[0].childId, 'child-2')
    assert.equal(s.tasks[1].attempts[0].childId, 'child-1')
    context.emit('subagent/end', { id: 'child-2', runId: 'run-2', provider: 'codex', parentSessionId: 'parent-session', stopReason: 'completed' })
    context.emit('session/event', { id: 'parent-session' }, settlementEvent(CODEX_LINE, context.starts[1].name, 'completed', 'child-2'))
    const after = await stateRequest(context)
    const two = after.tasks.find((task) => task.title === 'two')
    const one = after.tasks.find((task) => task.title === 'one')
    assert.equal(two.status, 'done')
    assert.equal(one.status, 'running')
    assert.equal(after.records.length, 1)
    assert.equal(after.records[0].attemptId, two.attempts[0].id)
  } finally { cleanup(holder) }
})

test('native subagent run is attributed by start identity and unknown settlement remains unassigned', async () => {
  const context = createRouterContext({ providers: ['codex'] })
  const holder = mkdtempSync(join(tmpdir(), 'dsh-router-native-'))
  const stateFile = join(holder, 'state.json')
  writeState(stateFile, { agents: [legacyAgent('codex')] })
  const mounted = mountRouter(context, { dir: holder, stateFile })
  try {
    context.emit('subagent/start', { id: 'native-child', runId: 'native-run', provider: 'codex', parentSessionId: 'parent-session', local: false })
    // Settlement can precede end; native pending usage is flushed by the end event.
    context.emit('session/event', { id: 'parent-session' }, settlementEvent(CODEX_LINE, 'native-child', 'completed', 'native-child'))
    context.emit('subagent/end', { id: 'native-child', runId: 'native-run', provider: 'codex', parentSessionId: 'parent-session', stopReason: 'completed' })
    const state = await stateRequest(context)
    assert.equal(state.records.length, 1)
    assert.equal(state.records[0].source, 'native')
    assert.equal(state.records[0].agentId, 'codex')
    context.emit('session/event', { id: 'parent-session' }, settlementEvent(CODEX_LINE, 'unknown-child', 'completed', 'unknown-child'))
    const state2 = await stateRequest(context)
    const unknown = state2.records.find((record) => record.child === 'unknown-child' || record.source === 'unassigned')
    assert.ok(unknown)
    assert.equal(unknown.source, 'unassigned')
  } finally { cleanup(holder) }
})

test('prompt and reminder projection omit dead routes, untrusted display names, and stale retry guidance', async () => {
  const context = createRouterContext({ providers: ['codex'] })
  const holder = mkdtempSync(join(tmpdir(), 'dsh-router-prompt-'))
  const stateFile = join(holder, 'state.json')
  const agent = legacyAgent('codex', 'codex', { displayName: 'SECRET_DISPLAY_NAME' })
  writeState(stateFile, { agents: [agent], routes: { plan: { primary: 'codex', backup: 'none', enabled: true } } })
  const mounted = mountRouter(context, { dir: holder, stateFile })
  try {
    const state = await stateRequest(context)
    assert.match(state.promptPreview, /\[plan\]/)
    assert.match(state.promptPreview, /codex/)
    assert.equal(state.promptPreview.includes('SECRET_DISPLAY_NAME'), false)
    assert.equal(state.promptPreview.includes('同一 task_type 再次调用'), false)
    assert.equal(state.promptPreview.includes('不得自动回退'), true)
    context.providers.delete('codex')
    context.emit('subagent/provider-removed', 'codex')
    const afterRemove = context.sections.filter((entry) => entry.disposed === 0)
    assert.equal(afterRemove.length, 0)
    context.providers.set('codex', makeProvider('codex'))
    context.emit('subagent/provider-added', { name: 'codex' })
    assert.equal(context.sections.filter((entry) => entry.disposed === 0).length, 1)
    assert.match((await stateRequest(context)).promptPreview, /\[plan\]/)
  } finally { cleanup(holder) }
})

test('settings and agent APIs keep dangling references, enforce CSRF/revision, and allow only unreferenced removal', async () => {
  const context = createRouterContext({ providers: ['codex', 'pi'] })
  const holder = mkdtempSync(join(tmpdir(), 'dsh-router-api-'))
  const stateFile = join(holder, 'state.json')
  writeState(stateFile, { agents: [legacyAgent('codex'), legacyAgent('pi')] })
  const mounted = mountRouter(context, { dir: holder, stateFile })
  try {
    const token = await csrfFor(context)
    const bind = await writeRoute(context, '/api/delegation-router/agents/update', { expectedRevision: 0, operation: { type: 'bind', providerName: 'codex' } })
    assert.equal(bind.status, 409)
    const rename = await writeRoute(context, '/api/delegation-router/agents/update', { expectedRevision: 0, operation: { type: 'rename', id: 'pi', displayName: 'Pi Renamed' } })
    assert.equal(rename.status, 200)
    const route = await writeRoute(context, '/api/delegation-router/settings', { expectedRevision: 1, operations: [{ op: 'set_route', task_type: 'plan', primary: 'codex', backup: 'none', enabled: true }] })
    assert.equal(route.status, 200)
    const remove = await writeRoute(context, '/api/delegation-router/agents/update', { expectedRevision: 2, operation: { type: 'remove', id: 'codex' } })
    assert.equal(remove.status, 400)
    assert.equal(remove.body.code, 'AGENT_IN_USE')
    const notOwner = await callRoute(context.routes, '/api/delegation-router/agents/update', { method: 'POST', body: {}, headers: { 'x-dsh-router-csrf': token }, peer: { principal: { kind: 'user' } } })
    assert.equal(notOwner.status, 403)
  } finally { cleanup(holder) }
})

test('legacy shared state can be imported only through explicit owner action', async () => {
  const context = createRouterContext({ providers: ['codex'] })
  const holder = mkdtempSync(join(tmpdir(), 'dsh-router-import-'))
  const profile = join(holder, 'profile')
  const dshHome = join(holder, 'dsh-home')
  const tokenState = join(profile, 'delegation-router-state.json')
  const legacyFile = join(dshHome, 'delegation-router-state.json')
  context.ctx.get = (service) => service === 'profileContext' ? { dir: profile } : undefined
  const originalHome = process.env.DSH_HOME
  process.env.DSH_HOME = dshHome
  try {
    await import('node:fs').then(({ mkdirSync }) => { mkdirSync(profile, { recursive: true }); mkdirSync(dshHome, { recursive: true }) })
    writeFileSync(legacyFile, JSON.stringify({ version: 2, revision: 3, settings: { routes: { plan: { primary: 'codex', backup: 'none', enabled: true } } }, tasks: [] }), 'utf8')
    writeFileSync(join(dshHome, 'subagent-usage.json'), JSON.stringify({ version: 1, entries: [{ id: 'legacy-usage-1', at: Date.now(), provider: 'codex', total: 42 }] }), 'utf8')
    const logs = []; const log = console.log; console.log = (...args) => logs.push(args.join(' '))
    try { apply(context.ctx, { usageLedgerFile: join(profile, 'usage.json') }) } finally { console.log = log }
    const before = await stateRequest(context)
    assert.equal(before.agents.length, 0)
    assert.equal(before.store.legacyImportAvailable, true)
    assert.equal(existsSync(tokenState), false)
    const token = await csrfFor(context)
    const wrong = await callRoute(context.routes, '/api/delegation-router/migrate', { method: 'POST', body: { action: 'importLegacy' }, headers: { 'x-dsh-router-csrf': 'bad' } })
    assert.equal(wrong.status, 403)
    const imported = await callRoute(context.routes, '/api/delegation-router/migrate', { method: 'POST', body: { action: 'importLegacy' }, headers: { 'x-dsh-router-csrf': token } })
    assert.equal(imported.status, 200)
    assert.equal(imported.body.imported, true)
    assert.equal(imported.body.agents.some((agent) => agent.id === 'codex'), true)
    assert.equal(existsSync(tokenState), true)
    assert.equal(existsSync(legacyFile), true)
    const after = await stateRequest(context)
    assert.equal(after.agents.length, 3)
    assert.equal(after.agents.some((agent) => agent.id === 'codex'), true)
    assert.equal(after.store.state, 'loaded')
    assert.equal(after.records.some((record) => record.id === 'legacy-usage-1'), true)
  } finally {
    if (originalHome === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = originalHome
    cleanup(holder)
  }
})

test('management tools enforce root/mode/revision and never expose Agent operations', async () => {
  const context = createRouterContext({ providers: ['codex'] })
  const holder = mkdtempSync(join(tmpdir(), 'dsh-router-tools-'))
  const stateFile = join(holder, 'state.json')
  writeState(stateFile, { agents: [legacyAgent('codex')], routes: { plan: { primary: 'codex', backup: 'none', enabled: true } } })
  const mounted = mountRouter(context, { dir: holder, stateFile, config: { agentRouterManagement: 'read' } })
  try {
    assert.equal(context.tools.some((tool) => tool.name === 'delegation_router_update'), false)
    const get = toolByName(context, 'delegation_router_get')
    const result = await get.execute({ include_providers: true }, execFor())
    assert.equal(result.providers[0].key, 'codex')
    assert.equal(result.store.state, 'loaded')
    await assert.rejects(() => get.execute({}, execFor({ id: 'child', parent: 'lead', session: { id: 's' } })), /FORBIDDEN/)
  } finally { cleanup(holder) }
})

test('headless profile has no owner API but still loads existing bindings and runs commands/delegation', async () => {
  const context = createRouterContext({ providers: ['codex'] })
  context.ctx.inject = undefined
  const mounted = mkdtempSync(join(tmpdir(), 'dsh-router-headless-'))
  const stateFile = join(mounted, 'state.json')
  writeState(stateFile, { agents: [legacyAgent('codex')], routes: { plan: { primary: 'codex', backup: 'none', enabled: true } } })
  try {
    const logs = []
    const log = console.log
    console.log = (...args) => logs.push(args.join(' '))
    try { apply(context.ctx, { stateFile, usageLedgerFile: join(mounted, 'usage.json') }) } finally { console.log = log }
    assert.equal(context.routes.length, 0)
    assert.equal(context.commands.length, 4)
    assert.ok(context.tools.some((tool) => tool.name === 'delegate'))
    const command = context.commands.find((entry) => entry.name === 'codex')
    const result = await command.handler({ rawInput: 'offline run', agent: rootAgent(), signal: new AbortController().signal })
    assert.equal(result.kind, 'success')
    const raw = JSON.parse(readFileSync(stateFile, 'utf8'))
    assert.equal(raw.tasks.length, 1)
    assert.equal(raw.tasks[0].attempts[0].agentId, 'codex')
  } finally { cleanup(mounted) }
})
