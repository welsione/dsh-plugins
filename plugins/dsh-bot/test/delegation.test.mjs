import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { createMemoryStore } from '../lib/memory.js'
import { cleanup, createMockDsh, makeRuntime, tempDir, waitFor } from './helpers.mjs'

test('root can dispatch asynchronously, inspect, and sync a summary back to root memory', async () => {
  const dir = tempDir()
  const events = []
  const { registry, runtime } = makeRuntime(dir)
  runtime.onEvent((event) => events.push(event))
  try {
    const worker = registry.create({
      id: 'worker',
      name: 'Worker',
      workspace: join(dir, 'worker'),
      syncSummaryToRoot: true,
    })
    const dispatched = await runtime.handleUserText('/bot dispatch worker compile the notes')
    assert.equal(dispatched.task.status === 'queued' || dispatched.task.status === 'running' || dispatched.task.status === 'completed', true)
    const done = await waitFor(() => {
      const task = runtime.delegation.get(dispatched.task.id)
      return task.status === 'completed' ? task : undefined
    })
    assert.equal(done.result.text, 'DSH model reply: compile the notes')
    const checked = await runtime.handleUserText('/bot task ' + done.id)
    assert.equal(checked.task.status, 'completed')
    const summaries = createMemoryStore(registry.getRoot().memoryDir).listSummaries()
    assert.equal(summaries.some((item) => item.taskId === done.id && item.botId === worker.id), true)
    assert.equal(events.some((event) => event.type === 'task_complete' && event.task.id === done.id), true)
    assert.equal(events.some((event) => event.type === 'event' && event.name === 'bot_task_callback'), true)
  } finally {
    await runtime.dispose()
    cleanup(dir)
  }
})

test('stop_bot_task cancels a running delegation', async () => {
  const dir = tempDir()
  const mock = createMockDsh({
    holdTurn: ({ signal }) => new Promise((resolve, reject) => {
      const timer = setTimeout(resolve, 400)
      const poll = setInterval(() => {
        if (signal.aborted) {
          clearTimeout(timer)
          clearInterval(poll)
          reject(Object.assign(new Error('aborted'), { code: 'ABORTED' }))
        }
      }, 10)
    }),
  })
  const { registry, runtime } = makeRuntime(dir, { ctx: mock.ctx })
  try {
    registry.create({ id: 'worker', name: 'Worker', workspace: join(dir, 'worker') })
    const dispatched = await runtime.executeCommand({ kind: 'dispatch', bot: 'worker', task: 'long job' })
    await waitFor(() => runtime.delegation.get(dispatched.task.id).status === 'running')
    const stopped = await runtime.executeCommand({ kind: 'stop_task', taskId: dispatched.task.id })
    assert.equal(stopped.task.status, 'cancelled')
  } finally {
    await runtime.dispose()
    cleanup(dir)
  }
})

test('workspace bots cannot dispatch unless canDispatch is enabled', async () => {
  const dir = tempDir()
  const { registry, runtime } = makeRuntime(dir)
  try {
    registry.create({ id: 'worker', name: 'Worker', workspace: join(dir, 'worker') })
    registry.create({ id: 'other', name: 'Other', workspace: join(dir, 'other') })
    runtime.switchboard.switchTo('worker')
    await assert.rejects(() => runtime.executeCommand({ kind: 'dispatch', bot: 'other', task: 'nope' }), /not allowed to dispatch/)
  } finally {
    await runtime.dispose()
    cleanup(dir)
  }
})

test('ending a direct workspace session writes a root summary when enabled', async () => {
  const dir = tempDir()
  const { registry, runtime } = makeRuntime(dir)
  try {
    registry.create({ id: 'writer', name: 'Writer', workspace: join(dir, 'writer'), syncSummaryToRoot: true })
    await runtime.handleUserText('/bot switch writer')
    await runtime.handleUserText('remember this')
    await runtime.handleUserText('/bot root')
    const summaries = createMemoryStore(registry.getRoot().memoryDir).listSummaries()
    assert.equal(summaries.some((item) => item.kind === 'direct_session' && item.botId === 'writer'), true)
  } finally {
    await runtime.dispose()
    cleanup(dir)
  }
})
