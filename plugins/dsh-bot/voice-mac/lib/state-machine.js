/**
 * Explicit full-duplex voice state machine.
 *
 * This machine is independent of the dsh-bot orb conversation machine. The
 * engine maps these states onto orb states (`interrupted`, `ai_interrupting`,
 * `listening`, `speaking`, …) when publishing telemetry.
 *
 * @module dsh-bot/voice-mac/state-machine
 */

import { VoiceError } from './errors.js'

export const VOICE_STATES = Object.freeze([
  'idle',
  'listening',
  'user_speaking',
  'endpointing',
  'thinking',
  'speaking',
  'interrupted',
  'ai_interrupting',
  'confirming',
])

const TRANSITIONS = Object.freeze({
  idle: Object.freeze(['listening', 'thinking', 'confirming', 'ai_interrupting']),
  listening: Object.freeze(['user_speaking', 'idle', 'ai_interrupting', 'confirming', 'thinking']),
  user_speaking: Object.freeze(['endpointing', 'listening', 'ai_interrupting', 'interrupted', 'confirming']),
  endpointing: Object.freeze(['thinking', 'listening', 'ai_interrupting', 'confirming']),
  thinking: Object.freeze(['speaking', 'listening', 'interrupted', 'confirming', 'idle', 'ai_interrupting']),
  speaking: Object.freeze(['listening', 'interrupted', 'idle', 'confirming', 'ai_interrupting', 'thinking']),
  interrupted: Object.freeze(['listening', 'user_speaking', 'idle', 'confirming']),
  ai_interrupting: Object.freeze(['speaking', 'listening', 'user_speaking', 'interrupted', 'confirming', 'idle']),
  confirming: Object.freeze(['listening', 'speaking', 'thinking', 'idle', 'ai_interrupting']),
})

export const ORB_STATE_FOR_VOICE = Object.freeze({
  idle: 'idle',
  listening: 'listening',
  user_speaking: 'listening',
  endpointing: 'listening',
  thinking: 'thinking',
  speaking: 'speaking',
  interrupted: 'interrupted',
  ai_interrupting: 'ai_interrupting',
  confirming: 'confirming',
})

/**
 * @param {{ now?: () => number }} [options]
 */
export function createVoiceStateMachine(options = {}) {
  const now = options.now ?? (() => Date.now())
  let state = 'idle'
  let enteredAt = now()
  const history = [{ state, at: enteredAt, reason: 'init' }]

  function assertState(value) {
    if (!VOICE_STATES.includes(value)) {
      throw new VoiceError('INVALID_STATE', 'unknown voice state: ' + value)
    }
  }

  return {
    get state() { return state },
    get enteredAt() { return enteredAt },
    snapshot() {
      return { state, enteredAt, history: history.slice(-48) }
    },
    canTransition(next) {
      assertState(next)
      return state === next || TRANSITIONS[state].includes(next)
    },
    transition(next, reason = 'transition') {
      assertState(next)
      if (state === next) return state
      if (!TRANSITIONS[state].includes(next)) {
        throw new VoiceError('ILLEGAL_TRANSITION', 'cannot transition from ' + state + ' to ' + next, { from: state, to: next })
      }
      state = next
      enteredAt = now()
      history.push({ state, at: enteredAt, reason })
      return state
    },
    orbState() {
      return ORB_STATE_FOR_VOICE[state]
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
