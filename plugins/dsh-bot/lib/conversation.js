/**
 * DSH conversation driver.
 *
 * A Bot turn is a real agent turn: deliver a user message with
 * `agent.followup()`, stream `session/event` assistant output, wait for
 * `agent.whenIdle()`, then read the settled assistant text from the Session
 * log. Missing DSH services fail closed; this module never echoes user text.
 *
 * @module dsh-bot/conversation
 */

import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { BotError, messageOf } from './errors.js'

export const MODEL_UNAVAILABLE_MESSAGE = [
  'No DSH model runtime is available.',
  'Install and enable dsh-bot inside DeepSeek Harness so the plugin can create a workspace-grouped Bot session and wait for the agent turn.',
  'The standalone CLI/server can manage bots, switch focus, and preview the UI, but it cannot invent a model reply.',
].join(' ')

function serviceOf(ctx, name) {
  if (ctx === undefined || ctx === null) return undefined
  if (ctx[name] !== undefined) return ctx[name]
  if (typeof ctx.get === 'function') {
    try { return ctx.get(name) } catch { return undefined }
  }
  return undefined
}

/**
 * @param {any} ctx
 * @returns {boolean}
 */
export function hasDshConversationRuntime(ctx) {
  const agents = serviceOf(ctx, 'agents')
  const sessions = serviceOf(ctx, 'sessions')
  const workspaceRegistry = serviceOf(ctx, 'workspaceRegistry')
  return agents !== undefined
    && typeof agents.create === 'function'
    && sessions !== undefined
    && workspaceRegistry !== undefined
}

/**
 * @param {any} ctx
 */
export function describeConversationRuntime(ctx) {
  if (hasDshConversationRuntime(ctx)) {
    return { available: true, kind: 'dsh-agent' }
  }
  return { available: false, kind: 'none', reason: MODEL_UNAVAILABLE_MESSAGE }
}

function textOfContent(content) {
  if (!Array.isArray(content)) return ''
  return content
    .filter((block) => block && block.type === 'text' && typeof block.text === 'string')
    .map((block) => block.text)
    .join('')
}

function eventsOf(session) {
  if (session === undefined || session === null) return []
  if (typeof session.snapshotEvents === 'function') return session.snapshotEvents()
  if (typeof session.readEvents === 'function') {
    // Synchronous callers use the in-memory snapshot when the host exposes one.
  }
  if (Array.isArray(session.events)) return session.events
  return []
}

function seqOf(session) {
  if (typeof session?.seq === 'number') return session.seq
  return eventsOf(session).length
}

function assistantTextFromEvents(events, fromSeq) {
  const parts = []
  for (const event of events) {
    if (typeof event?.seq === 'number' && event.seq < fromSeq) continue
    if (event?.type !== 'assistant/message') continue
    const text = textOfContent(event.data?.message?.content ?? event.message?.content)
    if (text !== '') parts.push(text)
  }
  return parts.join('')
}

function lastTurnEnd(events, fromSeq) {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index]
    if (typeof event?.seq === 'number' && event.seq < fromSeq) break
    if (event?.type === 'turn/end') return event.data ?? event
  }
  return undefined
}

function streamDeltas(event) {
  const stream = event?.data?.stream ?? event?.stream
  if (!Array.isArray(stream)) return []
  const deltas = []
  for (const record of stream) {
    if (record?.type === 'text-chunks' && Array.isArray(record.texts)) {
      for (const text of record.texts) {
        if (typeof text === 'string' && text !== '') deltas.push(text)
      }
    } else if (record?.type === 'chunk' && record.chunk?.type === 'text-delta' && typeof record.chunk.text === 'string') {
      deltas.push(record.chunk.text)
    }
  }
  return deltas
}

function resolveAgent(ctx, session) {
  const agents = serviceOf(ctx, 'agents')
  const sessions = serviceOf(ctx, 'sessions')
  const sessionId = session.sessionId
  const fromHandle = session.handle?.agent
  if (fromHandle && typeof fromHandle.followup === 'function') return fromHandle
  const live = agents?.get?.(sessionId)
  if (live && typeof live.followup === 'function') return live
  const stored = sessions?.get?.(sessionId)
  if (stored?.agent && typeof stored.agent.followup === 'function') return stored.agent
  return undefined
}

function resolveSession(ctx, session, agent) {
  if (agent?.session) return agent.session
  const sessions = serviceOf(ctx, 'sessions')
  return sessions?.get?.(session.sessionId) ?? session.handle?.session ?? session.handle?.agent?.session
}

