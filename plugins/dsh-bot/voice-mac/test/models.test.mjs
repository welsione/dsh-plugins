import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createFastBrainRegistry } from '../lib/brains/registry.js'
import { createKeepAlive } from '../lib/models/keepalive.js'
import { discoverModels } from '../lib/models/discover.js'
import { createAsrRegistry, createTtsRegistry } from '../lib/models/registry.js'
import { resolveBotModels } from '../lib/models/voices.js'
import { resolveVoiceConfig } from '../lib/config.js'
import { createVoiceEngine } from '../lib/engine.js'
import { createMockAudioIo } from '../lib/audio/mock.js'
import { createEnergyVad } from '../lib/vad/energy.js'

test('fast brain, ASR, and TTS registries switch providers without changing the duplex contract', () => {
  const config = resolveVoiceConfig({ asrAdapter: 'mock', ttsAdapter: 'mock', fastBrainProfile: 'mock' })
  const llm = createFastBrainRegistry({ profiles: config.llmProfiles, active: 'mock' })
  assert.equal(llm.active().id, 'mock')
  llm.switchTo('splash-fast')
  assert.equal(llm.active().id, 'splash-fast')
  assert.equal(llm.active().profile.baseUrl, 'http://127.0.0.1:18463/v1')
  llm.switchTo('ollama')
  assert.equal(llm.active().profile.baseUrl, 'http://127.0.0.1:11434/v1')

  const asr = createAsrRegistry(config)
  assert.equal(asr.active().adapter.kind, 'mock')
  asr.switchTo('sherpa-onnx-paraformer')
  assert.match(asr.active().adapter.kind, /paraformer/)
  asr.switchTo('whisper')
  assert.match(asr.active().adapter.kind, /whisper/)
  asr.switchTo('openai-compatible')
  assert.match(asr.active().adapter.kind, /openai-compatible/)

  const tts = createTtsRegistry(config)
  tts.switchTo('kokoro')
  assert.match(tts.active().adapter.kind, /kokoro/)
  tts.switchTo('breeze-tts')
  assert.match(tts.active().adapter.kind, /breeze-tts/)
  tts.switchTo('macos-say')
  assert.match(tts.active().adapter.kind, /say/)
  tts.switchTo('openai-compatible')
  assert.match(tts.active().adapter.kind, /openai-compatible/)
})

test('Splash keep-alive heartbeat hits /v1/models so idle-release does not unload weights', async () => {
  let hits = 0
  const server = createServer((req, res) => {
    if (req.url === '/v1/models') hits += 1
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ data: [{ id: 'splash-fast' }] }))
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = server.address().port
  const keepAlive = createKeepAlive({
    baseUrl: 'http://127.0.0.1:' + port + '/v1',
    path: '/models',
    intervalMs: 40,
  })
  try {
    keepAlive.start()
    await new Promise((resolve) => setTimeout(resolve, 130))
    keepAlive.stop()
    assert.ok(hits >= 2, 'expected repeated keep-alive probes, got ' + hits)
    assert.equal(keepAlive.snapshot().lastOk, true)
  } finally {
    keepAlive.stop()
    await new Promise((resolve) => server.close(resolve))
  }
})

test('Splash inference keep-alive periodically touches chat completions', async () => {
  let probes = 0
  let warms = 0
  const server = createServer((req, res) => {
    if (req.url === '/v1/models') probes += 1
    if (req.url === '/v1/chat/completions') warms += 1
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ data: [{ id: 'local' }], choices: [{ message: { content: 'ok' } }] }))
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = server.address().port
  const keepAlive = createKeepAlive({
    baseUrl: 'http://127.0.0.1:' + port + '/v1',
    path: '/models',
    intervalMs: 30,
    warmup: true,
    warmupIntervalMs: 40,
    model: 'local',
  })
  try {
    await Promise.all([keepAlive.startAndWait(), keepAlive.warmup(), keepAlive.startAndWait()])
    assert.equal(warms, 1, 'startup warmup must run once, got ' + warms)
    await new Promise((resolve) => setTimeout(resolve, 150))
    keepAlive.stop()
    assert.ok(probes >= 2, 'expected repeated /models probes, got ' + probes)
    assert.ok(warms >= 2, 'expected periodic inference warmups, got ' + warms)
    assert.equal(keepAlive.snapshot().warmed, true)
  } finally {
    keepAlive.stop()
    await new Promise((resolve) => server.close(resolve))
  }
})

test('model discovery probes local endpoints and scans model directories', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'voice-models-'))
  mkdirSync(join(dir, 'sherpa-paraformer-zh'))
  mkdirSync(join(dir, 'kokoro-v1'))
  writeFileSync(join(dir, 'readme.txt'), 'ignore')
  const server = createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ data: [] }))
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = server.address().port
  try {
    const discovered = await discoverModels({
      endpoints: [{ id: 'splash-fast', url: 'http://127.0.0.1:' + port + '/v1/models', layer: 'llm' }],
      modelDirs: [dir],
      timeoutMs: 500,
    })
    assert.equal(discovered.llm[0].available, true)
    assert.equal(discovered.asr.some((item) => item.provider === 'sherpa-onnx-paraformer'), true)
    assert.equal(discovered.tts.some((item) => item.provider === 'kokoro'), true)
    assert.equal(discovered.tts.find((item) => item.provider === 'kokoro').available, false)
    assert.equal(discovered.config.fastBrainProfile, 'splash-fast')
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
})

test('per-Bot voice and model overrides resolve independently of the duplex engine', async () => {
  const resolved = resolveBotModels({
    bot: { id: 'notes', voiceId: 'tingting' },
    overrides: { notes: { fastBrain: 'mlx-local', tts: 'macos-say', voiceId: 'Tingting' } },
    defaults: { fastBrain: 'splash-fast', asr: 'mock', tts: 'kokoro', voiceId: 'default' },
    voiceMap: { tingting: { tts: 'macos-say', voiceId: 'Tingting' } },
  })
  assert.equal(resolved.fastBrain, 'mlx-local')
  assert.equal(resolved.tts, 'macos-say')
  assert.equal(resolved.voiceId, 'Tingting')

  const engine = createVoiceEngine({
    audioBackend: 'mock',
    asrAdapter: 'mock',
    ttsAdapter: 'mock',
    fastBrainProfile: 'mock',
    keepAlive: false,
    botOverrides: { notes: { tts: 'kokoro', voiceId: 'af_heart' } },
  }, {
    audio: createMockAudioIo(),
    vad: createEnergyVad({ startMs: 80, endMs: 80 }),
    connectSlow: false,
    bots: [{ id: 'notes', name: 'Notes', aliases: [], tier: 'workspace', voiceId: 'af_heart' }],
  })
  engine.switchModels({ layer: 'tts', profile: 'mock', botId: 'notes' })
  assert.equal(engine.snapshot().state, 'idle')
  assert.equal(engine.ttsRegistry.active().id, 'mock')
  engine.switchModels({ layer: 'llm', profile: 'ollama' })
  assert.equal(engine.llmRegistry.active().id, 'ollama')
  engine.switchModels({ layer: 'asr', profile: 'sherpa-onnx-sensevoice' })
  assert.match(engine.asrRegistry.active().adapter.kind, /sensevoice/)
})
