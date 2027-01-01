import test from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { startAcpParticipant } from '../lib/acp-client.js'
import { installAcp } from '../lib/acp.js'
import { installGroup } from '../lib/group.js'

const tick = (ms = 20) => new Promise(resolve => setTimeout(resolve, ms))

test('private ACP client completes a round trip through the ZCode bridge', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-acp-zcode-'))
  try {
    const fake = join(dir, 'fake-zcode.mjs')
    writeFileSync(fake, '#!/usr/bin/env node\nprocess.stdout.write(JSON.stringify({ response: "mock zcode reply" }))\n')
    chmodSync(fake, 0o755)
    const bridge = fileURLToPath(new URL('../lib/acp-zcode-bridge.js', import.meta.url))
    const handle = startAcpParticipant({
      command: process.execPath,
      args: [bridge],
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', DSH_SIDECHAT_ZCODE_COMMAND: fake },
      permission: 'allow',
    }, { promptText: 'hello', cwd: process.cwd(), signal: new AbortController().signal })
    try {
      const result = await handle.result
      assert.equal(result.stopReason, 'completed')
      assert.equal(result.output[0].text, 'mock zcode reply')
    } finally {
      await handle.dispose()
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('ACP participant catalog resolves private participants and Agy aliases', () => {
  const catalog = installAcp({ logger: { warn() {} } })
  assert.deepEqual(catalog.list().map(participant => participant.id), ['pi', 'codex', 'zcode', 'agy'])
  assert.equal(catalog.resolve('pi').id, 'pi')
  assert.equal(catalog.resolve('antigravity').id, 'agy')
  assert.equal(typeof catalog.resolve('codex').start, 'function')
})

test('sidechat @ routes ACP participants explicitly, shadows direct providers and skips no-@ broadcasts', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-sidechat-acp-'))
  try {
    const directCalls = []
    const acpCalls = []
    const providers = new Map([
      ['mock', { name: 'mock', start: async () => { directCalls.push('mock'); throw new Error('direct mock should not run') } }],
      ['pi', { name: 'pi', start: async () => { directCalls.push('pi'); throw new Error('direct pi should not run') } }],
    ])
    const subagents = {
      providers,
      getProvider(name) { return providers.get(name) },
      async startActivation() { directCalls.push('direct'); throw new Error('direct provider should not run') },
    }
    const mainSession = { id: 'main-1', header: { cwd: '/workspace/main' }, deriveMessages: () => [] }
    const ctx = {
      logger: { warn() {} },
      get(name) {
        if (name === 'profileContext') return { dir }
        if (name === 'subagents') return subagents
        return undefined
      },
      sessions: { get(id) { return id === 'main-1' ? mainSession : undefined } },
      agents: { get(id) { return id === 'main-1' ? { id: 'main-1' } : undefined } },
    }
    function acpParticipant(id, aliases, reply) {
      const participant = {
        id, name: id, aliases, displayName: id, acp: true, ready: true,
        start(request) {
          acpCalls.push({ id, ...request })
          return {
            result: Promise.resolve({ output: [{ type: 'text', text: reply }], stopReason: 'completed' }),
            dispose: async () => {},
          }
        },
      }
      return participant
    }
    const participants = [
      acpParticipant('pi', ['pi'], 'acp pi reply'),
      acpParticipant('codex', ['codex'], 'acp codex reply'),
      acpParticipant('agy', ['agy', 'antigravity'], 'acp agy reply'),
    ]
    const acp = {
      list() { return participants.slice() },
      resolve(name) {
        if (typeof name !== 'string') return undefined
        const wanted = name.toLowerCase()
        return participants.find(participant => participant.id.toLowerCase() === wanted
          || participant.aliases.some(alias => alias.toLowerCase() === wanted))
      },
    }
    const group = installGroup(ctx, { formatSnapshot: () => ({ text: '' }), acp })
    const room = await group.handle('group-room', { mainSessionId: 'main-1' })
    assert.equal(room.ok, true)
    const listed = room.value.availableProviders
    assert.equal(listed.find(provider => provider.name === 'pi').acp, true)
    assert.equal(listed.find(provider => provider.name === 'agy').acp, true)
    assert.equal(listed.some(provider => provider.name === 'pi' && provider.acp === false), false)
    assert.equal(listed.some(provider => provider.name === 'mock' && provider.acp === false), true)

    const added = await group.handle('group-add-member', { mainSessionId: 'main-1', providerName: 'pi' })
    assert.equal(added.ok, true)
    assert.equal(added.value.room.members[0].providerName, 'pi')

    const targeted = await group.nativeTurn('main-1', '@pi hello ACP $src/a.ts', { parentSessionId: 'main-1' })
    assert.match(targeted, /\*\*pi\*\*/)
    assert.match(targeted, /acp pi reply/)
    assert.equal(acpCalls.length, 1)
    assert.equal(acpCalls[0].id, 'pi')
    assert.equal(acpCalls[0].promptText.includes('hello ACP'), true)
    assert.match(acpCalls[0].promptText, /src\/a\.ts/)
    assert.match(acpCalls[0].promptText, /paths only, not file contents/)
    assert.equal(acpCalls[0].cwd, '/workspace/main')
    assert.deepEqual(directCalls, [])

    const skipped = await group.nativeTurn('main-1', 'hello without mention', { parentSessionId: 'main-1' })
    assert.equal(skipped, undefined)
    assert.equal(acpCalls.length, 1)

    const pathOnly = await group.nativeTurn('main-1', '$"docs/@codex notes.md"', { parentSessionId: 'main-1' })
    assert.equal(pathOnly, undefined)
    assert.equal(acpCalls.length, 1)
    const afterPath = await group.handle('group-room', { mainSessionId: 'main-1' })
    assert.deepEqual(afterPath.value.room.members.map(member => member.providerName), ['pi'])

    const viaAlias = await group.nativeTurn('main-1', '@antigravity hello ACP', { parentSessionId: 'main-1' })
    assert.match(viaAlias, /\*\*agy\*\*/)
    assert.match(viaAlias, /acp agy reply/)
    assert.equal(acpCalls.length, 2)
    assert.equal(acpCalls[1].id, 'agy')

    const addedCodex = await group.handle('group-add-member', { mainSessionId: 'main-1', providerName: 'codex' })
    assert.equal(addedCodex.ok, true)
    const beforeRpc = (await group.handle('group-room', { mainSessionId: 'main-1' })).value.room
    const rejectedByPath = await group.handle('group-send', {
      mainSessionId: 'main-1',
      text: '$"docs/@codex notes.md"',
      memberIds: [addedCodex.value.memberId],
    })
    assert.equal(rejectedByPath.ok, false)
    assert.match(rejectedByPath.error.message, /ACP.*显式 @/)
    assert.equal(acpCalls.length, 2)
    let roomAfter = (await group.handle('group-room', { mainSessionId: 'main-1' })).value.room
    assert.equal(roomAfter.turns.length, beforeRpc.turns.length)
    assert.equal(roomAfter.runs.length, beforeRpc.runs.length)

    const rejectedMixed = await group.handle('group-send', {
      mainSessionId: 'main-1',
      text: '@pi only',
      memberIds: [added.value.memberId, addedCodex.value.memberId],
    })
    assert.equal(rejectedMixed.ok, false)
    assert.match(rejectedMixed.error.message, /显式 @/)
    assert.equal(acpCalls.length, 2)
    roomAfter = (await group.handle('group-room', { mainSessionId: 'main-1' })).value.room
    assert.equal(roomAfter.turns.length, beforeRpc.turns.length)
    assert.equal(roomAfter.runs.length, beforeRpc.runs.length)

    const rpcMention = await group.handle('group-send', {
      mainSessionId: 'main-1',
      text: '@codex please check $src/a.ts',
      memberIds: [addedCodex.value.memberId],
    })
    assert.equal(rpcMention.ok, true)
    await tick(30)
    assert.equal(acpCalls.length, 3)
    assert.equal(acpCalls[2].id, 'codex')
    assert.match(acpCalls[2].promptText, /src\/a\.ts/)
    assert.match(acpCalls[2].promptText, /paths only, not file contents/)

    const restored = await group.handle('group-room', { mainSessionId: 'main-1' })
    assert.deepEqual(restored.value.room.members.map(member => member.providerName).sort(), ['agy', 'codex', 'pi'])
    await group.dispose()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
