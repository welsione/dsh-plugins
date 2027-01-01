import test from 'node:test'
import assert from 'node:assert/strict'
import { parseBotCommand } from '../lib/commands.js'
import { parseInbound, validateInbound } from '../lib/protocol.js'
import { createStateMachine } from '../lib/state-machine.js'

test('text commands parse switch, dispatch, and confirmation without an orb', () => {
  assert.deepEqual(parseBotCommand('/bot switch coder'), { kind: 'switch', target: 'coder' })
  assert.deepEqual(parseBotCommand('/bot dispatch coder write tests'), { kind: 'dispatch', bot: 'coder', task: 'write tests' })
  assert.deepEqual(parseBotCommand('/bot approve'), { kind: 'confirm', id: undefined, decision: 'approve' })
  assert.equal(parseBotCommand('hello'), undefined)
})

test('protocol validates inbound text and control commands', () => {
  assert.equal(validateInbound(parseInbound('{"type":"ping"}')).type, 'ping')
  assert.equal(validateInbound({ type: 'user_input', transcript: 'hi' }).text, 'hi')
  assert.throws(() => validateInbound({ type: 'user_input', text: '  ' }), /non-empty/)
})

test('state machine allows the documented orb states and barge-in', () => {
  const machine = createStateMachine()
  machine.transition('listening')
  machine.transition('thinking')
  machine.transition('speaking')
  machine.bargeIn()
  assert.equal(machine.state, 'idle')
  machine.transition('thinking')
  machine.transition('confirming')
  assert.equal(machine.bargeIn(), 'confirming')
})
