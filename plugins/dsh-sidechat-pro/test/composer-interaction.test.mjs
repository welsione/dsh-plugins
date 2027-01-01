import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const clientCode = readFileSync(resolve(root, 'lib/client.js'), 'utf8')

function sameDeps(left, right) {
  if (left === undefined || right === undefined) return false
  if (left.length !== right.length) return false
  for (let index = 0; index < left.length; index += 1) {
    if (!Object.is(left[index], right[index])) return false
  }
  return true
}

function createHookRuntime() {
  const state = {
    component: null,
    props: null,
    slots: [],
    hookIndex: 0,
    pendingEffects: [],
    tree: null,
    scheduled: false,
  }
  const textarea = {
    value: '',
    selectionStart: 0,
    selectionEnd: 0,
    focus() {},
    setSelectionRange(start, end) {
      this.selectionStart = start
      this.selectionEnd = end
    },
  }

  function scheduleRender() {
    if (state.scheduled) return
    state.scheduled = true
    queueMicrotask(() => {
      state.scheduled = false
      if (state.component === null) return
      renderNow()
    })
  }

  function attachRefs(node) {
    if (node === null || node === undefined || typeof node !== 'object') return
    if (Array.isArray(node)) {
      for (const child of node) attachRefs(child)
      return
    }
    if (node.type === 'textarea') {
      textarea.value = typeof node.props.value === 'string' ? node.props.value : ''
      if (node.props.ref && typeof node.props.ref === 'object') node.props.ref.current = textarea
    }
    if (node.children) {
      for (const child of node.children) attachRefs(child)
    }
  }

  function runEffect(pending) {
    const slot = pending.slot
    if (slot.deps !== undefined && sameDeps(slot.deps, pending.deps)) return
    if (typeof slot.cleanup === 'function') {
      const cleanup = slot.cleanup
      slot.cleanup = undefined
      cleanup()
    }
    slot.deps = pending.deps
    const cleanup = pending.effect()
    slot.cleanup = typeof cleanup === 'function' ? cleanup : undefined
  }

  function renderNow() {
    state.hookIndex = 0
    state.pendingEffects = []
    const tree = state.component(state.props)
    state.tree = tree
    attachRefs(tree)
    for (const pending of state.pendingEffects) runEffect(pending)
  }

  function slotAt(create) {
    const index = state.hookIndex
    state.hookIndex += 1
    if (state.slots.length <= index) state.slots[index] = create()
    return state.slots[index]
  }

  const React = {
    Fragment: Symbol('Fragment'),
    createElement(type, props, ...children) {
      return { type, props: props || {}, children }
    },
    useState(initial) {
      const slot = slotAt(() => ({ value: typeof initial === 'function' ? initial() : initial }))
      if (typeof slot.setter !== 'function') {
        slot.setter = (next) => {
          const value = typeof next === 'function' ? next(slot.value) : next
          if (Object.is(value, slot.value)) return
          slot.value = value
          scheduleRender()
        }
      }
      return [slot.value, slot.setter]
    },
    useRef(initial) {
      return slotAt(() => ({ current: initial }))
    },
    useMemo(factory, deps) {
      const slot = slotAt(() => ({ deps: undefined, value: undefined, initialized: false }))
      if (!slot.initialized || !sameDeps(slot.deps, deps)) {
        slot.value = factory()
        slot.deps = deps
        slot.initialized = true
      }
      return slot.value
    },
    useCallback(callback, deps) {
      const slot = slotAt(() => ({ deps: undefined, value: undefined, initialized: false }))
      if (!slot.initialized || !sameDeps(slot.deps, deps)) {
        slot.value = callback
        slot.deps = deps
        slot.initialized = true
      }
      return slot.value
    },
    useEffect(effect, deps) {
      const slot = slotAt(() => ({}))
      state.pendingEffects.push({ slot, effect, deps })
    },
    useLayoutEffect(effect, deps) {
      const slot = slotAt(() => ({}))
      state.pendingEffects.push({ slot, effect, deps })
    },
  }

  return {
    React,
    textarea,
    scheduleRender,
    mount(component, props) {
      state.component = component
      state.props = props
      renderNow()
    },
    unmount() {
      state.component = null
      for (const slot of state.slots) {
        if (slot && typeof slot.cleanup === 'function') {
          const cleanup = slot.cleanup
          slot.cleanup = undefined
          cleanup()
        }
      }
    },
    get tree() {
      return state.tree
    },
  }
}

