import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

function loadClient() {
  const code = readFileSync(fileURLToPath(new URL('../lib/client.js', import.meta.url)), 'utf8')
  let definition
  const previous = globalThis.window
  globalThis.window = { __ModuleLoader__: { load(def) { definition = def } } }
  try { vm.runInThisContext(code, { filename: 'lib/client.js' }) } finally {
    if (previous === undefined) delete globalThis.window
    else globalThis.window = previous
  }
  assert.ok(definition, 'the bundle calls window.__ModuleLoader__.load')
  assert.equal(definition.id, 'dsh-bot')
  return definition.factory((name) => {
    if (name === 'react') return React
    throw new Error('unexpected require: ' + name)
  })
}

test('client bundle registers the Bot switchboard guide entry and sidebar panel', () => {
  const plugin = loadClient()
  assert.equal(typeof plugin.apply, 'function')
  const log = { slots: [], tabs: [], locales: {}, effects: [] }
  const ctx = {
    effect(fn) { const dispose = fn(); log.effects.push(dispose); return () => {} },
    locale: {
      register(ns, dict) { log.locales[ns] = dict; return () => {} },
      bind(ns) { return (key) => (log.locales[ns]?.zh?.[key]) || key },
    },
    slots: {
      inject(_name, cb) { return cb() },
      register(opts, comp) { log.slots.push({ opts, comp }); return () => {} },
    },
    sidebarRightTabs: { register(def) { log.tabs.push(def); return () => {} } },
    sidebarRight: { openTab() {} },
  }
  plugin.apply(ctx)
  assert.ok(log.locales.dshBot?.zh && log.locales.dshBot?.en)
  assert.equal(log.tabs[0].kind, 'dsh-bot')
  assert.equal(log.slots.some((item) => item.opts.name === 'sidebar.right.pane.tab' && item.opts.key === 'dsh-bot-panel'), true)
  const Panel = log.slots.find((item) => item.opts.name === 'sidebar.right.pane.tab').comp
  const Guide = log.slots.find((item) => item.opts.name === 'sidebar.right.tab.guide.entry').comp
  const t = (key) => log.locales.dshBot.zh[key] || key
  const panelHtml = renderToStaticMarkup(React.createElement(Panel, { t }))
  const guideHtml = renderToStaticMarkup(React.createElement(Guide, { t, openPanel() {} }))
  assert.match(panelHtml, /dsh-bot-panel/)
  assert.match(readFileSync(fileURLToPath(new URL('../lib/client.js', import.meta.url)), 'utf8'), /dsh-bot-settings/)
  assert.match(guideHtml, /dsh-bot-orb/)
  assert.match(guideHtml, /Bot 总机/)
})
