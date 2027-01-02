import test from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { Context } from '@deepseek-ai/cordis'
import { apply } from '../lib/index.js'
import { createBotCommand } from '../lib/commands-contract.js'
import { activateBoundSession } from '../lib/session-binding.js'
import { createBotHost } from '../lib/host.js'
import { describeSessionGrouping } from '../lib/session-binding.js'
import { cleanup, createMockDsh, makeRuntime, tempDir, waitFor } from './helpers.mjs'

function provide(ctx, name, value) {
  ctx.provide(name, value)
}

test('real Cordis 4.3.0 rejects uninjected service property access', async () => {
  const root = new Context()
  await root.plugin({
    name: 'probe',
    inject: ['tools'],
    apply(ctx) {
      assert.throws(() => ctx.commands, /cannot get property "commands" without inject/)
      assert.throws(() => ctx.agents, /cannot get property "agents" without inject/)
      assert.equal(ctx.get('commands'), undefined)
      assert.equal(typeof ctx.tools.register, 'function')
    },
  })
  await root.plugin({
    name: 'tools',
    apply(ctx) { ctx.provide('tools', { register() { return () => {} } }) },
  })
})

test('plugin loads on real Cordis with tools, prompt, commands, and session services provided by separate plugins', async () => {
  const dir = tempDir()
  const mock = createMockDsh({ modelReply: (text) => 'cordis:' + text })
  const root = new Context()
  const registered = []
  await root.plugin({
    name: 'tools-plugin',
    apply(ctx) { provide(ctx, 'tools', { register(definition) { registered.push(definition.name); return () => {} } }) },
  })
  await root.plugin({
    name: 'prompt-plugin',
    apply(ctx) { provide(ctx, 'systemPrompt', { section() { return () => {} } }) },
  })
  await root.plugin({
    name: 'commands-plugin',
    apply(ctx) {
      provide(ctx, 'commands', {
        register(definition) {
          if (typeof definition.handler !== 'function') throw new TypeError('handler must be a function')
          registered.push(definition)
          return () => {}
        },
      })
    },
  })
  await root.plugin({
    name: 'session-services',
    apply(ctx) {
      provide(ctx, 'agents', mock.ctx.get('agents'))
      provide(ctx, 'sessions', mock.ctx.get('sessions'))
      provide(ctx, 'sessionPersistence', mock.ctx.get('sessionPersistence'))
      provide(ctx, 'workspaceRegistry', mock.ctx.get('workspaceRegistry'))
    },
  })

  const fiber = root.plugin({
    name: 'dsh-bot',
    inject: ['tools', 'systemPrompt'],
    async apply(ctx, config) {
      const dispose = await apply(ctx, config)
      return dispose
    },
  }, {
    dataDir: join(dir, 'data'),
    rootWorkspace: join(dir, 'root-ws'),
    autoStartWs: false,
    idleFallbackMs: 0,
  })
  await fiber
  try {
    const command = registered.find((item) => item && item.name === 'bot')
    assert.equal(typeof command.handler, 'function')
    const listed = await command.handler({ rawInput: ' list' })
    assert.equal(listed.kind, 'success')
    assert.match(listed.text, /root/)
    assert.equal(registered.includes('bot_chat'), true)
  } finally {
    await fiber.dispose?.()
    cleanup(dir)
  }
})

async function loadRealCommandRuntime() {
  const dir = tempDir('dsh-commands-contract-')
  const fixture = fileURLToPath(new URL('./fixtures/dsh-commands-0.4.0-rc.2/package', import.meta.url))
  const packageRoot = join(dir, 'package')
  cpSync(fixture, packageRoot, { recursive: true })
  const modules = join(dir, 'node_modules', '@deepseek-ai')
  mkdirSync(modules, { recursive: true })
  const repoModules = fileURLToPath(new URL('../../../node_modules/@deepseek-ai', import.meta.url))
  for (const name of ['cordis', 'dsh-brand', 'dsh-scope', 'dsh-session', 'dsh-typert-protocol', 'dsh-util-crypto']) {
    symlinkSync(join(repoModules, name), join(modules, name))
  }
  const attachment = join(modules, 'dsh-attachment')
  mkdirSync(attachment, { recursive: true })
  writeFileSync(join(attachment, 'package.json'), JSON.stringify({ name: '@deepseek-ai/dsh-attachment', type: 'module', exports: './index.js' }))
  writeFileSync(join(attachment, 'index.js'), 'export class AttachmentError extends Error {}\nexport function admitEncodedImages() { return [] }\n')
  const mod = await import(pathToFileURL(join(packageRoot, 'lib', 'index.js')).href)
  return { CommandRuntime: mod.default, dir }
}

test('real @deepseek-ai/dsh-commands rejects execute-only registration and accepts handler CommandResult', async () => {
  const loaded = await loadRealCommandRuntime()
  const root = new Context()
  const runtime = new loaded.CommandRuntime(root)
  assert.throws(() => runtime.register({
    name: 'bot',
    description: 'broken',
    execute() { return 'nope' },
  }), /handler must be a function/)

  const dir = tempDir()
  const host = await createBotHost({
    config: { dataDir: dir, rootWorkspace: join(dir, 'root'), autoStartWs: false, idleFallbackMs: 0 },
    startWs: false,
  })
  try {
    const definition = createBotCommand(host.runtime)
    runtime.register(definition)
    const result = await definition.handler({ rawInput: ' list', attachments: [], signal: new AbortController().signal })
    assert.equal(result.kind, 'success')
    assert.match(result.text, /root/)
    const empty = await definition.handler({ rawInput: '' })
    assert.equal(empty.kind, 'success')
    assert.match(empty.text, /\/bot/)
  } finally {
    await host.close()
    cleanup(dir)
    cleanup(loaded.dir)
  }
})

