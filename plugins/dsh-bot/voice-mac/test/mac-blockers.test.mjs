import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { copyFileSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { wavToPcm } from '../lib/pcm.js'
import { resolveSherpaPython } from '../lib/asr/runtime.js'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createFastBrain, pickServedModelId } from '../lib/brains/fast.js'
import { createMacosAudioIo } from '../lib/audio/macos.js'
import { conversionSilencedSignal, deinterleave, downmixChannels } from '../lib/audio/downmix.js'
import { createSenseVoiceAsr, createWhisperAsr } from '../lib/asr/providers.js'
import { findModelDir, inspectWhisperModel, probeSherpaRuntime } from '../lib/asr/runtime.js'
import { execFileSync } from 'node:child_process'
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
      model: 'local',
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
      model: 'local',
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
  const sense = createSenseVoiceAsr({ modelDir: join(tmpdir(), 'no-such-sensevoice') })
  assert.equal(sense.available, false)
  const whisper = createWhisperAsr({ model: join(tmpdir(), 'whisper-small-hf') })
  assert.equal(whisper.available, false)
  assert.match(String(whisper.detail), /missing|not installed|not found|cannot load|ggml/i)
  const kokoro = createKokoroTts({})
  assert.equal(kokoro.available, false)
  const say = createMacosSayTts({})
  if (process.platform !== 'darwin') assert.equal(say.available, false)
})

test('3-channel voice-processing buffer downmix keeps channel 0 signal', () => {
  const frames = 320
  const ch0 = new Float32Array(frames)
  const silent = new Float32Array(frames)
  for (let i = 0; i < frames; i += 1) ch0[i] = Math.sin(i / 8) * 0.4
  const mono = downmixChannels([ch0, silent, silent])
  assert.ok(Math.max(...mono.map(Math.abs)) > 0.2)
  assert.equal(conversionSilencedSignal([ch0, silent, silent], mono), false)
  const interleaved = new Float32Array(frames * 3)
  for (let i = 0; i < frames; i += 1) {
    interleaved[i * 3] = ch0[i]
    interleaved[i * 3 + 1] = 0
    interleaved[i * 3 + 2] = 0
  }
  const fromInterleaved = downmixChannels(deinterleave(interleaved, 3))
  assert.ok(Math.max(...fromInterleaved.map(Math.abs)) > 0.2)
  const zeroed = new Float32Array(frames)
  assert.equal(conversionSilencedSignal([ch0, silent, silent], zeroed), true)
})

test('wrong fast-brain model ids fail closed and explicit served ids are kept', async () => {
  const server = createServer((req, res) => {
    if (req.url === '/v1/models') {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ data: [{ id: 'local' }, { id: 'qwen-fast' }] }))
      return
    }
    if (req.url === '/v1/chat/completions') {
      let body = ''
      req.on('data', (chunk) => { body += chunk })
      req.on('end', () => {
        const payload = JSON.parse(body)
        if (payload.model !== 'local' && payload.model !== 'qwen-fast') {
          res.writeHead(404, { 'content-type': 'application/json' })
          res.end(JSON.stringify({ error: { code: 'model_not_found' } }))
          return
        }
        res.writeHead(200, { 'content-type': 'text/event-stream' })
        res.write('data: {"choices":[{"delta":{"content":"ok-' + payload.model + '"}}]}\n\n')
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
  try {
    const bad = createFastBrain({
      endpoint: 'http://127.0.0.1:' + port + '/v1',
      model: 'definitely-not-a-model',
      provider: 'openai-compatible',
      failClosed: true,
    })
    await assert.rejects(() => bad.decide({ text: 'ping' }), /not served|definitely-not-a-model/)
    assert.equal(bad.model, 'definitely-not-a-model')

    const nickname = createFastBrain({
      endpoint: 'http://127.0.0.1:' + port + '/v1',
      model: 'splash-fast',
      provider: 'openai-compatible',
      failClosed: true,
    })
    await assert.rejects(() => nickname.decide({ text: 'ping' }), /not served|splash-fast/)
    assert.equal(nickname.model, 'splash-fast')

    const explicit = createFastBrain({
      endpoint: 'http://127.0.0.1:' + port + '/v1',
      model: 'qwen-fast',
      provider: 'openai-compatible',
      failClosed: true,
    })
    const result = await explicit.decide({ text: 'ping' })
    assert.equal(explicit.model, 'qwen-fast')
    assert.equal(result.reply, 'ok-qwen-fast')
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
})

test('HuggingFace whisper directories are not treated as whisper-cli models', () => {
  const dir = mkdtempSync(join(tmpdir(), 'whisper-small-'))
  writeFileSync(join(dir, 'config.json'), '{}')
  writeFileSync(join(dir, 'model.safetensors'), 'hf')
  const inspected = inspectWhisperModel(dir, { binary: 'whisper-cli' })
  assert.equal(inspected.ok, false)
  assert.match(inspected.detail, /HuggingFace|whisper-cli cannot load|ggml/)
})

function writeSpeechFixture(wavPath) {
  if (process.platform === 'darwin') {
    try {
      execFileSync('say', ['-o', wavPath, '--file-format=WAVE', '--data-format=LEI16@16000', 'hello world'])
      if (readFileSync(wavPath).length > 44) return
    } catch { /* fall through to the bundled fixture */ }
  }
  copyFileSync(join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'hello-world.wav'), wavPath)
}

test('generated speech wav transcribes when a real ASR runtime exists, otherwise the adapter stays unavailable', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'speech-wav-'))
  const wav = join(dir, 'hello.wav')
  writeSpeechFixture(wav)
  const pcm = wavToPcm(readFileSync(wav))
  assert.ok(pcm.length > 1600, 'speech fixture must contain samples')
  const sherpa = probeSherpaRuntime()
  const modelRoots = [process.env.VOICE_MODELS_DIR, '/Volumes/Data/models'].filter(Boolean)
  const paraformerDir = process.env.SHERPA_PARAFORMER_DIR || findModelDir(modelRoots, /paraformer/i)
  const senseDir = process.env.SHERPA_SENSEVOICE_DIR || findModelDir(modelRoots, /sensevoice|sense-voice/i)
  const asr = createSenseVoiceAsr({ modelDir: senseDir }).available
    ? createSenseVoiceAsr({ modelDir: senseDir })
    : createParaformerAsr({ modelDir: paraformerDir })
  const whisper = createWhisperAsr({ model: process.env.WHISPER_MODEL || '' })
  if (asr.available === true) {
    asr.startUtterance()
    const frame = 320
    for (let offset = 0; offset < pcm.length; offset += frame) {
      asr.writePcm(pcm.subarray(offset, Math.min(pcm.length, offset + frame)))
      asr.accept()
    }
    const partial = asr.accept().partial
    let laterPartial = ''
    const deadline = Date.now() + 5000
    while (Date.now() < deadline) {
      laterPartial = asr.accept().partial
      if (String(laterPartial || '').trim() !== '') break
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
    const finished = asr.finish()
    assert.notEqual(String(finished.final || '').trim(), '')
    if (asr.partialMode === 'chunked-offline' || asr.partialMode === 'streaming') {
      assert.notEqual(String(laterPartial || partial || '').trim(), '')
    }
    asr.reset()
    return
  }
  if (whisper.available === true) {
    whisper.startUtterance()
    whisper.writePcm(pcm)
    const finished = await Promise.resolve(whisper.finish())
    assert.notEqual(String(finished.final || '').trim(), '')
    return
  }
  assert.equal(asr.available, false)
  assert.match(String(asr.detail), /missing|not installed|tokens|model/i)
  assert.equal(whisper.available, false)
  assert.notEqual(String(whisper.detail || ''), '')
  if (!sherpa.available) assert.match(sherpa.detail, /sherpa_onnx|sherpa-onnx|venv/)
})

