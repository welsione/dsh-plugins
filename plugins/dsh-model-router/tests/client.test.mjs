// dsh-model-router — client bundle compatibility tests.
//
// The client bundle is evaluated with a minimal module-loader + React stub so
// the tests can run without a DSH host or a browser. They cover the icon
// fallback across the DSH compatibility matrix: 0.1.5 exports
// IconChevron*Outline14, 0.2+ exports IconChevron*OutlineRegular, and a missing
// export must never reach React.createElement as undefined.
import { readFileSync } from 'node:fs'
import test from 'node:test'
import assert from 'node:assert/strict'

const clientSource = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')

function createReactStub() {
  return {
    createElement(type, props, ...children) {
      return { type, props: props ?? null, children }
    },
    useState(initial) {
      return [typeof initial === 'function' ? initial() : initial, () => {}]
    },
    useRef(initial) {
      return { current: initial }
    },
    useId() {
      return 'test-id'
    },
    useCallback(fn) {
      return fn
    },
    useEffect() {},
    useSyncExternalStore(_subscribe, getSnapshot) {
      return getSnapshot()
    },
  }
}

function loadClient(primitives) {
  let registration
  const window = { __ModuleLoader__: { load(value) { registration = value } } }
  new Function('window', clientSource)(window)
  assert.ok(registration, 'client bundle registers with the module loader')
  const react = createReactStub()
  const module = registration.factory((specifier) => {
    if (specifier === 'react') return react
    if (specifier === '@deepseek-ai/dsh-client-ui-primitives') return primitives
    throw new Error(`unexpected client require: ${specifier}`)
  })
  return { registration, react, module }
}

function mountModelSlot(module, react) {
  const slots = new Map()
  const scope = {
    modelDirectories: { directoryFor() { return undefined } },
    sessions: { subagentAddress() { return undefined } },
    slots: {
      inject(_name, callback) { return callback() },
      register(meta, component) {
        slots.set(meta.name, { meta, component })
        return () => {}
      },
    },
  }
  const ctx = {
    inject(deps, callback) {
      if (Array.isArray(deps) && deps.includes('slots') && typeof callback === 'function') callback(scope)
      return () => {}
    },
    effect(fn) {
      const dispose = fn()
      return typeof dispose === 'function' ? dispose : () => {}
    },
  }
  const previousDocument = globalThis.document
  globalThis.document = {
    createElement() { return {} },
    head: { appendChild() {} },
  }
  try {
    module.apply(ctx)
  } finally {
    if (previousDocument === undefined) delete globalThis.document
    else globalThis.document = previousDocument
  }
  const slot = slots.get('conversation.input.model')
  assert.ok(slot, 'conversation.input.model slot is registered')
  const outer = slot.component({
    available: false,
    directory: null,
    load: undefined,
    select: undefined,
    sessionId: 's1',
  })
  // The slot wrapper returns <PackageSelect {...props} />; render one level so
  // its element tree (including the chevron icon element) is inspectable.
  return typeof outer.type === 'function' ? outer.type(outer.props) : outer
}

function collectElements(node, out = []) {
  if (Array.isArray(node)) {
    for (const child of node) collectElements(child, out)
    return out
  }
  if (node === null || typeof node !== 'object') return out
  if ('type' in node) out.push(node)
  if (node.children) collectElements(node.children, out)
  return out
}

function assertNoInvalidElements(tree) {
  for (const element of collectElements(tree)) {
    assert.ok(
      (typeof element.type === 'string' && element.type !== '') || typeof element.type === 'function',
      `element type must be defined, got ${String(element.type)}`,
    )
  }
}

test('client bundle uses the 0.1.5 chevron exports when only Outline14 exists', () => {
  const OldChevron = function OldChevron() {}
  const { module, react } = loadClient({ IconChevronDownOutline14: OldChevron, IconChevronUpOutline14: OldChevron })
  const tree = mountModelSlot(module, react)
  assertNoInvalidElements(tree)
  assert.ok(collectElements(tree).some((element) => element.type === OldChevron))
})

test('client bundle uses the 0.2+ chevron exports when only OutlineRegular exists', () => {
  const NewChevron = function NewChevron() {}
  const { module, react } = loadClient({ IconChevronDownOutlineRegular: NewChevron, IconChevronUpOutlineRegular: NewChevron })
  const tree = mountModelSlot(module, react)
  assertNoInvalidElements(tree)
  assert.ok(collectElements(tree).some((element) => element.type === NewChevron))
})

test('client bundle falls back to a local SVG when no host chevron export exists', () => {
  const { module, react } = loadClient({})
  const tree = mountModelSlot(module, react)
  assertNoInvalidElements(tree)
  const elements = collectElements(tree)
  const fallback = elements.find((element) => typeof element.type === 'function')
  assert.ok(fallback, 'fallback chevron component is rendered')
  const rendered = fallback.type(fallback.props)
  assert.equal(rendered.type, 'svg')
})