function flattenNodes(rootNode) {
  const out = []
  function visit(value) {
    if (value === null || value === undefined || value === false || value === true) return
    if (Array.isArray(value)) {
      for (const child of value) visit(child)
      return
    }
    if (typeof value !== 'object') return
    out.push(value)
    if (value.children) {
      for (const child of value.children) visit(child)
    }
  }
  visit(rootNode)
  return out
}

function nodeText(value) {
  if (value === null || value === undefined || value === false || value === true) return ''
  if (typeof value === 'string' || typeof value === 'number') return String(value)
  if (Array.isArray(value)) return value.map(nodeText).join('')
  if (typeof value === 'object') return (value.children || []).map(nodeText).join('')
  return ''
}

function createClient(remote) {
  const calls = { slotRegistrations: [], injects: [] }
  let cancelSession = () => {}
  const ctx = {
    effect(callback) {
      const dispose = callback()
      return typeof dispose === 'function' ? dispose : () => {}
    },
    inject(dependencies, callback) {
      calls.injects.push(dependencies)
      if (remote) return callback({ remote })
      return () => {}
    },
    locale: {
      register() { return () => {} },
      bind() { return (key) => key },
    },
    slots: {
      inject(name, callback) {
        const dispose = callback()
        return typeof dispose === 'function' ? dispose : () => {}
      },
      register(definition, component) {
        calls.slotRegistrations.push({ definition, component })
        return () => {}
      },
    },
    sidebarRightTabs: { register() { return () => {} } },
    inputTriggers: { registerSource() { return () => {} } },
    sidebarRight: { openResource() {} },
    sessions: {
      list: { getSnapshot: () => ({ byId: { 'sidechatpro-test': { parentId: 'main-test' } } }) },
      retain() { throw new Error('not used') },
      binding() { return undefined },
      scope() {
        return {
          get(name) {
            return name === 'conversation' ? { cancel: async () => { cancelSession() } } : undefined
          },
        }
      },
    },
    uiWorkspace: { openWorkspace() {} },
    calls,
  }
  let definition
  const window = { __ModuleLoader__: { load(value) { definition = value } } }
  new Function('window', clientCode + String.fromCharCode(10) + '//# sourceURL=composer-interaction-client.js')(window)
  const hooks = createHookRuntime()
  const factoryResult = definition.factory((name) => {
    if (name === 'react') return hooks.React
    throw new Error('unexpected require: ' + name)
  })
  factoryResult.apply(ctx)
  const chain = calls.slotRegistrations.find(({ definition: entry }) => entry.name === 'conversation.composer')
  assert.ok(chain, 'composer chain registered')
  return {
    component: chain.component,
    hooks,
    onCancel(callback) { cancelSession = callback },
  }
}

function mountComposer(options = {}) {
  const client = createClient(options.remote)
  const inputState = {
    draft: options.draft || '',
    phase: 'plain',
    attachmentIds: [],
    draftRev: 0,
    occurrences: [],
    queue: [],
  }
  const sessionState = {
    running: options.running === true,
    removed: false,
    openState: 'open',
    promptError: null,
  }
  const counts = { submits: 0, persists: 0, stops: 0 }
  const actions = {
    setDraft(value) {
      inputState.draft = value
      client.hooks.scheduleRender()
    },
    submit() { counts.submits += 1 },
    persistDraft() { counts.persists += 1 },
  }
  client.onCancel(() => { counts.stops += 1 })
  client.hooks.mount(client.component, {
    sessionId: 'sidechatpro-test',
    matched: { sessionId: 'sidechatpro-test' },
    useInput: (selector) => selector(inputState),
    useSession: (selector) => selector(sessionState),
    useAccess: () => true,
    inputActions: actions,
    t: (key) => key,
  })
  return { hooks: client.hooks, inputState, sessionState, counts, actions }
}

async function flushMicrotasks(rounds = 24) {
  for (let index = 0; index < rounds; index += 1) {
    await Promise.resolve()
  }
}

async function wait(ms = 120) {
  await new Promise((resolve) => setTimeout(resolve, ms))
  await flushMicrotasks()
}

