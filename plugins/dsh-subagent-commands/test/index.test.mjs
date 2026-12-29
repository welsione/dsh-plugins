import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { Config, SPECS, apply, inject, modelHint, name, readAntigravityCliModel, readCodexModelInfo, resolveConfig, taskLabel } from '../lib/index.js'

/** Build a minimal plugin context that records commands and activations. */
function createContext(options = {}) {
  const commands = []
  const starts = []
  const disposers = []
  const warnings = []
  const eventListeners = new Map()
  const providers = new Set(options.providers ?? ['codex', 'antigravity', 'zcode', 'pi'])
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
        return providers.has(providerName)
          ? { name: providerName, ...(options.providerInfo?.[providerName] ?? {}) }
          : undefined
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
    on(event, listener) {
      const list = eventListeners.get(event) ?? []
      list.push(listener)
      eventListeners.set(event, list)
      return () => {
        const current = eventListeners.get(event)
        if (current === undefined) return
        const index = current.indexOf(listener)
        if (index >= 0) current.splice(index, 1)
      }
    },
    emit(event, ...args) {
      for (const listener of eventListeners.get(event) ?? []) listener(...args)
    },
  }
  return { ctx, commands, starts, disposers, warnings, eventListeners }
}

/** Run apply() without leaking its readiness line to the test output. */
function mountPlugin(ctx, config) {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-commands-'))
  const logs = []
  const original = console.log
  console.log = (...args) => logs.push(args.join(' '))
  try {
    apply(ctx, {
      stateFile: join(dir, 'state.json'),
      usageLedgerFile: join(dir, 'usage.json'),
      ...config,
    })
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
  assert.deepEqual([...inject].sort(), ['commands', 'subagents', 'systemPrompt', 'tools'])
  assert.equal(typeof Config, 'function')
  assert.equal(typeof apply, 'function')
  assert.equal(typeof resolveConfig, 'function')
})

