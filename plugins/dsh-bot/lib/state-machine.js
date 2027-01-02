/**
 * Explicit orb/conversation state machine.
 *
 * @module dsh-bot/state-machine
 */

import { BotError } from './errors.js'
import { ORB_STATES } from './validate.js'

const TRANSITIONS = Object.freeze({
  idle: Object.freeze(['listening', 'thinking', 'confirming', 'interrupted', 'ai_interrupting', 'speaking']),
  listening: Object.freeze(['thinking', 'idle', 'ai_interrupting', 'interrupted', 'confirming']),
  thinking: Object.freeze(['working', 'speaking', 'confirming', 'idle', 'interrupted', 'ai_interrupting']),
  working: Object.freeze(['thinking', 'speaking', 'confirming', 'idle', 'interrupted', 'ai_interrupting']),
  speaking: Object.freeze(['idle', 'listening', 'confirming', 'interrupted', 'ai_interrupting']),
  confirming: Object.freeze(['working', 'thinking', 'speaking', 'idle', 'ai_interrupting']),
  interrupted: Object.freeze(['listening', 'idle', 'thinking', 'confirming']),
  ai_interrupting: Object.freeze(['speaking', 'listening', 'idle', 'confirming', 'interrupted']),
})

/**
 * @param {{ now?: () => number }} [options]
 */
export function createStateMachine(options = {}) {
  const now = options.now ?? (() => Date.now())
  let state = 'idle'
  let enteredAt = now()
  const history = [{ state, at: enteredAt, reason: 'init' }]

  function assertState(value) {
    if (!ORB_STATES.includes(value)) throw new BotError('INVALID_STATE', 'unknown orb state: ' + value)
  }

  return {
    get state() { return state },
    get enteredAt() { return enteredAt },
    snapshot() {
      return { state, enteredAt, history: history.slice(-32) }
    },
    canTransition(next) {
      assertState(next)
      return state === next || TRANSITIONS[state].includes(next)
    },
    transition(next, reason = 'transition') {
      assertState(next)
      if (state === next) return state
      if (!TRANSITIONS[state].includes(next)) {
        throw new BotError('ILLEGAL_TRANSITION', 'cannot transition from ' + state + ' to ' + next, { from: state, to: next })
      }
      state = next
      enteredAt = now()
      history.push({ state, at: enteredAt, reason })
      return state
    },
    /**
     * barge_in always returns to idle from speaking/thinking/working/listening.
     * confirming is left intact so a pending safety gate is not silently dropped.
     */
    bargeIn() {
      if (state === 'confirming') return state
      if (state === 'idle') return state
      if (
        state === 'listening'
        || state === 'thinking'
        || state === 'working'
        || state === 'speaking'
        || state === 'interrupted'
        || state === 'ai_interrupting'
      ) {
        state = 'idle'
        enteredAt = now()
        history.push({ state, at: enteredAt, reason: 'barge_in' })
        return state
      }
      throw new BotError('ILLEGAL_TRANSITION', 'cannot barge in from ' + state)
    },
    /**
     * Voice-engine overlay: apply a documented orb state when the transition
     * is legal, otherwise keep the current conversation state.
     */
    applyVoiceState(next, reason = 'voice') {
      assertState(next)
      if (state === next) return state
      if (!TRANSITIONS[state].includes(next)) return state
      return this.transition(next, reason)
    },
    reset(reason = 'reset') {
      state = 'idle'
      enteredAt = now()
      history.push({ state, at: enteredAt, reason })
      return state
    },
  }
}

export { TRANSITIONS }
