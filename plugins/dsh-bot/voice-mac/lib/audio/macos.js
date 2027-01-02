/**
 * macOS Apple Silicon audio I/O.
 *
 * Uses a small local helper when present (`voice-mac/native/macos-audio`) or
 * falls back to `sox`/`rec` if installed. Hardware AEC is requested through
 * AVAudioEngine voice processing when the native helper is available.
 *
 * This adapter never calls a cloud speech API.
 *
 * @module dsh-bot/voice-mac/audio/macos
 */

import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { VoiceError } from '../errors.js'
import { FRAME_SAMPLES, SAMPLE_RATE, requirePcmFrame } from '../validate.js'
import { assertAudioIo } from './interfaces.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')

function nativeHelperPath() {
  return join(ROOT, 'native', 'macos-audio')
}

/**
 * @param {{ sampleRate?: number }} [options]
 */
export function createMacosAudioIo(options = {}) {
  if (process.platform !== 'darwin') {
    throw new VoiceError('AUDIO_UNAVAILABLE', 'macOS audio I/O requires Darwin; use the mock adapter in tests')
  }
  const sampleRate = options.sampleRate ?? SAMPLE_RATE
  const listeners = new Set()
  let capture
  let playback
  let started = false
  let queuedMs = 0

  function startCapture() {
    const helper = nativeHelperPath()
    if (existsSync(helper)) {
      capture = spawn(helper, ['capture', String(sampleRate)], { stdio: ['ignore', 'pipe', 'pipe'] })
    } else {
      capture = spawn('rec', ['-q', '-t', 'raw', '-r', String(sampleRate), '-e', 'signed', '-b', '16', '-c', '1', '-'], {
        stdio: ['ignore', 'pipe', 'pipe'],
      })
    }
    let pending = Buffer.alloc(0)
    const frameBytes = FRAME_SAMPLES * 2
    capture.stdout.on('data', (chunk) => {
      pending = Buffer.concat([pending, chunk])
      while (pending.length >= frameBytes) {
        const slice = pending.subarray(0, frameBytes)
        pending = pending.subarray(frameBytes)
        const frame = requirePcmFrame(Buffer.from(slice))
        for (const listener of listeners) listener(frame, { at: Date.now(), sampleRate })
      }
    })
    capture.on('error', () => {
      started = false
    })
  }

  const io = {
    kind: 'macos',
    sampleRate,
    async start() {
      startCapture()
      started = true
    },
    async stop() {
      started = false
      capture?.kill('SIGTERM')
      playback?.kill('SIGTERM')
      capture = undefined
      playback = undefined
      queuedMs = 0
    },
    onCapture(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    play(chunk) {
      const pcm = requirePcmFrame(chunk.pcm ?? chunk)
      const durationMs = chunk.durationMs ?? Math.round((pcm.length / sampleRate) * 1000)
      queuedMs += durationMs
      const helper = nativeHelperPath()
      const player = existsSync(helper)
        ? spawn(helper, ['play', String(sampleRate)], { stdio: ['pipe', 'ignore', 'pipe'] })
        : spawn('play', ['-q', '-t', 'raw', '-r', String(sampleRate), '-e', 'signed', '-b', '16', '-c', '1', '-'], {
          stdio: ['pipe', 'ignore', 'pipe'],
        })
      playback = player
      player.stdin.end(Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength))
      player.on('close', () => {
        queuedMs = Math.max(0, queuedMs - durationMs)
      })
      return { queued: 1, durationMs }
    },
    flushPlayback() {
      playback?.kill('SIGTERM')
      playback = undefined
      const dropped = queuedMs > 0 ? 1 : 0
      queuedMs = 0
      return { dropped, at: Date.now() }
    },
    playbackQueuedMs() {
      return queuedMs
    },
  }

  return assertAudioIo(io)
}

export function macosAudioAvailable() {
  return process.platform === 'darwin'
}