test('first and subsequent turns reuse the live session handle and stay workspace-grouped', async () => {
  const dir = tempDir()
  const mock = createMockDsh({ modelReply: (text) => 'turn:' + text })
  const { registry, runtime } = makeRuntime(dir, { ctx: mock.ctx })
  try {
    const first = await runtime.handleUserText('first message', { source: 'test' })
    assert.equal(first.text, 'turn:first message')
    const sessionId = registry.getRoot().sessionId
    assert.equal(typeof sessionId, 'string')
    assert.equal(describeSessionGrouping(mock.workspaceRegistry, sessionId).ungrouped, false)
    assert.equal(mock.created[0].agentOptions.provider, 'deepseek')
    assert.equal(mock.created[0].agentOptions.model, 'deepseek-chat')

    const second = await runtime.handleUserText('second message', { source: 'test' })
    assert.equal(second.text, 'turn:second message')
    assert.equal(registry.getRoot().sessionId, sessionId)
    assert.deepEqual(mock.resumed, [])
    assert.equal(describeSessionGrouping(mock.workspaceRegistry, sessionId).ungrouped, false)
  } finally {
    await runtime.dispose()
    cleanup(dir)
  }
})

test('delegated tasks reuse an open parent session and do not resume a live write handle', async () => {
  const dir = tempDir()
  const mock = createMockDsh({ modelReply: (text) => 'task:' + text })
  const { registry, runtime } = makeRuntime(dir, { ctx: mock.ctx })
  try {
    registry.create({ id: 'worker', name: 'Worker', workspace: join(dir, 'worker') })
    await runtime.handleUserText('please draft a short note', { source: 'test' })
    const started = await runtime.executeCommand({ kind: 'dispatch', bot: 'worker', task: 'write the note' })
    const done = await waitFor(() => {
      const task = runtime.delegation.get(started.task.id)
      return task.status === 'completed' || task.status === 'failed' ? task : undefined
    })
    assert.equal(done.status, 'completed')
    assert.equal(done.result.text, 'task:write the note')
    assert.deepEqual(mock.resumed, [])
    assert.equal(describeSessionGrouping(mock.workspaceRegistry, registry.getRoot().sessionId).ungrouped, false)
  } finally {
    await runtime.dispose()
    cleanup(dir)
  }
})

test('session restoration after restart calls agents.resume({ resumeSessionId })', async () => {
  const dir = tempDir()
  const mock = createMockDsh()
  const workspace = join(dir, 'alpha')
  try {
    const created = await activateBoundSession({
      ctx: mock.ctx,
      bot: { id: 'alpha', name: 'Alpha', tier: 'workspace', workspace, sessionId: null },
    })
    await assert.rejects(
      () => mock.ctx.get('agents').resume({ resumeSessionId: created.sessionId }),
      /already owned by an active write handle/,
    )
    mock.closeLiveAgents()
    const restored = await activateBoundSession({
      ctx: mock.ctx,
      bot: { id: 'alpha', name: 'Alpha', tier: 'workspace', workspace, sessionId: created.sessionId },
      sessionId: created.sessionId,
    })
    assert.equal(restored.created, false)
    assert.equal(restored.sessionId, created.sessionId)
    assert.deepEqual(mock.resumed.map((item) => item.sessionId), [created.sessionId])
    assert.equal(mock.resumed[0].agentOptions.model, 'deepseek-chat')
    assert.equal(describeSessionGrouping(mock.workspaceRegistry, created.sessionId).ungrouped, false)
    await assert.rejects(() => mock.ctx.get('agents').resume({ sessionId: created.sessionId }), /resumeSessionId/)
  } finally {
    cleanup(dir)
  }
})

test('local HTTP and WebSocket reject missing tokens and cross-origin callers', async () => {
  const dir = tempDir()
  const host = await createBotHost({
    config: {
      dataDir: dir,
      rootWorkspace: join(dir, 'root'),
      wsHost: '127.0.0.1',
      wsPort: 0,
      autoStartWs: true,
      idleFallbackMs: 0,
    },
    startWs: true,
  })
  const base = 'http://127.0.0.1:' + host.config.wsPort
  try {
    const unauth = await fetch(base + '/api/dsh-bot/status')
    assert.equal(unauth.status, 401)
    assert.equal(unauth.headers.get('access-control-allow-origin'), null)

    const cross = await fetch(base + '/api/dsh-bot/chat', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'https://evil.example',
        authorization: 'Bearer ' + host.authToken,
      },
      body: JSON.stringify({ text: 'steal' }),
    })
    assert.equal(cross.status, 403)

    const bootstrapCross = await fetch(base + '/api/dsh-bot/session', { headers: { origin: 'https://evil.example' } })
    assert.equal(bootstrapCross.status, 403)

    const ok = await fetch(base + '/api/dsh-bot/status', {
      headers: { authorization: 'Bearer ' + host.authToken },
    })
    assert.equal(ok.status, 200)
    const payload = await ok.json()
    assert.equal(payload.ok, true)

    await assert.rejects(() => new Promise((resolve, reject) => {
      const ws = new WebSocket('ws://127.0.0.1:' + host.config.wsPort)
      ws.addEventListener('open', () => { ws.close(); resolve() })
      ws.addEventListener('error', () => reject(new Error('unauthorized websocket rejected')))
    }))

    const allowed = await new Promise((resolve, reject) => {
      const ws = new WebSocket('ws://127.0.0.1:' + host.config.wsPort + '/?token=' + encodeURIComponent(host.authToken))
      ws.addEventListener('open', () => { ws.close(); resolve(true) })
      ws.addEventListener('error', reject)
    })
    assert.equal(allowed, true)
  } finally {
    await host.close()
    cleanup(dir)
  }
})
