import test from 'node:test'
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { join } from 'node:path'
import React from 'react'
import * as ReactDOM from 'react-dom'
import * as ReactDOMClient from 'react-dom/client'
import * as ReactJSXRuntime from 'react/jsx-runtime'

/** Load lib/client.js through a minimal window.__ModuleLoader__ capture. */
async function loadClientModule({ fresh = true } = {}) {
  if (fresh) delete globalThis.__dsh_subagent_commands_faces__
  let captured
  const previous = globalThis.window
  globalThis.window = { __ModuleLoader__: { load(definition) { captured = definition } } }
  try {
    const moduleUrl = pathToFileURL(join(import.meta.dirname, '..', 'lib', 'client.js')).href
    await import(`${moduleUrl}?client-test=${Date.now()}-${Math.random()}`)
  } finally {
    if (previous === undefined) delete globalThis.window
    else globalThis.window = previous
  }
  assert.ok(captured, 'client entry should call window.__ModuleLoader__.load')
  const requested = []
  const module = captured.factory((request) => {
    requested.push(request)
    if (request === 'react') return React
    if (request === 'react/jsx-runtime') return ReactJSXRuntime
    if (request === 'react-dom') return ReactDOM
    if (request === 'react-dom/client') return ReactDOMClient
    throw new Error(`unexpected request ${request}`)
  })
  return { captured, module, React, requested }
}

function createClientContext(rows) {
  let locale = 'zh'
  let localeRevision = 0
  const localeListeners = new Set()
  const dictionaries = new Map()
  const cleanups = []
  const slotRegistrations = []
  const activities = []
  const originalCandidates = async () => rows
  const commandUi = { candidates: originalCandidates }
  const slots = {
    inject(_name, callback) { return callback() },
    register(options, component) {
      slotRegistrations.push({ options, component })
      return () => {}
    },
  }
  const ctx = {
    locale: {
      register(namespace, dicts) {
        dictionaries.set(namespace, dicts)
        return () => dictionaries.delete(namespace)
      },
      bind(namespace) {
        return (key) => dictionaries.get(namespace)?.[locale]?.[key] ?? key
      },
      getSnapshot() {
        return { active: locale, locales: [], revision: localeRevision }
      },
      subscribe(listener) {
        localeListeners.add(listener)
        return () => localeListeners.delete(listener)
      },
    },
    commandUi,
    slots,
    inject(deps, callback) {
      if (!deps.includes('sessionPanelActivities')) return
      const scope = {
        sessionPanelActivities: {
          register(activity) {
            activities.push(activity)
            return () => {
              const index = activities.indexOf(activity)
              if (index >= 0) activities.splice(index, 1)
            }
          },
        },
        effect(fn) {
          const cleanup = fn()
          if (typeof cleanup === 'function') cleanups.push(cleanup)
          return cleanup
        },
      }
      callback(scope)
    },
    effect(fn) {
      const cleanup = fn()
      if (typeof cleanup === 'function') cleanups.push(cleanup)
      return cleanup
    },
  }
  return {
    ctx, commandUi, slots, slotRegistrations, activities, originalCandidates, cleanups,
    setLocale: (next) => {
      locale = next
      localeRevision += 1
      for (const listener of [...localeListeners]) listener()
    },
  }
}

test('client module registers the expected loader id and service injection', async () => {
  const { captured, module } = await loadClientModule()
  assert.equal(captured.id, 'dsh-subagent-router')
  assert.deepEqual([...module.inject].sort(), ['commandUi', 'locale', 'slots'])
  assert.equal(typeof module.apply, 'function')
})

