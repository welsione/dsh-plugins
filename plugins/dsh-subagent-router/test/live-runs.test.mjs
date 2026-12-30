import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { defaultSettings } from '../lib/router-store.js'
import { createRunTracker } from '../lib/run-tracker.js'
import { CODEX_LINE, callRoute, cleanup, createRouterContext, execFor, mountRouter, rootAgent, settlementEvent, toolByName } from './helpers.mjs'

const RUNS_PATH = '/api/delegation-router/runs'

function writeAgentState(file, { agents, routes = {}, tasks = [] }) {
  const settings = defaultSettings()
  settings.agents = agents
  for (const [id, route] of Object.entries(routes)) settings.routes[id] = { ...settings.routes[id], ...route }
  writeFileSync(file, JSON.stringify({ version: 3, revision: 0, settings, tasks, retiredAgentIds: [] }), 'utf8')
}

function legacyAgent(id, providerName = id, extra = {}) {
  return { id, displayName: id === 'codex' ? 'Codex' : id, providerName, enabled: true, origin: 'legacy', allowMainAgentRouting: true, bindingEpoch: 1, ...extra }
}

async function runsFor(context, sessionId = 'parent-session') {
  const res = await callRoute(context.routes, RUNS_PATH, { url: RUNS_PATH + '?sessionId=' + encodeURIComponent(sessionId) })
  return res
}

test('runs endpoint is owner-only GET with strict sessionId validation and no-store caching', async () => {
  const context = createRouterContext({ providers: ['codex'] })
  const holder = mkdtempSync(join(tmpdir(), 'dsh-router-runs-api-'))
  const stateFile = join(holder, 'state.json')
  writeAgentState(stateFile, { agents: [legacyAgent('codex')] })
  const mounted = mountRouter(context, { dir: holder, stateFile })
  try {
    assert.ok(context.routes.some((route) => route.path === RUNS_PATH))
    const owner = await runsFor(context)
    assert.equal(owner.status, 200)
    assert.equal(owner.body.ok, true)
    assert.equal(owner.body.sessionId, 'parent-session')
    assert.equal(owner.body.runningCount, 0)
    assert.deepEqual(owner.body.runs, [])
    assert.equal(typeof owner.body.instanceId, 'string')
    assert.equal(owner.headers['cache-control'], 'no-store')

    const forbidden = await callRoute(context.routes, RUNS_PATH, {
      url: RUNS_PATH + '?sessionId=parent-session',
      peer: { principal: { kind: 'user' } },
    })
    assert.equal(forbidden.status, 403)
    const post = await callRoute(context.routes, RUNS_PATH, { method: 'POST', body: {}, url: RUNS_PATH + '?sessionId=parent-session' })
    assert.equal(post.status, 405)
    const missing = await callRoute(context.routes, RUNS_PATH, { url: RUNS_PATH })
    assert.equal(missing.status, 400)
    assert.equal(missing.body.code, 'INVALID_SESSION_ID')
    const blank = await callRoute(context.routes, RUNS_PATH, { url: RUNS_PATH + '?sessionId=%20' })
    assert.equal(blank.status, 400)
    const duplicate = await callRoute(context.routes, RUNS_PATH, { url: RUNS_PATH + '?sessionId=a&sessionId=b' })
    assert.equal(duplicate.status, 400)
    const control = await callRoute(context.routes, RUNS_PATH, { url: RUNS_PATH + '?sessionId=a%00b' })
    assert.equal(control.status, 400)
    const state = await callRoute(context.routes, '/api/delegation-router/state')
    assert.equal(state.status, 200)
    assert.equal('runs' in state.body, false)
  } finally { cleanup(holder) }
})

