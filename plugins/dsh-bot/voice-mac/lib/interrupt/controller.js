/**
 * Turn-taking and bidirectional interrupt controller.
 *
 * Continuously evaluates:
 * 1. Urgent background events from dsh-bot
 * 2. Mid-sentence safety / premise correction on ASR partials
 * 3. Natural backchannels / turn completion
 *
 * @module dsh-bot/voice-mac/interrupt/controller
 */

import { detectSafetyPartial, isTurnComplete } from '../brains/router.js'

const URGENT_EVENTS = new Set(['task_complete', 'confirm_request', 'event'])

/**
 * @param {{ now?: () => number }} [options]
 */
export function createInterruptController(options = {}) {
  const now = options.now ?? (() => Date.now())
  /** @type {object[]} */
  const pendingUrgent = []

  function classifySlowEvent(event) {
    if (event?.type === 'confirm_request') {
      return {
        urgent: true,
        kind: 'safety',
        interjection: 'I need your confirmation before I continue.',
        event,
      }
    }
    if (event?.type === 'task_complete') {
      const status = event.task?.status ?? 'completed'
      const bot = event.task?.toBotId ?? 'workspace bot'
      const failed = status === 'failed' || status === 'cancelled'
      return {
        urgent: true,
        kind: failed ? 'task_failed' : 'task_complete',
        interjection: failed
          ? bot + ' could not finish that task.'
          : bot + ' finished the delegated task.',
        event,
      }
    }
    if (event?.type === 'event' && (event.name === 'bot_task_callback' || event.name === 'urgent_alert')) {
      return {
        urgent: true,
        kind: event.name,
        interjection: event.name === 'urgent_alert' ? 'Urgent alert from the workspace.' : 'A workspace bot just reported back.',
        event,
      }
    }
    return { urgent: false, event }
  }

  return {
    ingestSlowEvent(event) {
      const classified = classifySlowEvent(event)
      if (classified.urgent) pendingUrgent.push({ ...classified, at: now() })
      return classified
    },
    evaluate(snapshot) {
      const state = snapshot.state
      const partial = snapshot.partial ?? ''
      const userSpeaking = state === 'user_speaking' || state === 'listening' || snapshot.vadSpeaking === true

      if (snapshot.aiSpeaking === true && snapshot.userSustainedSpeech === true) {
        return {
          action: 'user_barge_in',
          reason: 'sustained_user_speech',
        }
      }

      const safety = detectSafetyPartial(partial)
      if (userSpeaking && safety.unsafe) {
        return {
          action: 'ai_interrupt',
          reason: 'safety_partial',
          interjection: safety.interjection,
        }
      }

      if (userSpeaking && pendingUrgent.length > 0) {
        const next = pendingUrgent.shift()
        return {
          action: 'ai_interrupt',
          reason: next.kind,
          interjection: next.interjection,
          event: next.event,
        }
      }

      if (state === 'endpointing' || snapshot.speechEnded === true) {
        if (!isTurnComplete(snapshot.finalText || partial)) {
          return { action: 'wait', reason: 'incomplete_turn' }
        }
        return { action: 'take_turn', reason: 'turn_complete' }
      }

      if (userSpeaking && /^(mm+|uh-huh|yeah|对|嗯)$/iu.test(partial.trim())) {
        return { action: 'backchannel', reason: 'backchannel' }
      }

      return { action: 'continue', reason: 'none' }
    },
    pending() {
      return pendingUrgent.slice()
    },
    clear() {
      pendingUrgent.length = 0
    },
  }
}

export { URGENT_EVENTS }
