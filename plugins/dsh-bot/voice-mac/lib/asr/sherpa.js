/**
 * Sherpa-ONNX streaming ASR adapter.
 *
 * Spawns a local `sherpa-onnx` streaming binary when the model directory is
 * configured. No cloud ASR endpoint is contacted.
 *
 * @module dsh-bot/voice-mac/asr/sherpa
 */

import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { VoiceError } from '../errors.js'
import { createMockAsr } from './mock.js'

/**
 * @param {{ modelDir?: string, binary?: string, partialMs?: number }} [options]
 */
export function createSherpaAsr(options = {}) {
  const modelDir = options.modelDir ?? ''
  const binary = options.binary ?? process.env.SHERPA_ONNX_BIN ?? 'sherpa-onnx-online'
  if (modelDir === '' || !existsSync(modelDir)) {
    const fallback = createMockAsr({ partialMs: options.partialMs })
    return {
      ...fallback,
      kind: 'sherpa-unavailable',
      available: false,
    }
  }
  let child
  let partial = ''
  return {
    kind: 'sherpa',
    available: true,
    startUtterance() {
      partial = ''
      child = spawn(binary, ['--model-dir', modelDir], { stdio: ['pipe', 'pipe', 'pipe'] })
      child.stdout.on('data', (chunk) => {
        const text = String(chunk).trim()
        if (text !== '') partial = text
      })
    },
    accept() {
      return { partial, final: '', events: partial === '' ? [] : [{ type: 'partial', text: partial }] }
    },
    writePcm(frame) {
      if (child?.stdin?.writable) child.stdin.write(Buffer.from(frame.buffer, frame.byteOffset, frame.byteLength))
    },
    finish() {
      child?.stdin?.end()
      const text = partial
      partial = ''
      return { partial: '', final: text, events: text === '' ? [] : [{ type: 'final', text }] }
    },
    reset() {
      child?.kill('SIGTERM')
      child = undefined
      partial = ''
    },
    enqueue() {
      throw new VoiceError('UNSUPPORTED', 'sherpa ASR does not accept a text script')
    },
    snapshot() {
      return { partial, running: child !== undefined }
    },
  }
}