test('macos-audio adapter surfaces an unexpected helper exit', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'exit-helper-'))
  const helper = join(dir, 'macos-audio')
  writeFileSync(helper, `#!/usr/bin/env node
process.stdout.write(Buffer.alloc(640), () => setTimeout(() => process.exit(5), 40))
`)
  execFileSync('chmod', ['+x', helper])
  const io = createMacosAudioIo({ helperPath: helper, allowNonDarwin: true, startTimeoutMs: 500 })
  const errors = []
  io.onError((error) => errors.push(error))
  await io.start()
  try {
    const deadline = Date.now() + 1500
    while (errors.length === 0 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 20))
    }
    assert.equal(errors.length, 1)
    assert.match(errors[0].message, /exited unexpectedly/)
    assert.match(String(io.captureError()), /exited unexpectedly/)
  } finally {
    await io.stop()
  }
})

test('macos-audio adapter fails loudly when the helper reports silent conversion', async () => {
  const helper = join(mkdtempSync(join(tmpdir(), 'silent-helper-')), 'macos-audio')
  writeFileSync(helper, `#!/usr/bin/env node
process.stderr.write('macos-audio capture conversion produced silence while the microphone had signal (3 channels)\\n')
process.exit(3)
`)
  execFileSync('chmod', ['+x', helper])
  const io = createMacosAudioIo({ helperPath: helper, allowNonDarwin: true, startTimeoutMs: 2000 })
  await assert.rejects(() => io.start(), /silent|silence|AUDIO_/)
})

test('production run refuses mock ASR and looks for a venv Python', async () => {
  const home = mkdtempSync(join(tmpdir(), 'dsh-asr-default-'))
  const dataDir = join(home, 'dsh-bot')
  mkdirSync(dataDir, { recursive: true })
  writeFileSync(join(dataDir, 'voice-config.json'), JSON.stringify({
    fastBrainProfile: 'splash-fast',
    asrAdapter: 'mock',
    ttsAdapter: 'macos-say',
  }))
  const python = resolveSherpaPython()
  assert.equal(typeof python, 'string')
  if (process.platform === 'darwin') {
    await assert.rejects(
      () => resolveRunConfig({ dataDir, audioBackend: 'mock' }, { DSH_HOME: home }),
      /refused mock audio/,
    )
  }
  try {
    const run = await resolveRunConfig({ dataDir }, { DSH_HOME: home })
    assert.notEqual(run.config.asrAdapter, 'mock')
    assert.notEqual(run.config.asrAdapter, 'auto')
  } catch (error) {
    assert.match(String(error instanceof Error ? error.message : error), /refused mock ASR|sherpa_onnx|no local ASR/)
  }
})
