import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { Config, apply, inject, name, resolveConfig, taskLabel } from '../lib/index.js'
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

function manualAgent(id, providerName = id, extra = {}) {
  return { id, displayName: id === 'codex' ? 'Codex' : id === 'pi' ? 'Pi' : id, providerName, enabled: true, allowMainAgentRouting: true, bindingEpoch: 1, ...extra }
}

test('plugin entry exports expected configuration and task label helper', () => {
  assert.equal(name, 'subagent-router')
  assert.deepEqual([...inject].sort(), ['subagents', 'systemPrompt', 'tools'])
  assert.equal(typeof Config, 'function')
  assert.equal(typeof apply, 'function')
  assert.equal(typeof resolveConfig, 'function')
  assert.equal(taskLabel('  first line\nsecond'), 'first line')
})

test('apply registers dynamic tooling, owner APIs and capability gates without slash commands', async () => {
  const context = createRouterContext()
  const mounted = mountRouter(context)
  try {
    assert.equal(context.commands.length, 0)
    assert.ok(context.tools.some((tool) => tool.name === 'delegate'))
    assert.ok(context.tools.some((tool) => tool.name === 'delegation_router_get'))
    assert.ok(context.tools.some((tool) => tool.name === 'delegation_router_update'))
    assert.ok(context.tools.some((tool) => tool.name === 'delegation_agent_update'))
    for (const path of ['/api/delegation-router/state', '/api/delegation-router/settings', '/api/delegation-router/agents/check', '/api/delegation-router/agents/update', '/api/delegation-router/preview', USAGE_API_PATH]) {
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
  const context = createRouterContext({ providers: ['codex'] })
  const holder = mkdtempSync(join(tmpdir(), 'dsh-router-observations-'))
  const stateFile = join(holder, 'state.json')
  writeState(stateFile, { agents: [manualAgent('codex')] })
  const mounted = mountRouter(context, { dir: holder, stateFile })
  try {
    const state = await stateRequest(context)
    const view = state.agents[0]
    assert.equal(view.status, 'unverified')
    assert.equal(view.statusLabel, '已注册·待验证')
    assert.equal(view.routable, true)
    assert.equal(view.modelState.status, 'unreported')
    assert.equal(view.model, '未上报')
    assert.deepEqual(view.auth, { status: 'unreported', label: '未上报' })
    assert.equal(view.quota.summary, '未上报')
    assert.equal(view.usage7.count, 0)
    context.emit('subagent/start', { id: 'native-child', runId: 'native-run', provider: 'codex', parentSessionId: 'parent-session', local: false })
    context.emit('session/event', { id: 'parent-session' }, settlementEvent(CODEX_LINE, 'native-child', 'completed', 'native-child'))
    context.emit('subagent/end', { id: 'native-child', runId: 'native-run', provider: 'codex', parentSessionId: 'parent-session', stopReason: 'completed' })
    const after = await stateRequest(context)
    assert.equal(after.agents[0].modelState.status, 'reported')
    assert.equal(after.agents[0].modelState.source, 'usage')
    assert.equal(after.agents[0].model, 'gpt-test')
    assert.equal(after.agents[0].usage7.count, 1)
  } finally { cleanup(holder) }
})

test('delegate starts the preferred route, records an attempt, and settles via events with stable identity', async () => {
  const context = createRouterContext({ providers: ['codex'] })
  const holder = mkdtempSync(join(tmpdir(), 'dsh-router-delegate-'))
  const stateFile = join(holder, 'state.json')
  writeState(stateFile, {
    agents: [manualAgent('codex')],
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
  const agents = [manualAgent('codex', 'codex', { enabled: false }), manualAgent('pi')]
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
  writeState(stateFile, { agents: [manualAgent('codex'), manualAgent('pi')], routes: { plan: { primary: 'codex', backup: 'pi', enabled: true } } })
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
    agents: [manualAgent('codex'), manualAgent('pi', 'pi', { allowMainAgentRouting: false })],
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
  writeState(stateFile, { agents: [manualAgent('codex')], routes: { plan: { primary: 'codex', backup: 'none', enabled: true } } })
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
  writeState(stateFile, { agents: [manualAgent('codex')], routes: { plan: { primary: 'codex', backup: 'none', enabled: true } } })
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
  writeState(stateFile, { agents: [manualAgent('codex')] })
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
  const agent = manualAgent('codex', 'codex', { displayName: 'SECRET_DISPLAY_NAME' })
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
  writeState(stateFile, { agents: [manualAgent('codex'), manualAgent('pi')] })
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

test('management tools enforce root/mode/revision and expose agent management only in manage mode', async () => {
  const context = createRouterContext({ providers: ['codex'] })
  const holder = mkdtempSync(join(tmpdir(), 'dsh-router-tools-'))
  const stateFile = join(holder, 'state.json')
  writeState(stateFile, { agents: [manualAgent('codex')], routes: { plan: { primary: 'codex', backup: 'none', enabled: true } } })
  const mounted = mountRouter(context, { dir: holder, stateFile, config: { agentRouterManagement: 'read' } })
  try {
    assert.equal(context.tools.some((tool) => tool.name === 'delegation_router_update'), false)
    assert.equal(context.tools.some((tool) => tool.name === 'delegation_agent_update'), false)
    const get = toolByName(context, 'delegation_router_get')
    const result = await get.execute({ include_providers: true }, execFor())
    assert.equal(result.providers[0].key, 'codex')
    assert.equal(result.store.state, 'loaded')
    assert.equal(result.permissions.canManageAgents, false)
    assert.equal(result.permissions.canRemoveAgents, false)
    await assert.rejects(() => get.execute({}, execFor({ id: 'child', parent: 'lead', session: { id: 's' } })), /FORBIDDEN/)
  } finally { cleanup(holder) }
})

test('main agent can bind, authorize and configure a subagent, then route to it', async () => {
  const context = createRouterContext({ providers: ['acme'] })
  const holder = mkdtempSync(join(tmpdir(), 'dsh-router-agent-manage-'))
  const stateFile = join(holder, 'state.json')
  const mounted = mountRouter(context, { dir: holder, stateFile })
  try {
    const manage = toolByName(context, 'delegation_agent_update')
    assert.ok(manage)
    const get = toolByName(context, 'delegation_router_get')
    const initial = await get.execute({}, execFor())
    assert.equal(initial.permissions.canManageAgents, true)
    assert.equal(initial.permissions.canRemoveAgents, false)
    const bound = await manage.execute({ expected_revision: 0, action: 'bind', provider_name: 'acme', display_name: 'Acme', allow_main_agent_routing: true }, execFor())
    assert.equal(bound.updated, true)
    assert.equal(bound.revision, 1)
    assert.equal(bound.agent.displayName, 'Acme')
    assert.equal(bound.agent.allowMainAgentRouting, true)
    const id = bound.agent.id
    const update = toolByName(context, 'delegation_router_update')
    const route = await update.execute({ expected_revision: 1, operations: [{ op: 'set_route', task_type: 'plan', primary: id, backup: 'none', enabled: true }] }, execFor())
    assert.equal(route.updated, true)
    assert.equal(route.revision, 2)
    const renamed = await manage.execute({ expected_revision: 2, action: 'rename', id, display_name: 'Acme Two' }, execFor())
    assert.equal(renamed.updated, true)
    assert.equal(renamed.revision, 3)
    const disabled = await manage.execute({ expected_revision: 3, action: 'disable', id }, execFor())
    assert.equal(disabled.updated, true)
    const enabled = await manage.execute({ expected_revision: 4, action: 'enable', id }, execFor())
    assert.equal(enabled.updated, true)
    const permission = await manage.execute({ expected_revision: 5, action: 'set_routing_permission', id, allow_main_agent_routing: false }, execFor())
    assert.equal(permission.updated, true)
    assert.equal(permission.revision, 6)
    await assert.rejects(() => update.execute({ expected_revision: 6, operations: [{ op: 'set_route', task_type: 'review', primary: id, backup: 'none', enabled: true }] }, execFor()), /FORBIDDEN/)
    await assert.rejects(() => manage.execute({ expected_revision: 6, action: 'rename', id, display_name: 'Nope' }, execFor({ id: 'child', parent: 'lead', session: { id: 's' } })), /FORBIDDEN/)
    await assert.rejects(() => manage.execute({ expected_revision: 0, action: 'rename', id, display_name: 'Stale' }, execFor()), /REVISION_CONFLICT/)
    await assert.rejects(() => manage.execute({ expected_revision: 6, action: 'bind', provider_name: 'acme' }, execFor()), /DUPLICATE_BINDING/)
    await assert.rejects(() => manage.execute({ expected_revision: 6, action: 'bind', provider_name: 'missing' }, execFor()), /PROVIDER_NOT_REGISTERED/)
    await assert.rejects(() => manage.execute({ expected_revision: 6, action: 'remove', id }, execFor()), /FORBIDDEN/)
    const state = await stateRequest(context)
    assert.equal(state.agents.length, 1)
    assert.equal(state.agents[0].name, 'Acme Two')
    assert.equal(state.agents[0].enabled, true)
    assert.equal(state.agents[0].allowMainAgentRouting, false)
    assert.equal(state.settings.routes.plan.primary, id)
    assert.equal(state.settings.routes.plan.enabled, true)
  } finally { cleanup(holder) }
})

test('main-agent agent removal requires allowDelete and still refuses agents referenced by routes', async () => {
  const context = createRouterContext({ providers: ['acme', 'beta'] })
  const holder = mkdtempSync(join(tmpdir(), 'dsh-router-agent-remove-'))
  const stateFile = join(holder, 'state.json')
  writeState(stateFile, { agents: [manualAgent('acme'), manualAgent('beta')], routes: { plan: { primary: 'acme', backup: 'none', enabled: true } } })
  const mounted = mountRouter(context, { dir: holder, stateFile, config: { agentRouterAllowDelete: true } })
  try {
    const manage = toolByName(context, 'delegation_agent_update')
    assert.ok(manage)
    await assert.rejects(() => manage.execute({ expected_revision: 0, action: 'remove', id: 'acme' }, execFor()), /AGENT_IN_USE/)
    const removed = await manage.execute({ expected_revision: 0, action: 'remove', id: 'beta' }, execFor())
    assert.equal(removed.updated, true)
    assert.equal(removed.revision, 1)
    const state = await stateRequest(context)
    assert.equal(state.agents.length, 1)
    assert.equal(state.agents[0].id, 'acme')
    assert.equal((await toolByName(context, 'delegation_router_get').execute({}, execFor())).permissions.canRemoveAgents, true)
  } finally { cleanup(holder) }
})

test('headless profile has no owner API but still loads existing bindings and delegates', async () => {
  const context = createRouterContext({ providers: ['codex'] })
  context.ctx.inject = undefined
  const mounted = mkdtempSync(join(tmpdir(), 'dsh-router-headless-'))
  const stateFile = join(mounted, 'state.json')
  writeState(stateFile, { agents: [manualAgent('codex')], routes: { plan: { primary: 'codex', backup: 'none', enabled: true } } })
  try {
    const logs = []
    const log = console.log
    console.log = (...args) => logs.push(args.join(' '))
    try { apply(context.ctx, { stateFile, usageLedgerFile: join(mounted, 'usage.json') }) } finally { console.log = log }
    assert.equal(context.routes.length, 0)
    assert.equal(context.commands.length, 0)
    assert.ok(context.tools.some((tool) => tool.name === 'delegate'))
    const delegate = toolByName(context, 'delegate')
    const result = await delegate.execute({ task_type: 'plan', task: 'offline run' }, execFor())
    assert.equal(result.provider, 'codex')
    const raw = JSON.parse(readFileSync(stateFile, 'utf8'))
    assert.equal(raw.tasks.length, 1)
    assert.equal(raw.tasks[0].attempts[0].agentId, 'codex')
  } finally { cleanup(mounted) }
})
