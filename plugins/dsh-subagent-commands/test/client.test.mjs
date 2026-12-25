import test from 'node:test'
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { join } from 'node:path'

/** Load lib/client.js through a minimal window.__ModuleLoader__ capture. */
async function loadClientModule() {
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
  const React = { createElement: (type, props, ...children) => ({ type, props, children }) }
  const module = captured.factory((request) => {
    if (request === 'react') return React
    throw new Error(`unexpected request ${request}`)
  })
  return { captured, module, React }
}

function createClientContext(rows) {
  let locale = 'zh'
  const dictionaries = new Map()
  const cleanups = []
  const originalCandidates = async () => rows
  const commandUi = { candidates: originalCandidates }
  const ctx = {
    locale: {
      register(namespace, dicts) {
        dictionaries.set(namespace, dicts)
        return () => dictionaries.delete(namespace)
      },
      bind(namespace) {
        return (key) => dictionaries.get(namespace)?.[locale]?.[key] ?? key
      },
    },
    commandUi,
    effect(fn) {
      const cleanup = fn()
      if (typeof cleanup === 'function') cleanups.push(cleanup)
      return cleanup
    },
  }
  return { ctx, commandUi, originalCandidates, cleanups, setLocale: (next) => { locale = next } }
}

test('client module registers the expected loader id and service injection', async () => {
  const { captured, module } = await loadClientModule()
  assert.equal(captured.id, 'dsh-subagent-commands')
  assert.deepEqual([...module.inject].sort(), ['commandUi', 'locale'])
  assert.equal(typeof module.apply, 'function')
})

test('candidate rows for /codex and /antigravity gain localized labels, descriptions and icons', async () => {
  const { captured, module } = await loadClientModule()
  assert.equal(captured.id, 'dsh-subagent-commands')
  const rows = [
    { name: 'codex', description: '显式把任务交给 Codex 子代理执行', hint: '任务描述（纯文本）', section: '指令' },
    { name: 'antigravity', description: '显式把任务交给 Antigravity 子代理执行', hint: '任务描述（纯文本）', section: '指令' },
    { name: 'compact', label: '压缩', description: '压缩以上对话内容', icon: () => null, section: '指令' },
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

test('the rows are not touched when candidates already carry a label', async () => {
  const { module } = await loadClientModule()
  const row = { name: 'codex', label: '已有标题', description: '已有说明' }
  const { ctx, commandUi } = createClientContext([row])
  module.apply(ctx)
  const out = await commandUi.candidates({ sessionId: 's1' }, { query: '', position: 'leading', signal: new AbortController().signal })
  assert.equal(out[0], row)
})
