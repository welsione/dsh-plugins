import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { resolveCliDir } from '../lib/emobile.js'

function fakeCli(dir) {
  mkdirSync(join(dir, 'bin'), { recursive: true })
  mkdirSync(join(dir, 'lib'), { recursive: true })
  writeFileSync(join(dir, 'bin', 'emobile.mjs'), '// stub')
  writeFileSync(join(dir, 'lib', 'live.mjs'), '// stub')
  return dir
}

test('resolveCliDir prefers configured path, then EMOBILE_CLI_PATH, then home candidates', () => {
  const base = mkdtempSync(join(tmpdir(), 'emdesk-cli-'))
  try {
    const preferred = fakeCli(join(base, 'preferred'))
    const fromEnv = fakeCli(join(base, 'env'))
    const home = join(base, 'home')
    const inHome = fakeCli(join(home, 'emobile-cli'))
    assert.equal(resolveCliDir(preferred, { EMOBILE_CLI_PATH: fromEnv }, home), preferred)
    assert.equal(resolveCliDir(join(base, 'missing'), { EMOBILE_CLI_PATH: fromEnv }, home), fromEnv)
    // Without configured/env, the first existing candidate wins (a machine-wide install or the home candidate).
    const fallback = resolveCliDir(join(base, 'missing'), {}, home)
    assert.ok(fallback === inHome || fallback === '/Volumes/Data/coding/rea/emobile-cli', 'fallback picks an existing emobile-cli directory')
    assert.ok(resolveCliDir(join(base, 'missing'), { EMOBILE_CLI_PATH: join(base, 'nope') }, home) !== join(base, 'nope'))
    // An incomplete directory is not accepted.
    mkdirSync(join(base, 'partial'), { recursive: true })
    assert.notEqual(resolveCliDir(join(base, 'partial'), {}, home), join(base, 'partial'))
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
})