test('apply registers the four explicit subagent commands', () => {
  const { ctx, commands } = createContext()
  const logs = mountPlugin(ctx)
  assert.deepEqual(commands.map(command => command.name).sort(), ['antigravity', 'codex', 'pi', 'zcode'])
  for (const command of commands) {
    assert.equal(typeof command.description, 'string')
    assert.ok(command.description.length > 0)
    assert.equal(typeof command.handler, 'function')
    assert.equal(typeof command.input?.hint, 'string')
    assert.equal(command.input?.attachments, undefined)
  }
  assert.equal(logs.length, 1)
  assert.match(logs[0], /commands: \/codex, \/antigravity, \/zcode, \/pi/)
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


test('/zcode and /pi start their matching providers with matching name prefixes', async () => {
  const { ctx, commands, starts } = createContext()
  mountPlugin(ctx)

  for (const [name, prefix] of [['zcode', 'zcode'], ['pi', 'pi']]) {
    const command = commands.find(entry => entry.name === name)
    const result = await command.handler(invocationFor(`  给 ${name} 的任务  `))
    assert.equal(result.kind, 'success')
    const spec = starts.at(-1)
    assert.equal(spec.provider, name)
    assert.match(spec.name, new RegExp(`^${prefix}-[0-9a-f]{8}$`))
    assert.equal(spec.prompt[0].text, `给 ${name} 的任务`)
    assert.equal(spec.delivery, 'parent')
  }
  assert.equal(starts.length, 2)
})

test('zcodeProvider and piProvider are configurable', async () => {
  const { ctx, commands, starts } = createContext({ providers: ['my-zcode', 'my-pi'] })
  mountPlugin(ctx, { zcodeProvider: 'my-zcode', piProvider: 'my-pi' })
  for (const name of ['zcode', 'pi']) {
    const command = commands.find(entry => entry.name === name)
    const result = await command.handler(invocationFor('做一件事'))
    assert.equal(result.kind, 'success')
  }
  assert.deepEqual(starts.map(spec => spec.provider), ['my-zcode', 'my-pi'])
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

/** Attach an Agent registry boundary double to a test context. */
function withTurnBoundary(ctx, boundary) {
  ctx.get = (name) => name === 'agents'
    ? { turnBoundaryOf: () => boundary }
    : undefined
  return ctx
}

function blankAgent() {
  const followups = []
  const agent = {
    id: 'lead-agent',
    session: { id: 'session-test' },
    followup: (message) => followups.push(message),
  }
  return { agent, followups }
}

test('a blank new-session agent gets one kickoff turn after the subagent starts', async () => {
  const { ctx, commands, starts } = createContext()
  withTurnBoundary(ctx, { openTurnStartSeq: null, lastTurn: 0 })
  const { agent, followups } = blankAgent()
  mountPlugin(ctx)

  const codex = commands.find(command => command.name === 'codex')
  const result = await codex.handler(invocationFor('分析一下这个问题', agent))
  assert.equal(result.kind, 'success')
  assert.equal(starts.length, 1)
  assert.equal(followups.length, 1)

  const message = followups[0]
  assert.equal(message.role, 'user')
  assert.equal(message.source.kind, 'user')
  assert.equal(message.content.length, 1)
  assert.match(message.content[0].text, /^通过 \/codex 启动了 Codex 子代理/)
  assert.match(message.content[0].text, /分析一下这个问题/)
  assert.match(message.content[0].text, new RegExp(starts[0].name))
  assert.match(message.content[0].text, /等待完成通知/)
})

test('an already-started session gets no kickoff turn', async () => {
  const { ctx, commands } = createContext()
  withTurnBoundary(ctx, { openTurnStartSeq: null, lastTurn: 1 })
  const { agent, followups } = blankAgent()
  mountPlugin(ctx)
  const codex = commands.find(command => command.name === 'codex')
  const result = await codex.handler(invocationFor('分析一下', agent))
  assert.equal(result.kind, 'success')
  assert.equal(followups.length, 0)
})

test('a running session gets no kickoff turn', async () => {
  const { ctx, commands } = createContext()
  withTurnBoundary(ctx, { openTurnStartSeq: 12, lastTurn: 1 })
  const { agent, followups } = blankAgent()
  mountPlugin(ctx)
  const codex = commands.find(command => command.name === 'codex')
  await codex.handler(invocationFor('分析一下', agent))
  assert.equal(followups.length, 0)
})

test('a kickoff followup failure does not turn a successful start into an error', async () => {
  const { ctx, commands, warnings } = createContext()
  withTurnBoundary(ctx, { openTurnStartSeq: null, lastTurn: 0 })
  const agent = { id: 'lead-agent', session: { id: 'session-test' }, followup: () => { throw new Error('busy now') } }
  mountPlugin(ctx)
  const codex = commands.find(command => command.name === 'codex')
  const result = await codex.handler(invocationFor('分析一下', agent))
  assert.equal(result.kind, 'success')
  assert.equal(warnings.some(line => line.includes('could not start the blank-session turn')), true)
})


test('readCodexModelInfo reads only top-level model defaults', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-codex-model-'))
  try {
    writeFileSync(join(dir, 'config.toml'), 'model = "gpt-test"\nmodel_reasoning_effort = "high"\n\n[profiles.nested]\nmodel = "ignored"\n')
    assert.deepEqual(readCodexModelInfo({ CODEX_HOME: dir }, '/nonexistent'), { model: 'gpt-test', effort: 'high' })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('the success text exposes a configured provider model', async () => {
  const { ctx, commands } = createContext({ providerInfo: { codex: { config: { model: 'gpt-custom' } } } })
  mountPlugin(ctx)
  const result = await commands.find(command => command.name === 'codex').handler(invocationFor('做一件事'))
  assert.match(result.text, /模型：gpt-custom/)
  assert.match(result.text, /完成后结果会回到当前会话/)
})

test('the Codex command falls back to native config.toml model defaults', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-codex-model-'))
  const before = process.env.CODEX_HOME
  process.env.CODEX_HOME = dir
  try {
    writeFileSync(join(dir, 'config.toml'), 'model = "gpt-native"\nmodel_reasoning_effort = "xhigh"\n')
    const { ctx, commands } = createContext()
    mountPlugin(ctx)
    const result = await commands.find(command => command.name === 'codex').handler(invocationFor('做一件事'))
    assert.match(result.text, /模型：gpt-native · xhigh/)
  } finally {
    if (before === undefined) delete process.env.CODEX_HOME
    else process.env.CODEX_HOME = before
    rmSync(dir, { recursive: true, force: true })
  }
})

test('Antigravity with no configured model falls back to the CLI default label', () => {
  const antigravity = SPECS.find(spec => spec.command === 'antigravity')
  assert.equal(modelHint(antigravity, { config: { model: '' } }, '/nonexistent-dsh-home'), '跟随 CLI 默认设置')
  assert.equal(modelHint(antigravity, { config: { model: 'gemini-test' } }, '/nonexistent-dsh-home'), 'gemini-test')
})

test('readAntigravityCliModel reads the last selected-model label from the CLI log', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-agy-cli-log-'))
  try {
    mkdirSync(join(dir, '.gemini', 'antigravity-cli'), { recursive: true })
    writeFileSync(join(dir, '.gemini', 'antigravity-cli', 'cli.log'), [
      'I1 w model_config_manager.go:507] Propagating selected model override to backend: label="Old Model"',
      'I1 w model_config_manager.go:507] Propagating selected model override to backend: label="Gemini Neon (High)"',
      '',
    ].join('\n'))
    assert.equal(readAntigravityCliModel(dir), 'Gemini Neon (High)')
    const antigravity = SPECS.find(spec => spec.command === 'antigravity')
    assert.equal(modelHint(antigravity, { config: { model: '' } }, dir), 'Gemini Neon (High)（CLI 当前选择）')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
