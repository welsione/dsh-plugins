import test from 'node:test'
import assert from 'node:assert/strict'
import { createEchoCanceller } from '../lib/audio/aec.js'
import { createEnergyVad } from '../lib/vad/energy.js'
import { silentFrame, toneFrame, FRAME_SAMPLES } from '../lib/validate.js'

test('AEC suppresses playback echo so TTS does not look like user speech', () => {
  const aec = createEchoCanceller({ enabled: true })
  const playback = toneFrame(FRAME_SAMPLES, 0.6, 240)
  aec.rememberPlayback(playback)
  const echo = new Int16Array(FRAME_SAMPLES)
  for (let i = 0; i < FRAME_SAMPLES; i += 1) echo[i] = Math.round(playback[i] * 0.9)
  const result = aec.process(echo)
  assert.equal(result.echoLikely, true)
  assert.ok(result.residualLevel < result.captureLevel)
  assert.ok(result.residualLevel < 0.12)

  const user = toneFrame(FRAME_SAMPLES, 0.55, 180)
  aec.rememberPlayback(playback)
  const mixed = aec.process(user)
  assert.equal(mixed.echoLikely, false)
})

test('VAD ignores brief coughs and reports sustained speech start and end', () => {
  let now = 0
  const vad = createEnergyVad({ startMs: 180, endMs: 200, threshold: 0.08, frameMs: 20, now: () => now })
  for (let i = 0; i < 3; i += 1) {
    now += 20
    const cough = vad.accept(toneFrame(FRAME_SAMPLES, 0.5, 200))
    assert.equal(cough.events.some((event) => event.type === 'speech_start'), false)
  }
  for (let i = 0; i < 4; i += 1) {
    now += 20
    vad.accept(silentFrame())
  }
  assert.equal(vad.snapshot().speaking, false)

  let started = false
  for (let i = 0; i < 10; i += 1) {
    now += 20
    const result = vad.accept(toneFrame(FRAME_SAMPLES, 0.5, 200))
    if (result.events.some((event) => event.type === 'speech_start')) started = true
  }
  assert.equal(started, true)
  let ended = false
  for (let i = 0; i < 12; i += 1) {
    now += 20
    const result = vad.accept(silentFrame())
    if (result.events.some((event) => event.type === 'speech_end')) ended = true
  }
  assert.equal(ended, true)
})
