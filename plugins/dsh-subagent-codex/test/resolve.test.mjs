import test from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  CODEX_ENV_OVERRIDE,
  MIN_HOST_CODEX_VERSION,
  executableNames,
  isExecutableFile,
  parseCodexVersion,
  probeCodexVersion,
  resolveCodexExecutable,
  searchDirectories,
  selectCodexLaunch,
  versionAtLeast,
} from '../src/resolve.ts'

function executable(root, relative) {
  const path = join(root, relative)
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(path, '#!/bin/sh\nexit 0\n', 'utf8')
  if (process.platform !== 'win32') chmodSync(path, 0o755)
  return path
}

function withTemp(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'codex-resolve-'))
  try { return fn(dir) } finally { rmSync(dir, { recursive: true, force: true }) }
}

const bundled = { command: '/bundled/codex.js', version: '0.180.0' }

test('platform executable names and search directories', () => {
  assert.deepEqual(executableNames('darwin'), ['codex'])
  assert.deepEqual(executableNames('linux'), ['codex'])
  assert.deepEqual(executableNames('win32'), ['codex.exe', 'codex.cmd', 'codex.bat', 'codex'])
  const dirs = searchDirectories({ env: { PATH: '/a:/b:/a' }, home: '/home/u', platform: 'darwin' })
  assert.deepEqual(dirs.slice(0, 2), ['/a', '/b'])
  assert.equal(dirs.filter((dir) => dir === '/a').length, 1)
  assert.ok(dirs.includes('/home/u/.local/bin'))
  assert.ok(dirs.includes('/opt/homebrew/bin'))
  const winDirs = searchDirectories({ env: { PATH: 'C:\\Tools;C:\\Users\\u\\AppData\\Roaming\\npm', APPDATA: 'C:\\Users\\u\\AppData\\Roaming' }, home: 'C:\\Users\\u', platform: 'win32' })
  assert.equal(winDirs[0], 'C:\\Tools')
  assert.equal(winDirs.filter((dir) => dir === 'C:\\Users\\u\\AppData\\Roaming\\npm').length, 1)
})

test('resolveCodexExecutable honours configured, environment, PATH and search precedence', () => withTemp((dir) => {
  const home = join(dir, 'home')
  const pathBin = join(dir, 'path-bin')
  const configBin = join(dir, 'config-bin')
  const envBin = join(dir, 'env-bin')
  const pathCodex = executable(pathBin, 'codex')
  const configCodex = executable(configBin, 'codex')
  const envCodex = executable(envBin, 'codex')
  assert.equal(resolveCodexExecutable({ command: configCodex, env: { PATH: pathBin, [CODEX_ENV_OVERRIDE]: envCodex }, home }).command, configCodex)
  const viaEnv = resolveCodexExecutable({ env: { PATH: pathBin, [CODEX_ENV_OVERRIDE]: envCodex }, home })
  assert.equal(viaEnv.source, 'env')
  assert.equal(viaEnv.command, envCodex)
  const viaPath = resolveCodexExecutable({ env: { PATH: pathBin }, home })
  assert.equal(viaPath.source, 'path')
  assert.equal(viaPath.command, pathCodex)
  const bareConfig = resolveCodexExecutable({ command: 'codex', env: { PATH: configBin }, home })
  assert.equal(bareConfig.source, 'configured')
  assert.equal(bareConfig.command, configCodex)
  const searchCodex = executable(home, '.local/bin/codex')
  const viaSearch = resolveCodexExecutable({ env: { PATH: '' }, home })
  assert.equal(viaSearch.source, 'search')
  assert.equal(viaSearch.command, searchCodex)
}))

test('explicit configured commands fail loudly instead of being replaced', () => withTemp((dir) => {
  const missing = join(dir, 'missing-codex')
  const resolved = resolveCodexExecutable({ command: missing, env: { PATH: '' }, home: dir })
  assert.equal(resolved.ok, false)
  assert.match(resolved.error, /configured command is not an executable file/)
  const selected = selectCodexLaunch({
    command: missing, env: { PATH: '' }, home: dir, bundled,
    allowBundledFallback: true,
    versionProbe: () => ({ ok: true, version: '0.180.0' }),
  })
  assert.equal(selected.ok, false)
  assert.match(selected.error, /configured command/)
}))

