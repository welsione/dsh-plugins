/**
 * Conversation runtime: text turns, lazy DSH session activation, safety
 * gating, streaming events, and summary sync. Works without the orb.
 *
 * @module dsh-bot/runtime
 */

import { BotError, errorPayload } from './errors.js'
import { HELP_TEXT, parseBotCommand } from './commands.js'
import { createDelegationHub } from './delegation.js'
import { buildSummaryRecord, createMemoryStore } from './memory.js'
import { botPublicMeta, outbound } from './protocol.js'
import { activateBoundSession, describeSessionGrouping, publicSessionSummary } from './session-binding.js'
import { createSafetyGate } from './safety.js'
import { createStateMachine } from './state-machine.js'
import { createSwitchboard } from './switchboard.js'
import { describeConversationRuntime, hasDshConversationRuntime, runDshConversationTurn } from './conversation.js'
import { serviceOf } from './cordis-services.js'
import { catalog, createSettingsStore } from './settings-store.js'

/**
 * @param {object} options
 * @param {ReturnType<import('./registry.js').createBotRegistry>} options.registry
 * @param {object} options.config
 * @param {any} [options.ctx]
 * @param {(event: object) => void} [options.emit]
 * @param {() => number} [options.now]
 * @param {number} [options.turnTimeoutMs]
 */
