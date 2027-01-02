/**
 * First-class text commands for DSH slash/tools, CLI, and WebSocket text
 * clients. The orb is not required.
 *
 * @module dsh-bot/commands
 */

import { BotError } from './errors.js'

const COMMAND_PREFIXES = ['/bot', '/dsh-bot']

/**
 * @param {string} text
 * @returns {boolean}
 */
export function isBotCommand(text) {
  const trimmed = String(text ?? '').trim()
  return COMMAND_PREFIXES.some((prefix) => trimmed === prefix || trimmed.startsWith(prefix + ' '))
}

function splitArgs(input) {
  const args = []
  const pattern = /"([^"]*)"|'([^']*)'|(\S+)/gu
  let match
  while ((match = pattern.exec(input)) !== null) {
    args.push(match[1] ?? match[2] ?? match[3])
  }
  return args
}

/**
 * Parse a user text command. Non-commands return undefined.
 * @param {string} text
 */
export function parseBotCommand(text) {
  const trimmed = String(text ?? '').trim()
  if (!isBotCommand(trimmed)) {
    const natural = parseNaturalControl(trimmed)
    return natural
  }
  const body = trimmed.replace(/^\/(?:dsh-)?bot\b/u, '').trim()
  if (body === '' || body === 'help' || body === '?') return { kind: 'help' }
  const args = splitArgs(body)
  const verb = (args[0] ?? '').toLowerCase()
  if (verb === 'list' || verb === 'ls') return { kind: 'list' }
  if (verb === 'status') return { kind: 'status' }
  if (verb === 'root' || verb === 'home') return { kind: 'return_root' }
  if (verb === 'switch' || verb === 'talk' || verb === 'use') {
    if (args[1] === undefined) throw new BotError('INVALID_ARGUMENT', 'usage: /bot switch <id|name|alias>')
    return { kind: 'switch', target: args.slice(1).join(' ') }
  }
  if (verb === 'chat' || verb === 'say') {
    if (args[1] === undefined) throw new BotError('INVALID_ARGUMENT', 'usage: /bot chat <text>')
    return { kind: 'chat', text: args.slice(1).join(' ') }
  }
  if (verb === 'dispatch') {
    if (args[1] === undefined || args[2] === undefined) {
      throw new BotError('INVALID_ARGUMENT', 'usage: /bot dispatch <bot> <task>')
    }
    return { kind: 'dispatch', bot: args[1], task: args.slice(2).join(' ') }
  }
  if (verb === 'task' || verb === 'check') {
    if (args[1] === undefined) throw new BotError('INVALID_ARGUMENT', 'usage: /bot task <taskId>')
    return { kind: 'check_task', taskId: args[1] }
  }
  if (verb === 'stop' || verb === 'cancel') {
    if (args[1] === undefined) throw new BotError('INVALID_ARGUMENT', 'usage: /bot stop <taskId>')
    return { kind: 'stop_task', taskId: args[1] }
  }
  if (verb === 'confirm' || verb === 'approve' || verb === 'reject') {
    const decision = verb === 'reject' ? 'reject' : verb === 'approve' ? 'approve' : (args[2] ?? args[1])
    const id = verb === 'confirm' ? args[1] : (args[1] && args[1] !== 'approve' && args[1] !== 'reject' ? args[1] : undefined)
    if (verb === 'confirm' && (args[1] === undefined || (args[2] !== 'approve' && args[2] !== 'reject' && args[1] !== 'approve' && args[1] !== 'reject'))) {
      throw new BotError('INVALID_ARGUMENT', 'usage: /bot confirm <id> approve|reject')
    }
    const resolvedDecision = args[2] === 'approve' || args[2] === 'reject'
      ? args[2]
      : (args[1] === 'approve' || args[1] === 'reject' ? args[1] : decision)
    if (resolvedDecision !== 'approve' && resolvedDecision !== 'reject') {
      throw new BotError('INVALID_ARGUMENT', 'usage: /bot confirm <id> approve|reject')
    }
    return { kind: 'confirm', id, decision: resolvedDecision }
  }
  if (verb === 'create') {
    if (args[1] === undefined || args[2] === undefined) {
      throw new BotError('INVALID_ARGUMENT', 'usage: /bot create <id> <workspacePath> [name]')
    }
    return { kind: 'create', id: args[1], workspace: args[2], name: args.slice(3).join(' ') || args[1] }
  }
  throw new BotError('UNKNOWN_COMMAND', 'unknown /bot command: ' + verb)
}

function parseNaturalControl(text) {
  if (/^(approve|approved|yes confirm|确认|批准|同意)$/iu.test(text)) return { kind: 'confirm', decision: 'approve' }
  if (/^(reject|rejected|deny|拒绝|驳回|取消确认)$/iu.test(text)) return { kind: 'confirm', decision: 'reject' }
  return undefined
}

export const HELP_TEXT = [
  'dsh-bot text commands (orb optional):',
  '/bot help                         Show this help',
  '/bot list                         List bots',
  '/bot status                       Show active bot and pending confirmations',
  '/bot switch <id|name|alias>       Switch active bot',
  '/bot root                         Return to the root bot',
  '/bot chat <text>                  Send text to the active bot',
  '/bot dispatch <bot> <task>        Asynchronously dispatch a workspace bot',
  '/bot task <taskId>                Check delegated task status',
  '/bot stop <taskId>                Cancel a delegated task',
  '/bot confirm <id> approve|reject  Resolve a safety confirmation',
  '/bot approve | /bot reject        Resolve the latest pending confirmation',
  '/bot create <id> <path> [name]    Create a workspace bot',
  'Natural phrases: "switch to <bot>", "回到总机", "@alias: message"',
].join('\n')
