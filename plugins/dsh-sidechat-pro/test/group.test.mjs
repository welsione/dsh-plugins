import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { installGroup } from '../lib/group.js'

const tick = (ms = 20) => new Promise(resolve => setTimeout(resolve, ms))

function makeContext(dir, calls) {
  const parent = {
    id: 'main-1',
    model: { current: () => ({ provider: 'main-provider', model: 'main-model' }) },
  }
  const providers = new Map()
  providers.set('mock', {
    name: 'mock',
    start: async () => { throw new Error('should use startActivation') },
  })
  const subagents = {
    providers,
    getProvider(name) { return providers.get(name) },
    async startActivation(spec) {
      calls.push(spec)
      if (spec.provider === 'slow') {
        return {
          childId: 'child-slow',
          name: 'slow',
          result: new Promise(() => {}),
          dispose: async () => {},
        }
      }
      if (spec.provider === 'fork') {
        return {
          childId: 'child-fork',
          name: 'fork',
          result: Promise.resolve({ output: [{ type: 'text', text: 'main agent reply' }], stopReason: 'completed' }),
          dispose: async () => {},
        }
      }
      if (spec.provider === 'spawn') {
        return {
          childId: 'child-spawn',
          name: 'spawn',
          result: Promise.resolve({ output: [{ type: 'text', text: 'main spawn reply' }], stopReason: 'completed' }),
          dispose: async () => {},
        }
      }
      return {
        childId: 'child-mock',
        name: 'mock',
        result: Promise.resolve({ output: [{ type: 'text', text: 'answer from ' + spec.provider }], stopReason: 'completed' }),
        dispose: async () => {},
      }
    },
  }
  const mainSession = {
    deriveMessages: () => [
      { role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'main question' }] },
    ],
  }
  return {
    logger: { warn() {} },
    get(name) {
      if (name === 'profileContext') return { dir }
      if (name === 'subagents') return subagents
      return undefined
    },
    sessions: { get(id) { return id === 'main-1' ? mainSession : undefined } },
    agents: { get(id) { return id === 'main-1' ? parent : undefined } },
  }
}

