/**
 * Probe well-known local model endpoints and scan model directories.
 *
 * @module dsh-bot/voice-mac/models/discover
 */

import { existsSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { DEFAULT_LLM_PROFILES } from './profiles.js'

export const WELL_KNOWN_ENDPOINTS = Object.freeze([
  { id: 'splash-fast', url: 'http://127.0.0.1:18463/v1/models', layer: 'llm' },
  { id: 'splash-vision', url: 'http://127.0.0.1:8320/v1/models', layer: 'llm' },
  { id: 'ollama', url: 'http://127.0.0.1:11434/v1/models', layer: 'llm' },
  { id: 'mlx-local', url: 'http://127.0.0.1:8080/v1/models', layer: 'llm' },
  { id: 'openai-asr', url: 'http://127.0.0.1:8080/v1/audio/transcriptions', layer: 'asr' },
  { id: 'openai-tts', url: 'http://127.0.0.1:8080/v1/audio/speech', layer: 'tts' },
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
 * }} [options]
 */
export async function discoverModels(options = {}) {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch
  const endpoints = options.endpoints ?? WELL_KNOWN_ENDPOINTS
  const modelDirs = options.modelDirs ?? defaultModelDirs()
  const llm = []
  const asr = []
  const tts = []

  for (const endpoint of endpoints) {
    const probe = await probeEndpoint(endpoint.url, fetchImpl, options.timeoutMs ?? 400)
    const row = { id: endpoint.id, url: endpoint.url, layer: endpoint.layer, available: probe.ok, detail: probe.detail }
    if (endpoint.layer === 'llm') llm.push(row)
    else if (endpoint.layer === 'asr') asr.push(row)
    else tts.push(row)
  }

  for (const dir of modelDirs) {
    if (!existsSync(dir)) continue
    for (const found of scanDir(dir)) {
      if (found.layer === 'asr') asr.push(found)
      else if (found.layer === 'tts') tts.push(found)
      else llm.push(found)
    }
  }

  const config = suggestConfig({ llm, asr, tts })
  return { llm, asr, tts, modelDirs, config, profiles: DEFAULT_LLM_PROFILES }
}

export function defaultModelDirs(env = process.env) {
  const dirs = []
  if (env.VOICE_MODELS_DIR) dirs.push(env.VOICE_MODELS_DIR)
  dirs.push('/Volumes/Data/models')
  return dirs
}

async function probeEndpoint(url, fetchImpl, timeoutMs) {
  if (typeof fetchImpl !== 'function') return { ok: false, detail: 'fetch unavailable' }
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetchImpl(url, { method: 'GET', signal: controller.signal })
    return { ok: response.ok || response.status === 405 || response.status === 400, detail: 'status ' + response.status }
  } catch (error) {
    return { ok: false, detail: error instanceof Error ? error.message : String(error) }
  } finally {
    clearTimeout(timer)
  }
}

function scanDir(root) {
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
        found.push({ id: name, path, layer: hint.layer, provider: hint.provider, available: true })
      }
    }
  }
  return found
}

function suggestConfig(discovered) {
  const llm = discovered.llm.find((item) => item.available)?.id ?? 'mock'
  const asr = discovered.asr.find((item) => item.available)?.provider ?? 'mock'
  const tts = discovered.tts.find((item) => item.available)?.provider ?? 'mock'
  return {
    fastBrainProfile: llm === 'openai-asr' || llm === 'openai-tts' ? 'mlx-local' : llm,
    asrAdapter: asr,
    ttsAdapter: tts,
    llmProfiles: DEFAULT_LLM_PROFILES,
  }
}
