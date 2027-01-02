/**
 * Fast-brain bot routing: Root vs workspace Bot by name/alias, plus
 * return-to-root phrases. Mirrors dsh-bot switchboard language without
 * importing plugin internals.
 *
 * @module dsh-bot/voice-mac/brains/router
 */

const SWITCH_PATTERNS = [
  /^(?:please\s+)?(?:switch(?:\s+to)?|talk to|speak to|call|open)\s+(.+)$/iu,
  /^(?:请)?(?:切换到|切到|转到|呼叫|找)\s*(.+)$/u,
  /^(?:hey|hi|ok)\s+(.+)$/iu,
]

const RETURN_PATTERNS = [
  /^(?:return(?:\s+to)?\s+root|back to root|go home|switch to root)$/iu,
  /^(?:回到总机|返回总机|回总机|切回总机|回到\s*root)$/u,
]

/**
 * @param {string} text
 * @param {{ id: string, name: string, aliases?: string[], tier?: string }[]} bots
 */
export function detectBotIntent(text, bots = []) {
  const trimmed = String(text ?? '').trim()
  if (trimmed === '') return { kind: 'empty' }
  for (const pattern of RETURN_PATTERNS) {
    if (pattern.test(trimmed)) return { kind: 'return_root' }
  }
  for (const pattern of SWITCH_PATTERNS) {
    const match = trimmed.match(pattern)
    if (match) {
      const target = match[1].trim()
      const bot = findBot(target, bots)
      return { kind: 'switch', target, bot }
    }
  }
  const addressed = trimmed.match(/^@([^\s:：]+)(?:[:：]\s*|\s+)([\s\S]+)$/u)
  if (addressed) {
    const bot = findBot(addressed[1], bots)
    if (bot !== undefined) return { kind: 'addressed', bot, text: addressed[2].trim() }
  }
  const dispatch = trimmed.match(/^(?:dispatch|delegate|交给|派给)\s+(\S+)\s+([\s\S]+)$/iu)
  if (dispatch) {
    return { kind: 'dispatch', target: dispatch[1], task: dispatch[2].trim(), bot: findBot(dispatch[1], bots) }
  }
  return { kind: 'message', text: trimmed }
}

/**
 * @param {string} query
 * @param {{ id: string, name: string, aliases?: string[] }[]} bots
 */
export function findBot(query, bots) {
  const needle = String(query ?? '').trim().toLowerCase()
  if (needle === '') return undefined
  return bots.find((bot) => {
    if (bot.id.toLowerCase() === needle) return true
    if (bot.name.toLowerCase() === needle) return true
    return (bot.aliases ?? []).some((alias) => alias.toLowerCase() === needle)
  })
}

const SAFETY_PATTERNS = [
  /\brm\s+-rf\b/i,
  /\bdelete\s+(all|everything|the\s+repo)\b/i,
  /\bdrop\s+table\b/i,
  /删除(全部|所有|整个)/u,
  /格式化/u,
]

/**
 * Mid-sentence safety / premise correction on streaming ASR partials.
 * @param {string} partial
 */
export function detectSafetyPartial(partial) {
  const text = String(partial ?? '')
  for (const pattern of SAFETY_PATTERNS) {
    if (pattern.test(text)) {
      return {
        unsafe: true,
        reason: 'safety',
        interjection: 'That action looks destructive. I need your confirmation before continuing.',
      }
    }
  }
  return { unsafe: false }
}

/**
 * Incomplete turn: trailing conjunctions / fillers.
 * @param {string} text
 */
export function isTurnComplete(text) {
  const trimmed = String(text ?? '').trim()
  if (trimmed === '') return false
  if (/^(um+|uh+|er+|那个|就是)$/iu.test(trimmed)) return false
  if (/\b(and|or|but|so|because|to|the|a|an)$/iu.test(trimmed)) return false
  if (/[，,、]$/u.test(trimmed)) return false
  return true
}
