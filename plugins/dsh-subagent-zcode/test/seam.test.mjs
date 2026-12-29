import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  NO_START_CAPABILITIES,
  assertUsableCwd,
  settleRunResult,
} from '../lib/seam.js'

/** Build the minimal parts accepted by settleRunResult. */
function settlementParts(overrides = {}) {
  const controller = new AbortController()
  return {
    attempt: async () => ({ output: [], stopReason: 'completed' }),
    collectOutput: () => [],
    cancelled: () => false,
    signal: controller.signal,
    onAbort: () => {},
    ...overrides,
  }
}

test('capabilities mirror the DSH 0.4 out-of-process advertisement (no outputSchema)', () => {
  assert.deepEqual(NO_START_CAPABILITIES, {
    agentOptions: false,
    agentPreset: false,
    depthLimit: false,
  })
  assert.equal(Object.hasOwn(NO_START_CAPABILITIES, 'outputSchema'), false)
  assert.equal(Object.isFrozen(NO_START_CAPABILITIES), true)
})

test('assertUsableCwd rejects bad directories with SubagentError INVALID_CWD', () => {
  const root = mkdtempSync(join(tmpdir(), 'dsh-agy-seam-'))
  assert.throws(
    () => assertUsableCwd('subagent-antigravity', 'child cwd', 'relative/path'),
    (error) => {
      assert.equal(error.name, 'SubagentError')
      assert.equal(error.code, 'INVALID_CWD')
      assert.match(error.message, /must be an absolute path/)
      return true
    },
  )
  assert.throws(
    () => assertUsableCwd('subagent-antigravity', 'child cwd', join(root, 'missing')),
    (error) => {
      assert.equal(error.name, 'SubagentError')
      assert.equal(error.code, 'INVALID_CWD')
      assert.match(error.message, /not an accessible directory/)
      return true
    },
  )
  assert.equal(assertUsableCwd('subagent-antigravity', 'child cwd', root), root)
})

test('settleRunResult leaves an in-limit diagnostic unchanged', async () => {
  const result = await settleRunResult(settlementParts({
    attempt: async () => ({ output: [], stopReason: 'error', diagnostic: 'short diagnostic' }),
  }))
  assert.deepEqual(result, { output: [], stopReason: 'error', diagnostic: 'short diagnostic' })
})

test('settleRunResult enforces the 4096-byte diagnostic cap on returned results', async () => {
  const result = await settleRunResult(settlementParts({
    attempt: async () => ({ output: [], stopReason: 'error', diagnostic: 'a'.repeat(5000) }),
  }))
  assert.equal(result.stopReason, 'error')
  assert.equal(Buffer.byteLength(result.diagnostic, 'utf8'), 4096)
  assert.equal(result.diagnostic.endsWith('\n[diagnostic truncated]'), true)
})

test('diagnostic truncation never splits a multi-byte UTF-8 character', async () => {
  const result = await settleRunResult(settlementParts({
    attempt: async () => ({ output: [], stopReason: 'error', diagnostic: '界'.repeat(3000) }),
  }))
  const bytes = Buffer.byteLength(result.diagnostic, 'utf8')
  assert.equal(bytes <= 4096, true)
  assert.equal(bytes > 4000, true)
  assert.equal(result.diagnostic.endsWith('\n[diagnostic truncated]'), true)
  const prefix = result.diagnostic.slice(0, -'\n[diagnostic truncated]'.length)
  assert.equal(prefix, '界'.repeat(prefix.length))
})

test('settleRunResult caps collected failure diagnostics and contains the sink', async () => {
  let reported
  const result = await settleRunResult(settlementParts({
    attempt: async () => { throw new Error('transport failed') },
    collectDiagnostic: () => 'b'.repeat(5000),
    onError: (error, stopReason) => {
      reported = { message: error.message, stopReason }
      throw new Error('sink failed too')
    },
  }))
  assert.equal(result.stopReason, 'error')
  assert.equal(Buffer.byteLength(result.diagnostic, 'utf8'), 4096)
  assert.deepEqual(reported, { message: 'transport failed', stopReason: 'error' })
})
