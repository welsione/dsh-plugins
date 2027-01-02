/**
 * Typed errors for the local full-duplex voice engine.
 *
 * @module dsh-bot/voice-mac/errors
 */

export class VoiceError extends Error {
  /**
   * @param {string} code
   * @param {string} message
   * @param {Record<string, unknown>} [details]
   */
  constructor(code, message, details) {
    super(message)
    this.name = 'VoiceError'
    this.code = code
    if (details !== undefined) this.details = details
  }
}

/**
 * @param {unknown} error
 * @returns {string}
 */
export function messageOf(error) {
  return error instanceof Error ? error.message : String(error)
}
