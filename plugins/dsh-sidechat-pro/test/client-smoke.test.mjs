import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const packageJson = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'))

function loadClient(ReactImpl) {
  const code = readFileSync(resolve(root, 'lib/client.js'), 'utf8')
  let definition
  const window = { __ModuleLoader__: { load(def) { definition = def } } }
  const fn = new Function('window', code + '\n//# sourceURL=dsh-sidechat-pro-client.js')
  fn(window)
  assert.ok(definition, 'client module definition loaded')
  const ReactShim = ReactImpl || {
    Fragment: Symbol('Fragment'),
    createElement: (type, props, ...children) => ({ type, props, children }),
    useCallback: (callback) => callback,
    useEffect: () => {},
    useRef: (value) => ({ current: value }),
    useState: (value) => [value, () => {}],
  }
  const factoryResult = definition.factory((name) => {
    if (name === 'react') return ReactShim
    throw new Error('unexpected client require: ' + name)
  })
  return { definition, factoryResult }
}

function fakeContext() {
  const calls = { slotRegistrations: [], tabDefinitions: [], effects: [], slotInjects: [], injects: [] }
  const ctx = {
    effect(callback, label) { calls.effects.push(label); const dispose = callback(); return typeof dispose === 'function' ? dispose : () => {} },
    inject(dependencies, callback) {
      calls.injects.push(dependencies)
      if (ctx.remote) return callback({ remote: ctx.remote })
      return () => {}
    },
    locale: {
      register() { return () => {} },
      bind() { return (key) => key },
    },
    slots: {
      inject(name, callback) { calls.slotInjects.push(name); const dispose = callback(); return typeof dispose === 'function' ? dispose : () => {} },
      register(definition, component) { calls.slotRegistrations.push({ definition, component }); return () => {} },
    },
    sidebarRightTabs: {
      register(definition) { calls.tabDefinitions.push(definition); return () => {} },
    },
    inputTriggers: {
      registerSource(source) { calls.mentionSource = source; return () => {} },
    },
    sidebarRight: { openResource() {} },
    sessions: {
      list: { getSnapshot: () => ({ byId: {} }) },
      retain() { throw new Error('not used in apply') },
      binding() { return undefined },
      prompt() { return Promise.resolve({ ok: true }) },
    },
    uiWorkspace: { openWorkspace() {} },
    calls,
  }
  return ctx
}

function sideChatApiOf(ctx) {
  const tabBody = ctx.calls.slotRegistrations.find(({ definition }) => (
    definition.name === 'sidebar.right.pane.tab' && definition.key === 'dsh-side-chat-pro'
  ))
  assert.ok(tabBody)
  return tabBody.definition.inject().sideChatApi
}

function composerChainOf(ctx) {
  return ctx.calls.slotRegistrations.find(({ definition }) => definition.name === 'conversation.composer')
}

