/**
 * Unified local WebSocket protocol for dsh-bot clients.
 * Text clients and the optional orb share this contract.
 *
 * @module dsh-bot/protocol
 */

import { BotError } from './errors.js'
import { CONFIRM_DECISIONS, isRecord, ORB_STATES } from './validate.js'

export const PROTOCOL_VERSION = 1

export const INBOUND_TYPES = Object.freeze([
  'user_input',
  'switch_bot',
  'return_root',
  'barge_in',
  'confirm_action',
  'dispatch_task',
  'check_task',
  'stop_task',
  'list_bots',
  'ping',
  'status',
])

export const OUTBOUND_TYPES = Object.freeze([
  'hello',
  'state',
  'bot',
  'text_delta',
  'text_done',
  'tool_progress',
  'confirm_request',
  'confirm_resolved',
  'task_update',
  'task_complete',
  'bots',
  'status',
  'pong',
  'error',
  'event',
])

/**
 * @param {unknown} raw
 * @returns {Record<string, unknown>}
 */
export function parseInbound(raw) {
  let value = raw
  if (typeof raw === 'string') {
    try {
      value = JSON.parse(raw)
    } catch {
      throw new BotError('INVALID_MESSAGE', 'WebSocket payload must be JSON')
    }
  }
  if (!isRecord(value)) throw new BotError('INVALID_MESSAGE', 'WebSocket payload must be an object')
  const type = value.type
  if (typeof type !== 'string' || !INBOUND_TYPES.includes(type)) {
    throw new BotError('UNKNOWN_COMMAND', 'unknown command type: ' + String(type))
  }
  return value
}

/**
 * @param {Record<string, unknown>} message
 */
export function validateInbound(message) {
  const type = message.type
  if (type === 'user_input') {
    const text = message.text ?? message.transcript
    if (typeof text !== 'string' || text.trim() === '') {
      throw new BotError('INVALID_MESSAGE', 'user_input requires non-empty text or transcript')
    }
    return { type, text: text.trim(), source: typeof message.source === 'string' ? message.source : 'text' }
  }
  if (type === 'switch_bot') {
    const target = message.bot ?? message.target ?? message.id ?? message.name ?? message.alias
    if (typeof target !== 'string' || target.trim() === '') {
      throw new BotError('INVALID_MESSAGE', 'switch_bot requires bot/target/id/name/alias')
    }
    return { type, target: target.trim() }
  }
  if (type === 'return_root' || type === 'barge_in' || type === 'ping' || type === 'status' || type === 'list_bots') {
    return { type }
  }
  if (type === 'confirm_action') {
    const id = message.id ?? message.confirmationId
    const decision = message.decision ?? (message.approve === true ? 'approve' : message.reject === true ? 'reject' : undefined)
    if (typeof id !== 'string' || id.trim() === '') throw new BotError('INVALID_MESSAGE', 'confirm_action requires id')
    if (!CONFIRM_DECISIONS.includes(decision)) throw new BotError('INVALID_MESSAGE', 'confirm_action decision must be approve or reject')
    return { type, id: id.trim(), decision }
  }
  if (type === 'dispatch_task') {
    const bot = message.bot ?? message.target
    const task = message.task ?? message.text
    if (typeof bot !== 'string' || bot.trim() === '') throw new BotError('INVALID_MESSAGE', 'dispatch_task requires bot')
    if (typeof task !== 'string' || task.trim() === '') throw new BotError('INVALID_MESSAGE', 'dispatch_task requires task')
    return { type, bot: bot.trim(), task: task.trim() }
  }
  if (type === 'check_task' || type === 'stop_task') {
    const taskId = message.taskId ?? message.id
    if (typeof taskId !== 'string' || taskId.trim() === '') throw new BotError('INVALID_MESSAGE', type + ' requires taskId')
    return { type, taskId: taskId.trim() }
  }
  throw new BotError('UNKNOWN_COMMAND', 'unhandled command: ' + String(type))
}

/**
 * @param {string} type
 * @param {Record<string, unknown>} [payload]
 */
export function outbound(type, payload = {}) {
  if (!OUTBOUND_TYPES.includes(type)) throw new BotError('INVALID_EVENT', 'unknown outbound type: ' + type)
  if (type === 'state' && payload.state !== undefined && !ORB_STATES.includes(payload.state)) {
    throw new BotError('INVALID_STATE', 'invalid state event: ' + payload.state)
  }
  return { v: PROTOCOL_VERSION, type, ts: Date.now(), ...payload }
}

/**
 * Public bot metadata for clients. The orb uses color/ids only; text clients
 * may display name and tier.
 * @param {object} bot
 */
export function botPublicMeta(bot) {
  return {
    id: bot.id,
    name: bot.name,
    aliases: [...bot.aliases],
    tier: bot.tier,
    workspace: bot.workspace,
    workspaceId: bot.workspaceId,
    enabled: bot.enabled,
    sessionId: bot.sessionId,
    themeColor: bot.persona.themeColor,
    voiceId: bot.persona.voiceId,
    avatarId: bot.persona.avatarId,
    syncSummaryToRoot: bot.syncSummaryToRoot,
  }
}
