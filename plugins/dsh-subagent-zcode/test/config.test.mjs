import test from 'node:test'
import assert from 'node:assert/strict'

import {
  Config,
  DEFAULT_DISPOSE_GRACE_MS,
  DEFAULT_PROVIDER_NAME,
  DEFAULT_TIMEOUT_MS,
  MAX_TIMER_DELAY_MS,
  MODES,
  buildZcodeArgs,
  resolveConfig,
} from '../lib/config.js'

test('the schema resolves an empty config to the documented defaults', () => {
  const resolved = Config({})
  assert.equal(resolved.providerName, DEFAULT_PROVIDER_NAME)
  assert.equal(resolved.command, '')
  assert.equal(resolved.mode, '')
  assert.equal(resolved.timeoutMs, DEFAULT_TIMEOUT_MS)
  assert.equal(resolved.disposeGraceMs, DEFAULT_DISPOSE_GRACE_MS)
  assert.deepEqual(resolved.env, {})
  assert.deepEqual(resolved.extraArgs, [])
  assert.deepEqual(MODES, ['', 'build', 'edit', 'plan', 'yolo', 'guarded'])
})

test('the default prompt uses --prompt and --json and leaves the mode default to ZCode', () => {
  assert.deepEqual(buildZcodeArgs(resolveConfig({}), 'Do the task'), ['--prompt', 'Do the task', '--json'])
})

test('the schema rejects unsupported mode values and wrong types', () => {
  assert.throws(() => Config({ mode: 'warp' }), /mode/)
  assert.equal(Config({ mode: 'plan' }).mode, 'plan')
  assert.equal(Config({ mode: 'guarded' }).mode, 'guarded')
  assert.throws(() => Config({ timeoutMs: '5000' }), /timeoutMs/)
  assert.throws(() => Config({ env: { A: 1 } }), /env/)
  assert.throws(() => Config({ extraArgs: ['--x', 1] }), /extraArgs/)
})

test('resolveConfig trims text fields and validates timing bounds', () => {
  const resolved = resolveConfig({ providerName: ' zcode ', command: ' /tmp/zcode ' })
  assert.equal(resolved.providerName, 'zcode')
  assert.equal(resolved.command, '/tmp/zcode')

  for (const timeoutMs of [0, -5, Number.NaN, Number.POSITIVE_INFINITY, MAX_TIMER_DELAY_MS + 1]) {
    assert.throws(() => resolveConfig({ timeoutMs }), /timeoutMs/)
  }
  for (const disposeGraceMs of [0, -5, Number.NaN, Number.POSITIVE_INFINITY, MAX_TIMER_DELAY_MS + 1]) {
    assert.throws(() => resolveConfig({ disposeGraceMs }), /disposeGraceMs/)
  }
  assert.throws(() => resolveConfig({ providerName: '   ' }), /providerName must not be blank/)
  assert.equal(resolveConfig({ timeoutMs: MAX_TIMER_DELAY_MS }).timeoutMs, MAX_TIMER_DELAY_MS)
})

test('optional flags are only present when configured', () => {
  const args = buildZcodeArgs(
    resolveConfig({ mode: 'plan', extraArgs: ['--surface', 'terminal'] }),
    'prompt',
  )
  assert.deepEqual(args, ['--prompt', 'prompt', '--json', '--mode', 'plan', '--surface', 'terminal'])
})

test('the prompt is one argv element and is not duplicated', () => {
  const prompt = 'multi\nline "quoted" $HOME prompt'
  const args = buildZcodeArgs(resolveConfig({}), prompt)
  assert.equal(args.filter(value => value === prompt).length, 1)
  assert.equal(args[args.indexOf('--prompt') + 1], prompt)
})
