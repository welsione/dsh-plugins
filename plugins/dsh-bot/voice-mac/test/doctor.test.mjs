import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

test('voice doctor check passes required Node dependency without skipping', () => {
  const result = spawnSync(process.execPath, [join(ROOT, 'scripts', 'check.mjs')], { encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr + result.stdout)
  assert.match(result.stdout, /voice doctor: required checks passed/)
  assert.match(result.stdout, /node/)
})