/**
 * Run one Bot turn against the DSH agent that owns `session`.
 *
 * @param {object} options
 * @param {any} options.ctx
 * @param {object} options.bot
 * @param {object} options.session
 * @param {string} options.text
 * @param {AbortSignal} [options.signal]
 * @param {(delta: string, assembled: string) => void} [options.onDelta]
 * @param {number} [options.timeoutMs]
 */
export async function runDshConversationTurn(options) {
  const ctx = options.ctx
  if (!hasDshConversationRuntime(ctx)) {
    throw new BotError('MODEL_UNAVAILABLE', MODEL_UNAVAILABLE_MESSAGE)
  }
  const agent = resolveAgent(ctx, options.session)
  if (agent === undefined) {
    throw new BotError('AGENT_UNAVAILABLE', 'DSH agent is not live for session ' + options.session.sessionId)
  }
  const liveSession = resolveSession(ctx, options.session, agent)
  if (liveSession === undefined) {
    throw new BotError('SESSION_UNAVAILABLE', 'DSH session is not live: ' + options.session.sessionId)
  }

  const startSeq = seqOf(liveSession)
  let assembled = ''
  const emitDelta = (delta) => {
    if (typeof delta !== 'string' || delta === '') return
    assembled += delta
    options.onDelta?.(delta, assembled)
  }

  const disposers = []
  if (typeof ctx.on === 'function') {
    disposers.push(ctx.on('session/event', (eventSession, event) => {
      const id = eventSession?.id ?? eventSession?.header?.id
      if (id !== options.session.sessionId && eventSession !== liveSession) return
      if (event?.type === 'assistant/message') {
        const deltas = streamDeltas(event)
        if (deltas.length > 0) {
          for (const delta of deltas) emitDelta(delta)
        } else {
          const text = textOfContent(event.data?.message?.content ?? event.message?.content)
          if (text !== '' && assembled === '') emitDelta(text)
        }
      }
    }))
  }

  const onAbort = () => {
    try { agent.cancel?.({ kind: 'user' }) } catch { /* host may already be idle */ }
  }
  if (options.signal !== undefined) {
    if (options.signal.aborted) {
      onAbort()
      throw new BotError('CANCELLED', 'turn cancelled')
    }
    options.signal.addEventListener('abort', onAbort, { once: true })
  }

  try {
    if (typeof agent.inject === 'function' && typeof options.bot?.systemPrompt === 'string' && options.bot.systemPrompt.trim() !== '' && startSeq === 0) {
      agent.inject(createUserMessage({
        content: [{ type: 'text', text: options.bot.systemPrompt }],
        source: { kind: 'user' },
      }))
    }
    agent.followup(createUserMessage({
      content: [{ type: 'text', text: options.text }],
      source: { kind: 'user' },
    }))

    const timeoutMs = options.timeoutMs ?? 600000
    let timer
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => {
        try { agent.cancel?.({ kind: 'user' }) } catch { /* ignore */ }
        reject(new BotError('TURN_TIMEOUT', 'DSH agent turn timed out'))
      }, timeoutMs)
    })
    try {
      if (typeof agent.whenIdle === 'function') {
        await Promise.race([agent.whenIdle(), timeout])
      } else {
        throw new BotError('AGENT_UNAVAILABLE', 'DSH agent.whenIdle is required to wait for a real model turn')
      }
    } finally {
      clearTimeout(timer)
    }

    if (options.signal?.aborted) throw new BotError('CANCELLED', 'turn cancelled')

    const events = typeof liveSession.readEvents === 'function'
      ? await liveSession.readEvents(startSeq)
      : eventsOf(liveSession)
    const end = lastTurnEnd(events, startSeq)
    const reason = end?.reason?.kind ?? end?.kind
    if (reason === 'aborted' || reason === 'interrupted') {
      throw new BotError('CANCELLED', 'DSH agent turn was cancelled')
    }
    if (reason === 'error') {
      const detail = end?.reason?.error?.message ?? end?.error?.message ?? 'model turn failed'
      throw new BotError('MODEL_TURN_FAILED', detail)
    }
    const text = assistantTextFromEvents(events, startSeq) || assembled
    if (text.trim() === '') {
      throw new BotError('EMPTY_MODEL_REPLY', 'DSH agent turn finished without assistant text')
    }
    if (assembled === '') emitDelta(text)
    return { text, sessionId: options.session.sessionId }
  } catch (error) {
    if (error instanceof BotError) throw error
    if (options.signal?.aborted) throw new BotError('CANCELLED', 'turn cancelled')
    throw new BotError('MODEL_TURN_FAILED', messageOf(error))
  } finally {
    options.signal?.removeEventListener?.('abort', onAbort)
    for (const dispose of disposers) {
      try { if (typeof dispose === 'function') dispose() } catch { /* ignore */ }
    }
  }
}
