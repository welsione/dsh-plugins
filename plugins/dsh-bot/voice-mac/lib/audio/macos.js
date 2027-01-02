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
  let runtimeError = ''
  let stopping = false
  const errorListeners = new Set()

  const io = {
    kind: 'macos',
    sampleRate,
    helper,
    async start() {
      stopping = false
      runtimeError = ''
      captureError = ''
      started = false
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
      const timeoutMs = options.startTimeoutMs ?? 1500
      await new Promise((resolve, reject) => {
        let settled = false
        const finish = (error) => {
          if (settled) return
          settled = true
          clearTimeout(timer)
          if (error) reject(error)
          else resolve()
        }
        const failFromHelper = (code) => {
          const detail = stderr.trim() || ('macos-audio exited ' + code)
          if (code === 3 || /silent|silence/i.test(detail)) {
            captureError = detail
            finish(new VoiceError('AUDIO_CAPTURE_SILENT', detail))
            return
          }
          finish(new VoiceError('AUDIO_START_FAILED', 'macos-audio exited ' + code + ': ' + detail))
        }
        const timer = setTimeout(() => {
          if (child.exitCode != null) {
            failFromHelper(child.exitCode)
            return
          }
          if (captureError !== '') {
            finish(new VoiceError('AUDIO_CAPTURE_SILENT', captureError))
            return
          }
          started = true
          finish()
        }, timeoutMs)
        child.once('error', (error) => {
          finish(new VoiceError('AUDIO_START_FAILED', 'macos-audio failed to start: ' + error.message))
        })
        child.once('exit', (code, signal) => {
          if (!settled) {
            failFromHelper(code ?? 0)
            return
          }
          if (stopping) return
          if (code === 3 || /silent|silence/i.test(stderr)) {
            captureError = stderr.trim() || 'macos-audio capture is silent'
            started = false
            return
          }
          const detail = 'macos-audio helper exited unexpectedly (code='
            + String(code ?? 'null') + ' signal=' + String(signal ?? 'null') + ')'
            + (stderr.trim() === '' ? '' : ': ' + stderr.trim())
          runtimeError = detail
          started = false
          for (const listener of errorListeners) {
            try { listener(new VoiceError('AUDIO_HELPER_EXITED', detail)) } catch { /* ignore */ }
          }
        })
        child.stdout.on('data', () => {
          if (settled || child.exitCode != null || captureError !== '') return
          started = true
          finish()
        })
      })
      await new Promise((resolve) => setTimeout(resolve, 20))
      if (child.exitCode != null) {
        const detail = stderr.trim()
        if (child.exitCode === 3 || /silent|silence/i.test(detail)) {
          throw new VoiceError('AUDIO_CAPTURE_SILENT', detail || 'macos-audio capture is silent')
        }
        throw new VoiceError('AUDIO_START_FAILED', 'macos-audio exited during start: ' + detail)
      }
      if (captureError !== '') {
        throw new VoiceError('AUDIO_CAPTURE_SILENT', captureError)
      }
      started = true
    },
    async stop() {
      stopping = true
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
      return captureError || runtimeError
    },
    onError(listener) {
      errorListeners.add(listener)
      return () => errorListeners.delete(listener)
    },
  }

  return assertAudioIo(io)
}

export function macosAudioAvailable() {
  return process.platform === 'darwin' && resolveNativeHelper() !== undefined
}