test('delegate run is live with title, provider, model and slot, then settles and keeps reported model', async () => {
  const context = createRouterContext({ providers: ['codex'], providerInfo: { codex: { model: 'gpt-test' } } })
  const holder = mkdtempSync(join(tmpdir(), 'dsh-router-runs-delegate-'))
  const stateFile = join(holder, 'state.json')
  writeAgentState(stateFile, { agents: [legacyAgent('codex')], routes: { plan: { primary: 'codex', backup: 'none', enabled: true } } })
  const mounted = mountRouter(context, { dir: holder, stateFile })
  try {
    const delegate = toolByName(context, 'delegate')
    const result = await delegate.execute({ task_type: 'plan', task: 'inspect login flow' }, execFor())
    context.emit('subagent/start', { id: 'child-1', runId: 'run-1', provider: 'codex', parentSessionId: 'parent-session', local: false })
    const started = await runsFor(context)
    assert.equal(started.status, 200)
    assert.equal(started.body.runningCount, 1)
    assert.equal(started.body.runs.length, 1)
    const run = started.body.runs[0]
    assert.equal(run.status, 'running')
    assert.equal(run.title, 'inspect login flow')
    assert.equal(run.provider, 'codex')
    assert.equal(run.providerLabel, 'Codex')
    assert.equal(run.agentId, 'codex')
    assert.equal(run.origin, 'delegate')
    assert.equal(run.slot, 'primary')
    assert.equal(run.model, 'gpt-test')
    assert.equal(run.modelSource, 'configured')
    assert.equal(run.childName, context.starts[0].name)
    assert.equal(typeof run.startedAt, 'number')
    assert.equal('prompt' in run, false)
    assert.equal('output' in run, false)
    assert.equal(JSON.stringify(started.body).includes('say hi'), false)

    context.emit('subagent/end', { id: 'child-1', runId: 'run-1', provider: 'codex', parentSessionId: 'parent-session', stopReason: 'completed' })
    const ended = await runsFor(context)
    assert.equal(ended.body.runningCount, 0)
    assert.equal(ended.body.runs[0].status, 'done')
    assert.equal(ended.body.runs[0].stopReason, 'completed')
    assert.equal(typeof ended.body.runs[0].endedAt, 'number')

    context.emit('session/event', { id: 'parent-session' }, settlementEvent(CODEX_LINE.replace('gpt-test', 'reported-model'), context.starts[0].name, 'completed', 'child-1'))
    const usage = await runsFor(context)
    assert.equal(usage.body.runs[0].model, 'reported-model')
    assert.equal(usage.body.runs[0].modelSource, 'reported')
    assert.equal(usage.body.runs[0].status, 'done')

    const command = context.commands.find((entry) => entry.name === 'codex')
    const second = await command.handler({ rawInput: 'second task', agent: rootAgent(), signal: new AbortController().signal })
    assert.equal(second.kind, 'success')
    context.emit('subagent/start', { id: 'child-2', runId: 'run-2', provider: 'codex', parentSessionId: 'parent-session', local: false })
    const two = await runsFor(context)
    assert.equal(two.body.runningCount, 1)
    assert.equal(two.body.runs[0].title, 'second task')
    assert.equal(two.body.runs[0].origin, 'command')
    assert.equal(two.body.runs[0].slot, 'command')
    assert.equal(two.body.runs[1].status, 'done')
    context.emit('subagent/end', { id: 'child-2', runId: 'run-2', provider: 'codex', parentSessionId: 'parent-session', stopReason: 'aborted' })
    const canceled = await runsFor(context)
    assert.equal(canceled.body.runs[0].status, 'canceled')
    assert.equal(canceled.body.runs[0].stopReason, 'aborted')
  } finally { cleanup(holder) }
})

