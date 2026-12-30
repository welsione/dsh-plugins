import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'

import { apply } from '../lib/index.js'
import { DEFAULT_ROUTES, ROUTER_STATE_VERSION, RouterError, TASK_TYPES, createRouterStore, defaultSettings, normalizeSettings } from '../lib/router-store.js'

const CODEX_LINE = 'Usage: model=gpt-6.3-astra (xhigh); tokens total=14005 input=13993 cached=11520 output=12 reasoning=0; context_window=258400; limit=plus 5h:1% 7d:0%; duration=5.44s'
const AGY_LINE = 'Usage: model=Gemini Neon (High); total=15922; input=15897; output=25; thinking=23; cache_read=0; duration=5.34s'
const PI_LINE = 'Usage: model=本地 · Splash; total=6820; input=5110; output=1710; cache_read=0; duration=8.10s'

function settlementEvent(line, name, stopReason = 'completed', senderSessionId = 'child-session', time = Date.now()) {
  const content = [
    { type: 'text', text: 'Background subagent ' + name + ' finished. It cannot receive follow-up messages.' },
    { type: 'text', text: 'Its closing message:' },
    { type: 'text', text: 'done' },
  ]
  if (line) content.push({ type: 'text', text: line })
  return {
    type: 'user/message',
    time,
    seq: 10,
    data: {
      content,
      source: {
        kind: 'subagent-settled',
        form: 'notice',
        summary: 'Background subagent ' + name + ' finished. It cannot receive follow-up messages.',
        stopReason,
        senderSessionId,
      },
      role: 'user',
      id: 'notice-1',
    },
  }
}

function failureSettlementEvent(name, senderSessionId = 'child-failed-session', stopReason = 'error') {
  return {
    type: 'user/message',
    time: Date.now(),
    seq: 11,
    data: {
      content: [
        { type: 'text', text: 'Background subagent ' + name + ' failed before it finished.' },
        { type: 'text', text: 'It left no closing message.' },
        { type: 'text', text: 'Product subagent failure (product: Codex; stage: turn; category: product-error)' },
      ],
      source: {
        kind: 'subagent-settled',
        form: 'notice',
        summary: 'Background subagent ' + name + ' failed before it finished.',
        stopReason,
        senderSessionId,
      },
      role: 'user',
      id: 'notice-failure',
    },
  }
}

function createRouterContext(options = {}) {
  const commands = []
  const starts = []
  const routes = []
  const sections = []
  const tools = []
  const listeners = new Map()
  const warnings = []
  const disposers = []
  const modelByProvider = {
    codex: 'gpt-test',
    antigravity: 'agy-test',
    zcode: '',
    pi: 'studio/splash/local',
    ...options.models,
  }
  const providerNames = options.providers ?? ['codex', 'antigravity', 'zcode', 'pi']
  const ctx = {
    logger: { warn: (message) => warnings.push(message), debug: () => {} },
    commands: { register(definition) { commands.push(definition); return () => {} } },
    subagents: {
      getProvider(name) {
        if (!providerNames.includes(name)) return undefined
        return { name, config: modelByProvider[name] === '' ? {} : { model: modelByProvider[name] } }
      },
      namesOf(agent) {
        if (agent === undefined || agent === null) throw new Error('missing agent')
        if (agent.parent !== undefined) return { self: 'child', parent: String(agent.parent) }
        return { self: 'lead' }
      },
      async startActivation(spec) {
        starts.push(spec)
        if (typeof options.start === 'function') return options.start(spec)
        return { name: spec.name, result: Promise.resolve({ stopReason: 'completed', output: [] }), dispose: async () => {} }
      },
    },
    tools: { register(definition) { tools.push(definition); return () => {} } },
    systemPrompt: {
      section(definition) {
        const entry = { definition, disposed: 0 }
        sections.push(entry)
        return () => { entry.disposed += 1 }
      },
    },
    effect(fn) {
      const dispose = fn()
      if (typeof dispose === 'function') disposers.push(dispose)
      return () => {}
    },
    on(event, listener) {
      const list = listeners.get(event) ?? []
      list.push(listener)
      listeners.set(event, list)
      return () => {
        const current = listeners.get(event) ?? []
        const index = current.indexOf(listener)
        if (index >= 0) current.splice(index, 1)
      }
    },
    emit(event, ...args) {
      for (const listener of listeners.get(event) ?? []) listener(...args)
    },
    inject(deps, callback) {
      if (!deps.includes('webServer')) return
      callback({
        webServer: { register(route) { routes.push(route); return () => {} } },
        effect(fn) { const dispose = fn(); if (typeof dispose === 'function') disposers.push(dispose); return () => {} },
      })
    },
  }
  return { ctx, commands, starts, routes, sections, tools, listeners, warnings, disposers }
}

function mount(ctx, config) {
  const original = console.log
  const logs = []
  console.log = (...args) => logs.push(args.join(' '))
  try { apply(ctx, config) } finally { console.log = original }
  return logs
}

function response() {
  return {
    statusCode: 0, headers: {}, body: undefined,
    setHeader(key, value) { this.headers[key] = value },
    end(value) { this.body = value },
  }
}

async function callRoute(routes, path, { method = 'GET', body, peer = { principal: { kind: 'owner' } } } = {}) {
  const route = routes.find((item) => item.path === path)
  assert.ok(route, 'route registered: ' + path)
  const req = method === 'POST'
    ? Object.assign(Readable.from([body === undefined ? '' : JSON.stringify(body)]), { method })
    : { method }
  const res = response()
  await route.handler(req, res, peer)
  return res
}

