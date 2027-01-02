/**
 * Clock abstraction so barge-in latency and streaming cadence are testable.
 *
 * @module dsh-bot/voice-mac/clock
 */

/**
 * @param {{ manual?: boolean, start?: number }} [options]
 */
export function createClock(options = {}) {
  if (options.manual === true) {
    let now = options.start ?? 0
    return {
      manual: true,
      now: () => now,
      advance(ms) {
        now += ms
        return now
      },
      sleep(ms) {
        now += ms
        return Promise.resolve()
      },
    }
  }
  return {
    manual: false,
    now: () => Date.now(),
    advance() {
      return Date.now()
    },
    sleep(ms) {
      return new Promise((resolve) => setTimeout(resolve, ms))
    },
  }
}
