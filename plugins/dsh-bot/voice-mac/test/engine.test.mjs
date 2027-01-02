import test from 'node:test'
import assert from 'node:assert/strict'
import { createTestEngine, silenceFrames, speakFrames, waitFor } from './helpers.mjs'
import { createMockTts } from '../lib/tts/mock.js'
import { toneFrame } from '../lib/validate.js'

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

test('ASR receives pre-roll frames from before VAD speech_start in capture order', async () => {
  const { engine, audio, asr } = createTestEngine()
  asr.enqueue('leading syllables')
  await engine.start()
  try {
    const markers = []
    for (let i = 0; i < 6; i += 1) {
      const frame = toneFrame(320, 0.5, 190, 16000)
      frame[0] = 1200 + i
      markers.push(frame[0])
      audio.inject(frame)
      await engine.drain()
    }
    const log = asr.snapshot().pcmLog ?? []
    assert.ok(log.length >= 4, 'expected pre-roll plus confirmed speech frames')
    const received = log.map((frame) => frame[0])
    const start = received.indexOf(markers[0])
    assert.ok(start >= 0, 'first leading frame must reach ASR')
    assert.deepEqual(received.slice(start, start + markers.length), markers)
    assert.equal(engine.events.some((event) => event.type === 'vad' && event.event === 'speech_start'), true)
  } finally {
    await engine.stop()
  }
})

test('streamed clauses play in FIFO order even when later synthesis finishes first', async () => {
  const played = []
  const inner = createMockTts({ msPerChar: 4 })
  const tts = {
    ...inner,
    async *stream(text) {
      const delay = String(text).includes('Second') ? 15 : 70
      await new Promise((resolve) => setTimeout(resolve, delay))
      yield* inner.stream(text)
    },
    cancel() { inner.cancel() },
  }
  const replyFor = async (_text, ctx) => {
    ctx.onDelta?.('First clause stays complete. ', 'First clause stays complete. ')
    ctx.onDelta?.('Second clause also stays complete.', 'First clause stays complete. Second clause also stays complete.')
    return 'First clause stays complete. Second clause also stays complete.'
  }
  const { engine, audio, asr } = createTestEngine({ tts, replyFor, msPerChar: 4 })
  asr.enqueue('tell me a story')
  const original = engine.fastBrain.decide.bind(engine.fastBrain)
  engine.fastBrain.decide = async (input) => {
    input.onDelta?.('First clause stays complete. ', 'First clause stays complete. ')
    await new Promise((resolve) => setTimeout(resolve, 5))
    input.onDelta?.('Second clause also stays complete.', 'First clause stays complete. Second clause also stays complete.')
    return { reply: 'First clause stays complete. Second clause also stays complete.', intent: { kind: 'chat' }, safety: { unsafe: false }, source: 'script' }
  }
  void original
  await engine.start()
  try {
    await speakFrames(engine, audio, 10)
    await silenceFrames(engine, audio, 10)
    await waitFor(() => engine.context.snapshot().turns.some((turn) => turn.role === 'assistant'), 4000)
    const chunks = engine.events.filter((event) => event.type === 'tts_chunk').map((event) => event.text)
    played.push(...chunks)
    assert.ok(chunks.length >= 2)
    assert.match(chunks[0], /First clause stays complete/)
    assert.match(chunks[chunks.length - 1], /Second clause also stays complete/)
    assert.equal(chunks.join(''), 'First clause stays complete. Second clause also stays complete.')
    const assistant = engine.context.snapshot().turns.find((turn) => turn.role === 'assistant')
    assert.equal(assistant.text, 'First clause stays complete. Second clause also stays complete.')
    assert.equal(assistant.heard, assistant.text)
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
