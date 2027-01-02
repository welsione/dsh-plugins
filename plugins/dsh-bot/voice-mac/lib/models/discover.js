/**
 * Probe well-known local model endpoints and scan model directories.
 * Availability is honest: a directory alone is never enough.
 *
 * @module dsh-bot/voice-mac/models/discover
 */

import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, realpathSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pickServedModelId } from '../brains/fast.js'
import { inspectSherpaModel, inspectWhisperModel, probeSherpaRuntime } from '../asr/runtime.js'
import { DEFAULT_LLM_PROFILES } from './profiles.js'

export const WELL_KNOWN_ENDPOINTS = Object.freeze([
  { id: 'splash-fast', url: 'http://127.0.0.1:18463/v1/models', layer: 'llm' },
  { id: 'splash-vision', url: 'http://127.0.0.1:8320/v1/models', layer: 'llm' },
  { id: 'ollama', url: 'http://127.0.0.1:11434/v1/models', layer: 'llm' },
  { id: 'mlx-local', url: 'http://127.0.0.1:8080/v1/models', layer: 'llm' },
  { id: 'openai-asr', url: 'http://127.0.0.1:8080/v1/models', layer: 'asr' },
  { id: 'openai-tts', url: 'http://127.0.0.1:8080/v1/models', layer: 'tts' },
])

const DIR_HINTS = [
  { match: /paraformer/i, layer: 'asr', provider: 'sherpa-onnx-paraformer' },
  { match: /sensevoice|sense-voice/i, layer: 'asr', provider: 'sherpa-onnx-sensevoice' },
  { match: /whisper/i, layer: 'asr', provider: 'whisper' },
  { match: /kokoro/i, layer: 'tts', provider: 'kokoro' },
  { match: /breeze/i, layer: 'tts', provider: 'breeze-tts' },
  { match: /cosyvoice|cosy-voice/i, layer: 'tts', provider: 'cosyvoice' },
  { match: /sherpa.*tts|vits|matcha/i, layer: 'tts', provider: 'sherpa-onnx-tts' },
]

/**
 * @param {{
 *   fetchImpl?: typeof fetch,
 *   endpoints?: typeof WELL_KNOWN_ENDPOINTS,
 *   modelDirs?: string[],
 *   timeoutMs?: number,
 *   runtime?: ReturnType<typeof probeRuntimes>,
 * }} [options]
 */
export async function discoverModels(options = {}) {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch
  const endpoints = options.endpoints ?? WELL_KNOWN_ENDPOINTS
  const modelDirs = dedupeDirs(options.modelDirs ?? defaultModelDirs())
  const runtime = options.runtime ?? probeRuntimes()
  const llm = []
  const asr = []
  const tts = []

  for (const endpoint of endpoints) {
    const probe = await probeEndpoint(endpoint.url, fetchImpl, options.timeoutMs ?? 400)
    const row = {
      id: endpoint.id,
      url: endpoint.url,
      layer: endpoint.layer,
      available: probe.ok,
      detail: probe.detail,
      modelId: probe.modelId,
    }
    if (endpoint.layer === 'llm') llm.push(row)
    else if (endpoint.layer === 'asr') asr.push({ ...row, provider: 'openai-compatible' })
    else tts.push({ ...row, provider: 'openai-compatible' })
  }

  for (const dir of modelDirs) {
    if (!existsSync(dir)) continue
    for (const found of scanDir(dir, runtime)) {
      if (found.layer === 'asr') asr.push(found)
      else if (found.layer === 'tts') tts.push(found)
      else llm.push(found)
    }
  }

  tts.unshift({
    id: 'macos-say',
    provider: 'macos-say',
    layer: 'tts',
    available: runtime.say,
    detail: runtime.say ? 'macOS say is ready' : 'macOS say is unavailable on this platform',
  })

  const config = suggestConfig({ llm, asr, tts })
  return { llm, asr, tts, modelDirs, config, profiles: DEFAULT_LLM_PROFILES, runtime }
}

export function defaultModelDirs(env = process.env) {
  const dirs = []
  if (env.VOICE_MODELS_DIR) dirs.push(env.VOICE_MODELS_DIR)
  dirs.push('/Volumes/Data/models')
  return dedupeDirs(dirs)
}

export function dedupeDirs(dirs) {
  const seen = new Set()
  const out = []
  for (const dir of dirs) {
    if (typeof dir !== 'string' || dir.trim() === '') continue
    const resolved = resolve(dir)
    let key = resolved
    try { key = realpathSync(resolved) } catch { /* keep resolved path */ }
    if (seen.has(key)) continue
    seen.add(key)
    out.push(resolved)
  }
  return out
}

export function probeRuntimes() {
  return {
    say: process.platform === 'darwin' && commandOk('say', ['-v', '?']),
    python3: commandOk('python3', ['--version']),
    sherpaOnnx: probeSherpaRuntime().available,
    sherpaRuntime: probeSherpaRuntime(),
    sherpaPython: probeSherpaRuntime().python ?? '',
    kokoro: pythonImport('kokoro') || pythonImport('kokoro_onnx'),
    breeze: pythonImport('mlx') && (pythonImport('breeze_tts') || existsSync(process.env.BREEZE_TTS_ENDPOINT || '')),
    whisper: commandOk(process.env.WHISPER_BIN || 'mlx_whisper', ['--help'])
      || commandOk('whisper-cli', ['--help'])
      || commandOk('whisper', ['--help']),
    whisperBin: commandOk('mlx_whisper', ['--help']) ? 'mlx_whisper' : (commandOk('whisper-cli', ['--help']) ? 'whisper-cli' : (commandOk('whisper', ['--help']) ? 'whisper' : '')),
    macosAudio: existsSync(nativeAudioPath()),
  }
}