test('group room persists members, runs parallel caller activations and survives reload', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-sidechat-group-'))
  try {
    const calls = []
    const ctx = makeContext(dir, calls)
    const group = installGroup(ctx, { formatSnapshot: () => ({ text: 'MAIN SNAPSHOT' }) })
    const initial = await group.handle('group-room', { mainSessionId: 'main-1' })
    assert.equal(initial.ok, true)
    assert.equal(initial.value.persistence, true)
    assert.deepEqual(initial.value.availableProviders.map(p => p.name), ['mock'])
    assert.equal(initial.value.availableProviders[0].compatible, true)

    const emptySend = await group.handle('group-send', { mainSessionId: 'main-1', text: 'hello', memberIds: [] })
    assert.equal(emptySend.ok, false)
    assert.match(emptySend.error.message, /成员/)

    const added = await group.handle('group-add-member', { mainSessionId: 'main-1', providerName: 'mock' })
    assert.equal(added.ok, true)
    const memberId = added.value.memberId
    assert.equal(added.value.room.members[0].alias, 'mock')

    const duplicate = await group.handle('group-add-member', { mainSessionId: 'main-1', providerName: 'mock' })
    assert.equal(duplicate.ok, false)

    const sent = await group.handle('group-send', { mainSessionId: 'main-1', text: 'please review', memberIds: [memberId], includeMainContext: true })
    assert.equal(sent.ok, true)
    assert.equal(sent.value.runIds.length, 1)
    await tick(30)
    assert.equal(calls.length, 1)
    assert.equal(calls[0].provider, 'mock')
    assert.equal(calls[0].delivery, 'caller')
    assert.equal(calls[0].parent && calls[0].parent.id, 'main-1')
    assert.equal(calls[0].name, undefined)
    assert.equal(calls[0].childId, undefined)
    assert.match(calls[0].prompt[0].text, /MAIN SNAPSHOT/)
    assert.match(calls[0].prompt[0].text, /please review/)

    const after = await group.handle('group-room', { mainSessionId: 'main-1' })
    const assistant = after.value.room.messages.find(message => message.role === 'assistant')
    assert.equal(assistant.status, 'completed')
    assert.equal(assistant.text, 'answer from mock')
    assert.equal(after.value.room.runs[0].status, 'completed')

    const file = JSON.parse(readFileSync(join(dir, 'sidechat-pro-rooms.json'), 'utf8'))
    assert.equal(file.version, 1)
    assert.equal(file.rooms['main-1'].messages.length, 2)

    await group.dispose()
    const reloaded = installGroup(ctx, { formatSnapshot: () => ({ text: '' }) })
    const restored = await reloaded.handle('group-room', { mainSessionId: 'main-1' })
    assert.equal(restored.value.room.members.length, 1)
    assert.equal(restored.value.room.messages.length, 2)
    await reloaded.dispose()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('group cancel marks a running member cancelled and aborts its signal', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-sidechat-group-'))
  try {
    const calls = []
    const ctx = makeContext(dir, calls)
    ctx.get('subagents').providers.set('slow', { name: 'slow', start: async () => { throw new Error('unused') } })
    const group = installGroup(ctx, { formatSnapshot: () => ({ text: '' }) })
    await group.handle('group-room', { mainSessionId: 'main-1' })
    const added = await group.handle('group-add-member', { mainSessionId: 'main-1', providerName: 'slow' })
    const sent = await group.handle('group-send', { mainSessionId: 'main-1', text: 'long task', memberIds: [added.value.memberId] })
    assert.equal(sent.ok, true)
    await tick(20)
    const cancelled = await group.handle('group-cancel', { mainSessionId: 'main-1', runId: sent.value.runIds[0] })
    assert.equal(cancelled.ok, true)
    assert.equal(cancelled.value.cancelled.length, 1)
    assert.equal(calls[0].signal.aborted, true)
    const room = (await group.handle('group-room', { mainSessionId: 'main-1' })).value.room
    assert.equal(room.runs[0].status, 'cancelled')
    assert.equal(room.messages.find(message => message.role === 'assistant').status, 'cancelled')
    await group.dispose()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('native group turn returns aggregated member text for the shared chat composer', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-sidechat-group-'))
  try {
    const calls = []
    const ctx = makeContext(dir, calls)
    const group = installGroup(ctx, { formatSnapshot: () => ({ text: 'MAIN SNAPSHOT' }) })
    assert.equal(group.hasMembers('main-1'), false)
    await group.handle('group-room', { mainSessionId: 'main-1' })
    const added = await group.handle('group-add-member', { mainSessionId: 'main-1', providerName: 'mock' })
    assert.equal(added.ok, true)
    assert.equal(group.hasMembers('main-1'), true)

    const output = await group.nativeTurn('main-1', 'native composer question', {
      parentSessionId: 'main-1',
      signal: new AbortController().signal,
    })
    assert.match(output, /\*\*mock\*\*/)
    assert.match(output, /answer from mock/)
    assert.equal(calls.length, 1)
    assert.match(calls[0].prompt[0].text, /native composer question/)
    assert.doesNotMatch(calls[0].prompt[0].text, /MAIN SNAPSHOT/)

    const withContext = await group.handle('group-set-context', { mainSessionId: 'main-1', includeMainContext: true })
    assert.equal(withContext.ok, true)
    assert.equal(withContext.value.room.includeMainContext, true)
    await group.nativeTurn('main-1', 'second question', { parentSessionId: 'main-1' })
    assert.match(calls[1].prompt[0].text, /MAIN SNAPSHOT/)
    await group.dispose()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('@member targets only the mentioned subagents while no mention broadcasts to all', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-sidechat-group-'))
  try {
    const calls = []
    const ctx = makeContext(dir, calls)
    const providers = ctx.get('subagents').providers
    providers.set('second', { name: 'second', start: async () => { throw new Error('unused') } })
    const group = installGroup(ctx, { formatSnapshot: () => ({ text: '' }) })
    await group.handle('group-room', { mainSessionId: 'main-1' })
    const first = await group.handle('group-add-member', { mainSessionId: 'main-1', providerName: 'mock' })
    const second = await group.handle('group-add-member', { mainSessionId: 'main-1', providerName: 'second' })
    assert.equal(first.ok, true)
    assert.equal(second.ok, true)

    const targeted = await group.nativeTurn('main-1', '@second please review', { parentSessionId: 'main-1' })
    assert.match(targeted, /\*\*second\*\*/)
    assert.doesNotMatch(targeted, /\*\*mock\*\*/)
    assert.equal(calls.length, 1)
    assert.equal(calls[0].provider, 'second')

    calls.length = 0
    const broadcast = await group.nativeTurn('main-1', 'please both review', { parentSessionId: 'main-1' })
    assert.match(broadcast, /\*\*mock\*\*/)
    assert.match(broadcast, /\*\*second\*\*/)
    assert.deepEqual(calls.map(spec => spec.provider).sort(), ['mock', 'second'])

    calls.length = 0
    const fileLike = await group.nativeTurn('main-1', 'read @second/readme please', { parentSessionId: 'main-1' })
    assert.match(fileLike, /\*\*mock\*\*/)
    assert.match(fileLike, /\*\*second\*\*/)
    assert.deepEqual(calls.map(spec => spec.provider).sort(), ['mock', 'second'])

    calls.length = 0
    const emailLike = await group.nativeTurn('main-1', 'contact foo@second.com first', { parentSessionId: 'main-1' })
    assert.match(emailLike, /\*\*mock\*\*/)
    assert.deepEqual(calls.map(spec => spec.provider).sort(), ['mock', 'second'])

    calls.length = 0
    const unknown = await group.nativeTurn('main-1', '@unknown hello', { parentSessionId: 'main-1' })
    assert.match(unknown, /\*\*mock\*\*/)
    assert.deepEqual(calls.map(spec => spec.provider).sort(), ['mock', 'second'])
    await group.dispose()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('@provider auto-adds an installed compatible provider when it is not yet a room member', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-sidechat-group-'))
  try {
    const calls = []
    const ctx = makeContext(dir, calls)
    ctx.get('subagents').providers.set('second', { name: 'second', start: async () => { throw new Error('unused') } })
    const group = installGroup(ctx, { formatSnapshot: () => ({ text: '' }) })
    assert.equal(group.hasMembers('main-1'), false)
    const reply = await group.nativeTurn('main-1', '@second hello there', { parentSessionId: 'main-1' })
    assert.match(reply, /\*\*second\*\*/)
    assert.match(reply, /answer from second/)
    assert.equal(group.hasMembers('main-1'), true)
    assert.equal(calls.length, 1)
    assert.equal(calls[0].provider, 'second')
    const room = (await group.handle('group-room', { mainSessionId: 'main-1' })).value.room
    assert.deepEqual(room.members.map(member => member.providerName), ['second'])
    await group.dispose()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('@main runs a one-shot main participant and canonical session references are rejected', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-sidechat-group-'))
  try {
    const calls = []
    const ctx = makeContext(dir, calls)
    const providers = ctx.get('subagents').providers
    providers.set('fork', { name: 'fork', start: async () => { throw new Error('unused') } })
    providers.set('spawn', { name: 'spawn', start: async () => { throw new Error('unused') } })
    const originalGet = ctx.agents.get
    ctx.agents.get = id => id === 'sidechatpro-side-1'
      ? { id, model: { current: () => ({ provider: 'side-provider', model: 'side-model' }) } }
      : originalGet(id)
    const group = installGroup(ctx, { formatSnapshot: () => ({ text: 'MAIN SNAPSHOT' }) })
    const added = await group.handle('group-add-member', { mainSessionId: 'main-1', providerName: 'mock' })
    assert.equal(added.ok, true)

    const tokenReply = await group.nativeTurn('main-1', '@主会话 please check this', { parentSessionId: 'sidechatpro-side-1' })
    assert.match(tokenReply, /\*\*主会话\*\*/)
    assert.match(tokenReply, /main spawn reply/)
    assert.equal(calls.length, 1)
    assert.equal(calls[0].provider, 'spawn')
    assert.equal(calls[0].delivery, 'caller')
    assert.equal(calls[0].parent.id, 'sidechatpro-side-1')
    assert.deepEqual(calls[0].agentOptions, { provider: 'main-provider', model: 'main-model' })
    assert.match(calls[0].prompt[0].text, /main session participant/)
    assert.match(calls[0].prompt[0].text, /MAIN SNAPSHOT/)
    assert.match(calls[0].prompt[0].text, /please check this/)

    providers.delete('spawn')
    ctx.agents.get = originalGet
    const fallback = await group.nativeTurn('main-1', '@main second ask', { parentSessionId: 'sidechatpro-side-1' })
    assert.match(fallback, /main agent reply/)
    assert.equal(calls.length, 2)
    assert.equal(calls[1].provider, 'fork')
    assert.equal(calls[1].parent.id, 'main-1')
    assert.doesNotMatch(calls[1].prompt[0].text, /MAIN SNAPSHOT/)

    await assert.rejects(
      group.nativeTurn('main-1', '@[Main chat](dsh-session:main-1) second ask', { parentSessionId: 'sidechatpro-side-1' }),
      /@会话/,
    )
    assert.equal(calls.length, 2)
    await group.dispose()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('file paths stay out of routing and are provided as path metadata for explicit targets', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-sidechat-group-'))
  try {
    const calls = []
    const ctx = makeContext(dir, calls)
    const providers = ctx.get('subagents').providers
    providers.set('second', { name: 'second', start: async () => { throw new Error('unused') } })
    providers.set('spawn', { name: 'spawn', start: async () => { throw new Error('unused') } })
    const originalGet = ctx.agents.get
    ctx.agents.get = id => id === 'sidechatpro-side-1'
      ? { id, model: { current: () => ({ provider: 'side-provider', model: 'side-model' }) } }
      : originalGet(id)
    const group = installGroup(ctx, { formatSnapshot: () => ({ text: '' }) })
    try {
      await group.handle('group-room', { mainSessionId: 'main-1' })
      const noTarget = await group.nativeTurn('main-1', '$"docs/@main notes.md"', { parentSessionId: 'sidechatpro-side-1' })
      assert.equal(noTarget, undefined)
      assert.equal(calls.length, 0)

      await group.handle('group-add-member', { mainSessionId: 'main-1', providerName: 'mock' })
      const pathOnly = await group.nativeTurn(
        'main-1',
        'Please check $src/@second/file.ts and contact foo@second.com',
        { parentSessionId: 'sidechatpro-side-1' },
      )
      assert.match(pathOnly, /\*\*mock\*\*/)
      assert.equal(calls.length, 1)
      assert.equal(calls[0].provider, 'mock')
      assert.match(calls[0].prompt[0].text, /src\/@second\/file\.ts/)
      const roomAfterPath = (await group.handle('group-room', { mainSessionId: 'main-1' })).value.room
      assert.deepEqual(roomAfterPath.members.map(member => member.providerName), ['mock'])

      calls.length = 0
      const explicit = await group.nativeTurn(
        'main-1',
        '@mock inspect $"docs/a b.md" $src/a.ts',
        { parentSessionId: 'sidechatpro-side-1' },
      )
      assert.match(explicit, /\*\*mock\*\*/)
      assert.equal(calls.length, 1)
      assert.equal(calls[0].provider, 'mock')
      const prompt = calls[0].prompt[0].text
      assert.match(prompt, /docs\/a b\.md/)
      assert.match(prompt, /src\/a\.ts/)
      assert.match(prompt, /paths only, not file contents/)

      const before = (await group.handle('group-room', { mainSessionId: 'main-1' })).value.room
      await assert.rejects(
        group.nativeTurn('main-1', '@mock check $"docs/a b.md', { parentSessionId: 'sidechatpro-side-1' }),
        /双引号未闭合/,
      )
      await assert.rejects(
        group.nativeTurn('main-1', '@mock check @[Main](dsh-session:main-1)', { parentSessionId: 'sidechatpro-side-1' }),
        /@会话/,
      )
      assert.equal(calls.length, 1)
      const after = (await group.handle('group-room', { mainSessionId: 'main-1' })).value.room
      assert.equal(after.members.length, before.members.length)
      assert.equal(after.messages.length, before.messages.length)
      assert.equal(after.turns.length, before.turns.length)
      assert.equal(after.runs.length, before.runs.length)
      await group.dispose()
    } finally {
      if (typeof group.dispose === 'function') await group.dispose()
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
