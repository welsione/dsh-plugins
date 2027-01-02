import test from 'node:test'
import assert from 'node:assert/strict'
import { createTestEngine, silenceFrames, speakFrames, waitFor } from './helpers.mjs'
import { createMockTts } from '../lib/tts/mock.js'
import { toneFrame } from '../lib/validate.js'

test('streaming ASR emits partials and a final transcript after VAD endpoint', async () => {
  const { engine, audio, asr } = createTestEngine({
    replyFor: async (text) => 'Ack ' + text,
  })
  asr.enqueue('圆球 hello orb')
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
  const { engine, audio, asr } = createTestEngine({
    msPerChar: 30,
    replyFor: async () => reply,
  })
  asr.enqueue('圆球 停一下')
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
  asr.enqueue('圆球 please rm -rf /tmp/voice-demo now')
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
  asr.enqueue('圆球 tell me a story')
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

test('barge-in during clause 1 after slow synthesis does not count unplayed later clauses', async () => {
  const clause1 = '你好呀！'
  const clause2 = '我是 DSH，一个快速响应的语音助手。'
  const inner = createMockTts({ msPerChar: 40 })
  const tts = {
    ...inner,
    async *stream(text) {
      await new Promise((resolve) => setTimeout(resolve, 180))
      yield* inner.stream(text)
    },
    cancel() { inner.cancel() },
  }
  const { engine, audio, asr } = createTestEngine({ tts, msPerChar: 40 })
  asr.enqueue('圆球 interrupt me')
  asr.enqueue('圆球 停')
  engine.fastBrain.decide = async (input) => {
    input.onDelta?.(clause1, clause1)
    await new Promise((resolve) => setTimeout(resolve, 20))
    input.onDelta?.(clause2, clause1 + clause2)
    return { reply: clause1 + clause2, intent: { kind: 'chat' }, safety: { unsafe: false }, source: 'script' }
  }
  await engine.start()
  try {
    await speakFrames(engine, audio, 10)
    await silenceFrames(engine, audio, 10)
    await waitFor(() => engine.events.some((event) => event.type === 'tts_chunk' && String(event.text).includes('你好呀')))
    await new Promise((resolve) => setTimeout(resolve, 60))
    await speakFrames(engine, audio, 8)
    const barge = await waitFor(() => engine.events.find((event) => event.type === 'barge_in'))
    assert.ok(barge.spokenOffset <= clause1.length, 'spokenOffset ' + barge.spokenOffset + ' exceeded clause 1')
    assert.equal(barge.heardText.includes('我是 DSH'), false)
    assert.equal(barge.fullText.startsWith(clause1), true)
    assert.equal(engine.events.some((event) => event.type === 'tts_chunk' && String(event.text).includes('我是 DSH')), false)
  } finally {
    await engine.stop()
  }
})

test('late LLM deltas after barge-in cannot reopen playback or mutate context', async () => {
  const { engine, audio, asr } = createTestEngine({ msPerChar: 20 })
  asr.enqueue('圆球 hold the stream')
  asr.enqueue('圆球 停')
  let release
  const held = new Promise((resolve) => { release = resolve })
  engine.fastBrain.decide = async (input) => {
    input.onDelta?.('First clause is playing. ', 'First clause is playing. ')
    await held
    if (input.signal?.aborted) {
      input.onDelta?.('Late clause must not play.', 'First clause is playing. Late clause must not play.')
      return { reply: 'First clause is playing. Late clause must not play.', intent: { kind: 'chat' }, safety: { unsafe: false }, source: 'script' }
    }
    input.onDelta?.('Second clause arrives later.', 'First clause is playing. Second clause arrives later.')
    return { reply: 'First clause is playing. Second clause arrives later.', intent: { kind: 'chat' }, safety: { unsafe: false }, source: 'script' }
  }
  await engine.start()
  try {
    await speakFrames(engine, audio, 10)
    await silenceFrames(engine, audio, 10)
    await waitFor(() => engine.events.some((event) => event.type === 'tts_chunk'))
    await speakFrames(engine, audio, 8)
    const barge = await waitFor(() => engine.events.find((event) => event.type === 'barge_in'))
    const chunksBefore = engine.events.filter((event) => event.type === 'tts_chunk').length
    const turnsBefore = engine.context.snapshot().turns.map((turn) => ({ ...turn }))
    release()
    await new Promise((resolve) => setTimeout(resolve, 120))
    const chunksAfter = engine.events.filter((event) => event.type === 'tts_chunk')
    assert.equal(chunksAfter.length, chunksBefore)
    assert.equal(chunksAfter.some((event) => String(event.text).includes('Late clause')), false)
    assert.equal(chunksAfter.some((event) => String(event.text).includes('Second clause')), false)
    assert.deepEqual(engine.context.snapshot().turns, turnsBefore)
    assert.equal(engine.context.snapshot().turns.at(-1).text, barge.heardText)
  } finally {
    release?.()
    await engine.stop()
  }
})

test('engine stays thinking while TTS synthesizes and switches to speaking only when audio starts', async () => {
  const inner = createMockTts({ msPerChar: 8 })
  const tts = {
    ...inner,
    async *stream(text) {
      await new Promise((resolve) => setTimeout(resolve, 80))
      yield* inner.stream(text)
    },
    cancel() { inner.cancel() },
  }
  const { engine } = createTestEngine({ tts, replyFor: async () => 'hello there' })
  await engine.start()
  try {
    const speaking = engine.speak('hello there')
    await new Promise((resolve) => setTimeout(resolve, 25))
    assert.equal(engine.machine.state, 'thinking')
    assert.equal(engine.events.some((event) => event.type === 'tts_chunk'), false)
    await waitFor(() => engine.events.some((event) => event.type === 'tts_chunk'))
    assert.equal(engine.machine.state, 'speaking')
    await speaking
  } finally {
    await engine.stop()
  }
})

test('low-level playback echo does not barge in but sustained loud user speech does', async () => {
  const reply = 'This reply is long enough to stay in the speaking state while echo and speech are injected.'
  const { engine, audio, asr } = createTestEngine({ msPerChar: 30, replyFor: async () => reply })
  asr.enqueue('圆球 停一下')
  await engine.start()
  try {
    const speaking = engine.speak(reply)
    await waitFor(() => engine.machine.state === 'speaking' && engine.events.some((event) => event.type === 'tts_chunk'))
    await speakFrames(engine, audio, 8, 0.15)
    assert.equal(engine.events.some((event) => event.type === 'barge_in'), false)
    assert.equal(engine.machine.state, 'speaking')
    await speakFrames(engine, audio, 8, 0.5)
    const barge = await waitFor(() => engine.events.find((event) => event.type === 'barge_in'))
    assert.equal(barge.reason, 'sustained_user_speech')
    assert.equal(engine.machine.state, 'user_speaking')
    await speaking
  } finally {
    await engine.stop()
  }
})

test('post-playback tail guard ignores echo before opening a new turn', async () => {
  const { engine, audio } = createTestEngine({ msPerChar: 10, replyFor: async () => 'ok' })
  await engine.start()
  try {
    await engine.speak('hello')
    assert.equal(engine.machine.state, 'listening')
    const before = engine.events.length
    await speakFrames(engine, audio, 12, 0.5)
    const added = engine.events.slice(before)
    assert.equal(added.some((event) => event.type === 'vad' && event.event === 'speech_start'), false)
    assert.equal(engine.machine.state, 'listening')
  } finally {
    await engine.stop()
  }
})

test('engine applies the configured VAD threshold', async () => {
  const { engine, audio } = createTestEngine({
    useDefaultVad: true,
    configVadThreshold: 0.5,
    replyFor: async () => 'ok',
  })
  await engine.start()
  try {
    await speakFrames(engine, audio, 10, 0.15)
    assert.equal(engine.events.some((event) => event.type === 'vad' && event.event === 'speech_start'), false)
    assert.equal(engine.machine.state, 'listening')
  } finally {
    await engine.stop()
  }
})

test('speech without a wake word is ignored before the brain', async () => {
  const seen = []
  const { engine, audio, asr } = createTestEngine({ replyFor: async (text) => { seen.push(text); return 'should not happen' } })
  asr.enqueue('其他人随便聊几句')
  await engine.start()
  try {
    await speakFrames(engine, audio, 12)
    await silenceFrames(engine, audio, 12)
    await waitFor(() => engine.machine.state === 'listening')
    assert.equal(seen.length, 0)
    assert.equal(engine.events.some((event) => event.type === 'tts_chunk'), false)
    assert.equal(engine.events.some((event) => event.type === 'ignored_utterance'), true)
    assert.equal(engine.context.snapshot().turns.length, 0)
  } finally {
    await engine.stop()
  }
})

test('wake word prefix is stripped before the request reaches the brain', async () => {
  let seen = ''
  const { engine, audio, asr } = createTestEngine({
    replyFor: async (text) => { seen = text; return 'Ack' },
  })
  asr.enqueue('圆球，你好')
  await engine.start()
  try {
    await speakFrames(engine, audio, 12)
    await silenceFrames(engine, audio, 12)
    await waitFor(() => engine.events.some((event) => event.type === 'fast_brain'))
    assert.equal(seen, '你好')
    assert.equal(engine.snapshot().lastFinal, '你好')
  } finally {
    await engine.stop()
  }
})

test('wake-word-only utterance gets a short acknowledgement', async () => {
  const { engine, audio, asr } = createTestEngine({ replyFor: async () => 'unused' })
  asr.enqueue('圆球')
  await engine.start()
  try {
    await speakFrames(engine, audio, 10)
    await silenceFrames(engine, audio, 10)
    await waitFor(() => engine.events.some((event) => event.type === 'tts_chunk'))
    const chunk = engine.events.find((event) => event.type === 'tts_chunk')
    assert.equal(chunk.text, '我在。')
  } finally {
    await engine.stop()
  }
})

test('steady low-level noise raises the adaptive VAD floor', async () => {
  const { engine, audio } = createTestEngine({ replyFor: async () => 'ok' })
  await engine.start()
  try {
    await speakFrames(engine, audio, 2, 0.04)
    await speakFrames(engine, audio, 10, 0.08)
    assert.equal(engine.events.some((event) => event.type === 'vad' && event.event === 'speech_start'), false)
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