test('start event arriving before startActivation returns still binds task metadata by childId', async () => {
  const context = createRouterContext({ providers: ['codex'] })
  const holder = mkdtempSync(join(tmpdir(), 'dsh-router-runs-race-'))
  const stateFile = join(holder, 'state.json')
  writeAgentState(stateFile, { agents: [legacyAgent('codex')], routes: { plan: { primary: 'codex', backup: 'none', enabled: true } } })
  context.starts.length = 0
  context.ctx.subagents.startActivation = async (spec) => {
    context.starts.push(spec)
    context.emit('subagent/start', { id: 'child-race', runId: 'run-race', provider: 'codex', parentSessionId: 'parent-session', local: false })
    return { childId: 'child-race', name: spec.name, result: Promise.resolve({ stopReason: 'completed', output: [] }), dispose: async () => {} }
  }
  const mounted = mountRouter(context, { dir: holder, stateFile })
  try {
    const delegate = toolByName(context, 'delegate')
    await delegate.execute({ task_type: 'plan', task: 'race task' }, execFor())
    const live = await runsFor(context)
    assert.equal(live.body.runs.length, 1)
    assert.equal(live.body.runs[0].id, 'run-race')
    assert.equal(live.body.runs[0].status, 'running')
    assert.equal(live.body.runs[0].title, 'race task')
    assert.equal(live.body.runs[0].childName, context.starts[0].name)
    assert.equal(live.body.runs[0].origin, 'delegate')
    context.emit('subagent/end', { id: 'child-race', runId: 'run-race', provider: 'codex', parentSessionId: 'parent-session', stopReason: 'error' })
    const failed = await runsFor(context)
    assert.equal(failed.body.runs[0].status, 'failed')
    assert.equal(failed.body.runs[0].stopReason, 'error')
  } finally { cleanup(holder) }
})

test('native external runs need a catalog entry; local, unbound, rollback and cross-session runs stay out', async () => {
  const context = createRouterContext({ providers: ['codex', 'acme'] })
  const holder = mkdtempSync(join(tmpdir(), 'dsh-router-runs-native-'))
  const stateFile = join(holder, 'state.json')
  writeAgentState(stateFile, { agents: [legacyAgent('codex')] })
  const mounted = mountRouter(context, { dir: holder, stateFile })
  try {
    const catalog = (childId, label, name) => context.emit('session/event', { id: 'parent-session' }, {
      type: 'subagent/catalog', time: Date.now(),
      data: { version: 3, childId, childCreatedAt: Date.now(), mode: 'external', label, name },
    })
    // catalog after start
    context.emit('subagent/start', { id: 'native-1', runId: 'native-run-1', provider: 'codex', parentSessionId: 'parent-session', local: false })
    catalog('native-1', 'Native task', 'native-name')
    // catalog before start
    catalog('native-2', 'Second native', 'second-name')
    context.emit('subagent/start', { id: 'native-2', runId: 'native-run-2', provider: 'codex', parentSessionId: 'parent-session', local: false })
    // local, unbound provider, admission rollback without catalog, another session
    context.emit('subagent/start', { id: 'local-1', runId: 'local-run', provider: 'codex', parentSessionId: 'parent-session', local: true })
    catalog('local-1', 'Local task', 'local-name')
    context.emit('subagent/start', { id: 'acme-1', runId: 'acme-run', provider: 'acme', parentSessionId: 'parent-session', local: false })
    catalog('acme-1', 'Unbound task', 'acme-name')
    context.emit('subagent/start', { id: 'rollback-1', runId: 'rollback-run', provider: 'codex', parentSessionId: 'parent-session', local: false })
    context.emit('subagent/end', { id: 'rollback-1', runId: 'rollback-run', provider: 'codex', parentSessionId: 'parent-session', stopReason: 'error' })
    context.emit('subagent/start', { id: 'other-session', runId: 'other-run', provider: 'codex', parentSessionId: 'other-session', local: false })
    context.emit('session/event', { id: 'other-session' }, { type: 'subagent/catalog', time: Date.now(), data: { version: 3, childId: 'other-session', childCreatedAt: Date.now(), mode: 'external', label: 'Elsewhere', name: 'elsewhere' } })

    const live = await runsFor(context)
    assert.equal(live.body.runs.length, 2)
    assert.deepEqual(live.body.runs.map((run) => run.title).sort(), ['Native task', 'Second native'])
    const native = live.body.runs.find((run) => run.title === 'Native task')
    assert.equal(native.origin, 'native')
    assert.equal(native.providerLabel, 'Codex')
    assert.equal(native.childName, 'native-name')
    assert.equal(native.status, 'running')

    const other = await runsFor(context, 'other-session')
    assert.equal(other.body.runs.length, 1)
    assert.equal(other.body.runs[0].title, 'Elsewhere')

    context.emit('subagent/end', { id: 'native-1', runId: 'native-run-1', provider: 'codex', parentSessionId: 'parent-session', stopReason: 'completed' })
    const ended = await runsFor(context)
    assert.equal(ended.body.runs.find((run) => run.title === 'Native task').status, 'done')
    assert.equal(ended.body.runs.find((run) => run.title === 'Second native').status, 'running')
  } finally { cleanup(holder) }
})

