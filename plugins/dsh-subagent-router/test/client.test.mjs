import test from 'node:test'
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { join } from 'node:path'
import React from 'react'
import * as ReactDOM from 'react-dom'
import * as ReactDOMClient from 'react-dom/client'
import * as ReactJSXRuntime from 'react/jsx-runtime'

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
  const requested = []
  const module = captured.factory((request) => {
    requested.push(request)
    if (request === 'react') return React
    if (request === 'react/jsx-runtime') return ReactJSXRuntime
    if (request === 'react-dom') return ReactDOM
    if (request === 'react-dom/client') return ReactDOMClient
    throw new Error(`unexpected request ${request}`)
  })
  return { captured, module, requested }
}

function createClientContext() {
  const registrations = []
  const commandCandidates = async () => [{ name: 'codex', description: 'host row' }]
  const ctx = {
    slots: {
      inject(_name, callback) { return callback() },
      register(options, component) { registrations.push({ options, component }); return () => {} },
    },
    commandUi: { candidates: commandCandidates },
  }
  return { ctx, registrations, commandCandidates }
}

test('client module registers the expected loader id and only the slots service', async () => {
  const { captured, module } = await loadClientModule()
  assert.equal(captured.id, 'dsh-subagent-router')
  assert.deepEqual([...module.inject].sort(), ['slots'])
  assert.equal(typeof module.apply, 'function')
})

test('registers only the bundle config page for plugin settings', async () => {
  const { module } = await loadClientModule()
  const { ctx, registrations } = createClientContext()
  module.apply(ctx)
  assert.equal(registrations.some((item) => item.options.name === 'settings.section'), false)
  const bundleConfig = registrations.find((item) => item.options.name === 'plugins.bundle.config')
  assert.ok(bundleConfig, 'bundle config page should be registered for the plugin detail page')
  assert.equal(bundleConfig.options.key, 'dsh-subagent-router')
  assert.equal(typeof bundleConfig.component, 'function')
  assert.equal(registrations.length, 1)
})

test('client no longer decorates host slash command rows', async () => {
  const { module } = await loadClientModule()
  const { ctx, commandCandidates } = createClientContext()
  module.apply(ctx)
  assert.equal(ctx.commandUi.candidates, commandCandidates)
  assert.deepEqual(await ctx.commandUi.candidates(), [{ name: 'codex', description: 'host row' }])
})

test('the client bundle resolves React and ReactDOM from the host module table', async () => {
  const { module, requested } = await loadClientModule()
  assert.ok(requested.includes('react'), 'expects the host React copy')
  assert.ok(requested.includes('react-dom'), 'expects the host ReactDOM copy instead of a bundled copy')
  assert.equal(typeof module.apply, 'function')
})
