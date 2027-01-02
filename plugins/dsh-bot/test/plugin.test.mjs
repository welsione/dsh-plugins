import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { apply, inject, name } from '../lib/index.js'
import { TOOL_NAMES } from '../lib/tools.js'
import { isCordisContext } from '../lib/cordis-services.js'
import { cleanup, createMockDsh, tempDir } from './helpers.mjs'

test('plugin entry exports identity and registers text tools, prompt, command, and UI API', async () => {
  assert.equal(name, 'dsh-bot')
  assert.deepEqual([...inject].sort(), ['systemPrompt', 'tools'])

  const dir = tempDir()
  const tools = []
  const sections = []
  const commands = []
  const routes = []
  const disposers = []
  const ctx = {
    logger: { info() {}, warn() {} },
    tools: { register(definition) { tools.push(definition); return () => {} } },
    systemPrompt: { section(definition) { sections.push(definition); return () => {} } },
    effect(fn) { const dispose = fn(); if (typeof dispose === 'function') disposers.push(dispose); return () => {} },
    get(service) {
      if (service === 'profileContext') return { dir }
      if (service === 'commands') return { register(definition) { commands.push(definition); return () => {} } }
      return undefined
    },
    inject(deps, callback) {
      if (deps.includes('commands')) {
        callback({
          commands: { register(definition) { commands.push(definition); return () => {} } },
          effect(fn) { const dispose = fn(); if (typeof dispose === 'function') disposers.push(dispose); return () => {} },
        })
      }
      if (!deps.includes('webServer')) return
      callback({
        webServer: { register(route) { routes.push(route); return () => {} } },
        effect(fn) { const dispose = fn(); if (typeof dispose === 'function') disposers.push(dispose); return () => {} },
      })
    },
  }

  const started = await apply(ctx, {
    dataDir: join(dir, 'data'),
    rootWorkspace: join(dir, 'root-ws'),
    wsPort: 0,
    autoStartWs: true,
    idleFallbackMs: 0,
  })
  const host = started.host
  try {
    for (const toolName of TOOL_NAMES) {
      assert.equal(tools.some((tool) => tool.name === toolName), true, toolName)
    }
    assert.equal(sections.length, 1)
    assert.match(sections[0].text(), /dsh-bot/)
    assert.equal(commands[0].name, 'bot')
    assert.equal(routes.some((route) => route.path === '/api/dsh-bot'), true)
    const chat = tools.find((tool) => tool.name === 'bot_chat')
    await assert.rejects(() => chat.execute({ text: 'hello from dsh tool' }), /No DSH model runtime is available/)
    assert.equal(typeof commands[0].handler, 'function')
    assert.equal(commands[0].execute, undefined)
    const listed = await commands[0].handler({ rawInput: ' list' })
    assert.equal(listed.kind, 'success')
    assert.match(listed.text, /root/)
  } finally {
    for (const dispose of disposers.reverse()) {
      try { dispose() } catch { /* ignore */ }
    }
    await host.close()
    cleanup(dir)
  }
})

test('plugin entry bot_chat waits for the DSH agent turn and returns the model reply', async () => {
  const dir = tempDir()
  const mock = createMockDsh({
    modelReply: (text) => 'live-model:' + text,
  })
  const tools = []
  const disposers = []
  const ctx = {
    ...mock.ctx,
    logger: { info() {}, warn() {} },
    tools: { register(definition) { tools.push(definition); return () => {} } },
    systemPrompt: { section() { return () => {} } },
    commands: { register() { return () => {} } },
    effect(fn) { const dispose = fn(); if (typeof dispose === 'function') disposers.push(dispose); return () => {} },
    inject() {},
    get(service) {
      if (service === 'profileContext') return { dir }
      return mock.ctx.get(service)
    },
  }
  const started = await apply(ctx, {
    dataDir: join(dir, 'data'),
    rootWorkspace: join(dir, 'root-ws'),
    wsPort: 0,
    autoStartWs: false,
    idleFallbackMs: 0,
  })
  const host = started.host
  try {
    const chat = tools.find((tool) => tool.name === 'bot_chat')
    const result = await chat.execute({ text: 'what is 2+2' })
    assert.equal(result.text, 'live-model:what is 2+2')
    assert.equal(result.text.includes('Root (root switchboard)'), false)
  } finally {
    for (const dispose of disposers.reverse()) {
      try { dispose() } catch { /* ignore */ }
    }
    await host.close()
    cleanup(dir)
  }
})

test('isCordisContext recognizes both the symbol hosts and the legacy reflect alias', () => {
  assert.equal(isCordisContext(undefined), false)
  assert.equal(isCordisContext(null), false)
  assert.equal(isCordisContext({}), false)
  assert.equal(isCordisContext({ get() {} }), false)
  assert.equal(isCordisContext({ get() {}, reflect: {} }), true)
  assert.equal(isCordisContext({ get() {}, [Symbol.for('cordis.services')]: {} }), true)
  assert.equal(isCordisContext({ get() {}, [Symbol.for('cordis.components')]: {} }), true)
})