test('candidate rows for /codex and /antigravity gain localized labels, descriptions and icons', async () => {
  const { captured, module } = await loadClientModule()
  assert.equal(captured.id, 'dsh-subagent-router')
  const rows = [
    { name: 'codex', description: '显式把任务交给 Codex 子代理执行', hint: '任务描述（纯文本）', section: '指令' },
    { name: 'antigravity', description: '显式把任务交给 Antigravity 子代理执行', hint: '任务描述（纯文本）', section: '指令' },
    { name: 'compact', label: '压缩', description: '压缩以上对话内容', icon: () => null, section: '指令' },
    { name: 'zcode', description: 'zcode host', hint: 'h' },
    { name: 'pi', description: 'pi host', hint: 'h' },
    { name: 'other', description: 'other command' },
  ]
  const { ctx, commandUi } = createClientContext(rows)
  module.apply(ctx)
  const out = await commandUi.candidates({ sessionId: 's1' }, { query: '', position: 'leading', signal: new AbortController().signal })

  const codex = out.find(row => row.name === 'codex')
  const antigravity = out.find(row => row.name === 'antigravity')
  assert.equal(codex.label, 'Codex 子代理')
  assert.equal(codex.description, '显式把任务交给 Codex 子代理执行')
  assert.equal(typeof codex.icon, 'function')
  assert.equal(codex.section, '指令')
  assert.equal(codex.hint, '任务描述（纯文本）')
  assert.equal(antigravity.label, 'Antigravity 子代理')
  assert.equal(typeof antigravity.icon, 'function')
  assert.equal(out.find(row => row.name === 'zcode').label, 'ZCode 子代理')
  assert.equal(out.find(row => row.name === 'zcode').description, '显式把任务交给 ZCode 子代理执行')
  assert.equal(typeof out.find(row => row.name === 'zcode').icon, 'function')
  assert.equal(out.find(row => row.name === 'pi').label, 'Pi 子代理')
  assert.equal(typeof out.find(row => row.name === 'pi').icon, 'function')

  // Built-in / unrelated rows keep their own face untouched.
  const compact = out.find(row => row.name === 'compact')
  assert.equal(compact.label, '压缩')
  assert.equal(out.find(row => row.name === 'other').label, undefined)
})

test('labels follow the current locale', async () => {
  const { module } = await loadClientModule()
  const { ctx, commandUi, setLocale } = createClientContext([
    { name: 'codex', description: 'x' },
    { name: 'antigravity', description: 'x' },
  ])
  module.apply(ctx)
  const request = { query: '', position: 'leading', signal: new AbortController().signal }
  assert.equal((await commandUi.candidates({ sessionId: 's1' }, request)).find(r => r.name === 'codex').label, 'Codex 子代理')

  setLocale('en')
  const out = await commandUi.candidates({ sessionId: 's1' }, request)
  assert.equal(out.find(row => row.name === 'codex').label, 'Codex subagent')
  assert.equal(out.find(row => row.name === 'codex').description, 'Explicitly start the Codex subagent with a task')
  assert.equal(out.find(row => row.name === 'antigravity').label, 'Antigravity subagent')
})

test('disposal restores the original candidates method', async () => {
  const { module } = await loadClientModule()
  const { ctx, commandUi, originalCandidates, cleanups } = createClientContext([{ name: 'codex', description: 'x' }])
  module.apply(ctx)
  assert.notEqual(commandUi.candidates, originalCandidates)
  for (const cleanup of cleanups.reverse()) cleanup()
  assert.equal(commandUi.candidates, originalCandidates)
})

test('stale labels on our command rows are replaced by the current face', async () => {
  const { module } = await loadClientModule()
  const staleIcon = () => null
  const row = { name: 'codex', label: '旧标题', description: '旧说明', icon: staleIcon }
  const other = { name: 'compact', label: '压缩', description: '内置' }
  const { ctx, commandUi } = createClientContext([row, other])
  module.apply(ctx)
  const out = await commandUi.candidates({ sessionId: 's1' }, { query: '', position: 'leading', signal: new AbortController().signal })
  assert.equal(out[0].label, 'Codex 子代理')
  assert.equal(out[0].description, '显式把任务交给 Codex 子代理执行')
  assert.notEqual(out[0].icon, staleIcon)
  assert.equal(out[1], other)
})

