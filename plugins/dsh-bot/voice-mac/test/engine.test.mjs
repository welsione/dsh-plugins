import test from 'node:test'
import assert from 'node:assert/strict'
import { createTestEngine, silenceFrames, speakFrames, waitFor } from './helpers.mjs'

test('streaming ASR emits partials and a final transcript after VAD endpoint', async () => {
  const { engine, audio, asr } = createTestEngine({
    replyFor: async (text) => 'Ack ' + text,
  })
  asr.enqueue('hello orb')
  await engine.start()
  try {
    await speakFrames(engine, audio, 10)
    assert.equal(engine.machine.state, 'user_speaking')
    assert.ok(engine.events.some((event) => event.type === 'asr_partial'))
    await silenceFrames(engine, audio, 10)
    await waitFor(() => engine.events.some((event) => event.type === 'tts_chunk'))
    assert.equal(engine.snapshot().lastFinal, 'hello orb')
  } finally {
    await engine.stop()
  }
})

test('user barge-in flushes playback under 150ms and truncates spoken context exactly', async () => {
  const reply = 'This spoken reply is long enough to interrupt in the middle of the sentence.'
  const { engine, audio } = createTestEngine({
    msPerChar: 30,
    replyFor: async () => reply,
  })
  await engine.start()
  try {
    const speaking = engine.speak(reply)
    await waitFor(() => engine.machine.state === 'speaking' && engine.events.some((event) => event.type === 'tts_chunk'))
    await new Promise((resolve) => setTimeout(resolve, 90))
    const before = Date.now()
    await speakFrames(engine, audio, 8)
    const barge = await waitFor(() => engine.events.find((event) => event.type === 'barge_in'))
    const latency = Date.now() - before
    assert.ok(latency < 150, 'barge-in latency ' + latency + 'ms')
    assert.ok(barge.latencyMs < 150)
    assert.equal(barge.fullText, reply)
    assert.ok(barge.spokenOffset > 0)
    assert.ok(barge.spokenOffset < reply.length)
    assert.equal(barge.heardText, reply.slice(0, barge.spokenOffset))
    assert.equal(engine.context.snapshot().turns.at(-1).text, barge.heardText)
    assert.equal(audio.playbackQueuedMs(), 0)
    await speaking
  } finally {
    await engine.stop()
  }
})

test('brief click during TTS does not barge in', async () => {
  const { engine, audio } = createTestEngine({
    msPerChar: 25,
    replyFor: async () => 'Short reply stays playing.',
  })
  await engine.start()
  try {
    const speaking = engine.speak('Short reply stays playing.')
    await waitFor(() => engine.machine.state === 'speaking')
    audio.injectTone({ frames: 2, amplitude: 0.6 })
    await engine.drain()
    audio.injectSilence(2)
    await engine.drain()
    assert.equal(engine.events.some((event) => event.type === 'barge_in'), false)
    await speaking
  } finally {
    await engine.stop()
  }
})

test('AI interrupts the user on a dsh-bot task_complete event and keeps uplink active', async () => {
  const { engine, audio, asr } = createTestEngine()
  asr.enqueue('please keep talking about the weather and the long plan')
  await engine.start()
  try {
    await speakFrames(engine, audio, 10)
    assert.equal(engine.machine.state, 'user_speaking')
    await engine.ingestSlowEvent({ type: 'task_complete', task: { status: 'completed', toBotId: 'notes' } })
    const interrupt = engine.events.find((event) => event.type === 'ai_interrupt')
    assert.ok(interrupt)
    assert.match(interrupt.interjection, /notes finished/i)
    assert.equal(engine.snapshot().uplinkActive, true)
    await speakFrames(engine, audio, 6)
    assert.ok(['user_speaking', 'listening', 'speaking', 'ai_interrupting'].includes(engine.machine.state))
  } finally {
    await engine.stop()
  }
})

test('AI interrupts mid-sentence when ASR partials match a safety trigger', async () => {
  const { engine, audio, asr } = createTestEngine()
  asr.enqueue('please rm -rf /tmp/voice-demo now')
  await engine.start()
  try {
    await speakFrames(engine, audio, 12)
    const interrupt = await waitFor(() => engine.events.find((event) => event.type === 'ai_interrupt' && event.reason === 'safety_partial'))
    assert.match(interrupt.interjection, /confirmation/i)
    assert.equal(engine.snapshot().uplinkActive, true)
  } finally {
    await engine.stop()
  }
})

test('TTS sentence cancellation stops remaining chunks', async () => {
  const { engine, tts } = createTestEngine({ msPerChar: 20 })
  await engine.start()
  try {
    const speaking = engine.speak('First sentence is here. Second sentence must not play after cancel.')
    await waitFor(() => engine.events.some((event) => event.type === 'tts_chunk' && event.text.includes('First sentence')))
    await engine.userBargeIn('test_cancel')
    const result = await speaking
    assert.equal(result.cancelled, true)
    const chunks = engine.events.filter((event) => event.type === 'tts_chunk').map((event) => event.text)
    assert.equal(chunks.some((text) => text.includes('First sentence')), true)
    assert.equal(chunks.some((text) => text.includes('Second sentence must not play after cancel.')), false)
    assert.equal(tts.snapshot().cancelled, true)
  } finally {
    await engine.stop()
  }
})

test('live amplitude telemetry is published for orb clients', async () => {
  const { engine, audio } = createTestEngine()
  await engine.start()
  try {
    await speakFrames(engine, audio, 6)
    const telemetry = engine.events.filter((event) => event.type === 'telemetry')
    assert.ok(telemetry.length > 0)
    assert.ok(telemetry.some((event) => event.inputLevel > 0))
    assert.ok(telemetry.every((event) => event.inputLevel >= 0 && event.inputLevel <= 1))
    assert.ok(telemetry.every((event) => typeof event.state === 'string'))
  } finally {
    await engine.stop()
  }
})