test('version parsing and comparison', () => {
  assert.equal(parseCodexVersion('codex-cli 0.180.0'), '0.180.0')
  assert.equal(parseCodexVersion('OpenAI Codex v0.153.4\n'), '0.153.4')
  assert.equal(parseCodexVersion('no version here'), undefined)
  assert.equal(versionAtLeast('0.180.0', MIN_HOST_CODEX_VERSION), true)
  assert.equal(versionAtLeast('0.180.1', '0.180.0'), true)
  assert.equal(versionAtLeast('0.153.4', '0.180.0'), false)
  assert.equal(versionAtLeast('bogus', '0.180.0'), false)
})

test('probeCodexVersion parses successful output and reports failures safely', () => {
  let captured
  const ok = probeCodexVersion('/opt/codex', {
    env: { PATH: '/opt' },
    spawnSyncImpl(command, args, options) {
      captured = { command, args, options }
      return { status: 0, stdout: 'codex-cli 0.180.0\n', stderr: '' }
    },
  })
  assert.deepEqual(ok, { ok: true, version: '0.180.0' })
  assert.equal(captured.command, '/opt/codex')
  assert.deepEqual(captured.args, ['--version'])
  assert.equal(captured.options.timeout, 3000)
  const failed = probeCodexVersion('/opt/codex', {
    spawnSyncImpl: () => ({ status: 1, stdout: '', stderr: 'boom', error: undefined }),
  })
  assert.equal(failed.ok, false)
  const errored = probeCodexVersion('/opt/codex', {
    spawnSyncImpl: () => ({ status: null, stdout: '', stderr: '', error: new Error('timed out') }),
  })
  assert.equal(errored.ok, false)
  assert.match(errored.error, /timed out/)
})

test('selectCodexLaunch prefers a usable host CLI, falls back to bundled, and rejects unusable explicit CLI', () => withTemp((dir) => {
  const hostCodex = executable(dir, 'host-bin/codex')
  const env = { PATH: join(dir, 'host-bin') }
  const host = selectCodexLaunch({ env, home: dir, bundled, versionProbe: () => ({ ok: true, version: '0.180.0' }) })
  assert.equal(host.ok, true)
  assert.deepEqual(host.launch, { kind: 'host', command: hostCodex, version: '0.180.0', source: 'path' })

  const oldHost = selectCodexLaunch({ env, home: dir, bundled, versionProbe: () => ({ ok: true, version: '0.153.4' }) })
  assert.equal(oldHost.ok, true)
  assert.equal(oldHost.launch.kind, 'bundled')
  assert.equal(oldHost.launch.version, '0.180.0')

  const oldHostStrict = selectCodexLaunch({
    env, home: dir, bundled, allowBundledFallback: false,
    versionProbe: () => ({ ok: true, version: '0.153.4' }),
  })
  assert.equal(oldHostStrict.ok, false)
  assert.match(oldHostStrict.error, /require >= 0\.180\.0/)

  const explicitOld = selectCodexLaunch({
    command: hostCodex, env, home: dir, bundled,
    versionProbe: () => ({ ok: true, version: '0.153.4' }),
  })
  assert.equal(explicitOld.ok, false)
  assert.match(explicitOld.error, /Upgrade Codex/)

  const noHostEnv = { PATH: '', APPDATA: join(dir, 'appdata'), LOCALAPPDATA: join(dir, 'local') }
  const noHost = selectCodexLaunch({ env: noHostEnv, home: dir, platform: 'win32', bundled })
  assert.equal(noHost.ok, true)
  assert.equal(noHost.launch.kind, 'bundled')
  assert.equal(noHost.launch.command, bundled.command)

  const noHostStrict = selectCodexLaunch({ env: noHostEnv, home: dir, platform: 'win32', bundled, allowBundledFallback: false })
  assert.equal(noHostStrict.ok, false)
  assert.match(noHostStrict.error, /Bundled fallback is disabled/)
}))

test('isExecutableFile rejects directories and missing paths', () => withTemp((dir) => {
  assert.equal(isExecutableFile(join(dir, 'missing')), false)
  assert.equal(isExecutableFile(dir), false)
  const file = executable(dir, 'bin/codex')
  assert.equal(isExecutableFile(file), true)
}))
