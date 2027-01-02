/**
 * macOS Apple Silicon audio I/O via the native AVAudioEngine helper.
 * Missing helper or a failed engine start fails loudly. Never reports success
 * with zero capture frames.
 *
 * @module dsh-bot/voice-mac/audio/macos
 */

import { spawn } from 'node:child_process'
import { existsSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { VoiceError } from '../errors.js'
import { FRAME_SAMPLES, SAMPLE_RATE, requirePcmFrame } from '../validate.js'
import { assertAudioIo } from './interfaces.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')

export function nativeHelperCandidates() {
  return [
    join(ROOT, 'native', 'macos-audio', '.build', 'release', 'macos-audio'),
    join(ROOT, 'native', 'macos-audio', '.build', 'debug', 'macos-audio'),
  ]
}

export function resolveNativeHelper() {
  return nativeHelperCandidates().find((path) => {
    try { return existsSync(path) && statSync(path).isFile() } catch { return false }
  })
}

/**
 * @param {{ sampleRate?: number, helperPath?: string, spawnImpl?: typeof spawn, startTimeoutMs?: number }} [options]
 */
export function createMacosAudioIo(options = {}) {
  if (process.platform !== 'darwin' && options.allowNonDarwin !== true) {
    throw new VoiceError('AUDIO_UNAVAILABLE', 'macOS audio I/O requires Darwin; use the mock adapter in tests')
  }
  const sampleRate = options.sampleRate ?? SAMPLE_RATE
  const helper = options.helperPath ?? resolveNativeHelper()
  const helperReady = helper !== undefined && existsSync(helper) && statSync(helper).isFile()
  if (!helperReady) {
    throw new VoiceError(
      'AUDIO_HELPER_MISSING',
      'native macos-audio helper is not built. Run: cd plugins/dsh-bot/voice-mac/native/macos-audio && swift build -c release',
    )
  }
  const spawnImpl = options.spawnImpl ?? spawn
  const listeners = new Set()
  let child
  let started = false
  let frames = 0
  let queuedMs = 0
  let stderr = ''
  let captureError = ''

  const io = {
    kind: 'macos',
    sampleRate,
    helper,
    async start() {
      child = spawnImpl(helper, ['duplex', String(sampleRate)], { stdio: ['pipe', 'pipe', 'pipe'] })
      if (child == null || child.stdout == null) {
        throw new VoiceError('AUDIO_START_FAILED', 'macos-audio helper failed to spawn')
      }
      child.stderr?.on('data', (chunk) => {
        stderr += String(chunk)
        if (/conversion produced silence|resampled capture is silent/i.test(stderr)) {
          captureError = stderr.trim()
          started = false
        }
      })
      let pending = Buffer.alloc(0)
      const frameBytes = FRAME_SAMPLES * 2
      child.stdout.on('data', (chunk) => {
        pending = Buffer.concat([pending, chunk])
        while (pending.length >= frameBytes) {
          const slice = pending.subarray(0, frameBytes)
          pending = pending.subarray(frameBytes)
          frames += 1
          const frame = requirePcmFrame(Buffer.from(slice))
          for (const listener of listeners) listener(frame, { at: Date.now(), sampleRate })
        }
      })
      const startedAt = Date.now()
      const timeoutMs = options.startTimeoutMs ?? 1500
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          if (child.exitCode != null) {
            reject(new VoiceError('AUDIO_START_FAILED', 'macos-audio exited before capture started: ' + stderr.trim()))
            return
          }
          started = true
          resolve()
        }, Math.min(250, timeoutMs))
        child.once('error', (error) => {
          clearTimeout(timer)
          reject(new VoiceError('AUDIO_START_FAILED', 'macos-audio failed to start: ' + error.message))
        })
        child.once('exit', (code) => {
          if (!started) {
            clearTimeout(timer)
            reject(new VoiceError('AUDIO_START_FAILED', 'macos-audio exited ' + code + ': ' + stderr.trim()))
            return
          }
          if (code === 3 || /silent|silence/i.test(stderr)) {
            captureError = stderr.trim() || 'macos-audio capture is silent'
            started = false
          }
        })
      })
      if (child.exitCode != null) {
        throw new VoiceError('AUDIO_START_FAILED', 'macos-audio exited during start: ' + stderr.trim())
      }
      if (captureError !== '') {
        throw new VoiceError('AUDIO_CAPTURE_SILENT', captureError)
      }
      started = true
    },
    async stop() {
      started = false
      try { child?.stdin?.write('STOP\n') } catch { /* helper may already be gone */ }
      child?.kill('SIGTERM')
      child = undefined
      queuedMs = 0
    },
    onCapture(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    play(chunk) {
      if (!started || child?.stdin == null) {
        throw new VoiceError('AUDIO_NOT_STARTED', 'macos-audio playback requested before start')
      }
      const pcm = requirePcmFrame(chunk.pcm ?? chunk)
      const bytes = Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength)
      const durationMs = chunk.durationMs ?? Math.round((pcm.length / sampleRate) * 1000)
      queuedMs += durationMs
      child.stdin.write('PLAY ' + bytes.length + '\n')
      child.stdin.write(bytes)
      return { queued: 1, durationMs }
    },
    flushPlayback() {
      try { child?.stdin?.write('FLUSH\n') } catch { /* ignore */ }
      const dropped = queuedMs > 0 ? 1 : 0
      queuedMs = 0
      return { dropped, at: Date.now() }
    },
    playbackQueuedMs() {
      return queuedMs
    },
    capturedFrames() {
      return frames
    },
    captureError() {
      return captureError
    },
  }

  return assertAudioIo(io)
}

export function macosAudioAvailable() {
  return process.platform === 'darwin' && resolveNativeHelper() !== undefined
}
