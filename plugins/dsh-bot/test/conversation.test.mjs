import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { apply } from '../lib/index.js'
import { createBotHost } from '../lib/host.js'
import { cleanup, createMockDsh, tempDir, waitFor } from './helpers.mjs'

const cliPath = fileURLToPath(new URL('../lib/cli.js', import.meta.url))

function runCli(args) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [cliPath, ...args], { stdio: ['ignore', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (chunk) => { stdout += chunk })
    child.stderr.on('data', (chunk) => { stderr += chunk })
    child.on('close', (code) => resolve({ code, stdout, stderr }))
  })
}

test('standalone CLI send reports that no DSH model runtime is available', async () => {
  const dir = tempDir()
  try {
    const result = await runCli(['send', 'hello', '--data-dir', dir, '--root-workspace', join(dir, 'root')])
    assert.equal(result.code, 1)
    assert.match(result.stderr, /No DSH model runtime is available/)
    assert.equal(result.stdout.includes('hello'), false)
  } finally {
    cleanup(dir)
  }
})

test('standalone host chat fails closed instead of echoing user text', async () => {
  const dir = tempDir()
  const host = await createBotHost({
    config: {
      dataDir: dir,
      rootWorkspace: join(dir, 'root-ws'),
      wsPort: 0,
      autoStartWs: false,
      idleFallbackMs: 0,
    },
    startWs: false,
  })
  try {
    assert.equal(host.runtime.status().conversation.available, false)
    await assert.rejects(() => host.runtime.handleUserText('please echo me'), /No DSH model runtime is available/)
  } finally {
    await host.close()
    cleanup(dir)
  }
})

test('plugin apply streams and returns the DSH model reply for chat and delegated tasks', async () => {
  const dir = tempDir()
  const mock = createMockDsh({
    modelReply: (text) => 'MODEL<' + text + '>',
  })
  const tools = []
  const ctx = {
    ...mock.ctx,
    logger: { info() {}, warn() {} },
    tools: { register(definition) { tools.push(definition); return () => {} } },
    systemPrompt: { section() { return () => {} } },
    effect(fn) { const dispose = fn(); return typeof dispose === 'function' ? dispose : () => {} },
    inject() {},
    get(service) {
      if (service === 'profileContext') return { dir }
      return mock.ctx.get(service)
    },
  }
  const started = await apply(ctx, {
    dataDir: join(dir, 'data'),
    rootWorkspace: join(dir, 'root-ws'),
    autoStartWs: false,
    idleFallbackMs: 0,
  })
  const host = started.host
  try {
    host.registry.create({ id: 'worker', name: 'Worker', workspace: join(dir, 'worker') })
    const chat = tools.find((tool) => tool.name === 'bot_chat')
    const reply = await chat.execute({ text: 'summarize this' })
    assert.equal(reply.text, 'MODEL<summarize this>')

    const dispatch = tools.find((tool) => tool.name === 'dispatch_to_bot')
    const started = await dispatch.execute({ bot: 'worker', task: 'write the report' })
    const done = await waitFor(() => {
      const task = host.runtime.delegation.get(started.task.id)
      return task.status === 'completed' || task.status === 'failed' ? task : undefined
    })
    assert.equal(done.status, 'completed')
    assert.equal(done.result.text, 'MODEL<write the report>')
  } finally {
    await host.close()
    cleanup(dir)
  }
})

test('delegated task stays running until the DSH turn finishes and surfaces model errors', async () => {
  const dir = tempDir()
  let release
  const mock = createMockDsh({
    holdTurn: () => new Promise((resolve) => { release = resolve }),
    failTurn: false,
    modelReply: (text) => 'done:' + text,
  })
  const host = await createBotHost({
    ctx: mock.ctx,
    config: {
      dataDir: dir,
      rootWorkspace: join(dir, 'root-ws'),
      autoStartWs: false,
      idleFallbackMs: 0,
    },
    startWs: false,
  })
  try {
    host.registry.create({ id: 'worker', name: 'Worker', workspace: join(dir, 'worker') })
    const started = await host.runtime.executeCommand({ kind: 'dispatch', bot: 'worker', task: 'slow work' })
    await waitFor(() => host.runtime.delegation.get(started.task.id).status === 'running')
    await waitFor(() => typeof release === 'function')
    assert.equal(host.runtime.delegation.get(started.task.id).result, null)
    release()
    const done = await waitFor(() => {
      const task = host.runtime.delegation.get(started.task.id)
      return task.status === 'completed' ? task : undefined
    })
    assert.equal(done.result.text, 'done:slow work')
  } finally {
    await host.close()
    cleanup(dir)
  }
})