test('client bundle registers one unified Chat tab, Start entry and assistant action', () => {
  const { definition, factoryResult } = loadClient()
  // The module-loader registration id must equal the package/boot-graph row id.
  assert.equal(definition.id, packageJson.name)
  assert.ok(Array.isArray(factoryResult.inject))
  assert.equal(typeof factoryResult.apply, 'function')
  assert.deepEqual(factoryResult.inject, ['sessions', 'slots', 'locale', 'inputTriggers', 'sidebarRight', 'sidebarRightTabs', 'uiWorkspace'])
  const ctx = fakeContext()
  factoryResult.apply(ctx)
  assert.equal(ctx.calls.tabDefinitions.length, 1)
  const tab = ctx.calls.tabDefinitions.find((item) => item.kind === 'dsh-side-chat-pro')
  assert.ok(tab)
  assert.equal(tab.kind, 'dsh-side-chat-pro')
  assert.equal(tab.guide.length, 1)
  assert.equal(tab.guide[0].order, 40)
  assert.ok(tab.patterns.some((pattern) => pattern.includes('dsh-sidechat-pro')))
  // Group chat is no longer a separate Start entry or sidebar tab kind.
  assert.equal(ctx.calls.tabDefinitions.some((item) => item.kind === 'dsh-side-chat-group'), false)
  const slotNames = ctx.calls.slotRegistrations.map(({ definition }) => definition.name)
  assert.ok(slotNames.includes('sidebar.right.tab.guide.entry'))
  assert.ok(slotNames.includes('sidebar.right.pane.tab'))
  assert.ok(slotNames.includes('dsh-sidechat-pro.conversation'))
  assert.ok(slotNames.includes('conversation.chat.assistant-actions'))
  assert.ok(slotNames.includes('conversation.composer'))
  assert.ok(ctx.calls.slotInjects.includes('conversation.composer'))
  assert.ok(ctx.calls.injects.some((deps) => deps.includes('remote:fileReferences')))
  const assistantAction = ctx.calls.slotRegistrations.find(({ definition }) => definition.name === 'conversation.chat.assistant-actions')
  assert.equal(assistantAction.definition.id, 'dsh-sidechat-pro.send')
  const tabBodies = ctx.calls.slotRegistrations.filter(({ definition }) => definition.name === 'sidebar.right.pane.tab')
  const tabBody = tabBodies.find(({ definition }) => definition.key === 'dsh-side-chat-pro')
  assert.equal(tabBodies.length, 1)
  assert.equal(tabBody.definition.key, 'dsh-side-chat-pro')
  assert.ok(tabBody.definition.children['dsh-sidechat-pro.conversation'])
  // The unified tab receives both direct side-chat and group-chat APIs.
  assert.equal(typeof tabBody.definition.inject().sideChatApi.sessions.retain, 'function')
  assert.equal(typeof tabBody.definition.inject().groupApi.getRoom, 'function')
  assert.equal(typeof tabBody.definition.inject().groupApi.addMember, 'function')
  assert.equal(typeof tabBody.definition.inject().groupApi.setIncludeContext, 'function')
  // The injected faces required by the tab and the assistant action must exist.
  const guideEntries = ctx.calls.slotRegistrations.filter(({ definition }) => definition.name === 'sidebar.right.tab.guide.entry')
  assert.equal(guideEntries.length, 1)
  const guide = guideEntries.find(({ definition }) => definition.key === 'dsh-side-chat-pro')
  assert.equal(typeof guide.definition.inject().openFromGuide, 'function')
  assert.equal(typeof assistantAction.definition.inject('sidechatpro-x').sendToMain, 'function')
  const sideChatApi = sideChatApiOf(ctx)
  assert.equal(typeof sideChatApi.listFiles, 'function')
  assert.equal(typeof sideChatApi.stopSession, 'function')
  assert.equal(typeof sideChatApi.composer.triggerAt, 'function')
  assert.equal(typeof sideChatApi.composer.fileMentionText, 'function')
  assert.ok(ctx.calls.mentionSource)
  assert.equal(ctx.calls.mentionSource.trigger, '@')
  assert.equal(ctx.calls.mentionSource.onPick({
    action: 'pick',
    candidate: { name: 'mock' },
  }).text, '@mock ')
})

test('unified window starts in direct mode with the side pane before any subagent is added', () => {
  const { factoryResult } = loadClient(React)
  const ctx = fakeContext()
  factoryResult.apply(ctx)
  const tabBody = ctx.calls.slotRegistrations.find(({ definition }) => (
    definition.name === 'sidebar.right.pane.tab' && definition.key === 'dsh-side-chat-pro'
  ))
  assert.ok(tabBody)
  const address = 'dsh-resource://dsh-sidechat-pro/session/sidechatpro-test?parent=main-test'
  const tab = {
    id: 'tab-test',
    contentId: address,
    navigation: { address },
    signal: new AbortController().signal,
  }
  const html = renderToStaticMarkup(React.createElement(tabBody.component, {
    useTabInfo: () => ({ tab }),
    SessionProvider: ({ children }) => React.createElement('div', null, children),
    renderSlot: () => null,
    sideChatApi: { sessions: { retain() { throw new Error('SSR must not run effects') } } },
    groupApi: { getRoom() { return new Promise(() => {}) } },
    t: (key) => key,
  }))
  assert.match(html, /data-dsh-sidechat-pro=""/)
  assert.match(html, /data-mode="single"/)
  assert.match(html, /unified\.single\.hint/)
  assert.match(html, /dsh-sidechat-pro-state/)
})

