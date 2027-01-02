/**
 * Honest ASR runtime and model-file probes. A binary or directory alone
 * is never enough to mark an engine available.
 *
 * @module dsh-bot/voice-mac/asr/runtime
 */

import { spawnSync } from 'node:child_process'
import { closeSync, existsSync, openSync, readdirSync, readSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const VOICE_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')

export function binaryExists(name) {
  if (typeof name !== 'string' || name.trim() === '') return false
  const result = spawnSync(name, ['--help'], { encoding: 'utf8' })
  return result.error === undefined
}

export function pythonCandidates(env = process.env) {
  const home = env.DSH_HOME && env.DSH_HOME.trim() !== '' ? env.DSH_HOME.trim() : join(homedir(), '.dsh')
  return [
    env.SHERPA_PYTHON,
    env.VOICE_PYTHON,
    join(VOICE_ROOT, '.venv', 'bin', 'python'),
    join(VOICE_ROOT, '.venv', 'bin', 'python3'),
    join(VOICE_ROOT, '..', '.venv', 'bin', 'python'),
    join(home, 'dsh-bot', 'voice-venv', 'bin', 'python'),
    join(homedir(), '.dsh', 'dsh-bot', 'voice-venv', 'bin', 'python'),
    '/opt/homebrew/bin/python3.12',
    '/opt/homebrew/bin/python3.11',
    '/usr/local/bin/python3.12',
    'python3.12',
    'python3.11',
    'python3',
  ].filter((item) => typeof item === 'string' && item.trim() !== '')
}

export function pythonImport(name, python = 'python3') {
  const result = spawnSync(python, ['-c', 'import ' + name], { encoding: 'utf8' })
  return result.error === undefined && result.status === 0
}

/**
 * Prefer a project-local or known venv Python that can import sherpa_onnx.
 * System python3 on macOS is often 3.9 and has no sherpa_onnx.
 * @param {NodeJS.ProcessEnv} [env]
 */
export function resolveSherpaPython(env = process.env) {
  for (const python of pythonCandidates(env)) {
    if (python.includes('/') && !existsSync(python)) continue
    if (pythonImport('sherpa_onnx', python)) return python
  }
  return ''
}

/**
 * @returns {{ available: boolean, kind: 'python' | 'cli' | 'missing', binary?: string, python?: string, detail: string }}
 */
export function probeSherpaRuntime(env = process.env) {
  const python = resolveSherpaPython(env)
  if (python !== '') {
    return { available: true, kind: 'python', python, detail: 'Python package sherpa_onnx is installed in ' + python }
  }
  for (const binary of ['sherpa-onnx-offline', 'sherpa-onnx', 'sherpa-onnx-online']) {
    if (binaryExists(binary)) {
      return { available: true, kind: 'cli', binary, detail: binary + ' is on PATH' }
    }
  }
  return {
    available: false,
    kind: 'missing',
    detail: 'sherpa_onnx is not importable from system python3 or a known venv ('
      + pythonCandidates(env).slice(0, 6).join(', ')
      + '). Create plugins/dsh-bot/voice-mac/.venv with Python 3.11+ and pip install sherpa-onnx. Also need a sherpa-onnx CLI only if no Python runtime is used.',
  }
}

function listNames(dir) {
  try { return readdirSync(dir) } catch { return [] }
}

function firstExisting(dir, names) {
  for (const name of names) {
    const path = join(dir, name)
    if (existsSync(path)) return path
  }
  return undefined
}

/**
 * @param {string} modelDir
 * @param {'paraformer' | 'sensevoice'} kind
 */
export function inspectSherpaModel(modelDir, kind) {
  if (typeof modelDir !== 'string' || modelDir.trim() === '' || !existsSync(modelDir)) {
    return { ok: false, detail: 'model directory missing' }
  }
  const tokens = firstExisting(modelDir, ['tokens.txt'])
  if (!tokens) return { ok: false, detail: 'tokens.txt missing in ' + modelDir }
  if (kind === 'sensevoice') {
    const model = firstExisting(modelDir, ['model.int8.onnx', 'model.onnx'])
    if (!model) return { ok: false, detail: 'SenseVoice model.int8.onnx or model.onnx missing in ' + modelDir }
    return { ok: true, tokens, model, detail: 'SenseVoice ONNX model found' }
  }
  const encoder = firstExisting(modelDir, ['encoder.int8.onnx', 'encoder.onnx'])
  const decoder = firstExisting(modelDir, ['decoder.int8.onnx', 'decoder.onnx'])
  const offline = firstExisting(modelDir, ['model.int8.onnx', 'model.onnx'])
  if (encoder && decoder) {
    return { ok: true, tokens, encoder, decoder, detail: 'Paraformer encoder/decoder found' }
  }
  if (offline) {
    return { ok: true, tokens, model: offline, detail: 'Paraformer offline ONNX model found' }
  }
  return { ok: false, detail: 'Paraformer encoder.onnx/decoder.onnx or model.onnx missing in ' + modelDir }
}

function looksLikeGgml(path) {
  let fd
  try {
    const stat = statSync(path)
    if (!stat.isFile() || stat.size < 16) return false
    if (/ggml/i.test(path) || path.endsWith('.gguf')) return true
    fd = openSync(path, 'r')
    const buf = Buffer.alloc(4)
    readSync(fd, buf, 0, 4, 0)
    const magic = buf.toString('ascii')
    return magic === 'ggml' || magic === 'gguf' || magic === 'lmgg' || magic === 'GGUF'
  } catch {
    return false
  } finally {
    if (fd !== undefined) closeSync(fd)
  }
}

function findGgmlInDir(dir) {
  const names = listNames(dir)
  const preferred = names.filter((name) => /^ggml.*\.(bin|gguf)$/i.test(name) || /\.gguf$/i.test(name))
  for (const name of preferred) {
    const path = join(dir, name)
    if (looksLikeGgml(path) || name.endsWith('.gguf') || /^ggml/i.test(name)) return path
  }
  for (const name of names) {
    if (!/\.(bin|gguf)$/i.test(name)) continue
    const path = join(dir, name)
    if (looksLikeGgml(path)) return path
  }
  return undefined
}

function looksLikeHuggingFaceWhisper(dir) {
  const names = new Set(listNames(dir))
  return names.has('config.json') && (
    names.has('model.safetensors')
    || names.has('pytorch_model.bin')
    || names.has('model.safetensors.index.json')
    || [...names].some((name) => name.endsWith('.safetensors'))
  )
}

/**
 * @param {string} model
 * @param {{ binary?: string }} [options]
 */
export function inspectWhisperModel(model, options = {}) {
  const binary = options.binary || ''
  const wantsMlx = binary.includes('mlx')
  if (typeof model !== 'string' || model.trim() === '') {
    return { ok: false, detail: 'whisper model path is missing; whisper-cli needs a ggml .bin passed with -m' }
  }
  if (!existsSync(model)) {
    return { ok: false, detail: 'whisper model not found: ' + model }
  }
  const stat = statSync(model)
  if (stat.isFile()) {
    if (wantsMlx) return { ok: true, path: model, format: 'file', detail: 'whisper model file found' }
    if (looksLikeGgml(model) || model.endsWith('.gguf') || /ggml/i.test(model)) {
      return { ok: true, path: model, format: 'ggml', detail: 'ggml whisper model found' }
    }
    return { ok: false, detail: 'whisper-cli cannot load ' + model + '; need a ggml .bin or .gguf file' }
  }
  const ggml = findGgmlInDir(model)
  if (ggml && !wantsMlx) {
    return { ok: true, path: ggml, format: 'ggml', detail: 'ggml whisper model found' }
  }
  if (wantsMlx && (ggml || looksLikeHuggingFaceWhisper(model))) {
    return { ok: true, path: ggml ?? model, format: ggml ? 'ggml' : 'mlx', detail: 'mlx whisper model found' }
  }
  if (looksLikeHuggingFaceWhisper(model)) {
    return {
      ok: false,
      detail: 'whisper model at ' + model + ' is HuggingFace/MLX format; whisper-cli cannot load it. Convert to ggml or use mlx_whisper',
    }
  }
  return { ok: false, detail: 'no ggml whisper model found in ' + model }
}

/**
 * @param {{ binary?: string, model?: string }} [options]
 */
export function probeWhisperRuntime(options = {}) {
  const binary = options.binary && options.binary.trim() !== ''
    ? options.binary
    : (binaryExists('mlx_whisper') ? 'mlx_whisper' : (binaryExists('whisper-cli') ? 'whisper-cli' : (binaryExists('whisper') ? 'whisper' : '')))
  if (binary === '' || !binaryExists(binary)) {
    return { available: false, binary, detail: 'mlx_whisper / whisper-cli / whisper is not installed' }
  }
  const model = inspectWhisperModel(options.model ?? '', { binary })
  if (!model.ok) {
    return { available: false, binary, detail: binary + ' is installed but ' + model.detail }
  }
  return { available: true, binary, model: model.path, detail: binary + ' and ' + model.detail }
}

/**
 * Find a downloaded Sherpa / Whisper directory under well-known roots.
 * @param {string[]} roots
 * @param {RegExp} match
 */
export function findModelDir(roots, match) {
  for (const root of roots) {
    if (!root || !existsSync(root)) continue
    for (const name of listNames(root)) {
      if (!match.test(name)) continue
      const path = join(root, name)
      try {
        if (statSync(path).isDirectory()) return path
      } catch { /* skip unreadable entries */ }
    }
  }
  return ''
}
