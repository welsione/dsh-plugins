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
  assert.equal(definition.id, 'dsh-emobile-desk')
  const plugin = definition.factory((name) => {
    if (name === 'react') return React
    throw new Error('unexpected require: ' + name)
  })
  assert.equal(typeof plugin.apply, 'function')
  return plugin
}

function applyClient(plugin) {
  const log = { slots: [], tabs: [], locales: {}, effects: [], injections: [], opened: [] }
  const ctx = {
    effect(fn, label) { const dispose = fn(); log.effects.push({ label, dispose }); return () => {} },
    locale: {
      register(ns, dict) { log.locales[ns] = dict; return () => {} },
      bind(ns) { return (key) => (log.locales[ns] && log.locales[ns].zh && log.locales[ns].zh[key]) || key },
    },
    slots: {
      inject(name, cb) { log.injections.push(name); return cb() },
      register(opts, comp) { log.slots.push({ opts, comp }); return () => {} },
    },
    sidebarRightTabs: { register(def) { log.tabs.push(def); return () => {} } },
    sidebarRight: { openTab(kind) { log.opened.push(kind) } },
  }
  plugin.apply(ctx)
  return log
}

test('client bundle registers the reply card, turn tail, guide entry and sidebar panel', () => {
  const plugin = loadClient()
  const log = applyClient(plugin)
  assert.ok(log.locales.emobileDesk && log.locales.emobileDesk.zh && log.locales.emobileDesk.en, 'locale dictionaries registered')
  assert.equal(log.locales.emobileDesk.zh['card.title'], '回复卡片')

  const toolView = log.slots.find((entry) => entry.opts.name === 'tool.call.toolview')
  assert.equal(toolView.opts.key, 'emobile_desk_reply_card')
  assert.equal(toolView.opts.locale, 'emobileDesk')

  const tail = log.slots.find((entry) => entry.opts.name === 'conversation.chat.turnTail')
  assert.equal(tail.opts.id, 'dsh-emobile-desk/reply-card')
  const tailInjected = tail.opts.inject('session-1')
  assert.equal(tailInjected.sessionId, 'session-1')

  const guide = log.slots.find((entry) => entry.opts.name === 'sidebar.right.tab.guide.entry')
  assert.equal(guide.opts.key, 'dsh-emobile-desk-panel')
  const injectedGuide = guide.opts.inject()
  assert.equal(typeof injectedGuide.openDesk, 'function')
  injectedGuide.openDesk()
  assert.deepEqual(log.opened, ['emobile-desk'])

  const panel = log.slots.find((entry) => entry.opts.name === 'sidebar.right.pane.tab')
  assert.equal(panel.opts.key, 'dsh-emobile-desk-panel')

  const hoursPage = log.slots.find((entry) => entry.opts.name === 'main')
  assert.ok(hoursPage, 'hours global page registered')
  assert.equal(hoursPage.opts.key, 'issue-hours')
  assert.equal(typeof hoursPage.opts.inject().hoursT, 'function')
  const hoursEntry = log.slots.find((entry) => entry.opts.name === 'sidebar.panellist')
  assert.ok(hoursEntry, 'hours sidebar entry registered')
  assert.equal(hoursEntry.opts.id, 'issue-hours')
  assert.equal(hoursEntry.opts.label(), '工时记录')

  assert.equal(log.tabs.length, 1)
  assert.equal(log.tabs[0].id, 'dsh-emobile-desk-panel')
  assert.equal(log.tabs[0].kind, 'emobile-desk')
  assert.equal(typeof log.tabs[0].title(), 'string')
  assert.equal(log.tabs[0].guide.length, 1)
  assert.equal(log.tabs[0].guide[0].order, 45)

  const t = (key) => log.locales.emobileDesk.zh[key] || key
  const preparing = renderToStaticMarkup(React.createElement(toolView.comp, { phase: 'preparing', t }))
  assert.match(preparing, /准备回复卡片/)
  const ready = renderToStaticMarkup(React.createElement(toolView.comp, {
    phase: 'result', t, block: { meta: { draftId: 'd_1', targetName: '邓茜茜' }, isError: false, content: [] },
  }))
  assert.match(ready, /回复卡片/)
  assert.match(ready, /邓茜茜/)
  const failed = renderToStaticMarkup(React.createElement(toolView.comp, {
    phase: 'result', t, block: { isError: true, content: [] },
  }))
  assert.match(failed, /回复卡片生成失败/)

  const guideHtml = renderToStaticMarkup(React.createElement(guide.comp, { t, ...injectedGuide }))
  assert.match(guideHtml, /e-mobile 跟进台/)
  const panelHtml = renderToStaticMarkup(React.createElement(panel.comp, { t }))
  assert.match(panelHtml, /e-mobile 跟进台/)
  assert.match(panelHtml, /role="tab"/)
  assert.match(panelHtml, /工时/)
  assert.match(panelHtml, /正在读取跟进台|读取失败/)

  const hoursHtml = renderToStaticMarkup(React.createElement(hoursPage.comp, { t, hoursT: t }))
  assert.match(hoursHtml, /e-mobile 问题工时记录/)
  assert.match(hoursHtml, /记一笔/)

  // A turn tail without a matching draft renders nothing.
  const tailHtml = renderToStaticMarkup(React.createElement(tail.comp, {
    t, turn: { turn: 4 }, seq: 1, openFile: () => {}, ...tailInjected,
  }))
  assert.equal(tailHtml, '')
})

test('reply card copy is available in Chinese and English', () => {
  const log = applyClient(loadClient())
  const zh = log.locales.emobileDesk.zh
  const en = log.locales.emobileDesk.en
  for (const key of ['card.title', 'card.send', 'card.uncertain', 'card.superseded', 'card.allSent', 'panel.title', 'tab.messages', 'tab.follow', 'im.searchPlaceholder', 'im.send', 'im.emptyChat', 'im.hint', 'hours.tab', 'hours.globalLabel', 'hours.add', 'hours.edit', 'hours.delete', 'hours.save', 'work.action', 'work.title', 'work.optHistory', 'work.optIssue', 'work.optReply', 'work.optHours', 'work.start']) {
    assert.equal(typeof zh[key], 'string')
    assert.equal(typeof en[key], 'string')
    assert.ok(zh[key].length > 0 && en[key].length > 0)
  }
  assert.equal(zh['card.send'], '发送')
})