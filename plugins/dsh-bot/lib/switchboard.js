/**
 * Switchboard router (总机路由): default focus is the root Bot; voice/text
 * addressing can switch focus; idle timeout falls back to root.
 *
 * @module dsh-bot/switchboard
 */

import { BotError } from './errors.js'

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
 * @param {object} options
 * @param {ReturnType<import('./registry.js').createBotRegistry>} options.registry
 * @param {number} [options.idleFallbackMs]
 * @param {() => number} [options.now]
 */
export function createSwitchboard(options) {
  const registry = options.registry
  const idleFallbackMs = options.idleFallbackMs ?? 300000
  const now = options.now ?? (() => Date.now())
  let activeBotId = registry.getRoot().id
  let lastActiveAt = now()
  let timer

  function touch() {
    lastActiveAt = now()
  }

  function activeBot() {
    try {
      return registry.get(activeBotId)
    } catch {
      activeBotId = registry.getRoot().id
      return registry.getRoot()
    }
  }

  function resolveTarget(query) {
    const raw = String(query ?? '').trim()
    if (raw === '') throw new BotError('INVALID_ARGUMENT', 'switch target must not be empty')
    const found = registry.findByAddress(raw)
    if (found === undefined) throw new BotError('BOT_NOT_FOUND', 'no bot matches: ' + raw)
    if (!found.enabled) throw new BotError('BOT_DISABLED', 'bot is disabled: ' + found.id)
    return found
  }

  function switchTo(query, reason = 'switch') {
    const target = typeof query === 'object' && query !== null && typeof query.id === 'string'
      ? resolveTarget(query.id)
      : resolveTarget(query)
    activeBotId = target.id
    touch()
    return { bot: target, reason, activeBotId }
  }

  function returnRoot(reason = 'return_root') {
    const root = registry.getRoot()
    if (!root.enabled) throw new BotError('BOT_DISABLED', 'root bot is disabled')
    activeBotId = root.id
    touch()
    return { bot: root, reason, activeBotId }
  }

  function maybeIdleFallback() {
    if (idleFallbackMs <= 0) return undefined
    const root = registry.getRoot()
    if (activeBotId === root.id) return undefined
    if (now() - lastActiveAt < idleFallbackMs) return undefined
    return returnRoot('idle_fallback')
  }

  function parseUtterance(text) {
    const trimmed = String(text ?? '').trim()
    if (trimmed === '') return { kind: 'empty' }
    for (const pattern of RETURN_PATTERNS) {
      if (pattern.test(trimmed)) return { kind: 'return_root' }
    }
    for (const pattern of SWITCH_PATTERNS) {
      const match = trimmed.match(pattern)
      if (match) return { kind: 'switch', target: match[1].trim() }
    }
    const addressed = trimmed.match(/^@([^\s:：]+)(?:[:：]\s*|\s+)([\s\S]+)$/u)
    if (addressed) {
      const bot = registry.findByAddress(addressed[1])
      if (bot !== undefined) return { kind: 'addressed', bot, text: addressed[2].trim() }
    }
    const prefix = trimmed.match(/^([^\s:：]+)[:：]\s*([\s\S]+)$/u)
    if (prefix) {
      const bot = registry.findByAddress(prefix[1])
      if (bot !== undefined) return { kind: 'addressed', bot, text: prefix[2].trim() }
    }
    return { kind: 'message', text: trimmed }
  }

  function startIdleWatch(onFallback) {
    stopIdleWatch()
    if (idleFallbackMs <= 0) return
    timer = setInterval(() => {
      const result = maybeIdleFallback()
      if (result !== undefined && typeof onFallback === 'function') onFallback(result)
    }, Math.min(1000, Math.max(50, Math.floor(idleFallbackMs / 4) || 50)))
    if (typeof timer.unref === 'function') timer.unref()
  }

  function stopIdleWatch() {
    if (timer !== undefined) {
      clearInterval(timer)
      timer = undefined
    }
  }

  return {
    get activeBotId() { return activeBotId },
    get lastActiveAt() { return lastActiveAt },
    activeBot,
    touch,
    switchTo,
    returnRoot,
    maybeIdleFallback,
    parseUtterance,
    startIdleWatch,
    stopIdleWatch,
    snapshot() {
      const bot = activeBot()
      return {
        activeBotId: bot.id,
        lastActiveAt,
        idleFallbackMs,
        bot,
      }
    },
  }
}
