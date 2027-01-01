/**
 * Typed errors for dsh-bot. Codes are stable for tests, tools, and the
 * WebSocket protocol.
 *
 * @module dsh-bot/errors
 */

export class BotError extends Error {
  /**
   * @param {string} code
   * @param {string} message
   * @param {Record<string, unknown>} [details]
   */
  constructor(code, message, details) {
    super(message)
    this.name = 'BotError'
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

/**
 * @param {unknown} error
 * @returns {{ code: string, message: string, details?: Record<string, unknown> }}
 */
export function errorPayload(error) {
  if (error instanceof BotError) {
    return {
      code: error.code,
      message: error.message,
      ...(error.details === undefined ? {} : { details: error.details }),
    }
  }
  return { code: 'INTERNAL', message: messageOf(error) }
}
