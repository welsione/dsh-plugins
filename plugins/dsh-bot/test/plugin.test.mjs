import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { apply, inject, name } from '../lib/index.js'
import { TOOL_NAMES } from '../lib/tools.js'
import { cleanup, tempDir } from './helpers.mjs'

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
    commands: { register(definition) { commands.push(definition); return () => {} } },
    effect(fn) { const dispose = fn(); if (typeof dispose === 'function') disposers.push(dispose); return () => {} },
    get(service) {
      if (service === 'profileContext') return { dir }
      return undefined
    },
    inject(deps, callback) {
      if (!deps.includes('webServer')) return
      callback({
        webServer: { register(route) { routes.push(route); return () => {} } },
        effect(fn) { const dispose = fn(); if (typeof dispose === 'function') disposers.push(dispose); return () => {} },
      })
    },
  }

  const host = await apply(ctx, {
    dataDir: join(dir, 'data'),
    rootWorkspace: join(dir, 'root-ws'),
    wsPort: 0,
    autoStartWs: true,
    idleFallbackMs: 0,
  })
  try {
    for (const toolName of TOOL_NAMES) {
      assert.equal(tools.some((tool) => tool.name === toolName), true, toolName)
    }
    assert.equal(sections.length, 1)
    assert.match(sections[0].text(), /dsh-bot/)
    assert.equal(commands[0].name, 'bot')
    assert.equal(routes.some((route) => route.path === '/api/dsh-bot'), true)
    const chat = tools.find((tool) => tool.name === 'bot_chat')
    const result = await chat.execute({ text: 'hello from dsh tool' })
    assert.match(result.text, /hello from dsh tool/)
    const listed = await commands[0].execute('list')
    assert.match(listed.text, /root/)
  } finally {
    for (const dispose of disposers.reverse()) {
      try { dispose() } catch { /* ignore */ }
    }
    await host.close()
    cleanup(dir)
  }
})
