import test from 'node:test'
import assert from 'node:assert/strict'

import { Config, apply, inject, name, resolveConfig, taskLabel } from '../lib/index.js'

/** Build a minimal plugin context that records commands and activations. */
function createContext(options = {}) {
  const commands = []
  const starts = []
  const disposers = []
  const warnings = []
  const providers = new Set(options.providers ?? ['codex', 'antigravity'])
  const ctx = {
    logger: { warn: (message) => warnings.push(message) },
    commands: {
      register(definition) {
        commands.push(definition)
        return () => {}
      },
    },
    subagents: {
      getProvider(providerName) {
        return providers.has(providerName) ? { name: providerName } : undefined
      },
      async startActivation(spec) {
        starts.push(spec)
        if (typeof options.start === 'function') return options.start(spec)
        return { childId: 'child-id', name: spec.name, result: Promise.resolve({ stopReason: 'completed', output: [] }), dispose: async () => {} }
      },
    },
    effect(fn) {
      const disposer = fn()
      if (typeof disposer === 'function') disposers.push(disposer)
      return () => {}
    },
  }
  return { ctx, commands, starts, disposers, warnings }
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

function invocationFor(rawInput, agent = { id: 'lead-agent' }) {
  return {
    commandId: 'cmd-test-1',
    agent,
    rawInput,
    attachments: [],
    signal: new AbortController().signal,
  }
}

test('plugin entry exports the DSH plugin surface', () => {
  assert.equal(name, 'subagent-commands')
  assert.deepEqual(inject, ['commands', 'subagents'])
  assert.equal(typeof Config, 'function')
  assert.equal(typeof apply, 'function')
  assert.equal(typeof resolveConfig, 'function')
})

test('apply registers /codex and /antigravity commands', () => {
  const { ctx, commands } = createContext()
  const logs = mountPlugin(ctx)
  assert.deepEqual(commands.map(command => command.name).sort(), ['antigravity', 'codex'])
  for (const command of commands) {
    assert.equal(typeof command.description, 'string')
    assert.ok(command.description.length > 0)
    assert.equal(typeof command.handler, 'function')
    assert.equal(typeof command.input?.hint, 'string')
    assert.equal(command.input?.attachments, undefined)
  }
  assert.equal(logs.length, 1)
  assert.match(logs[0], /commands: \/codex, \/antigravity/)
})

test('an empty task returns a usage error without starting a child', async () => {
  const { ctx, commands, starts } = createContext()
  mountPlugin(ctx)
  const codex = commands.find(command => command.name === 'codex')
  const result = await codex.handler(invocationFor('   \n  '))
  assert.equal(result.kind, 'error')
  assert.match(result.text, /用法：\/codex <任务描述>/)
  assert.equal(starts.length, 0)
})

test('/codex starts the codex provider with the trimmed task and parent delivery', async () => {
  const { ctx, commands, starts } = createContext()
  mountPlugin(ctx)
  const codex = commands.find(command => command.name === 'codex')
  const agent = { id: 'lead-agent' }
  const result = await codex.handler(invocationFor('  分析这个问题\n第二行  ', agent))

  assert.equal(result.kind, 'success')
  assert.equal(starts.length, 1)
  const spec = starts[0]
  assert.equal(spec.provider, 'codex')
  assert.equal(spec.parent, agent)
  assert.equal(spec.delivery, 'parent')
  assert.deepEqual(spec.prompt, [{ type: 'text', text: '分析这个问题\n第二行' }])
  assert.equal(spec.label, '分析这个问题')
  assert.match(spec.name, /^codex-[0-9a-f]{8}$/)
  assert.equal(spec.signal.aborted, false)
  assert.match(result.text, new RegExp(`已启动 Codex 子代理「${spec.name}」`))
})

test('/antigravity uses the antigravity provider and an antigravity name prefix', async () => {
  const { ctx, commands, starts } = createContext()
  mountPlugin(ctx)
  const antigravity = commands.find(command => command.name === 'antigravity')
  const result = await antigravity.handler(invocationFor(' 规划一个方案 '))

  assert.equal(result.kind, 'success')
  assert.equal(starts.length, 1)
  const spec = starts[0]
  assert.equal(spec.provider, 'antigravity')
  assert.match(spec.name, /^antigravity-[0-9a-f]{8}$/)
  assert.equal(spec.prompt[0].text, '规划一个方案')
  assert.match(result.text, /已启动 Antigravity 子代理/)
})

test('a missing provider is reported as a command error', async () => {
  const { ctx, commands, starts } = createContext({ providers: [] })
  mountPlugin(ctx)
  const codex = commands.find(command => command.name === 'codex')
  const result = await codex.handler(invocationFor('做一件事'))
  assert.equal(result.kind, 'error')
  assert.match(result.text, /没有注册名为 "codex" 的子代理提供方/)
  assert.equal(starts.length, 0)
})

test('a startActivation failure is reported instead of thrown', async () => {
  const { ctx, commands } = createContext({
    start: async () => { throw new Error('capacity exhausted') },
  })
  mountPlugin(ctx)
  const codex = commands.find(command => command.name === 'codex')
  const result = await codex.handler(invocationFor('做一件事'))
  assert.equal(result.kind, 'error')
  assert.match(result.text, /启动 Codex 子代理失败：capacity exhausted/)
})

test('provider names are configurable', async () => {
  const { ctx, commands, starts } = createContext({ providers: ['my-codex'] })
  mountPlugin(ctx, { codexProvider: 'my-codex', antigravityProvider: 'my-gravity' })
  const codex = commands.find(command => command.name === 'codex')
  const result = await codex.handler(invocationFor('做一件事'))
  assert.equal(result.kind, 'success')
  assert.equal(starts[0].provider, 'my-codex')
})

test('blank provider configuration fails loudly', () => {
  assert.throws(() => resolveConfig({ codexProvider: '  ' }), /codexProvider must not be blank/)
})

test('plugin disposal aborts the activation lifetime signal', async () => {
  const { ctx, commands, starts, disposers } = createContext()
  mountPlugin(ctx)
  const codex = commands.find(command => command.name === 'codex')
  await codex.handler(invocationFor('做一件事'))
  assert.equal(starts[0].signal.aborted, false)
  assert.equal(disposers.length, 1)
  disposers[0]()
  assert.equal(starts[0].signal.aborted, true)
})

test('each invocation gets a distinct child name', async () => {
  const { ctx, commands, starts } = createContext()
  mountPlugin(ctx)
  const codex = commands.find(command => command.name === 'codex')
  await codex.handler(invocationFor('任务一'))
  await codex.handler(invocationFor('任务二'))
  assert.notEqual(starts[0].name, starts[1].name)
})

test('taskLabel keeps the first line short', () => {
  assert.equal(taskLabel('  第一行\n第二行'), '第一行')
  assert.equal(taskLabel('\n  \n'), 'Subagent task')
  assert.equal(taskLabel('x'.repeat(200)).length, 80)
  assert.match(taskLabel('x'.repeat(200)), /\.\.\.$/)
})