test('client has no separate group message area or group composer', () => {
  const client = readFileSync(resolve(root, 'lib/client.js'), 'utf8')
  assert.doesNotMatch(client, /dsh-sidechat-pro-group-input/)
  assert.doesNotMatch(client, /dsh-sidechat-pro-group-composer/)
  assert.doesNotMatch(client, /dsh-sidechat-pro-group-body/)
  assert.doesNotMatch(client, /createElement\(\s*['"]textarea['"]/)
})

test('sidechat composer overrides the conversation chain only for sidechat sessions', () => {
  const { factoryResult } = loadClient()
  const ctx = fakeContext()
  factoryResult.apply(ctx)
  const chain = composerChainOf(ctx)
  assert.ok(chain)
  assert.equal(chain.definition.name, 'conversation.composer')
  assert.equal(chain.definition.priority, 2)
  assert.equal(chain.definition.locale, 'dshSideChatPro')
  assert.deepEqual(chain.definition.select({
    sessionId: 'sidechatpro-x',
    pendingInteraction: undefined,
  }), { sessionId: 'sidechatpro-x' })
  assert.equal(chain.definition.select({ sessionId: 'main-x', pendingInteraction: undefined }), null)
  assert.equal(chain.definition.select({ sessionId: 'sidechatpro-x', pendingInteraction: {} }), null)
  assert.equal(chain.definition.select({ sessionId: undefined, pendingInteraction: undefined }), null)
})

test('sidechat composer renders a labeled native textarea, send and stop controls', () => {
  const { factoryResult } = loadClient(React)
  const ctx = fakeContext()
  factoryResult.apply(ctx)
  const chain = composerChainOf(ctx)
  const inputState = { draft: '', phase: 'plain', attachmentIds: [], draftRev: 0, occurrences: [], queue: [] }
  const sessionState = { running: true, removed: false, openState: 'open', promptError: null }
  const html = renderToStaticMarkup(React.createElement(chain.component, {
    sessionId: 'sidechatpro-test',
    matched: { sessionId: 'sidechatpro-test' },
    useInput: (selector) => selector(inputState),
    useSession: (selector) => selector(sessionState),
    useAccess: () => true,
    inputActions: {
      setDraft() {},
      submit() {},
      persistDraft() {},
    },
    t: (key) => key,
  }))
  assert.match(html, /<form class="dsh-sidechat-pro-composer"/)
  assert.match(html, /data-composer-session="sidechatpro-test"/)
  assert.match(html, /for="dsh-sidechat-pro-composer-sidechatpro-test-input"/)
  assert.match(html, /<textarea/)
  assert.match(html, /aria-labelledby="dsh-sidechat-pro-composer-sidechatpro-test-label"/)
  assert.match(html, /aria-describedby="dsh-sidechat-pro-composer-sidechatpro-test-hint"/)
  assert.match(html, /aria-expanded="false"/)
  assert.match(html, /composer.hint/)
  assert.match(html, /composer.stop/)
  assert.match(html, /composer.send/)
})

test('composer triggers use front boundaries, quoted file paths, and unambiguous insert text', () => {
  const { factoryResult } = loadClient()
  const ctx = fakeContext()
  factoryResult.apply(ctx)
  const { triggerAt, fileMentionText } = sideChatApiOf(ctx).composer
  assert.deepEqual(triggerAt('@', 1), { kind: '@', start: 0, end: 1, query: '', quoted: false })
  assert.equal(triggerAt('foo@pi', 6), undefined)
  assert.equal(triggerAt('US$10', 5), undefined)
  const mention = 'hello @pi'
  assert.deepEqual(triggerAt(mention, mention.length), { kind: '@', start: 6, end: mention.length, query: 'pi', quoted: false })
  assert.equal(triggerAt('hello @pi ', 11), undefined)
  assert.deepEqual(triggerAt('，@pi', 4), { kind: '@', start: 1, end: 4, query: 'pi', quoted: false })
  const bare = '$src/lib'
  assert.deepEqual(triggerAt(bare, bare.length), { kind: '$', start: 0, end: bare.length, query: 'src/lib', quoted: false })
  const quoted = '$"src/my file'
  assert.deepEqual(triggerAt(quoted, quoted.length), { kind: '$', start: 0, end: quoted.length, query: 'src/my file', quoted: true })
  assert.equal(triggerAt(quoted + '"', quoted.length + 1), undefined)
  assert.equal(fileMentionText('src/app.ts', 'file', false), '$src/app.ts ')
  assert.equal(fileMentionText('src', 'directory', false), '$src/')
  assert.equal(fileMentionText('src/my file.ts', 'file', false), '$"src/my file.ts" ')
  assert.equal(fileMentionText('src/my dir', 'directory', false), '$"src/my dir/')
  assert.equal(fileMentionText('src/lib', 'file', true), '$"src/lib" ')
})

test('composer lists $file candidates through remote.fileReferences for sidechat sessions only', async () => {
  const { factoryResult } = loadClient()
  const ctx = fakeContext()
  const requests = []
  const controller = new AbortController()
  ctx.remote = {
    fileReferences: {
      async list(sessionId, query, signal) {
        requests.push({ sessionId, query, signal })
        return {
          ok: true,
          value: [
            { path: 'src/app.ts', kind: 'file' },
            { path: 'src', kind: 'directory' },
            { path: '' },
            null,
          ],
        }
      },
    },
  }
  factoryResult.apply(ctx)
  const api = sideChatApiOf(ctx)
  const rows = await api.listFiles('sidechatpro-x', 'src', controller.signal)
  assert.deepEqual(rows, [{ path: 'src/app.ts', kind: 'file' }, { path: 'src', kind: 'directory' }])
  assert.deepEqual(requests.map((item) => ({ sessionId: item.sessionId, query: item.query })), [
    { sessionId: 'sidechatpro-x', query: 'src' },
  ])
  assert.equal(requests[0].signal, controller.signal)
  assert.deepEqual(await api.listFiles('main-x', 'src', controller.signal), [])
  assert.equal(requests.length, 1)
  ctx.remote.fileReferences.list = async () => ({ ok: false, error: { message: 'lookup failed' } })
  await assert.rejects(() => api.listFiles('sidechatpro-x', 'src', controller.signal), /lookup failed/)
})

test('composer reports unavailable file candidates when file references are missing', async () => {
  const { factoryResult } = loadClient()
  const ctx = fakeContext()
  factoryResult.apply(ctx)
  const api = sideChatApiOf(ctx)
  await assert.rejects(
    () => api.listFiles('sidechatpro-x', '', new AbortController().signal),
    /unavailable/,
  )
})

test('@ mention candidates include room members and the main session', async () => {
  const { factoryResult } = loadClient(React)
  const ctx = fakeContext()
  factoryResult.apply(ctx)
  const source = ctx.calls.mentionSource
  assert.ok(source)
  const tabBody = ctx.calls.slotRegistrations.find(({ definition }) => (
    definition.name === 'sidebar.right.pane.tab' && definition.key === 'dsh-side-chat-pro'
  ))
  const address = 'dsh-resource://dsh-sidechat-pro/session/sidechatpro-test?parent=main-test'
  const tab = { id: 'tab-test', contentId: address, navigation: { address }, signal: new AbortController().signal }
  renderToStaticMarkup(React.createElement(tabBody.component, {
    useTabInfo: () => ({ tab }),
    SessionProvider: ({ children }) => React.createElement('div', null, children),
    renderSlot: () => null,
    sideChatApi: { sessions: { retain() { throw new Error('SSR must not run effects') } } },
    groupApi: tabBody.definition.inject().groupApi,
    t: (key) => key,
  }))
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (_url, init) => {
    const request = JSON.parse(init.body)
    return new Response(JSON.stringify({
      type: 'server-response',
      rpcId: request.rpcId,
      result: {
        ok: true,
        value: {
          room: {
            mainSessionId: 'main-test',
            members: [{ id: 'm1', providerName: 'codex', alias: 'codex' }],
          },
          availableProviders: [
            { name: 'codex', providerName: 'codex', aliases: ['codex'], compatible: true, acp: true },
            { name: 'pi', providerName: 'pi', aliases: ['pi'], compatible: true, acp: true },
            { name: 'agy', providerName: 'agy', aliases: ['agy', 'antigravity'], compatible: true, acp: true },
            { name: 'spawn', compatible: false },
          ],
        },
      },
    }), { status: 200, headers: { 'content-type': 'application/json' } })
  }
  try {
    const rows = await source.candidates(
      { sessionId: 'sidechatpro-test' },
      { query: '', signal: new AbortController().signal },
    )
    assert.deepEqual(rows.map(row => row.name), ['codex', 'pi', 'agy', 'mention.main.name'])
    assert.deepEqual(rows.map(row => row.value), ['member:m1', 'provider:pi', 'provider:agy', 'main'])
    assert.equal(rows.find(row => row.name === 'pi').description, 'ACP · mention.provider.add')
    assert.equal(typeof rows.find(row => row.name === 'codex').icon, 'function')
    const codexIcon = rows.find(row => row.name === 'codex').icon({ size: 14 })
    assert.equal(codexIcon.type, 'span')
    assert.match(codexIcon.props.style.WebkitMaskImage || codexIcon.props.style.maskImage, /^url\("data:image\/png;base64,/)
    assert.equal(codexIcon.props.style.backgroundColor, 'currentColor')
    const agyIcon = rows.find(row => row.name === 'agy').icon({ size: 14 })
    assert.equal(agyIcon.type, 'img')
    assert.match(agyIcon.props.src, /^data:image\/svg\+xml;base64,/)
    const filtered = await source.candidates(
      { sessionId: 'sidechatpro-test' },
      { query: 'main', signal: new AbortController().signal },
    )
    assert.deepEqual(filtered.map(row => row.value), ['main'])
    const providerRows = await source.candidates(
      { sessionId: 'sidechatpro-test' },
      { query: 'pi', signal: new AbortController().signal },
    )
    assert.deepEqual(providerRows.map(row => row.value), ['provider:pi'])
    assert.equal(source.onPick({
      action: 'pick',
      session: { sessionId: 'sidechatpro-test' },
      candidate: { name: 'pi', value: 'provider:pi' },
    }).text, '@pi ')
  } finally {
    globalThis.fetch = originalFetch
  }
})