function currentTextarea(hooks) {
  const nodes = flattenNodes(hooks.tree).filter((node) => node.type === 'textarea')
  assert.equal(nodes.length, 1)
  return nodes[0]
}

function optionsOf(hooks) {
  return flattenNodes(hooks.tree).filter((node) => node.props && node.props.role === 'option')
}

async function focusTextarea(hooks) {
  const textareaNode = currentTextarea(hooks)
  hooks.textarea.selectionStart = hooks.textarea.value.length
  hooks.textarea.selectionEnd = hooks.textarea.value.length
  textareaNode.props.onFocus({ currentTarget: hooks.textarea })
  await flushMicrotasks()
}

async function typeText(hooks, value, caret = value.length) {
  const textareaNode = currentTextarea(hooks)
  hooks.textarea.value = value
  hooks.textarea.selectionStart = caret
  hooks.textarea.selectionEnd = caret
  textareaNode.props.onChange({ target: { value, selectionStart: caret, selectionEnd: caret } })
  await flushMicrotasks()
}

async function pressKey(hooks, key, options = {}) {
  const textareaNode = currentTextarea(hooks)
  let prevented = false
  const nativeEvent = {
    isComposing: options.isComposing === true,
    keyCode: options.nativeKeyCode || 0,
  }
  const event = {
    key,
    shiftKey: options.shiftKey === true,
    altKey: options.altKey === true,
    metaKey: false,
    ctrlKey: false,
    keyCode: options.keyCode || 0,
    nativeEvent,
    preventDefault() { prevented = true },
  }
  textareaNode.props.onKeyDown(event)
  await flushMicrotasks()
  return prevented
}

function mockGroupFetch() {
  const originalFetch = globalThis.fetch
  const addMemberCalls = []
  const room = {
    mainSessionId: 'main-test',
    members: [{ id: 'm1', providerName: 'codex', alias: 'codex' }],
    includeMainContext: false,
  }
  const availableProviders = [
    { name: 'codex', providerName: 'codex', aliases: ['codex'], compatible: true, acp: true },
    { name: 'pi', providerName: 'pi', aliases: ['pi'], compatible: true, acp: true },
    { name: 'agy', providerName: 'agy', aliases: ['agy', 'antigravity'], compatible: true, acp: true },
    { name: 'spawn', compatible: false },
  ]
  globalThis.fetch = async (url, init) => {
    const request = JSON.parse(init.body)
    const method = String(url).split('/').pop()
    let value
    if (method === 'group-add-member') {
      addMemberCalls.push(request.payload)
      value = {
        room: {
          ...room,
          members: [...room.members, { id: 'm2', providerName: request.payload.providerName, alias: request.payload.providerName }],
        },
        availableProviders,
      }
    } else {
      value = { room, availableProviders }
    }
    return {
      ok: true,
      status: 200,
      async json() {
        return {
          type: 'server-response',
          rpcId: request.rpcId,
          result: { ok: true, value },
        }
      },
    }
  }
  return {
    addMemberCalls,
    restore() { globalThis.fetch = originalFetch },
  }
}