export function createBotRuntime(options) {
  const registry = options.registry
  const config = options.config
  const ctx = options.ctx
  const now = options.now ?? (() => Date.now())
  const listeners = new Set()
  if (typeof options.emit === 'function') listeners.add(options.emit)

  const machine = createStateMachine({ now })
  const switchboard = createSwitchboard({ registry, idleFallbackMs: config.idleFallbackMs, now })
  const safety = createSafetyGate({ dataDir: config.dataDir, now })
  const settings = createSettingsStore(config.dataDir)
  const localSessions = new Map()
  /** @type {Map<string, { role: string, text: string, at: number }[]>} */
  const transcripts = new Map()
  let currentAbort
  let lastConfirmationId
  let voiceTelemetry = {
    inputLevel: 0,
    outputLevel: 0,
    interrupt: 'none',
    updatedAt: 0,
  }

  function transcriptOf(botId) {
    const list = transcripts.get(botId) ?? []
    transcripts.set(botId, list)
    return list
  }

  function appendTranscript(botId, role, text) {
    const list = transcriptOf(botId)
    list.push({ role, text: String(text ?? ''), at: now() })
    if (list.length > 200) list.splice(0, list.length - 200)
  }

  function emit(event) {
    for (const listener of listeners) listener(event)
  }

  function emitState(reason) {
    const bot = switchboard.activeBot()
    emit(outbound('state', { state: machine.state, reason, bot: botPublicMeta(bot) }))
    emit(outbound('bot', { bot: botPublicMeta(bot) }))
  }

  function setState(next, reason) {
    machine.transition(next, reason)
    emitState(reason)
  }

  const delegation = createDelegationHub({
    onUpdate(task) {
      emit(outbound(task.status === 'completed' || task.status === 'failed' || task.status === 'cancelled' ? 'task_complete' : 'task_update', { task }))
      if (task.status === 'completed' || task.status === 'failed' || task.status === 'cancelled') {
        void onTaskSettled(task)
      }
    },
    async runTask(task, signal) {
      const bot = registry.get(task.toBotId)
      const parent = await ensureBotSession(bot)
      const bound = await ensureTaskSession(bot, parent.sessionId)
      task.sessionId = bound.sessionId
      task.workspaceId = bound.workspaceId
      emit(outbound('tool_progress', { taskId: task.id, botId: bot.id, stage: 'running', sessionId: bound.sessionId }))
      if (safety.actionNeedsConfirm(bot, { text: task.task })) {
        const confirmation = safety.request(bot, { text: task.task, reason: 'delegated task requires confirmation', taskId: task.id })
        lastConfirmationId = confirmation.id
        delegation.markConfirming(task.id)
        setState('confirming', 'task_confirm')
        emit(outbound('confirm_request', { confirmation }))
        const decision = await waitForConfirmation(confirmation.id, signal)
        if (decision.decision !== 'approve') {
          throw new BotError('CONFIRM_REJECTED', 'delegated task was rejected')
        }
      }
      const turn = await runModelTurn(bot, task.task, { session: bound, taskId: task.id, signal })
      return { text: turn.text, sessionId: bound.sessionId, workspaceId: bound.workspaceId, grouping: bound.grouping }
    },
  })

  const confirmationWaiters = new Map()

  function waitForConfirmation(id, signal) {
    return new Promise((resolve, reject) => {
      confirmationWaiters.set(id, { resolve, reject })
      if (signal !== undefined) {
        signal.addEventListener('abort', () => {
          confirmationWaiters.delete(id)
          reject(new BotError('CANCELLED', 'confirmation cancelled'))
        }, { once: true })
      }
    })
  }

  async function onTaskSettled(task) {
    const bot = registry.get(task.toBotId)
    const root = registry.getRoot()
    emit(outbound('event', {
      name: 'bot_task_callback',
      targetBotId: root.id,
      task,
    }))
    if (bot.syncSummaryToRoot) {
      const summary = buildSummaryRecord({
        kind: 'delegated_task',
        botId: bot.id,
        botName: bot.name,
        taskId: task.id,
        sessionId: task.sessionId,
        status: task.status,
        text: task.result?.text ?? task.error ?? task.task,
      })
      createMemoryStore(root.memoryDir).appendSummary(summary)
      createMemoryStore(bot.memoryDir).appendNote({ kind: 'task_result', taskId: task.id, status: task.status, text: summary.summary })
    }
    if (machine.state !== 'confirming' && machine.state !== 'idle') {
      machine.reset('task_settled')
      emitState('task_settled')
    }
  }

  function dshAvailable() {
    return hasDshConversationRuntime(ctx)
  }

  async function ensureBotSession(bot) {
    if (!dshAvailable()) {
      const sessionId = bot.sessionId ?? ('local-' + bot.id)
      if (bot.sessionId !== sessionId) registry.setSessionId(bot.id, sessionId)
      const local = localSessions.get(sessionId) ?? { sessionId, messages: [] }
      localSessions.set(sessionId, local)
      return { sessionId, workspaceId: bot.workspaceId, cwd: bot.workspace, local: true, grouping: { grouped: true, local: true, sessionId } }
    }
    const activated = await activateBoundSession({ ctx, bot, sessionId: bot.sessionId ?? undefined, kind: 'bot' })
    registry.setSessionId(bot.id, activated.sessionId)
    registry.setWorkspaceId(bot.id, activated.workspaceId)
    const registryWs = serviceOf(ctx, 'workspaceRegistry')
    const grouping = describeSessionGrouping(registryWs, activated.sessionId)
    if (grouping.ungrouped) {
      throw new BotError('SESSION_UNGROUPED', 'Bot session is ungrouped after activation: ' + activated.sessionId)
    }
    return { ...activated, grouping }
  }

  async function ensureTaskSession(bot, parentSessionId) {
    if (!dshAvailable()) {
      const sessionId = 'local-task-' + bot.id + '-' + now()
      return { sessionId, workspaceId: bot.workspaceId, cwd: bot.workspace, local: true, grouping: { grouped: true, local: true, sessionId } }
    }
    const activated = await activateBoundSession({
      ctx,
      bot,
      kind: 'task',
      parentSessionId,
    })
    const registryWs = serviceOf(ctx, 'workspaceRegistry')
    const grouping = describeSessionGrouping(registryWs, activated.sessionId)
    if (grouping.ungrouped) {
      throw new BotError('SESSION_UNGROUPED', 'delegated task session is ungrouped: ' + activated.sessionId)
    }
    return { ...activated, grouping }
  }

  const sessionTurns = new Map()

  function withSessionTurn(sessionId, task) {
    const previous = sessionTurns.get(sessionId) ?? Promise.resolve()
    const next = previous.then(task, task)
    sessionTurns.set(sessionId, next.then(() => undefined, () => undefined))
    return next
  }

  async function runModelTurn(bot, text, context) {
    const sessionId = context.session.sessionId
    return await withSessionTurn(sessionId, () => runDshConversationTurn({
      ctx,
      bot,
      session: context.session,
      text,
      signal: context.signal,
      timeoutMs: options.turnTimeoutMs,
      onDelta(delta, assembled) {
        emit(outbound('text_delta', { botId: bot.id, delta, text: assembled, taskId: context.taskId ?? null }))
      },
    }))
  }

  async function streamReply(bot, text, context) {
    setState('thinking', 'turn_start')
    if (context.skipConfirm !== true && safety.actionNeedsConfirm(bot, { text, tool: context.tool })) {
      const confirmation = safety.request(bot, { text, reason: 'sensitive or destructive action' })
      lastConfirmationId = confirmation.id
      setState('confirming', 'safety_gate')
      emit(outbound('confirm_request', { confirmation }))
      return { pendingConfirmation: confirmation }
    }
    setState('working', 'generate')
    emit(outbound('tool_progress', { botId: bot.id, stage: 'generate' }))
    setState('speaking', 'stream')
    const turn = await runModelTurn(bot, text, context)
    emit(outbound('text_done', { botId: bot.id, text: turn.text, sessionId: context.session.sessionId }))
    appendTranscript(bot.id, 'assistant', turn.text)
    createMemoryStore(bot.memoryDir).appendNote({ kind: 'turn', role: 'assistant', text: turn.text, sessionId: context.session.sessionId })
    machine.reset('turn_done')
    emitState('turn_done')
    return { text: turn.text }
  }

  async function endDirectSession(bot, summaryText) {
    if (bot.tier === 'workspace' && bot.syncSummaryToRoot) {
      const root = registry.getRoot()
      createMemoryStore(root.memoryDir).appendSummary(buildSummaryRecord({
        kind: 'direct_session',
        botId: bot.id,
        botName: bot.name,
        sessionId: bot.sessionId,
        status: 'completed',
        text: summaryText,
      }))
      emit(outbound('event', { name: 'bot_session_callback', targetBotId: root.id, botId: bot.id, sessionId: bot.sessionId }))
    }
  }

  async function executeCommand(command) {
    if (command.kind === 'help') return { text: HELP_TEXT }
    if (command.kind === 'list') {
      const bots = registry.list().map(botPublicMeta)
      emit(outbound('bots', { bots }))
      return { bots, text: bots.map((bot) => bot.id + ' [' + bot.tier + '] ' + bot.name + (bot.enabled ? '' : ' (disabled)')).join('\n') }
    }
    if (command.kind === 'status') return { text: JSON.stringify(status(), null, 2), status: status() }
    if (command.kind === 'return_root') {
      const previous = switchboard.activeBot()
      const result = switchboard.returnRoot()
      if (previous.tier === 'workspace') await endDirectSession(previous, 'returned to root')
      emitState('return_root')
      return { text: 'Active bot: ' + result.bot.name + ' (' + result.bot.id + ')', bot: botPublicMeta(result.bot) }
    }
    if (command.kind === 'switch') {
      const previous = switchboard.activeBot()
      const result = switchboard.switchTo(command.target)
      if (previous.id !== result.bot.id && previous.tier === 'workspace') await endDirectSession(previous, 'switched away')
      await ensureBotSession(result.bot)
      emitState('switch_bot')
      return { text: 'Active bot: ' + result.bot.name + ' (' + result.bot.id + ')', bot: botPublicMeta(result.bot) }
    }
    if (command.kind === 'dispatch') {
      const fromBot = switchboard.activeBot()
      const toBot = registry.findByAddress(command.bot)
      if (toBot === undefined) throw new BotError('BOT_NOT_FOUND', 'no bot matches: ' + command.bot)
      const task = await delegation.dispatch({ fromBot, toBot, task: command.task })
      return { text: 'Dispatched ' + task.id + ' to ' + toBot.id, task }
    }
    if (command.kind === 'check_task') {
      const task = delegation.get(command.taskId)
      return { text: JSON.stringify(task, null, 2), task }
    }
    if (command.kind === 'stop_task') {
      const task = delegation.stop(command.taskId)
      return { text: 'Task ' + task.id + ' is ' + task.status, task }
    }
    if (command.kind === 'confirm') {
      const id = command.id ?? lastConfirmationId ?? safety.listPending()[0]?.id
      if (id === undefined) throw new BotError('CONFIRM_NOT_FOUND', 'no pending confirmation')
      return decideConfirmation(id, command.decision, 'text')
    }
    if (command.kind === 'create') {
      const bot = registry.create({
        id: command.id,
        name: command.name,
        workspace: command.workspace,
        aliases: command.aliases,
        persona: command.persona,
        capabilities: command.capabilities,
        systemPrompt: command.systemPrompt,
        syncSummaryToRoot: command.syncSummaryToRoot,
        tier: 'workspace',
      })
      return { text: 'Created workspace bot ' + bot.id, bot: botPublicMeta(bot) }
    }
    if (command.kind === 'update') {
      const bot = registry.update(command.id, command.patch ?? {})
      return { text: 'Updated bot ' + bot.id, bot: botPublicMeta(bot) }
    }
    if (command.kind === 'delete') {
      const bot = registry.delete(command.id)
      transcripts.delete(bot.id)
      if (switchboard.activeBotId === bot.id) switchboard.returnRoot()
      return { text: 'Deleted bot ' + bot.id, bot: botPublicMeta(bot) }
    }
    if (command.kind === 'enable') {
      const bot = registry.setEnabled(command.id, command.enabled !== false)
      return { text: (bot.enabled ? 'Enabled ' : 'Disabled ') + bot.id, bot: botPublicMeta(bot) }
    }
    if (command.kind === 'chat') return handleUserText(command.text, { source: 'text', skipCommand: true })
    throw new BotError('UNKNOWN_COMMAND', 'unsupported command')
  }

  async function decideConfirmation(id, decision, actor) {
    const record = safety.decide(id, decision, actor)
    emit(outbound('confirm_resolved', { confirmation: record }))
    const waiter = confirmationWaiters.get(id)
    if (waiter !== undefined) {
      confirmationWaiters.delete(id)
      waiter.resolve(record)
    }
    if (record.decision === 'reject') {
      machine.reset('confirm_rejected')
      emitState('confirm_rejected')
      return { text: 'Rejected ' + id, confirmation: record }
    }
    if (machine.state === 'confirming') setState('working', 'confirm_approved')
    const bot = registry.get(record.botId)
    if (record.action.taskId) {
      return { text: 'Approved ' + id, confirmation: record }
    }
    const session = await ensureBotSession(bot)
    const reply = await streamReply(bot, record.action.text, { session, tool: record.action.tool, skipConfirm: true })
    return { text: reply.text ?? ('Approved ' + id), confirmation: record, reply }
  }

  async function handleUserText(text, meta = {}) {
    switchboard.touch()
    const trimmed = String(text ?? '').trim()
    if (trimmed === '') throw new BotError('INVALID_ARGUMENT', 'text must not be empty')

    if (meta.skipCommand !== true) {
      const command = parseBotCommand(trimmed)
      if (command !== undefined) {
        if (command.kind === 'chat') return handleUserText(command.text, { ...meta, skipCommand: true })
        return executeCommand(command)
      }
    }

    const utterance = switchboard.parseUtterance(trimmed)
    if (utterance.kind === 'return_root') return executeCommand({ kind: 'return_root' })
    if (utterance.kind === 'switch') return executeCommand({ kind: 'switch', target: utterance.target })
    if (utterance.kind === 'addressed') {
      switchboard.switchTo(utterance.bot.id)
      emitState('addressed')
      return handleUserText(utterance.text, { ...meta, skipCommand: true })
    }

    const bot = switchboard.activeBot()
    if (!bot.enabled) throw new BotError('BOT_DISABLED', 'active bot is disabled: ' + bot.id)
    const session = await ensureBotSession(bot)
    appendTranscript(bot.id, 'user', trimmed)
    createMemoryStore(bot.memoryDir).appendNote({ kind: 'turn', role: 'user', text: trimmed, sessionId: session.sessionId })
    currentAbort = new AbortController()
    try {
      if (machine.state !== 'idle' && machine.state !== 'listening') machine.reset('new_turn')
      setState('listening', 'user_input')
      const result = await streamReply(bot, trimmed, { session, signal: currentAbort.signal })
      return { ...result, bot: botPublicMeta(bot), session: publicSessionSummary(session) }
    } catch (error) {
      machine.reset('turn_error')
      emitState('turn_error')
      throw error
    } finally {
      currentAbort = undefined
    }
  }

  function truncateSpokenAssistant(botId, spokenText, spokenOffset) {
    const list = transcriptOf(botId)
    for (let index = list.length - 1; index >= 0; index -= 1) {
      if (list[index].role !== 'assistant') continue
      const original = list[index].text
      let heard = original
      if (typeof spokenText === 'string') heard = spokenText
      else if (typeof spokenOffset === 'number') heard = original.slice(0, spokenOffset)
      list[index] = { ...list[index], text: heard, truncated: heard !== original, spokenOffset: heard.length }
      return { original, heard, truncated: heard !== original }
    }
    if (typeof spokenText === 'string' && spokenText !== '') {
      appendTranscript(botId, 'assistant', spokenText)
      return { original: '', heard: spokenText, truncated: true }
    }
    return { original: '', heard: '', truncated: false }
  }

  function bargeIn(payload = {}) {
    currentAbort?.abort()
    const bot = switchboard.activeBot()
    const truncation = truncateSpokenAssistant(bot.id, payload.spokenText, payload.spokenOffset)
    machine.bargeIn()
    voiceTelemetry = { ...voiceTelemetry, interrupt: 'user_barge_in', outputLevel: 0, updatedAt: now() }
    emit(outbound('interrupt', {
      kind: 'user_barge_in',
      botId: bot.id,
      spokenText: truncation.heard,
      spokenOffset: truncation.heard.length,
      truncated: truncation.truncated,
    }))
    emitState('barge_in')
    return status()
  }

  function applyVoiceTelemetry(command) {
    voiceTelemetry = {
      inputLevel: command.inputLevel,
      outputLevel: command.outputLevel,
      interrupt: command.interrupt,
      updatedAt: now(),
    }
    emit(outbound('audio_level', {
      inputLevel: command.inputLevel,
      outputLevel: command.outputLevel,
      interrupt: command.interrupt,
    }))
    if (command.interrupt === 'user_barge_in' || command.interrupt === 'ai_interrupt') {
      emit(outbound('interrupt', {
        kind: command.interrupt,
        inputLevel: command.inputLevel,
        outputLevel: command.outputLevel,
      }))
    }
    if (typeof command.state === 'string') {
      machine.applyVoiceState(command.state, 'voice_telemetry')
      emitState('voice_telemetry')
    }
    return status()
  }

  function status() {
    const bot = switchboard.activeBot()
    return {
      protocol: 1,
      state: machine.state,
      activeBot: botPublicMeta(bot),
      bots: registry.list().map(botPublicMeta),
      pendingConfirmations: safety.listPending(),
      tasks: delegation.list(),
      transcripts: Object.fromEntries([...transcripts.entries()]),
      activeTranscript: transcriptOf(bot.id).slice(),
      ws: { host: config.wsHost, port: config.wsPort },
      conversation: describeConversationRuntime(ctx),
      voice: { ...voiceTelemetry },
      settings: settings.load(),
    }
  }

  switchboard.startIdleWatch((result) => {
    emit(outbound('event', { name: 'idle_fallback', bot: botPublicMeta(result.bot) }))
    emitState('idle_fallback')
  })

  return {
    registry,
    switchboard,
    safety,
    settings,
    catalog,
    delegation,
    machine,
    onEvent(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    emitState,
    status,
    handleUserText,
    executeCommand,
    decideConfirmation,
    bargeIn,
    applyVoiceTelemetry,
    ensureBotSession,
    notifyVoiceSettings(settings) {
      emit(outbound('event', { name: 'voice_settings', settings }))
    },
    notifyVoiceSwitch(payload = {}) {
      const layer = payload.layer === 'fastBrain' ? 'llm' : payload.layer
      emit(outbound('event', {
        name: 'voice_switch_model',
        layer,
        profile: payload.profile,
        botId: payload.botId ?? null,
      }))
    },
    async handleInbound(command) {
      try {
        if (command.type === 'ping') return outbound('pong', { status: status() })
        if (command.type === 'status') return outbound('status', { status: status() })
        if (command.type === 'list_bots') return outbound('bots', { bots: registry.list().map(botPublicMeta) })
        if (command.type === 'user_input') {
          const result = await handleUserText(command.text, { source: command.source ?? 'text' })
          return outbound('event', { name: 'turn_result', result })
        }
        if (command.type === 'switch_bot') {
          const result = await executeCommand({ kind: 'switch', target: command.target })
          return outbound('event', { name: 'switched', result })
        }
        if (command.type === 'return_root') {
          const result = await executeCommand({ kind: 'return_root' })
          return outbound('event', { name: 'returned_root', result })
        }
        if (command.type === 'barge_in') return outbound('status', { status: bargeIn(command) })
        if (command.type === 'voice_telemetry') return outbound('status', { status: applyVoiceTelemetry(command) })
        if (command.type === 'voice_switch_model') {
          emit(outbound('event', {
            name: 'voice_switch_model',
            layer: command.layer,
            profile: command.profile,
            botId: command.botId ?? null,
          }))
          return outbound('event', { name: 'voice_switch_model', layer: command.layer, profile: command.profile, botId: command.botId ?? null })
        }
        if (command.type === 'confirm_action') {
          const result = await decideConfirmation(command.id, command.decision, 'websocket')
          return outbound('event', { name: 'confirm_result', result })
        }
        if (command.type === 'dispatch_task') {
          const result = await executeCommand({ kind: 'dispatch', bot: command.bot, task: command.task })
          return outbound('event', { name: 'dispatched', result })
        }
        if (command.type === 'check_task') {
          const result = await executeCommand({ kind: 'check_task', taskId: command.taskId })
          return outbound('task_update', { task: result.task })
        }
        if (command.type === 'stop_task') {
          const result = await executeCommand({ kind: 'stop_task', taskId: command.taskId })
          return outbound('task_complete', { task: result.task })
        }
        throw new BotError('UNKNOWN_COMMAND', 'unsupported inbound command')
      } catch (error) {
        return outbound('error', errorPayload(error))
      }
    },
    async dispose() {
      switchboard.stopIdleWatch()
      currentAbort?.abort()
    },
  }
}
