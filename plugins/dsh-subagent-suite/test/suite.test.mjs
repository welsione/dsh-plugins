import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import { installProviderManager } from '../lib/provider-manager.js'
import { apply as applySuite } from '../lib/index.js'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

function baseContext() {
  const providers = new Map()
  const tools = new Map()
  return {
    providers,
    tools,
    logger: { warn() {} },
    subagents: {
      providers,
      getProvider(name) { return providers.get(name) },
      registerProvider(provider) {
        if (providers.has(provider.name)) throw new Error('duplicate provider')
        providers.set(provider.name, provider)
        return () => providers.delete(provider.name)
      },
    },
    get(name) {
      if (name === 'subagents') return this.subagents
      const profile = { dir: '/tmp' }
      if (name === 'profileContext') return profile
      return undefined
    },
  }
}

test('ProviderManager defaults all providers to disabled and reuses externally registered providers', () => {
  const ctx = baseContext()
  const external = { name: 'codex', start: async () => ({ result: Promise.resolve({ output: [], stopReason: 'completed' }), dispose: async () => {} }) }
  ctx.providers.set('codex', external)
  const manager = installProviderManager(ctx, {})
  const snapshot = manager.snapshot()
  assert.deepEqual(snapshot.map(item => item.id), ['codex', 'antigravity', 'pi', 'zcode'])
  assert.equal(snapshot.every(item => item.enabled === false), true)
  const codex = snapshot.find(item => item.id === 'codex')
  assert.equal(codex.registered, true)
  assert.equal(codex.source, 'external')
  assert.equal(codex.compatible, true)
  const antigravity = snapshot.find(item => item.id === 'antigravity')
  assert.equal(antigravity.registered, false)
  assert.equal(antigravity.source, 'none')
  manager.dispose()
})

test('provider snapshot reflects compatibility of live registered providers', () => {
  const ctx = baseContext()
  const manager = installProviderManager(ctx, { antigravity: { enabled: false } })
  let entry = manager.snapshot().find(item => item.id === 'pi')
  assert.equal(entry.registered, false)
  ctx.providers.set('pi', { name: 'pi', continuable: true, start: async () => ({}) })
  entry = manager.snapshot().find(item => item.id === 'pi')
  assert.equal(entry.registered, true)
  assert.equal(entry.compatible, false)
  assert.equal(entry.source, 'external')
  manager.dispose()
})

test('suite apply keeps external router detection and returns state without modifying sidechat', () => {
  const ctx = baseContext()
  ctx.tools = {
    get(name) { return name === 'delegate' ? { name: 'delegate' } : undefined },
  }
  ctx.systemPrompt = {}
  const result = applySuite(ctx, { providers: {}, routerMode: 'managed' })
  // Cordis 4.3.1 runs function plugins as effects: the return value must be a
  // cleanup function (or nullish), never a plain state object. Keep the state
  // accessor on the disposer for callers.
  assert.equal(typeof result, 'function')
  assert.equal(typeof result.state, 'function')
  const state = result.state()
  assert.equal(state.ok, true)
  assert.equal(state.providers.length, 4)
  assert.equal(state.router.active, false)
  assert.match(state.router.issue, /delegate tool already registered/)
  assert.doesNotThrow(() => result())
  assert.doesNotThrow(() => result())
})

test('suite apply registers one idempotent effect cleanup and returns a disposer usable by old and new Cordis', () => {
  const cleanups = []
  const ctx = baseContext()
  ctx.systemPrompt = {}
  ctx.effect = (execute, label) => {
    const cleanup = execute()
    if (typeof cleanup === 'function') cleanups.push({ cleanup, label })
  }
  const result = applySuite(ctx, { providers: {}, routerMode: 'managed' })
  assert.equal(typeof result, 'function')
  assert.equal(cleanups.length, 1)
  assert.equal(cleanups[0].label, 'dsh-subagent-suite: lifecycle')
  assert.doesNotThrow(() => cleanups[0].cleanup())
  // A newer Cordis also collects the function plugin's returned cleanup;
  // both paths may run, so disposing twice must stay safe.
  assert.doesNotThrow(() => result())
  assert.doesNotThrow(() => result())
})

test('suite manifest, client bundle and module layout are present', () => {
  const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'))
  assert.equal(pkg.name, 'dsh-subagent-suite')
  assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml')
  assert.ok(pkg.exports['./client'])
  assert.ok(existsSync(resolve(root, 'lib/providers/codex/index.js')))
  assert.ok(existsSync(resolve(root, 'lib/providers/antigravity/index.js')))
  assert.ok(existsSync(resolve(root, 'lib/router/index.js')))
  const client = readFileSync(resolve(root, 'lib/client.js'), 'utf8')
  assert.match(client, /dsh-subagent-suite/)
  assert.match(client, /plugins\.bundle\.config/)
  const patch = readFileSync(resolve(root, 'cordis.patch.yml'), 'utf8')
  assert.match(patch, /id: subagent-suite/)
  assert.match(patch, /codex: \{ enabled: false \}/)
})
