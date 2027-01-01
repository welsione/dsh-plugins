/**
 * Asynchronous cross-bot task delegation.
 *
 * @module dsh-bot/delegation
 */

import { randomUUID } from 'node:crypto'
import { BotError } from './errors.js'
import { TASK_STATUSES } from './validate.js'

/**
 * @param {object} options
 * @param {(task: object, signal: AbortSignal) => Promise<{ text: string }>} options.runTask
 * @param {(event: object) => void} [options.onUpdate]
 */
export function createDelegationHub(options) {
  /** @type {Map<string, any>} */
  const tasks = new Map()

  function snapshot(task) {
    return {
      id: task.id,
      fromBotId: task.fromBotId,
      toBotId: task.toBotId,
      task: task.task,
      status: task.status,
      sessionId: task.sessionId,
      workspaceId: task.workspaceId,
      result: task.result,
      error: task.error,
      createdAt: task.createdAt,
      updatedAt: task.updatedAt,
      finishedAt: task.finishedAt,
    }
  }

  function emit(task) {
    options.onUpdate?.(snapshot(task))
  }

  return {
    list() {
      return [...tasks.values()].map(snapshot)
    },

    get(taskId) {
      const task = tasks.get(taskId)
      if (task === undefined) throw new BotError('TASK_NOT_FOUND', 'task not found: ' + taskId)
      return snapshot(task)
    },

    async dispatch({ fromBot, toBot, task }) {
      if (!fromBot.enabled) throw new BotError('BOT_DISABLED', 'dispatcher bot is disabled')
      if (!toBot.enabled) throw new BotError('BOT_DISABLED', 'target bot is disabled: ' + toBot.id)
      if (fromBot.tier !== 'root' && fromBot.capabilities?.canDispatch !== true) {
        throw new BotError('DISPATCH_FORBIDDEN', 'bot ' + fromBot.id + ' is not allowed to dispatch tasks')
      }
      if (toBot.tier !== 'workspace') {
        throw new BotError('DISPATCH_TARGET_INVALID', 'tasks can only be dispatched to workspace bots')
      }
      const text = String(task ?? '').trim()
      if (text === '') throw new BotError('INVALID_ARGUMENT', 'task must not be empty')
      const record = {
        id: 'task-' + randomUUID(),
        fromBotId: fromBot.id,
        toBotId: toBot.id,
        task: text,
        status: 'queued',
        sessionId: null,
        workspaceId: toBot.workspaceId,
        result: null,
        error: null,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        finishedAt: null,
        abort: new AbortController(),
      }
      tasks.set(record.id, record)
      emit(record)
      queueMicrotask(() => {
        void this.run(record.id)
      })
      return snapshot(record)
    },

    async run(taskId) {
      const record = tasks.get(taskId)
      if (record === undefined) return
      if (record.status === 'cancelled') return
      record.status = 'running'
      record.updatedAt = Date.now()
      emit(record)
      try {
        const result = await options.runTask(record, record.abort.signal)
        if (record.status === 'cancelled') return snapshot(record)
        if (record.abort.signal.aborted) {
          record.status = 'cancelled'
          record.updatedAt = Date.now()
          record.finishedAt = Date.now()
          emit(record)
          return snapshot(record)
        }
        record.status = 'completed'
        record.result = result
        record.sessionId = result?.sessionId ?? record.sessionId
        record.workspaceId = result?.workspaceId ?? record.workspaceId
        record.updatedAt = Date.now()
        record.finishedAt = Date.now()
        emit(record)
        return snapshot(record)
      } catch (error) {
        if (record.status === 'cancelled' || record.abort.signal.aborted) {
          record.status = 'cancelled'
        } else {
          record.status = 'failed'
          record.error = error instanceof Error ? error.message : String(error)
        }
        record.updatedAt = Date.now()
        record.finishedAt = Date.now()
        emit(record)
        return snapshot(record)
      }
    },

    markConfirming(taskId) {
      const record = tasks.get(taskId)
      if (record === undefined) throw new BotError('TASK_NOT_FOUND', 'task not found: ' + taskId)
      record.status = 'confirming'
      record.updatedAt = Date.now()
      emit(record)
      return snapshot(record)
    },

    stop(taskId) {
      const record = tasks.get(taskId)
      if (record === undefined) throw new BotError('TASK_NOT_FOUND', 'task not found: ' + taskId)
      if (record.status === 'completed' || record.status === 'failed' || record.status === 'cancelled') {
        return snapshot(record)
      }
      record.abort.abort()
      record.status = 'cancelled'
      record.updatedAt = Date.now()
      record.finishedAt = Date.now()
      emit(record)
      return snapshot(record)
    },
  }
}

export { TASK_STATUSES }