function nativeAudioPath() {
  return new URL('../../native/macos-audio/.build/release/macos-audio', import.meta.url).pathname
}

function commandOk(command, args) {
  if (!command) return false
  const result = spawnSync(command, args, { encoding: 'utf8' })
  return result.error === undefined && (result.status === 0 || result.status === 1)
}

function pythonImport(name) {
  const result = spawnSync('python3', ['-c', 'import ' + name], { encoding: 'utf8' })
  return result.error === undefined && result.status === 0
}

async function probeEndpoint(url, fetchImpl, timeoutMs) {
  if (typeof fetchImpl !== 'function') return { ok: false, detail: 'fetch unavailable' }
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetchImpl(url, { method: 'GET', signal: controller.signal })
    let modelId
    if (response.ok) {
      try { modelId = pickServedModelId(await response.json()) } catch { /* body may be empty */ }
    }
    return { ok: response.ok, detail: 'status ' + response.status, modelId }
  } catch (error) {
    return { ok: false, detail: error instanceof Error ? error.message : String(error) }
  } finally {
    clearTimeout(timer)
  }
}

function scanDir(root, runtime) {
  const found = []
  let entries = []
  try { entries = readdirSync(root) } catch { return found }
  for (const name of entries) {
    const path = join(root, name)
    let stat
    try { stat = statSync(path) } catch { continue }
    if (!stat.isDirectory() && !stat.isFile()) continue
    for (const hint of DIR_HINTS) {
      if (hint.match.test(name) || hint.match.test(path)) {
        const ready = runtimeReady(hint.provider, runtime, path)
        found.push({
          id: name,
          path,
          layer: hint.layer,
          provider: hint.provider,
          available: ready.available,
          detail: ready.detail,
        })
      }
    }
  }
  return found
}

function runtimeReady(provider, runtime, modelPath) {
  if (provider === 'sherpa-onnx-paraformer' || provider === 'sherpa-onnx-sensevoice') {
    const kind = provider === 'sherpa-onnx-sensevoice' ? 'sensevoice' : 'paraformer'
    const model = inspectSherpaModel(modelPath, kind)
    if (!model.ok) return { available: false, detail: model.detail }
    const sherpa = runtime.sherpaRuntime ?? probeSherpaRuntime()
    return sherpa.available
      ? { available: true, detail: sherpa.detail + '; ' + model.detail }
      : { available: false, detail: model.detail + ' but ' + sherpa.detail }
  }
  if (provider === 'sherpa-onnx-tts') {
    return runtime.sherpaOnnx
      ? { available: true, detail: 'sherpa_onnx runtime and model directory found' }
      : { available: false, detail: 'model directory found but Python package sherpa_onnx is not installed' }
  }
  if (provider === 'whisper') {
    if (!runtime.whisper) {
      return { available: false, detail: 'model found but mlx_whisper / whisper-cli / whisper is not installed' }
    }
    const inspected = inspectWhisperModel(modelPath, { binary: runtime.whisperBin })
    return inspected.ok
      ? { available: true, detail: inspected.detail }
      : { available: false, detail: inspected.detail }
  }
  if (provider === 'kokoro') {
    return runtime.kokoro
      ? { available: true, detail: 'kokoro runtime and model found' }
      : { available: false, detail: 'model directory found but Python package kokoro/kokoro_onnx is not installed' }
  }
  if (provider === 'breeze-tts') {
    return runtime.breeze
      ? { available: true, detail: 'breeze-tts runtime found' }
      : { available: false, detail: 'model directory found but breeze-tts runtime is not installed; start a local Breeze server or install the Python package' }
  }
  if (provider === 'cosyvoice') {
    return { available: false, detail: 'cosyvoice needs a running local HTTP server' }
  }
  return { available: false, detail: 'runtime not detected' }
}

function suggestConfig(discovered) {
  const llmRow = discovered.llm.find((item) => item.available)
  const asrRow = discovered.asr.find((item) => item.available && item.provider === 'sherpa-onnx-sensevoice')
    ?? discovered.asr.find((item) => item.available && item.provider === 'sherpa-onnx-paraformer')
    ?? discovered.asr.find((item) => item.available)
  const ttsRow = discovered.tts.find((item) => item.available && item.provider === 'macos-say')
    ?? discovered.tts.find((item) => item.available)
  const paraformer = discovered.asr.find((item) => item.provider === 'sherpa-onnx-paraformer')
  const sensevoice = discovered.asr.find((item) => item.provider === 'sherpa-onnx-sensevoice')
  const whisper = discovered.asr.find((item) => item.provider === 'whisper' && item.available)
    ?? discovered.asr.find((item) => item.provider === 'whisper')
  return {
    fastBrainProfile: llmRow?.id ?? 'mock',
    fastBrainModel: llmRow?.modelId ?? 'local',
    asrAdapter: asrRow?.provider ?? 'mock',
    sherpaParaformerDir: paraformer?.path ?? '',
    sherpaSensevoiceDir: sensevoice?.path ?? '',
    whisperModel: whisper?.path ?? '',
    ttsAdapter: ttsRow?.provider ?? (process.platform === 'darwin' ? 'macos-say' : 'mock'),
    llmProfiles: DEFAULT_LLM_PROFILES,
  }
}
