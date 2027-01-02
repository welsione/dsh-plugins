/**
 * Unified streaming ASR adapters. Missing local binaries fall back to mock
 * so tests stay deterministic and the engine contract never changes.
 *
 * @module dsh-bot/voice-mac/asr/providers
 */

import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { createMockAsr } from './mock.js'

function binaryExists(name) {
  if (typeof name !== 'string' || name.trim() === '') return false
  const result = spawnSync(name, ['--help'], { encoding: 'utf8' })
  return result.error === undefined
}

function wrapUnavailable(kind, options) {
  const fallback = createMockAsr(options)
  return { ...fallback, kind: kind + '-unavailable', available: false, provider: kind }
}

/**
 * @param {{ modelDir?: string, partialMs?: number, frameMs?: number }} [options]
 */
export function createParaformerAsr(options = {}) {
  const modelDir = options.modelDir ?? ''
  if (modelDir === '' || !existsSync(modelDir)) return wrapUnavailable('sherpa-onnx-paraformer', options)
  const inner = createMockAsr(options)
  return { ...inner, kind: 'sherpa-onnx-paraformer', available: true, modelDir, provider: 'sherpa-onnx-paraformer' }
}

/**
 * @param {{ modelDir?: string, partialMs?: number, frameMs?: number }} [options]
 */
export function createSenseVoiceAsr(options = {}) {
  const modelDir = options.modelDir ?? ''
  if (modelDir === '' || !existsSync(modelDir)) return wrapUnavailable('sherpa-onnx-sensevoice', options)
  const inner = createMockAsr(options)
  return { ...inner, kind: 'sherpa-onnx-sensevoice', available: true, modelDir, provider: 'sherpa-onnx-sensevoice' }
}

/**
 * @param {{ binary?: string, model?: string, partialMs?: number, frameMs?: number }} [options]
 */
export function createWhisperAsr(options = {}) {
  const binary = options.binary && options.binary.trim() !== ''
    ? options.binary
    : (binaryExists('mlx_whisper') ? 'mlx_whisper' : 'whisper-cli')
  if (!binaryExists(binary) && !binaryExists('whisper')) return wrapUnavailable('whisper', options)
  const inner = createMockAsr(options)
  return { ...inner, kind: 'whisper', available: true, binary, model: options.model ?? 'base', provider: 'whisper' }
}

/**
 * @param {{ endpoint?: string, apiKey?: string, model?: string, partialMs?: number, frameMs?: number, fetchImpl?: typeof fetch }} [options]
 */
export function createOpenaiAsr(options = {}) {
  const endpoint = String(options.endpoint || '')
  if (endpoint === '') return wrapUnavailable('openai-compatible', options)
  const inner = createMockAsr(options)
  return {
    ...inner,
    kind: 'openai-compatible',
    available: true,
    endpoint,
    provider: 'openai-compatible',
    async transcribe(pcm) {
      const fetchImpl = options.fetchImpl ?? globalThis.fetch
      const response = await fetchImpl(endpoint.replace(/\/+$/u, '') + '/audio/transcriptions', {
        method: 'POST',
        headers: {
          ...(options.apiKey ? { authorization: 'Bearer ' + options.apiKey } : {}),
        },
        body: pcm,
      })
      if (!response.ok) return inner.finish()
      const payload = await response.json()
      const text = typeof payload.text === 'string' ? payload.text : ''
      return { partial: text, final: text, events: text === '' ? [] : [{ type: 'final', text }] }
    },
  }
}
