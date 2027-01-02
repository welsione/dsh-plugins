import { createMockAsr } from '../lib/asr/mock.js'
import { createMockAudioIo } from '../lib/audio/mock.js'
import { createVoiceEngine } from '../lib/engine.js'
import { createMockTts } from '../lib/tts/mock.js'
import { createEnergyVad } from '../lib/vad/energy.js'

export function createTestEngine(extra = {}) {
  const audio = extra.audio ?? createMockAudioIo({ realtime: false })
  const asr = extra.asr ?? createMockAsr({ partialMs: 40, frameMs: 20 })
  const tts = extra.tts ?? createMockTts({ msPerChar: extra.msPerChar ?? 8 })
  const vad = extra.useDefaultVad === true
    ? undefined
    : (extra.vad ?? createEnergyVad({ startMs: 80, endMs: 80, threshold: 0.08, frameMs: 20 }))
  const engine = createVoiceEngine({
    audioBackend: 'mock',
    asrAdapter: 'mock',
    ttsAdapter: 'mock',
    bargeInMinSpeechMs: 80,
    vadSpeechStartMs: 80,
    vadSpeechEndMs: 80,
    vadThreshold: extra.configVadThreshold ?? 0.12,
    ttsMsPerChar: extra.msPerChar ?? 8,
    dshBotPort: extra.dshBotPort ?? 17890,
    dshBotToken: extra.dshBotToken ?? '',
    dshBotDataDir: extra.dshBotDataDir,
    fastBrainEndpoint: extra.fastBrainEndpoint ?? '',
  }, {
    audio,
    asr,
    tts,
    vad,
    connectSlow: extra.connectSlow === true,
    slowBrain: extra.slowBrain,
    replyFor: extra.replyFor,
    bots: extra.bots,
    autoAdvancePlayback: true,
  })
  return { engine, audio, asr, tts, vad }
}

export async function speakFrames(engine, audio, frames = 8, amplitude = 0.5) {
  audio.injectTone({ frames, amplitude, hz: 190 })
  await engine.drain()
}

export async function silenceFrames(engine, audio, frames = 8) {
  audio.injectSilence(frames)
  await engine.drain()
}

export async function waitFor(predicate, timeoutMs = 2000) {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    const value = await predicate()
    if (value) return value
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  throw new Error('timeout waiting for condition')
}
