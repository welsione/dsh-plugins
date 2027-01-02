/**
 * Safety confirmation gate with an append-only audit log.
 *
 * @module dsh-bot/safety
 */

import { randomUUID } from 'node:crypto'
import { appendFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { BotError } from './errors.js'
import { CONFIRM_DECISIONS } from './validate.js'

/**
 * @param {object} options
 * @param {string} options.dataDir
 * @param {() => number} [options.now]
 */
export function createSafetyGate(options) {
  const auditFile = join(options.dataDir, 'audit', 'safety.jsonl')
  const now = options.now ?? (() => Date.now())
  /** @type {Map<string, any>} */
  const pending = new Map()

  mkdirSync(join(options.dataDir, 'audit'), { recursive: true, mode: 0o700 })

  function audit(entry) {
    appendFileSync(auditFile, JSON.stringify({ at: new Date(now()).toISOString(), ...entry }) + '\n')
  }

  function actionNeedsConfirm(bot, action) {
    const capabilities = bot.capabilities ?? {}
    const tool = typeof action.tool === 'string' ? action.tool : ''
    const text = typeof action.text === 'string' ? action.text : ''
    const haystack = (tool + ' ' + text).toLowerCase()
    if (Array.isArray(capabilities.confirmTools) && capabilities.confirmTools.some((item) => item.toLowerCase() === tool.toLowerCase() && tool !== '')) {
      return true
    }
    if (Array.isArray(capabilities.confirmPatterns)) {
      for (const pattern of capabilities.confirmPatterns) {
        if (pattern !== '' && haystack.includes(pattern.toLowerCase())) return true
      }
    }
    if (action.destructive === true || action.sensitive === true) return true
    return false
  }

  return {
    auditFile,
    actionNeedsConfirm,

    request(bot, action) {
      const id = 'confirm-' + randomUUID()
      const record = {
        id,
        botId: bot.id,
        status: 'confirming',
        action: {
          tool: action.tool ?? null,
          text: action.text ?? '',
          reason: action.reason ?? 'sensitive or destructive action',
          taskId: action.taskId ?? null,
        },
        createdAt: now(),
        decidedAt: null,
        decision: null,
        actor: null,
      }
      pending.set(id, record)
      audit({ type: 'confirm_requested', confirmation: record })
      return { ...record }
    },

    get(id) {
      const record = pending.get(id)
      return record === undefined ? undefined : { ...record }
    },

    listPending() {
      return [...pending.values()].filter((item) => item.status === 'confirming').map((item) => ({ ...item }))
    },

    decide(id, decision, actor = 'user') {
      if (!CONFIRM_DECISIONS.includes(decision)) {
        throw new BotError('INVALID_DECISION', 'decision must be approve or reject')
      }
      const record = pending.get(id)
      if (record === undefined) throw new BotError('CONFIRM_NOT_FOUND', 'confirmation not found: ' + id)
      if (record.status !== 'confirming') {
        throw new BotError('CONFIRM_ALREADY_DECIDED', 'confirmation already decided: ' + id)
      }
      record.status = decision === 'approve' ? 'approved' : 'rejected'
      record.decision = decision
      record.actor = actor
      record.decidedAt = now()
      audit({ type: 'confirm_decided', confirmation: { ...record } })
      pending.delete(id)
      return { ...record }
    },
  }
}
