import test from 'node:test'
import assert from 'node:assert/strict'

import {
  Config,
  DEFAULT_DISPOSE_GRACE_MS,
  DEFAULT_PROVIDER_NAME,
  DEFAULT_TIMEOUT_MS,
  MAX_TIMER_DELAY_MS,
  THINKING_LEVELS,
  buildPiArgs,
  resolveConfig,
} from '../lib/config.js'

test('the schema resolves an empty config to documented defaults', () => {
  const resolved = Config({})
  assert.equal(resolved.providerName, DEFAULT_PROVIDER_NAME)
  assert.equal(resolved.command, '')
  assert.equal(resolved.model, '')
  assert.equal(resolved.provider, '')
  assert.equal(resolved.thinking, '')
  assert.equal(resolved.ephemeral, true)
  assert.equal(resolved.timeoutMs, DEFAULT_TIMEOUT_MS)
  assert.equal(resolved.disposeGraceMs, DEFAULT_DISPOSE_GRACE_MS)
  assert.deepEqual(resolved.env, {})
  assert.deepEqual(resolved.extraArgs, [])
  assert.deepEqual(THINKING_LEVELS, ['', 'off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'])
})

test('default args use print + json + no-session and finish with -- prompt', () => {
  assert.deepEqual(buildPiArgs(resolveConfig({}), 'Do the task'), [
    '--print', '--mode', 'json', '--no-session', '--', 'Do the task',
  ])
})

test('optional model, provider and thinking flags are only present when configured', () => {
  const args = buildPiArgs(
    resolveConfig({ model: 'provider/model', provider: 'provider', thinking: 'high', extraArgs: ['--no-mcp'] }),
    'prompt',
  )
  assert.deepEqual(args, [
    '--print', '--mode', 'json', '--no-session',
    '--provider', 'provider', '--model', 'provider/model', '--thinking', 'high',
    '--no-mcp', '--', 'prompt',
  ])
  assert.equal(resolveConfig({ ephemeral: false }).ephemeral, false)
  assert.equal(buildPiArgs(resolveConfig({ ephemeral: false }), 'p').includes('--no-session'), false)
})

test('the schema rejects unsupported thinking values and wrong types', () => {
  assert.throws(() => Config({ thinking: 'turbo' }), /thinking/)
  assert.equal(Config({ thinking: 'xhigh' }).thinking, 'xhigh')
  assert.throws(() => Config({ timeoutMs: '5000' }), /timeoutMs/)
  assert.throws(() => Config({ ephemeral: 'yes' }), /ephemeral/)
  assert.throws(() => Config({ env: { A: 1 } }), /env/)
  assert.throws(() => Config({ extraArgs: ['--x', 1] }), /extraArgs/)
})

test('resolveConfig trims text fields and validates timing bounds', () => {
  const resolved = resolveConfig({ providerName: ' pi ', command: ' /tmp/pi ', model: ' m ', provider: ' p ' })
  assert.equal(resolved.providerName, 'pi')
  assert.equal(resolved.command, '/tmp/pi')
  assert.equal(resolved.model, 'm')
  assert.equal(resolved.provider, 'p')

  for (const timeoutMs of [0, -5, Number.NaN, Number.POSITIVE_INFINITY, MAX_TIMER_DELAY_MS + 1]) {
    assert.throws(() => resolveConfig({ timeoutMs }), /timeoutMs/)
  }
  for (const disposeGraceMs of [0, -5, Number.NaN, Number.POSITIVE_INFINITY, MAX_TIMER_DELAY_MS + 1]) {
    assert.throws(() => resolveConfig({ disposeGraceMs }), /disposeGraceMs/)
  }
  assert.throws(() => resolveConfig({ providerName: '   ' }), /providerName must not be blank/)
  assert.throws(() => resolveConfig({ provider: 'x' }), /model must be set when provider is set/)
  assert.equal(resolveConfig({ timeoutMs: MAX_TIMER_DELAY_MS }).timeoutMs, MAX_TIMER_DELAY_MS)
})

test('the prompt is one argv element after -- and is not duplicated', () => {
  const prompt = 'multi\nline "quoted" $HOME prompt'
  const args = buildPiArgs(resolveConfig({}), prompt)
  assert.equal(args.filter(value => value === prompt).length, 1)
  assert.equal(args[args.indexOf('--') + 1], prompt)
  assert.equal(args[args.length - 1], prompt)
})
