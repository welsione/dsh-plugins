import test from 'node:test'
import assert from 'node:assert/strict'

import {
  Config,
  DEFAULT_DISPOSE_GRACE_MS,
  DEFAULT_MODEL,
  DEFAULT_PROVIDER_NAME,
  DEFAULT_TIMEOUT_MS,
  MAX_TIMER_DELAY_MS,
  buildAntigravityArgs,
  resolveConfig,
} from '../lib/config.js'

test('the schema resolves an empty config to the documented defaults', () => {
  const resolved = Config({})
  assert.equal(resolved.providerName, DEFAULT_PROVIDER_NAME)
  assert.equal(resolved.command, '')
  assert.equal(resolved.model, DEFAULT_MODEL)
  assert.equal(resolved.model, '')
  assert.equal(resolved.effort, '')
  assert.equal(resolved.mode, '')
  assert.equal(resolved.skipPermissions, true)
  assert.equal(resolved.sandbox, false)
  assert.equal(resolved.timeoutMs, DEFAULT_TIMEOUT_MS)
  assert.equal(resolved.disposeGraceMs, DEFAULT_DISPOSE_GRACE_MS)
  assert.deepEqual(resolved.env, {})
  assert.deepEqual(resolved.extraArgs, [])
})

test('the default model is the CLI default: no --model flag is passed', () => {
  const args = buildAntigravityArgs(resolveConfig({}), 'Do the task')
  assert.equal(args.includes('--model'), false)
  assert.deepEqual(args, [
    '--print', 'Do the task',
    '--output-format', 'stream-json',
    '--dangerously-skip-permissions',
  ])
})

test('the schema rejects unsupported effort and mode values', () => {
  assert.throws(() => Config({ effort: 'extreme' }), /effort/)
  assert.throws(() => Config({ mode: 'yolo' }), /mode/)
  assert.equal(Config({ effort: 'none' }).effort, 'none')
  assert.equal(Config({ effort: 'max' }).effort, 'max')
  assert.equal(Config({ mode: 'plan' }).mode, 'plan')
  assert.equal(Config({ mode: 'accept-edits' }).mode, 'accept-edits')
})

test('the schema rejects wrong-typed values instead of guessing', () => {
  assert.throws(() => Config({ timeoutMs: '5000' }), /timeoutMs/)
  assert.throws(() => Config({ skipPermissions: 'no' }), /skipPermissions/)
  assert.throws(() => Config({ env: { A: 1 } }), /env/)
  assert.throws(() => Config({ extraArgs: ['--x', 1] }), /extraArgs/)
})

test('resolveConfig trims text fields and validates timing bounds', () => {
  const resolved = resolveConfig({
    providerName: ' antigravity ',
    command: ' /tmp/agy ',
    model: ' gemini-4-neon-high ',
  })
  assert.equal(resolved.providerName, 'antigravity')
  assert.equal(resolved.command, '/tmp/agy')
  assert.equal(resolved.model, 'gemini-4-neon-high')

  for (const timeoutMs of [0, -5, Number.NaN, Number.POSITIVE_INFINITY, MAX_TIMER_DELAY_MS + 1]) {
    assert.throws(() => resolveConfig({ timeoutMs }), /timeoutMs/)
  }
  for (const disposeGraceMs of [0, -5, Number.NaN, Number.POSITIVE_INFINITY, MAX_TIMER_DELAY_MS + 1]) {
    assert.throws(() => resolveConfig({ disposeGraceMs }), /disposeGraceMs/)
  }
  assert.equal(resolveConfig({ timeoutMs: MAX_TIMER_DELAY_MS }).timeoutMs, MAX_TIMER_DELAY_MS)
})

test('optional flags are only present when configured', () => {
  const args = buildAntigravityArgs(
    resolveConfig({
      model: 'gemini-4-neon-high',
      effort: 'high',
      mode: 'plan',
      sandbox: true,
      skipPermissions: false,
      extraArgs: ['--add-dir', '/extra'],
    }),
    'prompt',
  )
  assert.deepEqual(args, [
    '--print', 'prompt',
    '--output-format', 'stream-json',
    '--model', 'gemini-4-neon-high',
    '--effort', 'high',
    '--mode', 'plan',
    '--sandbox',
    '--add-dir', '/extra',
  ])
})

test('the prompt is one argv element and is not duplicated', () => {
  const prompt = 'multi\nline "quoted" $HOME prompt'
  const args = buildAntigravityArgs(resolveConfig({}), prompt)
  assert.equal(args.filter(value => value === prompt).length, 1)
  assert.equal(args[args.indexOf('--print') + 1], prompt)
})