function setup(options = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-router-'))
  const stateFile = join(dir, 'state.json')
  const usageFile = join(dir, 'usage.json')
  const created = createRouterContext(options)
  mount(created.ctx, { stateFile, usageLedgerFile: usageFile, ...(options.config ?? {}) })
  return { dir, stateFile, usageFile, ...created }
}

const execFor = (agent) => ({ agent, signal: new AbortController().signal })

test('default routing settings cover all task types and normalize invalid input', () => {
  const defaults = defaultSettings()
  assert.deepEqual(Object.keys(defaults.routes).sort(), [...TASK_TYPES].sort())
  assert.equal(defaults.routes.plan.primary, 'codex')
  assert.equal(defaults.routes.plan.backup, 'antigravity')
  assert.equal(defaults.routes.summarize.primary, 'pi')
  assert.equal(defaults.routes.summarize.backup, 'none')
  assert.equal(defaults.routes.plan.enabled, true)
  assert.equal(defaults.triggers.systemPrompt, true)
  assert.equal(defaults.triggers.reminder, true)
  assert.equal(DEFAULT_ROUTES.second_opinion.primary, 'antigravity')

  const normalized = normalizeSettings({
    routes: {
      plan: { primary: 'codex', backup: 'codex', enabled: false },
      review: { primary: 'not-a-provider', backup: 'pi' },
      summarize: { primary: 'pi', backup: 'antigravity' },
      unknown: { primary: 'codex' },
    },
    triggers: { systemPrompt: false, reminder: false },
  })
  assert.deepEqual(normalized.routes.plan, { primary: 'codex', backup: 'none', enabled: false })
  assert.equal(normalized.routes.review.primary, 'codex')
  assert.equal(normalized.routes.review.backup, 'pi')
  assert.deepEqual(normalized.routes.summarize, { primary: 'pi', backup: 'antigravity', enabled: true })
  assert.equal(normalized.routes.unknown, undefined)
  assert.equal(normalized.triggers.systemPrompt, false)
  assert.equal(normalized.triggers.reminder, false)

  const defaultPlan = defaults.taskTypes.find((type) => type.id === 'plan')
  assert.match(defaultPlan.description, /下一步规划/)
  assert.match(defaultPlan.promptHint, /不要当作简单问答直接回答/)
  assert.ok(defaultPlan.keywords.includes('下一步'))

  const legacy = normalizeSettings({
    taskTypes: [{
      id: 'plan', label: '规划与架构', description: '方案设计、架构选型、复杂需求拆解',
      promptHint: '', keywords: [], groupId: 'engineering', order: 10,
    }],
  })
  const legacyPlan = legacy.taskTypes.find((type) => type.id === 'plan')
  assert.match(legacyPlan.description, /下一步规划、路线与优先级建议/)
  assert.match(legacyPlan.promptHint, /必须优先委派/)
  assert.deepEqual(legacyPlan.keywords, ['下一步', '接下来', '优先级', '路线', '安排建议', 'next step', 'prioritize'])

  const custom = normalizeSettings({
    taskTypes: [{
      id: 'plan', label: '规划与架构', description: '自定义规划',
      promptHint: '自定义提示', keywords: ['自定义词'], groupId: 'engineering', order: 10,
    }],
  })
  assert.equal(custom.taskTypes.find((type) => type.id === 'plan').description, '自定义规划')
  assert.deepEqual(custom.taskTypes.find((type) => type.id === 'plan').keywords, ['自定义词'])
})

