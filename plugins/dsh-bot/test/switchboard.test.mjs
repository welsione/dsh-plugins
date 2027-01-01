import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { cleanup, makeRuntime, tempDir } from './helpers.mjs'

test('default focus is root; switch by id/name/alias and natural phrases; return root', async () => {
  const dir = tempDir()
  const { registry, runtime } = makeRuntime(dir)
  try {
    registry.create({ id: 'coder', name: 'Coder', aliases: ['代码'], workspace: join(dir, 'coder') })
    assert.equal(runtime.switchboard.activeBot().id, 'root')
    await runtime.handleUserText('switch to coder')
    assert.equal(runtime.switchboard.activeBot().id, 'coder')
    await runtime.handleUserText('/bot root')
    assert.equal(runtime.switchboard.activeBot().id, 'root')
    await runtime.handleUserText('切换到 代码')
    assert.equal(runtime.switchboard.activeBot().id, 'coder')
    await runtime.handleUserText('回到总机')
    assert.equal(runtime.switchboard.activeBot().id, 'root')
    const addressed = await runtime.handleUserText('@coder: ping from text')
    assert.equal(runtime.switchboard.activeBot().id, 'coder')
    assert.match(addressed.text, /DSH model reply: ping from text/)
  } finally {
    await runtime.dispose()
    cleanup(dir)
  }
})

test('idle timeout falls back to root', async () => {
  const dir = tempDir()
  let now = 1_000
  const { registry, runtime } = makeRuntime(dir, { idleFallbackMs: 50, now: () => now })
  try {
    registry.create({ id: 'coder', name: 'Coder', workspace: join(dir, 'coder') })
    runtime.switchboard.switchTo('coder')
    now = 1_200
    const fallback = runtime.switchboard.maybeIdleFallback()
    assert.equal(fallback.bot.id, 'root')
    assert.equal(runtime.switchboard.activeBot().id, 'root')
  } finally {
    await runtime.dispose()
    cleanup(dir)
  }
})

test('standalone text chat works for root and workspace bots without any orb client', async () => {
  const dir = tempDir()
  const { registry, runtime } = makeRuntime(dir)
  try {
    registry.create({ id: 'writer', name: 'Writer', workspace: join(dir, 'writer') })
    const rootReply = await runtime.handleUserText('hello root')
    assert.equal(rootReply.text, 'DSH model reply: hello root')
    await runtime.handleUserText('/bot switch writer')
    const writerReply = await runtime.handleUserText('/bot chat draft a note')
    assert.equal(writerReply.text, 'DSH model reply: draft a note')
    const listed = await runtime.handleUserText('/bot list')
    assert.match(listed.text, /writer/)
    const help = await runtime.handleUserText('/bot help')
    assert.match(help.text, /dispatch/)
  } finally {
    await runtime.dispose()
    cleanup(dir)
  }
})
