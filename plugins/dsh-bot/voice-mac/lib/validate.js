/**
 * Strict validation for voice-engine configuration and PCM frames.
 *
 * @module dsh-bot/voice-mac/validate
 */

import { VoiceError } from './errors.js'

export const SAMPLE_RATE = 16000
export const FRAME_MS = 20
export const FRAME_SAMPLES = (SAMPLE_RATE * FRAME_MS) / 1000

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
export function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/**
 * @param {unknown} value
 * @param {string} label
 * @returns {string}
 */
export function requireNonEmptyString(value, label) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new VoiceError('INVALID_ARGUMENT', label + ' must be a non-empty string')
  }
  return value.trim()
}

/**
 * @param {unknown} value
 * @param {string} label
 * @param {number} fallback
 * @returns {number}
 */
export function finiteNumber(value, label, fallback) {
  if (value === undefined || value === null || value === '') return fallback
  const number = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(number)) throw new VoiceError('INVALID_ARGUMENT', label + ' must be a finite number')
  return number
}

/**
 * @param {unknown} value
 * @param {string} label
 * @returns {number}
 */
export function unitInterval(value, label) {
  const number = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(number) || number < 0 || number > 1) {
    throw new VoiceError('INVALID_ARGUMENT', label + ' must be between 0 and 1')
  }
  return number
}

/**
 * @param {unknown} frame
 * @returns {Int16Array}
 */
export function requirePcmFrame(frame) {
  if (frame instanceof Int16Array) return frame
  if (Buffer.isBuffer(frame)) {
    if (frame.length % 2 !== 0) throw new VoiceError('INVALID_PCM', 'PCM buffer length must be even')
    return new Int16Array(frame.buffer, frame.byteOffset, frame.length / 2)
  }
  throw new VoiceError('INVALID_PCM', 'audio frame must be Int16Array or Buffer')
}

/**
 * RMS amplitude of a PCM frame, normalized to 0..1.
 * @param {Int16Array} frame
 * @returns {number}
 */
export function frameLevel(frame) {
  if (frame.length === 0) return 0
  let sum = 0
  for (let i = 0; i < frame.length; i += 1) {
    const sample = frame[i] / 32768
    sum += sample * sample
  }
  return Math.min(1, Math.sqrt(sum / frame.length) * 4)
}

/**
 * @param {number} length
 * @param {number} amplitude 0..1
 * @param {number} [hz]
 * @param {number} [sampleRate]
 * @returns {Int16Array}
 */
export function toneFrame(length, amplitude, hz = 220, sampleRate = SAMPLE_RATE) {
  const frame = new Int16Array(length)
  const amp = Math.max(0, Math.min(1, amplitude)) * 16000
  for (let i = 0; i < length; i += 1) {
    frame[i] = Math.round(Math.sin((2 * Math.PI * hz * i) / sampleRate) * amp)
  }
  return frame
}

/**
 * @param {number} length
 * @returns {Int16Array}
 */
export function silentFrame(length = FRAME_SAMPLES) {
  return new Int16Array(length)
}
