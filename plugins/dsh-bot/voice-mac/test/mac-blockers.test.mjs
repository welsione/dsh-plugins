import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createFastBrain, pickServedModelId } from '../lib/brains/fast.js'
import { createMacosAudioIo } from '../lib/audio/macos.js'
import { resolveRunConfig } from '../lib/cli.js'
import { resolveVoiceDataDir } from '../lib/config.js'
import { discoverModels, dedupeDirs } from '../lib/models/discover.js'
import { createParaformerAsr } from '../lib/asr/providers.js'
import { createKokoroTts, createMacosSayTts } from '../lib/tts/providers.js'
import { createVoiceEngine } from '../lib/engine.js'
import { createMockAudioIo } from '../lib/audio/mock.js'
import { createMockAsr } from '../lib/asr/mock.js'
import { createEnergyVad } from '../lib/vad/energy.js'
import { createMockTts } from '../lib/tts/mock.js'
import { VoiceError } from '../lib/errors.js'

test('pickServedModelId prefers local over profile nicknames', () => {
  assert.equal(pickServedModelId({ data: [{ id: 'splash-fast' }, { id: 'local' }] }), 'local')
  assert.equal(pickServedModelId({ data: [{ id: 'qwen' }] }), 'qwen')
})

test('fast brain streams SSE tokens and fails closed on 404 without echoing', async () => {
  const server = createServer((req, res) => {
    if (req.url === '/v1/models') {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ data: [{ id: 'local' }] }))
      return
    }
    if (req.url === '/v1/chat/completions') {
      let body = ''
      req.on('data', (chunk) => { body += chunk })
      req.on('end', () => {
        const payload = JSON.parse(body)
        assert.equal(payload.model, 'local')
        assert.equal(payload.stream, true)
        res.writeHead(200, { 'content-type': 'text/event-stream' })
        res.write('data: {"choices":[{"delta":{"content":"Hello"}}]}\n\n')
        res.write('data: {"choices":[{"delta":{"content":" there."}}]}\n\n')
        res.write('data: [DONE]\n\n')
        res.end()
      })
      return
    }
    res.writeHead(404)
    res.end()
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = server.address().port
  const deltas = []
  try {
    const brain = createFastBrain({
      endpoint: 'http://127.0.0.1:' + port + '/v1',
      model: 'splash-fast',
      provider: 'openai-compatible',
      profileId: 'splash-fast',
      failClosed: true,
    })
    const result = await brain.decide({ text: 'ping', onDelta(delta) { deltas.push(delta) } })
    assert.equal(result.reply, 'Hello there.')
    assert.deepEqual(deltas, ['Hello', ' there.'])
    assert.equal(result.reply.includes('I heard you'), false)
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }

  const missing = createServer((_req, res) => {
    res.writeHead(404, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ error: { code: 'model_not_found' } }))
  })
  await new Promise((resolve) => missing.listen(0, '127.0.0.1', resolve))
  const missingPort = missing.address().port
  try {
    const brain = createFastBrain({
      endpoint: 'http://127.0.0.1:' + missingPort + '/v1',
      model: 'splash-fast',
      provider: 'openai-compatible',
      failClosed: true,
    })
    await assert.rejects(() => brain.decide({ text: 'do not echo me' }), (error) => {
      assert.equal(error instanceof VoiceError, true)
      assert.equal(String(error.message).includes('I heard you'), false)
      return true
    })
  } finally {
    await new Promise((resolve) => missing.close(resolve))
  }
})

test('voice-mac resolves DSH_HOME and loads voice-config.json for run', async () => {
  const home = mkdtempSync(join(tmpdir(), 'dsh-home-'))
  const dataDir = join(home, 'dsh-bot')
  mkdirSync(dataDir, { recursive: true })
  writeFileSync(join(dataDir, 'voice-config.json'), JSON.stringify({
    fastBrainProfile: 'splash-fast',
    asrAdapter: 'mock',
    ttsAdapter: 'macos-say',
    keepAlive: true,
  }))
  const resolved = resolveVoiceDataDir({ env: { DSH_HOME: home } })
  assert.equal(resolved, dataDir)
  const run = await resolveRunConfig({ dataDir, allowMock: true, audioBackend: 'mock' }, { DSH_HOME: home })
  assert.equal(run.config.fastBrainProfile, 'splash-fast')
  assert.equal(run.config.ttsAdapter, 'macos-say')
  assert.equal(run.config.dataDir, dataDir)
})

test('model discovery deduplicates VOICE_MODELS_DIR and /Volumes/Data/models', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'voice-dedupe-'))
  mkdirSync(join(dir, 'kokoro-v1'))
  const dirs = dedupeDirs([dir, dir, dir + '/'])
  assert.equal(dirs.length, 1)
  const discovered = await discoverModels({
    endpoints: [],
    modelDirs: [dir, dir],
    runtime: { say: false, sherpaOnnx: false, kokoro: false, breeze: false, whisper: false },
  })
  const kokoro = discovered.tts.filter((item) => item.provider === 'kokoro')
  assert.equal(kokoro.length, 1)
  assert.equal(kokoro[0].available, false)
})

test('capture pipeline forwards PCM frames into ASR', async () => {
  const audio = createMockAudioIo()
  const asr = createMockAsr({ partialMs: 40, frameMs: 20 })
  asr.enqueue('hello frames')
  const engine = createVoiceEngine({
    audioBackend: 'mock',
    asrAdapter: 'mock',
    ttsAdapter: 'mock',
    fastBrainProfile: 'mock',
    keepAlive: false,
  }, {
    audio,
    asr,
    tts: createMockTts({ msPerChar: 8 }),
    vad: createEnergyVad({ startMs: 80, endMs: 80, threshold: 0.08, frameMs: 20 }),
    connectSlow: false,
    replyFor: async (text) => 'Ack ' + text,
  })
  await engine.start()
  try {
    audio.injectTone({ frames: 10, amplitude: 0.5, hz: 190 })
    await engine.drain()
    assert.ok((asr.snapshot().pcmFrames ?? 0) > 0)
  } finally {
    await engine.stop()
  }
})

test('macOS audio adapter fails loudly when the native helper is missing', () => {
  assert.throws(
    () => createMacosAudioIo({ helperPath: join(tmpdir(), 'missing-macos-audio'), allowNonDarwin: true }),
    /not built|AUDIO_HELPER_MISSING|macOS audio/,
  )
})

test('ASR and TTS availability is honest when runtime or model is missing', () => {
  const paraformer = createParaformerAsr({ modelDir: join(tmpdir(), 'no-such-paraformer') })
  assert.equal(paraformer.available, false)
  assert.match(paraformer.kind, /unavailable/)
  const kokoro = createKokoroTts({})
  assert.equal(kokoro.available, false)
  const say = createMacosSayTts({})
  if (process.platform !== 'darwin') assert.equal(say.available, false)
})
