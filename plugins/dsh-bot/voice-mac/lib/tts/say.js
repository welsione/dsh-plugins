/**
 * Real cancellable macOS `say` synthesis. Renders 16 kHz PCM so the duplex
 * engine can play and barge-in through the audio pipeline.
 *
 * @module dsh-bot/voice-mac/tts/say
 */

import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { VoiceError } from '../errors.js'
import { wavToPcm } from '../pcm.js'
import { createMockTts } from './mock.js'
import { chunkUtteranceForSay } from './chunker.js'

/**
 * @param {{ voice?: string, msPerChar?: number }} [options]
 */
export function createSayTts(options = {}) {
  if (process.platform !== 'darwin') {
    const fallback = createMockTts(options)
    return { ...fallback, kind: 'say-unavailable', available: false, detail: 'macOS say is unavailable on this platform' }
  }
  let current
  let cancelled = false
  let epoch = 0
  const children = new Set()
  let spokenChars = 0
  let fullText = ''
  let warmed = false

  function sayArgs(wav, text) {
    const args = ['-o', wav, '--file-format=WAVE', '--data-format=LEI16@16000']
    if (options.voice && options.voice !== 'default') args.push('-v', options.voice)
    args.push(String(text))
    return args
  }

  function prewarm() {
    if (warmed) return
    warmed = true
    const dir = mkdtempSync(join(tmpdir(), 'dsh-say-warm-'))
    const wav = join(dir, 'warm.wav')
    const child = spawn('say', sayArgs(wav, ' '), { stdio: ['ignore', 'ignore', 'ignore'] })
    child.on('close', () => rmSync(dir, { recursive: true, force: true }))
    child.on('error', () => rmSync(dir, { recursive: true, force: true }))
  }

  function render(text, token) {
    const dir = mkdtempSync(join(tmpdir(), 'dsh-say-'))
    const wav = join(dir, 'out.wav')
    return new Promise((resolve, reject) => {
      const child = spawn('say', sayArgs(wav, text), { stdio: ['ignore', 'ignore', 'pipe'] })
      current = child
      children.add(child)
      child.on('error', (error) => {
        children.delete(child)
        if (current === child) current = undefined
        rmSync(dir, { recursive: true, force: true })
        reject(new VoiceError('TTS_SAY_FAILED', error.message))
      })
      child.on('close', (code) => {
        children.delete(child)
        if (current === child) current = undefined
        if (token !== epoch || cancelled) {
          rmSync(dir, { recursive: true, force: true })
          resolve(new Int16Array())
          return
        }
        if (code !== 0) {
          rmSync(dir, { recursive: true, force: true })
          reject(new VoiceError('TTS_SAY_FAILED', 'say exited ' + code))
          return
        }
        try {
          const pcm = wavToPcm(readFileSync(wav))
          rmSync(dir, { recursive: true, force: true })
          resolve(pcm)
        } catch (error) {
          rmSync(dir, { recursive: true, force: true })
          reject(error)
        }
      })
    })
  }

  return {
    kind: 'macos-say',
    available: true,
    provider: 'macos-say',
    async *stream(text) {
      const token = ++epoch
      cancelled = false
      spokenChars = 0
      fullText = String(text ?? '')
      prewarm()
      for (const chunk of chunkUtteranceForSay(fullText, 8)) {
        if (token !== epoch || cancelled) return
        const pcm = await render(chunk, token)
        if (token !== epoch || cancelled) return
        yield {
          text: chunk,
          pcm,
          durationMs: Math.max(1, Math.round((pcm.length / 16000) * 1000)),
          chars: chunk.length,
        }
      }
    },
    markSpoken(chars) {
      spokenChars = Math.max(0, Math.min(fullText.length, chars))
    },
    cancel() {
      cancelled = true
      epoch += 1
      for (const child of children) {
        try { child.kill('SIGTERM') } catch { /* already gone */ }
      }
      children.clear()
      current = undefined
    },
    spokenOffset() { return spokenChars },
    spokenText() { return fullText.slice(0, spokenChars) },
    snapshot() { return { cancelled, spokenChars, fullText, warmed } },
    reset() {
      cancelled = false
      epoch += 1
      spokenChars = 0
      fullText = ''
    },
  }
}

export function sayAvailable() {
  return process.platform === 'darwin'
}

export function assertSay() {
  if (!sayAvailable()) throw new VoiceError('TTS_UNAVAILABLE', 'macOS say is not available on this platform')
}

export function sayWroteAudio(path) {
  try { return statSync(path).size > 44 } catch { return false }
}
