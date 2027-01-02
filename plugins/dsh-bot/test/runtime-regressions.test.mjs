import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { existsSync, mkdirSync, rmdirSync, rmSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { resolveConfig } from '../lib/config.js'
import { createBotHost } from '../lib/host.js'
import { apply } from '../lib/index.js'
import { cleanup, tempDir } from './helpers.mjs'

test('resolveConfig prefers profile dir, then DSH_HOME, then ~/.dsh', () => {
  const home = resolveConfig({}, { env: { DSH_HOME: '/isolated/dsh' } })
  assert.equal(home.dataDir, '/isolated/dsh/dsh-bot')
  const profile = resolveConfig({}, { profileDir: '/profile', env: { DSH_HOME: '/isolated/dsh' } })
  assert.equal(profile.dataDir, '/profile/dsh-bot')
  const explicit = resolveConfig({ dataDir: '/custom' }, { env: { DSH_HOME: '/isolated/dsh' } })
  assert.equal(explicit.dataDir, '/custom')
})

test('local host port collision falls back and plugin apply still registers tools and /bot', async () => {
  const blocker = createServer()
  await new Promise((resolve, reject) => {
    blocker.once('error', reject)
    blocker.listen(0, '127.0.0.1', resolve)
  })
  const taken = blocker.address().port
  const dir = tempDir()
  const tools = []
  const commands = []
  const ctx = {
    logger: { info() {}, warn() {} },
    tools: { register(definition) { tools.push(definition); return () => {} } },
    systemPrompt: { section() { return () => {} } },
    effect(fn) { const dispose = fn(); return typeof dispose === 'function' ? dispose : () => {} },
    get(service) {
      if (service === 'profileContext') return { dir }
      if (service === 'commands') return { register(definition) { commands.push(definition); return () => {} } }
      return undefined
    },
    inject(deps, callback) {
      if (deps.includes('commands')) {
        callback({
          commands: { register(definition) { commands.push(definition); return () => {} } },
          effect(fn) { const dispose = fn(); return typeof dispose === 'function' ? dispose : () => {} },
        })
      }
    },
  }
  try {
    const started = await apply(ctx, {
      dataDir: join(dir, 'data'),
      rootWorkspace: join(dir, 'root'),
      wsHost: '127.0.0.1',
      wsPort: taken,
      autoStartWs: true,
      idleFallbackMs: 0,
    })
    const host = started.host
    assert.equal(tools.some((tool) => tool.name === 'bot_chat'), true)
    assert.equal(commands.some((command) => command.name === 'bot'), true)
    assert.equal(host.ws !== undefined, true)
    assert.notEqual(host.config.wsPort, taken)
    const health = await fetch('http://127.0.0.1:' + host.config.wsPort + '/health')
    assert.equal(health.status, 200)
    await started()
  } finally {
    await new Promise((resolve) => blocker.close(resolve))
    cleanup(dir)
  }
})

test('npm pack dry-run excludes orb build artifacts', () => {
  const root = new URL('../', import.meta.url)
  const orbBuild = new URL('../orb-mac/.build/release/DSHOrb-pack-bait', import.meta.url)
  const audioBuild = new URL('../voice-mac/native/macos-audio/.build/release/macos-audio-pack-bait', import.meta.url)
  const orbRelease = new URL('../orb-mac/.build/release/', import.meta.url)
  const audioRelease = new URL('../voice-mac/native/macos-audio/.build/release/', import.meta.url)
  const orbBuildRoot = new URL('../orb-mac/.build/', import.meta.url)
  const audioBuildRoot = new URL('../voice-mac/native/macos-audio/.build/', import.meta.url)
  const orbReleaseExisted = existsSync(orbRelease)
  const audioReleaseExisted = existsSync(audioRelease)
  mkdirSync(orbRelease, { recursive: true })
  mkdirSync(audioRelease, { recursive: true })
  writeFileSync(orbBuild, 'bait')
  writeFileSync(audioBuild, 'bait')
  try {
    const output = execFileSync('npm', ['pack', '--workspace', 'dsh-bot', '--dry-run'], {
      cwd: new URL('../../..', import.meta.url),
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    const listing = execFileSync('npm', ['pack', '--workspace', 'dsh-bot', '--dry-run', '--json'], {
      cwd: new URL('../../..', import.meta.url),
      encoding: 'utf8',
    })
    assert.equal(output.includes('orb-mac/.build'), false)
    assert.equal(listing.includes('orb-mac/.build'), false)
    assert.equal(listing.includes('macos-audio/.build'), false)
    assert.equal(listing.includes('.build/'), false)
    assert.match(listing, /orb-mac\/Package\.swift/)
    assert.match(listing, /orb-mac\/Sources\/DSHOrb\//)
    assert.match(listing, /voice-mac\/native\/macos-audio\/Package\.swift/)
    void root
  } finally {
    // Remove only the bait files (and empty directories this test created).
    // Deleting the whole .build tree used to wipe real local helper/orb builds.
    rmSync(orbBuild, { force: true })
    rmSync(audioBuild, { force: true })
    if (!orbReleaseExisted) {
      try { rmdirSync(orbRelease) } catch { /* may hold other build output */ }
      try { rmdirSync(orbBuildRoot) } catch { /* may hold other build output */ }
    }
    if (!audioReleaseExisted) {
      try { rmdirSync(audioRelease) } catch { /* may hold other build output */ }
      try { rmdirSync(audioBuildRoot) } catch { /* may hold other build output */ }
    }
  }
})