test('settlement before end finalizes the live run without duplicating state', async () => {
  const context = createRouterContext({ providers: ['codex'] })
  const holder = mkdtempSync(join(tmpdir(), 'dsh-router-runs-settle-'))
  const stateFile = join(holder, 'state.json')
  writeAgentState(stateFile, { agents: [legacyAgent('codex')] })
  const mounted = mountRouter(context, { dir: holder, stateFile })
  try {
    context.emit('subagent/start', { id: 'native-s', runId: 'native-s-run', provider: 'codex', parentSessionId: 'parent-session', local: false })
    context.emit('session/event', { id: 'parent-session' }, { type: 'subagent/catalog', time: Date.now(), data: { version: 3, childId: 'native-s', childCreatedAt: Date.now(), mode: 'external', label: 'Settles early', name: 'early' } })
    const settledAt = Date.now() - 1000
    context.emit('session/event', { id: 'parent-session' }, settlementEvent(CODEX_LINE, 'early', 'completed', 'native-s', settledAt))
    const live = await runsFor(context)
    assert.equal(live.body.runs.length, 1)
    assert.equal(live.body.runs[0].status, 'done')
    assert.equal(live.body.runs[0].endedAt, settledAt)
    assert.equal(live.body.runs[0].model, 'gpt-test')
    context.emit('subagent/end', { id: 'native-s', runId: 'native-s-run', provider: 'codex', parentSessionId: 'parent-session', stopReason: 'completed' })
    const after = await runsFor(context)
    assert.equal(after.body.runs.length, 1)
    assert.equal(after.body.runs[0].status, 'done')
  } finally { cleanup(holder) }
})

test('live tracker prunes terminal runs by TTL and per-session cap but keeps running runs', async () => {
  const noopStore = {
    snapshotTasks: () => [],
    getSettings: () => ({ agents: [] }),
    getTask: () => undefined,
    bindAttempt: () => {},
    finishAttempt: () => {},
    attachAttemptUsage: () => {},
    observeSettlement: () => undefined,
  }
  const tracker = createRunTracker({
    store: noopStore,
    parseSettlementRecord: () => undefined,
    resolveAgentByProvider: () => ({ id: 'codex', bindingEpoch: 1, displayName: 'Codex', origin: 'legacy' }),
    liveTtlMs: 5,
    maxLiveTerminal: 2,
  })
  try {
    const start = (index) => {
      tracker.observeSettlement({ id: 's1' }, { type: 'subagent/catalog', data: { version: 3, mode: 'external', childId: 'c' + index, label: 'Task ' + index, name: 'n' + index } })
      tracker.observeStart({ id: 'c' + index, runId: 'r' + index, provider: 'codex', parentSessionId: 's1', local: false })
    }
    for (let index = 0; index < 3; index += 1) {
      start(index)
      tracker.observeEnd({ id: 'c' + index, runId: 'r' + index, provider: 'codex', parentSessionId: 's1', stopReason: 'completed' })
    }
    const capped = tracker.snapshotRuns('s1')
    assert.equal(capped.runs.length, 2)
    assert.equal(capped.runningCount, 0)

    start(9)
    await new Promise((resolve) => setTimeout(resolve, 20))
    const afterTtl = tracker.snapshotRuns('s1')
    assert.equal(afterTtl.runs.length, 1)
    assert.equal(afterTtl.runs[0].id, 'r9')
    assert.equal(afterTtl.runs[0].status, 'running')
    assert.equal(afterTtl.runningCount, 1)
  } finally {
    tracker.dispose()
  }
})
