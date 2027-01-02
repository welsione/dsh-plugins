/**
 * Spoken-context tracking. After barge-in the assistant only remembers what
 * the user actually heard.
 *
 * @module dsh-bot/voice-mac/context
 */

/**
 * @param {string} fullText
 * @param {number} spokenOffset
 */
export function truncateSpoken(fullText, spokenOffset) {
  const text = String(fullText ?? '')
  const offset = Math.max(0, Math.min(text.length, Math.floor(spokenOffset)))
  return {
    fullText: text,
    spokenOffset: offset,
    heardText: text.slice(0, offset),
    unspokenText: text.slice(offset),
    truncated: offset < text.length,
  }
}

export function createSpokenContext() {
  /** @type {{ role: string, text: string, heard?: string }[]} */
  const turns = []
  let currentAssistant = ''
  let spokenOffset = 0

  return {
    addUser(text) {
      turns.push({ role: 'user', text: String(text ?? '') })
    },
    beginAssistant(text) {
      currentAssistant = String(text ?? '')
      spokenOffset = 0
    },
    appendAssistant(delta) {
      currentAssistant += String(delta ?? '')
    },
    setSpokenOffset(offset) {
      spokenOffset = Math.max(0, Math.min(currentAssistant.length, Math.floor(offset)))
    },
    bargeIn() {
      const truncated = truncateSpoken(currentAssistant, spokenOffset)
      if (currentAssistant !== '' || truncated.heardText !== '') {
        turns.push({
          role: 'assistant',
          text: truncated.heardText,
          heard: truncated.heardText,
          truncated: truncated.truncated,
          unspokenText: truncated.unspokenText,
        })
      }
      currentAssistant = ''
      spokenOffset = 0
      return truncated
    },
    finishAssistant() {
      if (currentAssistant !== '') turns.push({ role: 'assistant', text: currentAssistant, heard: currentAssistant })
      currentAssistant = ''
      spokenOffset = 0
    },
    snapshot() {
      return {
        turns: turns.map((turn) => ({ ...turn })),
        currentAssistant,
        spokenOffset,
        heardText: currentAssistant.slice(0, spokenOffset),
      }
    },
  }
}