test('apply registers the delegate tool, system prompt section and owner-only routes', () => {
  const { dir, tools, sections, routes, ctx } = setup()
  try {
    assert.deepEqual(tools.map((tool) => tool.name).sort(), ['delegate', 'delegation_router_get', 'delegation_router_update'])
    const delegate = tools.find((tool) => tool.name === 'delegate')
    assert.ok(delegate.description.includes('task_type'))
    assert.equal(delegate.parameters.properties.task_type.enum, undefined)
    assert.deepEqual(delegate.parameters.required, ['task_type', 'task'])
    assert.equal(delegate.parameters.properties.task_type.type, 'string')
    assert.equal(delegate.parameters.properties.task.type, 'string')
    assert.equal(delegate.parameters.properties.provider.type, 'string')
    assert.match(delegate.description, /provider=/)

    assert.equal(sections.length, 1)
    assert.equal(sections[0].definition.name, 'delegation-router')
    assert.match(sections[0].definition.text, /## 子代理委派/)
    assert.match(sections[0].definition.text, /规划与架构 \[plan\]（方案设计、架构选型、复杂需求拆解、下一步规划、路线与优先级建议；当用户询问下一步做什么、接下来怎么安排、路线规划或优先级建议时，属于 plan 任务，必须优先委派，不要当作简单问答直接回答）：首选 Codex，不可用时启用备选 Antigravity/)
    assert.match(sections[0].definition.text, /摘要 \[summarize\]（日志摘要、要点总结）：首选 Pi，不设备选/)
    assert.match(sections[0].definition.text, /请先调用 delegate/)
    assert.match(sections[0].definition.text, /provider=该路由的备选提供方 key/)

    assert.deepEqual(routes.map((r) => r.path).sort(), [
      '/api/delegation-router/preview',
      '/api/delegation-router/settings',
      '/api/delegation-router/state',
      '/api/subagent-usage',
    ])
    for (const route of routes) assert.equal(route.auth, 'required')
    assert.ok(ctx)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('delegate starts the preferred provider, records the task, and enriches settlement usage', async () => {
  const env = setup()
  try {
    const tool = env.tools[0]
    const agent = { session: { id: 'parent-1' } }
    const value = await tool.execute({ task_type: 'plan', task: '规划一个方案\n第二行' }, execFor(agent))
    assert.equal(value.provider, 'codex')
    assert.equal(value.fallback, false)
    assert.match(value.name, /^codex-[0-9a-f]{8}$/)
    assert.equal(env.starts.length, 1)
    const spec = env.starts[0]
    assert.equal(spec.provider, 'codex')
    assert.equal(spec.parent, agent)
    assert.equal(spec.delivery, 'parent')
    assert.equal(spec.label, '规划一个方案')
    assert.deepEqual(spec.prompt, [{ type: 'text', text: '规划一个方案\n第二行' }])

    const before = JSON.parse(readFileSync(env.stateFile, 'utf8'))
    assert.equal(before.tasks.length, 1)
    assert.equal(before.tasks[0].title, '规划一个方案')
    assert.equal(before.tasks[0].type, 'plan')
    assert.equal(before.tasks[0].status, 'running')
    assert.equal(before.tasks[0].attempts.length, 1)
    assert.equal(before.tasks[0].attempts[0].status, 'running')
    assert.equal(before.tasks[0].attempts[0].provider, 'codex')

    env.ctx.emit('session/event', { id: 'parent-1' }, settlementEvent(CODEX_LINE, value.name))
    const after = JSON.parse(readFileSync(env.stateFile, 'utf8'))
    assert.equal(after.tasks[0].status, 'done')
    assert.equal(after.tasks[0].attempts[0].status, 'success')
    assert.equal(after.tasks[0].attempts[0].total, 14005)
    assert.equal(after.tasks[0].attempts[0].durationSeconds, 5.44)
    const ledger = JSON.parse(readFileSync(env.usageFile, 'utf8'))
    assert.equal(ledger.entries.length, 1)
    const entry = ledger.entries[0]
    assert.equal(entry.taskId, before.tasks[0].id)
    assert.equal(entry.title, '规划一个方案')
    assert.equal(entry.taskType, 'plan')
    assert.equal(entry.attemptNumber, 1)
    assert.equal(entry.fallbackUsed, false)
    assert.equal(entry.total, 14005)

    const res = await callRoute(env.routes, '/api/delegation-router/state')
    assert.equal(res.statusCode, 200)
    const state = JSON.parse(res.body)
    assert.equal(state.tasks.length, 1)
    assert.equal(state.records.length, 1)
    assert.equal(state.records[0].status, 'success')
    assert.equal(state.records[0].title, '规划一个方案')
    assert.equal(state.records[0].task, before.tasks[0].id)
    assert.equal(state.records[0].type, 'plan')
    const codex = state.providers.find((p) => p.key === 'codex')
    assert.equal(codex.model, 'gpt-test')
    assert.equal(codex.quota.source, 'usage')
    assert.equal(codex.quota.summary, '5h 剩余 99% · 7d 剩余 100%')
    assert.deepEqual(codex.quota.windows.map((w) => w.remaining), [99, 100])
    assert.equal(codex.usage7.count, 1)
    assert.equal(codex.usage7.tokens, 14005)
    assert.equal(Object.hasOwn(state, 'orcaAvailable'), false)
    assert.equal(Object.hasOwn(state, 'onboard'), false)
    const antigravity = state.providers.find((p) => p.key === 'antigravity')
    assert.equal(antigravity.quota.source, 'none')
    assert.equal(antigravity.quota.summary, '未上报')
    const pi = state.providers.find((p) => p.key === 'pi')
    assert.equal(pi.sub, 'CLI')
    assert.equal(pi.quota.summary, '未上报')
    const zcode = state.providers.find((p) => p.key === 'zcode')
    assert.equal(zcode.quota.summary, '未上报')
    assert.equal(state.promptPreview.includes('规划与架构 [plan]（方案设计、架构选型、复杂需求拆解、下一步规划、路线与优先级建议'), true)

    const denied = await callRoute(env.routes, '/api/delegation-router/state', { peer: { principal: { kind: 'other' } } })
    assert.equal(denied.statusCode, 403)
    const wrongMethod = await callRoute(env.routes, '/api/delegation-router/state', { method: 'POST', body: {} })
    assert.equal(wrongMethod.statusCode, 405)
  } finally {
    rmSync(env.dir, { recursive: true, force: true })
  }
})

test('delegate falls back to the backup provider only when the primary fails to start', async () => {
  const env = setup({
    start(spec) {
      if (spec.provider === 'codex') throw new Error('codex failed')
      return Promise.resolve({ name: spec.name, result: Promise.resolve({ stopReason: 'completed' }) })
    },
  })
  try {
    const tool = env.tools[0]
    const value = await tool.execute({ task_type: 'review', task: '检查接口契约' }, execFor({ session: { id: 'parent-2' } }))
    assert.equal(value.provider, 'antigravity')
    assert.equal(value.fallback, true)
    assert.deepEqual(env.starts.map((s) => s.provider), ['codex', 'antigravity'])
    assert.equal(env.starts[1].name, value.name)
    const state = JSON.parse(readFileSync(env.stateFile, 'utf8'))
    const task = state.tasks[0]
    assert.equal(task.status, 'running')
    assert.equal(task.attempts.length, 2)
    assert.equal(task.attempts[0].slot, 'primary')
    assert.equal(task.attempts[0].status, 'failed')
    assert.match(task.attempts[0].error, /codex failed/)
    assert.equal(task.attempts[1].slot, 'backup')
    assert.equal(task.attempts[1].status, 'running')

    env.ctx.emit('session/event', { id: 'parent-2' }, settlementEvent(AGY_LINE, value.name))
    const ledger = JSON.parse(readFileSync(env.usageFile, 'utf8'))
    assert.equal(ledger.entries.length, 1)
    assert.equal(ledger.entries[0].fallbackUsed, true)
    assert.equal(ledger.entries[0].attemptNumber, 2)
    const updated = JSON.parse(readFileSync(env.stateFile, 'utf8'))
    assert.equal(updated.tasks[0].status, 'done')
  } finally { rmSync(env.dir, { recursive: true, force: true }) }
})

test('failed subagent settlement marks the task failed with a safe diagnostic', async () => {
  const env = setup()
  try {
    const tool = env.tools[0]
    const value = await tool.execute({ task_type: 'plan', task: '规划下一步' }, execFor({ session: { id: 'parent-failed' } }))
    env.ctx.emit('session/event', { id: 'parent-failed' }, failureSettlementEvent(value.name))
    const state = JSON.parse(readFileSync(env.stateFile, 'utf8'))
    const task = state.tasks[0]
    assert.equal(task.status, 'failed')
    assert.match(task.error, /Product subagent failure/)
    assert.equal(task.attempts[0].status, 'failed')
    assert.equal(task.attempts[0].stopReason, 'error')
    assert.equal(task.attempts[0].childSessionId, 'child-failed-session')
    assert.match(task.attempts[0].error, /Product subagent failure/)
  } finally { rmSync(env.dir, { recursive: true, force: true }) }
})

test('delegate provider override routes a mid-run failure retry through the router', async () => {
  const env = setup()
  try {
    const tool = env.tools[0]
    const primary = await tool.execute({ task_type: 'plan', task: '规划下一步' }, execFor({ session: { id: 'parent-retry' } }))
    assert.equal(primary.provider, 'codex')
    assert.equal(primary.fallback, false)
    env.ctx.emit('session/event', { id: 'parent-retry' }, failureSettlementEvent(primary.name, 'child-primary-fail'))

    await assert.rejects(
      () => tool.execute({ task_type: 'plan', task: '规划下一步', provider: 'zcode' }, execFor({ session: { id: 'parent-retry' } })),
      /provider 必须是当前任务路由的提供方 key/,
    )
    const retry = await tool.execute({ task_type: 'plan', task: '规划下一步', provider: 'antigravity' }, execFor({ session: { id: 'parent-retry' } }))
    assert.equal(retry.provider, 'antigravity')
    assert.equal(retry.fallback, true)
    assert.deepEqual(env.starts.map((spec) => spec.provider), ['codex', 'antigravity'])
    const afterRetry = JSON.parse(readFileSync(env.stateFile, 'utf8'))
    assert.equal(afterRetry.tasks.length, 2)
    assert.equal(afterRetry.tasks[0].status, 'running')
    assert.equal(afterRetry.tasks[0].attempts.length, 1)
    assert.equal(afterRetry.tasks[0].attempts[0].slot, 'backup')
    assert.equal(afterRetry.tasks[0].attempts[0].provider, 'antigravity')
    assert.equal(afterRetry.tasks[1].status, 'failed')

    env.ctx.emit('session/event', { id: 'parent-retry' }, settlementEvent(AGY_LINE, retry.name, 'completed', 'child-retry-ok'))
    const done = JSON.parse(readFileSync(env.stateFile, 'utf8'))
    assert.equal(done.tasks[0].status, 'done')
    assert.equal(done.tasks[0].attempts[0].status, 'success')
    const ledger = JSON.parse(readFileSync(env.usageFile, 'utf8'))
    assert.equal(ledger.entries.length, 1)
    assert.equal(ledger.entries[0].fallbackUsed, true)
  } finally { rmSync(env.dir, { recursive: true, force: true }) }
})

test('delegate fails cleanly when every provider fails and never calls the backup for local Pi', async () => {
  const failing = setup({ start() { throw new Error('boom') } })
  try {
    const tool = failing.tools[0]
    await assert.rejects(
      () => tool.execute({ task_type: 'hard_debug', task: '排查根因' }, execFor({ session: { id: 'p' } })),
      /无法启动子代理：boom/,
    )
    assert.deepEqual(failing.starts.map((s) => s.provider), ['codex', 'antigravity'])
    const state = JSON.parse(readFileSync(failing.stateFile, 'utf8'))
    assert.equal(state.tasks[0].status, 'failed')
    assert.deepEqual(state.tasks[0].attempts.map((a) => a.status), ['failed', 'failed'])
    assert.match(state.tasks[0].error, /boom/)

    failing.starts.length = 0
    await assert.rejects(
      () => tool.execute({ task_type: 'summarize', task: '总结日志' }, execFor({ session: { id: 'p' } })),
      /无法启动子代理：boom/,
    )
    assert.deepEqual(failing.starts.map((s) => s.provider), ['pi'])
    const next = JSON.parse(readFileSync(failing.stateFile, 'utf8'))
    assert.equal(next.tasks[0].type, 'summarize')
    assert.equal(next.tasks[0].attempts.length, 1)
    assert.equal(next.tasks[0].attempts[0].provider, 'pi')
  } finally { rmSync(failing.dir, { recursive: true, force: true }) }
})

test('settings API validates, persists, refreshes the prompt section and respects disabled routes', async () => {
  const env = setup()
  try {
    const tool = env.tools[0]
    const forbidden = await callRoute(env.routes, '/api/delegation-router/settings', {
      method: 'POST', body: { routes: {} }, peer: { principal: { kind: 'other' } },
    })
    assert.equal(forbidden.statusCode, 403)
    const wrongMethod = await callRoute(env.routes, '/api/delegation-router/settings', { method: 'GET' })
    assert.equal(wrongMethod.statusCode, 405)

    const saved = await callRoute(env.routes, '/api/delegation-router/settings', {
      method: 'POST',
      body: {
        routes: {
          plan: { primary: 'pi', backup: 'antigravity', enabled: true },
          review: { enabled: false },
        },
        triggers: { systemPrompt: false },
      },
    })
    assert.equal(saved.statusCode, 200)
    const savedBody = JSON.parse(saved.body)
    assert.equal(savedBody.ok, true)
    assert.equal(savedBody.settings.routes.plan.primary, 'pi')
    assert.equal(savedBody.settings.routes.plan.backup, 'antigravity')
    assert.equal(savedBody.settings.routes.review.enabled, false)
    assert.equal(savedBody.settings.triggers.systemPrompt, false)
    assert.equal(savedBody.settings.triggers.reminder, true)
    assert.equal(env.sections.length, 1)
    assert.equal(env.sections[0].disposed, 1)
    const fileSettings = JSON.parse(readFileSync(env.stateFile, 'utf8')).settings
    assert.equal(fileSettings.routes.plan.primary, 'pi')

    await assert.rejects(
      () => tool.execute({ task_type: 'review', task: '检查代码' }, execFor({ session: { id: 'p' } })),
      /路由已停用/,
    )
    assert.equal(env.starts.length, 0)

    const reenabled = await callRoute(env.routes, '/api/delegation-router/settings', {
      method: 'POST',
      body: { routes: { review: { enabled: true } }, triggers: { systemPrompt: true } },
    })
    assert.equal(reenabled.statusCode, 200)
    assert.equal(env.sections.length, 2)
    assert.match(env.sections[1].definition.text, /规划与架构 \[plan\]（方案设计、架构选型、复杂需求拆解、下一步规划、路线与优先级建议.*?）：首选 Pi，不可用时启用备选 Antigravity/)
    assert.match(env.sections[1].definition.text, /代码评审 \[review\]（代码\/设计评审、风险检查）：首选 Codex，不可用时启用备选 Antigravity/)

    const badBody = await callRoute(env.routes, '/api/delegation-router/settings', {
      method: 'POST', body: { routes: 'nope' },
    })
    assert.equal(badBody.statusCode, 400)
    const unchanged = JSON.parse(readFileSync(env.stateFile, 'utf8')).settings
    assert.equal(unchanged.routes.plan.primary, 'pi')
  } finally { rmSync(env.dir, { recursive: true, force: true }) }
})

test('agent/pre-step injects a removable reminder for matching human requests', async () => {
  const env = setup()
  try {
    const listener = env.listeners.get('agent/pre-step')?.[0]
    assert.ok(listener, 'pre-step listener should be registered')
    const makeHuman = (id, text) => ({ id, role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text }] })
    const run = async (message) => listener(
      { agent: { session: { id: 'parent-reminder' } }, messages: [message], turn: 1, step: 1, signal: new AbortController().signal },
      async () => ({ kind: 'enter', messages: [message] }),
    )
    const human = makeHuman('human-1', '帮我评审这个方案的架构风险')
    const decision = await run(human)
    assert.equal(decision.kind, 'enter')
    assert.equal(decision.messages.length, 2)
    assert.equal(decision.messages[0], human)
    const reminder = decision.messages[1]
    assert.equal(reminder.role, 'user')
    assert.equal(reminder.source.kind, 'delegation-reminder')
    assert.equal(reminder.source.form, 'notice')
    assert.match(reminder.source.summary, /委派提醒/)
    assert.match(reminder.content[0].text, /delegate/)
    assert.match(reminder.content[0].text, /规划/)
    assert.match(reminder.content[0].text, /评审/)

    const simple = makeHuman('human-2', '把 1+1 的结果改为 2')
    assert.equal((await run(simple)).messages.length, 1)
    const slash = makeHuman('human-3', '/codex 评审这个方案')
    assert.equal((await run(slash)).messages.length, 1)

    const nextStep = makeHuman('human-4', '当前下一步要做什么')
    const nextStepDecision = await run(nextStep)
    assert.equal(nextStepDecision.messages.length, 2)
    assert.equal(nextStepDecision.messages[1].source.kind, 'delegation-reminder')
    assert.match(nextStepDecision.messages[1].source.summary, /规划与架构/)

    const toggled = await callRoute(env.routes, '/api/delegation-router/settings', {
      method: 'POST', body: { triggers: { reminder: false } },
    })
    assert.equal(toggled.statusCode, 200)
    assert.equal((await run(human)).messages.length, 1)
  } finally { rmSync(env.dir, { recursive: true, force: true }) }
})

test('slash commands create command tasks that settlement notices enrich the same way', async () => {
  const env = setup()
  try {
    const codex = env.commands.find((command) => command.name === 'codex')
    assert.ok(codex)
    const agent = { session: { id: 'parent-3' } }
    const result = await codex.handler({ rawInput: '分析这个问题', agent, signal: new AbortController().signal })
    assert.equal(result.kind, 'success')
    assert.equal(env.starts.length, 1)
    const childName = env.starts[0].name
    const state = JSON.parse(readFileSync(env.stateFile, 'utf8'))
    assert.equal(state.tasks.length, 1)
    assert.equal(state.tasks[0].type, 'command')
    assert.equal(state.tasks[0].attempts[0].slot, 'command')
    assert.equal(state.tasks[0].attempts[0].childName, childName)

    env.ctx.emit('session/event', { id: 'parent-3' }, settlementEvent(PI_LINE, childName))
    const ledger = JSON.parse(readFileSync(env.usageFile, 'utf8'))
    assert.equal(ledger.entries.length, 1)
    assert.equal(ledger.entries[0].title, '分析这个问题')
    assert.equal(ledger.entries[0].taskType, 'command')
    assert.equal(ledger.entries[0].total, 6820)
    const after = JSON.parse(readFileSync(env.stateFile, 'utf8'))
    assert.equal(after.tasks[0].status, 'done')
  } finally { rmSync(env.dir, { recursive: true, force: true }) }
})

test('router store migrates v1 state, keeps legacy task types and writes a v1 backup', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-router-migrate-'))
  const file = join(dir, 'state.json')
  try {
    writeFileSync(file, JSON.stringify({
      version: 1,
      settings: {
        routes: {
          plan: { primary: 'zcode', backup: 'none', enabled: false },
          summarize: { primary: 'pi', backup: 'none', enabled: true },
        },
        triggers: { systemPrompt: false, reminder: false },
      },
      tasks: [{ id: 'T-old', title: '旧任务', type: 'legacy_custom', status: 'done', provider: 'codex', createdAt: 1, updatedAt: 2, attempts: [] }],
    }), 'utf8')
    const store = createRouterStore({ file })
    assert.equal(store.getRevision(), 0)
    assert.equal(store.getStateInfo().migrated, true)
    const settings = store.getSettings()
    assert.equal(settings.taskTypes.length, 7)
    assert.equal(settings.routes.plan.primary, 'zcode')
    assert.equal(settings.routes.plan.backup, 'none')
    assert.equal(settings.routes.plan.enabled, false)
    assert.equal(settings.routes.summarize.backup, 'none')
    assert.equal(settings.triggers.systemPrompt, false)
    assert.equal(settings.triggers.reminder, false)
    assert.equal(store.snapshotTasks()[0].type, 'legacy_custom')

    store.applyOperations([{ op: 'set_enabled', task_type: 'review', enabled: false }])
    const raw = JSON.parse(readFileSync(file, 'utf8'))
    assert.equal(raw.version, ROUTER_STATE_VERSION)
    assert.equal(raw.revision, 1)
    assert.equal(raw.settings.routes.review.enabled, false)
    assert.equal(raw.tasks[0].type, 'legacy_custom')
    assert.equal(existsSync(file + '.v1.bak'), true)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('router store refuses to overwrite corrupt or future-version state files', () => {
  for (const [label, text, code] of [
    ['corrupt', '{not-json', 'STATE_UNAVAILABLE'],
    ['future', JSON.stringify({ version: 99 }), 'UNSUPPORTED_STATE_VERSION'],
  ]) {
    const dir = mkdtempSync(join(tmpdir(), 'dsh-router-' + label + '-'))
    const file = join(dir, 'state.json')
    try {
      writeFileSync(file, text, 'utf8')
      const store = createRouterStore({ file, onError: () => {} })
      assert.throws(
        () => store.updateSettings({ triggers: { reminder: false } }),
        (error) => error instanceof RouterError && error.code === code,
      )
      assert.equal(readFileSync(file, 'utf8'), text)
    } finally { rmSync(dir, { recursive: true, force: true }) }
  }
})

test('router state, migration backup and nested directory are owner-only on POSIX', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-router-perm-'))
  const nested = join(dir, 'nested')
  const file = join(nested, 'state.json')
  try {
    const store = createRouterStore({ file, onError: () => {} })
    store.applyOperations([{ op: 'set_enabled', task_type: 'review', enabled: false }])
    assert.equal(JSON.parse(readFileSync(file, 'utf8')).revision, 1)
    if (process.platform !== 'win32') {
      assert.equal(statSync(file).mode & 0o777, 0o600)
      assert.equal(statSync(nested).mode & 0o777, 0o700)
    }

    const legacyDir = join(dir, 'legacy')
    const legacy = join(legacyDir, 'state.json')
    mkdirSync(legacyDir, { recursive: true })
    writeFileSync(legacy, JSON.stringify({ version: 1, settings: {}, tasks: [] }), 'utf8')
    const migrated = createRouterStore({ file: legacy, onError: () => {} })
    migrated.applyOperations([{ op: 'set_enabled', task_type: 'review', enabled: false }])
    assert.equal(existsSync(legacy + '.v1.bak'), true)
    if (process.platform !== 'win32') {
      assert.equal(statSync(legacy + '.v1.bak').mode & 0o777, 0o600)
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('settings updates are revisioned, support dry-run, and survive concurrent task writes', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-router-revision-'))
  const file = join(dir, 'state.json')
  const a = createRouterStore({ file })
  const b = createRouterStore({ file })
  try {
    const dry = a.applyOperations(
      [{ op: 'set_route', task_type: 'plan', primary: 'zcode', backup: 'none' }],
      { expectedRevision: 0, dryRun: true },
    )
    assert.equal(dry.applied, false)
    assert.equal(dry.revision, 0)
    assert.equal(dry.changes.length, 1)
    assert.equal(existsSync(file), false)

    const applied = a.applyOperations(
      [{ op: 'set_route', task_type: 'plan', primary: 'zcode', backup: 'none' }],
      { expectedRevision: 0 },
    )
    assert.equal(applied.applied, true)
    assert.equal(applied.revision, 1)

    assert.throws(
      () => a.applyOperations([{ op: 'set_enabled', task_type: 'review', enabled: false }], { expectedRevision: 0 }),
      (error) => error.code === 'REVISION_CONFLICT',
    )

    b.createTask({ title: '并发任务', type: 'plan' })
    const raw = JSON.parse(readFileSync(file, 'utf8'))
    assert.equal(raw.settings.routes.plan.primary, 'zcode')
    assert.equal(raw.tasks.length, 1)
    assert.equal(raw.revision, 1)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('custom task types flow through settings API, system prompt, reminders and delegate', async () => {
  const env = setup()
  try {
    const created = await callRoute(env.routes, '/api/delegation-router/settings', {
      method: 'POST',
      body: {
        revision: 0,
        operations: [{
          op: 'create_task_type',
          id: 'translate',
          label: '文档翻译',
          description: '翻译技术文档',
          promptHint: '保留代码与 Markdown 结构',
          keywords: ['翻译文档', 'translate documentation'],
          primary: 'zcode',
          backup: 'codex',
          enabled: true,
        }],
      },
    })
    assert.equal(created.statusCode, 200)
    const body = JSON.parse(created.body)
    assert.equal(body.revision, 1)
    assert.equal(body.settings.routes.translate.primary, 'zcode')
    assert.ok(body.taskTypeList.find((type) => type.id === 'translate' && type.builtin === false))
    assert.match(body.promptPreview, /文档翻译 \[translate\]（翻译技术文档；保留代码与 Markdown 结构）：首选 ZCode，不可用时启用备选 Codex/)

    const conflict = await callRoute(env.routes, '/api/delegation-router/settings', {
      method: 'POST',
      body: { revision: 0, operations: [{ op: 'set_enabled', task_type: 'translate', enabled: false }] },
    })
    assert.equal(conflict.statusCode, 409)
    assert.equal(JSON.parse(conflict.body).code, 'REVISION_CONFLICT')

    const tool = env.tools.find((entry) => entry.name === 'delegate')
    const value = await tool.execute({ task_type: 'translate', task: '翻译 README' }, execFor({ session: { id: 'parent-custom' } }))
    assert.equal(value.provider, 'zcode')
    assert.equal(env.starts.at(-1).provider, 'zcode')
    const state = JSON.parse(readFileSync(env.stateFile, 'utf8'))
    assert.equal(state.tasks[0].type, 'translate')
    assert.equal(state.tasks[0].typeLabel, '文档翻译')

    const listener = env.listeners.get('agent/pre-step')?.[0]
    const human = { id: 'h1', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: '帮我翻译文档中的接口章节' }] }
    const decision = await listener(
      { agent: { session: { id: 'parent-custom' } }, messages: [human], turn: 1, step: 1, signal: new AbortController().signal },
      async () => ({ kind: 'enter', messages: [human] }),
    )
    assert.equal(decision.messages.length, 2)
    assert.match(decision.messages[1].content[0].text, /文档翻译/)

    env.ctx.emit('session/event', { id: 'parent-custom' }, settlementEvent(AGY_LINE, value.name))
    const deleted = await callRoute(env.routes, '/api/delegation-router/settings', {
      method: 'POST',
      body: { revision: 1, operations: [{ op: 'delete_task_type', id: 'translate' }] },
    })
    assert.equal(deleted.statusCode, 200)
    const after = JSON.parse(deleted.body)
    assert.equal(after.settings.taskTypes.some((type) => type.id === 'translate'), false)
    assert.equal(after.settings.routes.translate, undefined)

    const unknown = await callRoute(env.routes, '/api/delegation-router/settings', {
      method: 'POST', body: { routes: { nope: { primary: 'codex' } } },
    })
    assert.equal(unknown.statusCode, 400)
    assert.equal(JSON.parse(unknown.body).code, 'UNKNOWN_TASK_TYPE')
  } finally { rmSync(env.dir, { recursive: true, force: true }) }
})

test('settings API validates providers and preview returns a draft without persisting', async () => {
  const env = setup()
  try {
    const bad = await callRoute(env.routes, '/api/delegation-router/settings', {
      method: 'POST', body: { routes: { plan: { primary: 'nope' } } },
    })
    assert.equal(bad.statusCode, 400)
    assert.equal(JSON.parse(bad.body).code, 'INVALID_PROVIDER')

    const preview = await callRoute(env.routes, '/api/delegation-router/preview', {
      method: 'POST', body: { routes: { plan: { primary: 'zcode' } } },
    })
    assert.equal(preview.statusCode, 200)
    assert.match(JSON.parse(preview.body).promptPreview, /规划与架构 \[plan\].*首选 ZCode/)
    const state = JSON.parse((await callRoute(env.routes, '/api/delegation-router/state')).body)
    assert.equal(state.settings.routes.plan.primary, 'codex')
  } finally { rmSync(env.dir, { recursive: true, force: true }) }
})

test('main Agent management tools respect config modes, root identity, revision and dry-run', async () => {
  const env = setup({ config: { agentRouterManagement: 'manage', agentRouterAllowDelete: false } })
  try {
    const getTool = env.tools.find((entry) => entry.name === 'delegation_router_get')
    const updateTool = env.tools.find((entry) => entry.name === 'delegation_router_update')
    assert.ok(getTool, 'get tool registered')
    assert.ok(updateTool, 'update tool registered')
    const root = { id: 'lead-agent', session: { id: 'parent-1' } }
    const initial = await getTool.execute({ include_providers: true }, execFor(root))
    assert.deepEqual(JSON.parse(JSON.stringify(initial)), initial)
    assert.equal(initial.revision, 0)
    assert.equal(initial.permissions.mode, 'manage')
    assert.equal(initial.providers.length, 4)
    assert.equal(initial.taskTypes.length, 7)

    const dry = await updateTool.execute({
      expected_revision: 0,
      dry_run: true,
      operations: [{ op: 'set_route', task_type: 'review', primary: 'zcode', backup: 'codex' }],
    }, execFor(root))
    assert.deepEqual(JSON.parse(JSON.stringify(dry)), dry)
    assert.equal(dry.applied, false)
    assert.equal(dry.revision, 0)
    assert.equal(dry.changes.length, 1)

    const applied = await updateTool.execute({
      expected_revision: 0,
      operations: [{ op: 'set_route', task_type: 'review', primary: 'zcode', backup: 'codex' }],
    }, execFor(root))
    assert.equal(applied.applied, true)
    assert.equal(applied.revision, 1)
    const readBack = await getTool.execute({ task_type: 'review' }, execFor(root))
    assert.deepEqual(JSON.parse(JSON.stringify(readBack)), readBack)
    assert.equal(readBack.routes.review.primary, 'zcode')
    assert.equal(readBack.revision, 1)

    await assert.rejects(
      () => updateTool.execute({ expected_revision: 0, operations: [{ op: 'set_enabled', task_type: 'review', enabled: false }] }, execFor(root)),
      /REVISION_CONFLICT/,
    )
    await assert.rejects(
      () => updateTool.execute({ expected_revision: 1, operations: [{ op: 'set_enabled', task_type: 'review', enabled: false }] }, execFor({ id: 'child', parent: 'lead' })),
      /仅主 Agent/,
    )
    await assert.rejects(
      () => updateTool.execute({ expected_revision: 1, operations: [{ op: 'delete_task_type', id: 'review' }] }, execFor(root)),
      /FORBIDDEN/,
    )
    const created = await updateTool.execute({
      expected_revision: 1,
      operations: [{ op: 'create_task_type', id: 'translate', label: '翻译', keywords: ['翻译'], primary: 'pi', backup: 'none' }],
    }, execFor(root))
    assert.equal(created.applied, true)
    assert.equal(created.revision, 2)
    const afterCreate = await getTool.execute({ task_type: 'translate' }, execFor(root))
    assert.deepEqual(JSON.parse(JSON.stringify(afterCreate)), afterCreate)
    assert.equal(afterCreate.taskTypes[0].label, '翻译')
    await assert.rejects(
      () => updateTool.execute({ expected_revision: 2, operations: [{ op: 'delete_task_type', id: 'translate' }] }, execFor(root)),
      /FORBIDDEN/,
    )

    const routesEnv = setup({ config: { agentRouterManagement: 'routes' } })
    try {
      const updateTool2 = routesEnv.tools.find((entry) => entry.name === 'delegation_router_update')
      const get2 = routesEnv.tools.find((entry) => entry.name === 'delegation_router_get')
      assert.ok(updateTool2)
      const init = await get2.execute({}, execFor(root))
      assert.equal(init.permissions.mode, 'routes')
      await assert.rejects(
        () => updateTool2.execute({ expected_revision: 0, operations: [{ op: 'create_task_type', id: 'x', label: 'X', primary: 'codex' }] }, execFor(root)),
        /不允许 manage 级操作/,
      )
    } finally { rmSync(routesEnv.dir, { recursive: true, force: true }) }
  } finally { rmSync(env.dir, { recursive: true, force: true }) }
})

test('Pi routes can use a backup provider without local enforcement', async () => {
  const env = setup({
    start(spec) {
      if (spec.provider === 'pi') throw new Error('pi offline')
      return Promise.resolve({ name: spec.name, result: Promise.resolve({ stopReason: 'completed' }) })
    },
  })
  try {
    const saved = await callRoute(env.routes, '/api/delegation-router/settings', {
      method: 'POST', body: { routes: { summarize: { primary: 'pi', backup: 'antigravity', enabled: true } } },
    })
    assert.equal(saved.statusCode, 200)
    const tool = env.tools.find((entry) => entry.name === 'delegate')
    const value = await tool.execute({ task_type: 'summarize', task: '总结日志' }, execFor({ session: { id: 'p-pi' } }))
    assert.equal(value.provider, 'antigravity')
    assert.equal(value.fallback, true)
    assert.deepEqual(env.starts.map((spec) => spec.provider), ['pi', 'antigravity'])
  } finally { rmSync(env.dir, { recursive: true, force: true }) }
})