test('a newer module generation shares the wrapper and the old face cleanup cannot unwrap it', async () => {
  const first = await loadClientModule()
  const { ctx, commandUi, originalCandidates, cleanups } = createClientContext([{ name: 'codex', description: 'x' }])
  first.module.apply(ctx)
  const shared = commandUi.candidates
  const firstFaceCleanup = cleanups[1]

  // HMR: a second module generation applies against the same page/context.
  const second = await loadClientModule({ fresh: false })
  second.module.apply(ctx)
  assert.equal(commandUi.candidates, shared)

  // If the previous generation's cleanup ran late, it must not remove the wrapper.
  firstFaceCleanup()
  const out = await commandUi.candidates({ sessionId: 's1' }, { query: '', position: 'leading', signal: new AbortController().signal })
  assert.equal(out[0].label, 'Codex 子代理')

  // The current owner's cleanup still restores the original method.
  for (const cleanup of cleanups.reverse()) cleanup()
  assert.equal(commandUi.candidates, originalCandidates)
})


test('the client bundle resolves React and ReactDOM from the host module table', async () => {
  const { module, requested } = await loadClientModule()
  assert.ok(requested.includes('react'), 'expects the host React copy')
  assert.ok(requested.includes('react-dom'), 'expects the host ReactDOM copy instead of a bundled copy')
  assert.equal(typeof module.apply, 'function')
})

test('registers only the bundle config page for plugin settings', async () => {
  const { module } = await loadClientModule()
  const { ctx, slotRegistrations } = createClientContext([])
  module.apply(ctx)
  assert.equal(slotRegistrations.some(item => item.options.name === 'settings.section'), false)
  const bundleConfig = slotRegistrations.find(item => item.options.name === 'plugins.bundle.config')
  assert.ok(bundleConfig, 'bundle config page should be registered for the plugin detail page')
  assert.equal(bundleConfig.options.key, 'dsh-subagent-router')
  assert.equal(typeof bundleConfig.component, 'function')
})

test('registers the input dock, island icon and session panel activity with stable ids', async () => {
  const { module } = await loadClientModule()
  const { ctx, slotRegistrations, activities, setLocale } = createClientContext([])
  module.apply(ctx)

  const dock = slotRegistrations.find(item => item.options.name === 'conversation.input.dock')
  assert.ok(dock, 'conversation.input.dock should be registered')
  assert.equal(dock.options.id, 'dsh-subagent-router.runs')
  assert.equal(dock.options.key, undefined)
  assert.equal(dock.options.order, 20)
  assert.equal(dock.options.locale, 'subagent-router')
  assert.equal(typeof dock.component, 'function')

  const icon = slotRegistrations.find(item => item.options.name === 'conversation.session.panel.activity.icon')
  assert.ok(icon, 'the island activity icon slot should be registered')
  assert.equal(icon.options.key, 'dsh-subagent-router.runs')
  assert.equal(typeof icon.component, 'function')

  assert.equal(activities.length, 1)
  const activity = activities[0]
  assert.equal(activity.id, 'dsh-subagent-router.runs')
  assert.equal(activity.order, 210)
  assert.equal(activity.showOnIsland, true)
  assert.equal(activity.title(), '子智能体委派')
  setLocale('en')
  assert.equal(activity.title(), 'Delegated runs')
  const source = activity.observe('session-1')
  assert.equal(typeof source.getSnapshot, 'function')
  assert.equal(typeof source.subscribe, 'function')
  assert.deepEqual(source.getSnapshot(), [])
})

test('applies safely without the optional sessionPanelActivities injection', async () => {
  const { module } = await loadClientModule()
  const { ctx, activities } = createClientContext([])
  delete ctx.inject
  assert.doesNotThrow(() => module.apply(ctx))
  assert.equal(activities.length, 0)
})
