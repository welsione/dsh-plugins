import test from 'node:test'
import assert from 'node:assert/strict'
import { createVoiceStateMachine } from '../lib/state-machine.js'
import { chunkUtterance, createStreamChunker } from '../lib/tts/chunker.js'
import { truncateSpoken } from '../lib/context.js'
import { detectBotIntent, detectSafetyPartial, isTurnComplete } from '../lib/brains/router.js'
import { createInterruptController } from '../lib/interrupt/controller.js'
import { parseInbound, validateInbound } from '../../lib/protocol.js'
import { createStateMachine } from '../../lib/state-machine.js'

test('full-duplex voice state machine covers barge-in and AI interrupt paths', () => {
  const machine = createVoiceStateMachine()
  machine.transition('listening')
  machine.transition('user_speaking')
  machine.transition('endpointing')
  machine.transition('thinking')
  machine.transition('speaking')
  machine.transition('interrupted')
  machine.transition('listening')
  machine.transition('user_speaking')
  machine.transition('ai_interrupting')
  machine.transition('speaking')
  assert.equal(machine.orbState(), 'speaking')
  assert.throws(() => machine.transition('endpointing'), /cannot transition/)
})

test('dsh-bot orb protocol accepts interrupted, ai_interrupting, telemetry, and spoken barge-in', () => {
  const machine = createStateMachine()
  machine.transition('listening')
  machine.transition('thinking')
  machine.transition('speaking')
  machine.applyVoiceState('interrupted', 'voice')
  assert.equal(machine.state, 'interrupted')
  machine.applyVoiceState('listening', 'voice')
  machine.applyVoiceState('ai_interrupting', 'voice')
  assert.equal(machine.state, 'ai_interrupting')

  const telemetry = validateInbound(parseInbound(JSON.stringify({
    type: 'voice_telemetry',
    inputLevel: 0.2,
    outputLevel: 0.7,
    state: 'speaking',
    interrupt: 'none',
  })))
  assert.equal(telemetry.inputLevel, 0.2)
  const barge = validateInbound({ type: 'barge_in', spokenOffset: 4, spokenText: 'Hell' })
  assert.equal(barge.spokenText, 'Hell')
  assert.throws(() => validateInbound({ type: 'voice_telemetry', inputLevel: 2, outputLevel: 0 }), /between 0 and 1/)
})

test('sentence chunking, spoken truncation, routing, and interrupt decisions are exact', () => {
  assert.deepEqual(chunkUtterance('Hello there. Next clause, then done!'), ['Hello there.', ' Next clause, then done!'])
  assert.equal(chunkUtterance('First sentence is here. Second sentence stays later.')[0], 'First sentence is here.')
  const stream = createStreamChunker()
  assert.deepEqual(stream.push('Hello'), [])
  assert.deepEqual(stream.push(' there. And'), ['Hello there.'])
  assert.deepEqual(stream.flush(), [' And'])

  const truncated = truncateSpoken('Hello there, friend.', 5)
  assert.equal(truncated.heardText, 'Hello')
  assert.equal(truncated.unspokenText, ' there, friend.')

  const bots = [{ id: 'notes', name: 'Notes', aliases: ['note'] }]
  assert.equal(detectBotIntent('switch to notes', bots).kind, 'switch')
  assert.equal(detectBotIntent('switch to notes', bots).bot.id, 'notes')
  assert.equal(detectSafetyPartial('please rm -rf /tmp/x').unsafe, true)
  assert.equal(isTurnComplete('I want to'), false)
  assert.equal(isTurnComplete('I want to switch'), true)

  const interrupts = createInterruptController()
  interrupts.ingestSlowEvent({ type: 'task_complete', task: { status: 'completed', toBotId: 'notes' } })
  const decision = interrupts.evaluate({ state: 'user_speaking', partial: 'and then', vadSpeaking: true })
  assert.equal(decision.action, 'ai_interrupt')
  assert.match(decision.interjection, /notes finished/i)
})
