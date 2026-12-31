import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

function loadClient() {
  const code = readFileSync(resolve(root, 'lib/client.js'), 'utf8')
  let definition
  const window = { __ModuleLoader__: { load(def) { definition = def } } }
  const fn = new Function('window', code + '\n//# sourceURL=dsh-sidechat-pro-client.js')
  fn(window)
  assert.ok(definition, 'client module definition loaded')
  const React = {
    Fragment: Symbol('Fragment'),
    createElement: (type, props, ...children) => ({ type, props, children }),
    useCallback: (callback) => callback,
    useEffect: () => {},
    useState: (value) => [value, () => {}],
  }
  const factoryResult = definition.factory((name) => {
    if (name === 'react') return React
    throw new Error('unexpected client require: ' + name)
  })
  return { definition, factoryResult }
}

function fakeContext() {
  const calls = { slotRegistrations: [], tabDefinitions: [], effects: [], slotInjects: [] }
  const ctx = {
    effect(callback, label) { calls.effects.push(label); const dispose = callback(); return typeof dispose === 'function' ? dispose : () => {} },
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

test('client bundle registers native Chat tab, Start entry and assistant action', () => {
  const { definition, factoryResult } = loadClient()
  assert.equal(definition.id, 'dsh-side-chat-pro')
  assert.ok(Array.isArray(factoryResult.inject))
  assert.equal(typeof factoryResult.apply, 'function')
  assert.deepEqual(factoryResult.inject, ['sessions', 'slots', 'locale', 'sidebarRight', 'sidebarRightTabs', 'uiWorkspace'])
  const ctx = fakeContext()
  factoryResult.apply(ctx)
  assert.equal(ctx.calls.tabDefinitions.length, 1)
  const tab = ctx.calls.tabDefinitions[0]
  assert.equal(tab.kind, 'dsh-side-chat-pro')
  assert.equal(tab.guide.length, 1)
  assert.equal(tab.guide[0].order, 40)
  assert.ok(tab.patterns.some((pattern) => pattern.includes('dsh-sidechat-pro')))
  const slotNames = ctx.calls.slotRegistrations.map(({ definition }) => definition.name)
  assert.ok(slotNames.includes('sidebar.right.tab.guide.entry'))
  assert.ok(slotNames.includes('sidebar.right.pane.tab'))
  assert.ok(slotNames.includes('dsh-sidechat-pro.conversation'))
  assert.ok(slotNames.includes('conversation.chat.assistant-actions'))
  const assistantAction = ctx.calls.slotRegistrations.find(({ definition }) => definition.name === 'conversation.chat.assistant-actions')
  assert.equal(assistantAction.definition.id, 'dsh-sidechat-pro.send')
  const tabBody = ctx.calls.slotRegistrations.find(({ definition }) => definition.name === 'sidebar.right.pane.tab')
  assert.equal(tabBody.definition.key, 'dsh-side-chat-pro')
  assert.ok(tabBody.definition.children['dsh-sidechat-pro.conversation'])
  // The injected faces required by the tab and the assistant action must exist.
  const guide = ctx.calls.slotRegistrations.find(({ definition }) => definition.name === 'sidebar.right.tab.guide.entry')
  assert.equal(typeof guide.definition.inject().openFromGuide, 'function')
  assert.equal(typeof assistantAction.definition.inject('sidechatpro-x').sendToMain, 'function')
})
