import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apply } from '../lib/index.js'

test('side session model calls with group members become native group replies', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-sidechat-route-'))
  try {
    writeFileSync(join(dir, 'sidechat-pro-rooms.json'), JSON.stringify({
      version: 1,
      rooms: {
        'main-1': {
          id: 'sidegroup-test',
          kind: 'group',
          mainSessionId: 'main-1',
          createdAt: 1,
          updatedAt: 1,
          members: [{ id: 'member-1', providerName: 'mock', alias: 'mock', createdAt: 1 }],
          messages: [],
          runs: [],
          turns: [],
          includeMainContext: false,
        },
      },
    }))
    const calls = []
    const providers = new Map([['mock', { name: 'mock', start: async () => { throw new Error('unused') } }]])
    const subagents = {
      providers,
      getProvider(name) { return providers.get(name) },
      async startActivation(spec) {
        calls.push(spec)
        return {
          childId: 'child-mock',
          name: 'mock',
          result: Promise.resolve({ output: [{ type: 'text', text: 'member reply' }], stopReason: 'completed' }),
          dispose: async () => {},
        }
      },
    }
    const side = { id: 'sidechatpro-side-1', header: { id: 'sidechatpro-side-1', origin: 'side', parentSession: 'main-1' } }
    const main = {
      id: 'main-1',
      header: { id: 'main-1', origin: 'primary' },
      seq: 1,
      deriveMessages() { return [{ role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'main' }] }] },
    }
    let originalCalls = 0
    const disposers = []
    const eventHandlers = new Map()
    const ctx = {
      logger: { warn() {} },
      effect(fn) { const dispose = fn(); if (typeof dispose === 'function') disposers.push(dispose) },
      on(name, handler) {
        eventHandlers.set(name, handler)
        return () => { eventHandlers.delete(name) }
      },
      inject(names, callback) {
        callback({
          effect(fn) { const dispose = fn(); if (typeof dispose === 'function') disposers.push(dispose) },
          webServer: { register() { return () => {} } },
        })
      },
      get(name) {
        if (name === 'profileContext') return { dir }
        if (name === 'subagents') return subagents
        return undefined
      },
      sessions: {
        get(id) {
          if (id === 'main-1') return main
          if (id === 'sidechatpro-side-1') return side
          return undefined
        },
      },
      agents: { get(id) { return id === 'main-1' || id === 'sidechatpro-side-1' ? { id } : undefined } },
      sessionPersistence: { stat: async () => ({ header: side.header }), list: async () => [] },
      llm: {
        prepareCall: async () => ({
          stream: () => (async function* () {
            originalCalls += 1
            yield { type: 'block-start', index: 0, blockType: 'text' }
            yield { type: 'text-delta', index: 0, text: 'side llm reply' }
            yield { type: 'block-end', index: 0, block: { type: 'text', text: 'side llm reply' } }
            yield { type: 'finish', reason: { kind: 'stop' } }
          })(),
        }),
      },
    }
    apply(ctx)

    const preStep = eventHandlers.get('agent/pre-step')
    assert.equal(typeof preStep, 'function')
    const canonicalMessages = [
      { role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: '@[Main](dsh-session:main-1) check' }] },
    ]
    let preStepNextCalls = 0
    const isolated = await preStep(
      { agent: { id: 'sidechatpro-side-1' }, messages: canonicalMessages },
      async () => {
        preStepNextCalls += 1
        return { kind: 'enter', messages: [{ role: 'user', content: [] }] }
      },
    )
    assert.equal(preStepNextCalls, 0)
    assert.equal(isolated.kind, 'enter')
    assert.equal(isolated.messages, canonicalMessages)

    const regularSideMessages = [
      { role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'ordinary sidechat message' }] },
    ]
    const regularSide = await preStep(
      { agent: { id: 'sidechatpro-side-1' }, messages: regularSideMessages },
      async () => {
        preStepNextCalls += 1
        return { kind: 'enter', messages: ['from-next'] }
      },
    )
    assert.equal(preStepNextCalls, 1)
    assert.deepEqual(regularSide, { kind: 'enter', messages: ['from-next'] })

    const mainMessages = [
      { role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: '@[Main](dsh-session:main-1)' }] },
    ]
    const mainPassed = await preStep(
      { agent: { id: 'main-1' }, messages: mainMessages },
      async () => {
        preStepNextCalls += 1
        return { kind: 'enter', messages: ['main-next'] }
      },
    )
    assert.equal(preStepNextCalls, 2)
    assert.deepEqual(mainPassed, { kind: 'enter', messages: ['main-next'] })

    const prepared = await ctx.llm.prepareCall({}, new AbortController().signal)
    const chunks = []
    for await (const chunk of prepared.stream({
      provider: 'p',
      model: 'm',
      sessionId: 'sidechatpro-side-1',
      messages: [
        { role: 'system', content: [{ type: 'text', text: 'system' }] },
        { role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'please compare' }] },
        { role: 'user', source: { kind: 'runtime-context' }, content: [{ type: 'text', text: 'runtime' }] },
      ],
    })) chunks.push(chunk)
    assert.equal(originalCalls, 0)
    const text = chunks.filter(chunk => chunk.type === 'text-delta').map(chunk => chunk.text).join('')
    assert.match(text, /\*\*mock\*\*/)
    assert.match(text, /member reply/)
    assert.deepEqual(chunks.at(-1), { type: 'finish', reason: { kind: 'stop' } })
    assert.equal(calls.length, 1)
    assert.equal(calls[0].provider, 'mock')
    assert.equal(calls[0].delivery, 'caller')
    assert.equal(calls[0].parent.id, 'main-1')
    assert.match(calls[0].prompt[0].text, /please compare/)

    const callStream = async (messages) => {
      const collected = []
      for await (const chunk of prepared.stream({
        provider: 'p',
        model: 'm',
        sessionId: 'sidechatpro-side-1',
        messages,
      })) collected.push(chunk)
      return {
        chunks: collected,
        text: collected.filter(chunk => chunk.type === 'text-delta').map(chunk => chunk.text).join(''),
      }
    }

    const expanded = await callStream([
      { role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: '@mock check' }] },
      { role: 'user', source: { kind: 'session-reference' }, content: [{ type: 'text', text: '## Referenced sessions' }] },
    ])
    assert.match(expanded.text, /@会话/)
    assert.match(expanded.text, /@main/)
    assert.equal(originalCalls, 0)
    assert.equal(calls.length, 1)
    assert.deepEqual(expanded.chunks.at(-1), { type: 'finish', reason: { kind: 'stop' } })

    const rawCanonical = await callStream([
      { role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: '@mock check @[Main](dsh-session:main-1)' }] },
    ])
    assert.match(rawCanonical.text, /@会话/)
    assert.equal(originalCalls, 0)
    assert.equal(calls.length, 1)

    const unclosed = await callStream([
      { role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: '@mock check $"docs/a b.md' }] },
    ])
    assert.match(unclosed.text, /双引号未闭合/)
    assert.equal(originalCalls, 0)
    assert.equal(calls.length, 1)

    const history = await callStream([
      { role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'first' }] },
      { role: 'user', source: { kind: 'session-reference' }, content: [{ type: 'text', text: 'old reference' }] },
      { role: 'assistant', content: [{ type: 'text', text: 'first answer' }] },
      { role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'please compare again' }] },
    ])
    assert.match(history.text, /\*\*mock\*\*/)
    assert.match(history.text, /member reply/)
    assert.equal(originalCalls, 0)
    assert.equal(calls.length, 2)
    assert.match(calls[1].prompt[0].text, /please compare again/)

    for (const dispose of disposers.reverse()) await dispose()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