test('sidechat composer opens $ file candidates, drills directories, inserts paths and submits', async () => {
  const requests = []
  const remote = {
    fileReferences: {
      async list(sessionId, query) {
        requests.push({ sessionId, query })
        const value = query === ''
          ? [{ path: 'src', kind: 'directory' }, { path: 'README.md', kind: 'file' }]
          : query === 'src/'
            ? [{ path: 'src/app.ts', kind: 'file' }]
            : []
        return { ok: true, value }
      },
    },
  }
  const mounted = mountComposer({ remote, running: true })
  try {
    await flushMicrotasks()
    await focusTextarea(mounted.hooks)
    await typeText(mounted.hooks, '$')
    const stopButton = flattenNodes(mounted.hooks.tree).find((node) => (
      node.type === 'button' && node.props['aria-label'] === 'composer.stop'
    ))
    assert.ok(stopButton, 'Stop control is present while running')
    stopButton.props.onClick()
    await flushMicrotasks()
    assert.equal(mounted.counts.stops, 1)

    await wait(120)
    assert.equal(currentTextarea(mounted.hooks).props['aria-expanded'], 'true')
    let options = optionsOf(mounted.hooks)
    assert.equal(options.length, 2)
    assert.ok(nodeText(options[0]).includes('src'))
    assert.ok(nodeText(options[0]).includes('composer.directory'))
    assert.ok(nodeText(options[1]).includes('README.md'))

    assert.equal(await pressKey(mounted.hooks, 'Enter'), true)
    assert.equal(mounted.inputState.draft, '$src/')
    await wait(120)
    options = optionsOf(mounted.hooks)
    assert.equal(options.length, 1)
    assert.ok(nodeText(options[0]).includes('src/app.ts'))

    assert.equal(await pressKey(mounted.hooks, 'Enter'), true)
    assert.equal(mounted.inputState.draft, '$src/app.ts ')
    assert.equal(currentTextarea(mounted.hooks).props['aria-expanded'], 'false')
    assert.equal(optionsOf(mounted.hooks).length, 0)

    const submitsBefore = mounted.counts.submits
    assert.equal(await pressKey(mounted.hooks, 'Enter'), true)
    assert.equal(mounted.counts.submits, submitsBefore + 1)
    assert.deepEqual(requests.map((item) => item.query), ['', 'src/'])
    assert.ok(requests.every((item) => item.sessionId === 'sidechatpro-test'))
  } finally {
    mounted.hooks.unmount()
  }
})

test('sidechat composer does not submit while an IME composition Enter is active', async () => {
  const mounted = mountComposer()
  try {
    await flushMicrotasks()
    await focusTextarea(mounted.hooks)
    await typeText(mounted.hooks, '你好')
    assert.equal(await pressKey(mounted.hooks, 'Enter', { isComposing: true }), false)
    assert.equal(mounted.counts.submits, 0)
    assert.equal(await pressKey(mounted.hooks, 'Enter', { nativeKeyCode: 229 }), false)
    assert.equal(mounted.counts.submits, 0)
    assert.equal(await pressKey(mounted.hooks, 'Enter', { keyCode: 229 }), false)
    assert.equal(mounted.counts.submits, 0)
    assert.equal(await pressKey(mounted.hooks, 'Enter'), true)
    assert.equal(mounted.counts.submits, 1)
    assert.equal(await pressKey(mounted.hooks, 'Enter', { shiftKey: true }), false)
    assert.equal(mounted.counts.submits, 1)
  } finally {
    mounted.hooks.unmount()
  }
})

test('sidechat composer @ menu lists only agents and main, then adds the picked provider', async () => {
  const mock = mockGroupFetch()
  const mounted = mountComposer()
  try {
    await flushMicrotasks()
    await focusTextarea(mounted.hooks)
    await typeText(mounted.hooks, '@')
    await wait(120)
    const options = optionsOf(mounted.hooks)
    assert.equal(options.length, 4)
    const texts = options.map(nodeText)
    assert.ok(texts.some((text) => text.includes('codex')))
    assert.ok(texts.some((text) => text.includes('pi')))
    assert.ok(texts.some((text) => text.includes('agy')))
    assert.ok(texts.some((text) => text.includes('mention.main.label')))
    assert.ok(!texts.some((text) => text.includes('reference') || text.includes('session') || text.includes('plugin')))

    const piIndex = texts.findIndex((text) => text.includes('pi'))
    assert.ok(piIndex >= 0)
    let selectedIndex = options.findIndex((node) => node.props['aria-selected'] === 'true')
    assert.equal(selectedIndex, 0)
    while (selectedIndex !== piIndex) {
      await pressKey(mounted.hooks, 'ArrowDown')
      selectedIndex = optionsOf(mounted.hooks).findIndex((node) => node.props['aria-selected'] === 'true')
    }
    assert.equal(await pressKey(mounted.hooks, 'Enter'), true)
    await flushMicrotasks()
    await wait(30)
    assert.equal(mounted.inputState.draft, '@pi ')
    assert.equal(mounted.hooks.textarea.value, '@pi ')
    assert.equal(optionsOf(mounted.hooks).length, 0)
    assert.ok(mock.addMemberCalls.some((payload) => payload && payload.providerName === 'pi'))
    assert.ok(mock.addMemberCalls.every((payload) => payload && payload.mainSessionId === 'main-test'))
  } finally {
    mock.restore()
    mounted.hooks.unmount()
  }
})
