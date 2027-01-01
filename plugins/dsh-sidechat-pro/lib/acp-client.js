/**
 * Minimal private ACP client for sidechat participants.
 *
 * Each run spawns one ACP-compatible agent process, creates an ACP session,
 * sends one text prompt, collects assistant text chunks, and returns a
 * SubagentResult-shaped object. It does not register any provider on DSH's
 * shared subagents service.
 */
import { spawn } from 'node:child_process'
import { Readable, Writable } from 'node:stream'
import {
  client as createAcpClientApp,
  methods,
  ndJsonStream,
  PROTOCOL_VERSION,
} from '@agentclientprotocol/sdk'

const delay = (ms) => new Promise((resolve) => { setTimeout(resolve, ms) })

function abortError() {
  const error = new Error('ACP run aborted')
  error.name = 'AbortError'
  return error
}

function mapStopReason(reason) {
  if (reason === 'end_turn') return 'completed'
  if (reason === 'cancelled') return 'aborted'
  return 'error'
}

function textOfContent(content) {
  return content && content.type === 'text' && typeof content.text === 'string' ? content.text : ''
}

function errorText(error) {
  return error instanceof Error ? error.message : String(error)
}

function appendStderr(current, chunk, limit) {
  const next = current + String(chunk)
  return next.length > limit ? next.slice(next.length - limit) : next
}

/**
 * Start one private ACP participant.
 * @param {object} participant Spawn configuration (command, args, env, permission).
 * @param {{ promptText: string, cwd?: string, signal?: AbortSignal }} options Run options.
 * @returns {{ result: Promise<object>, dispose: () => Promise<void>, cancel: () => void }}
 */
export function startAcpParticipant(participant, options) {
  const signal = options && options.signal
  const cwd = options && typeof options.cwd === 'string' && options.cwd !== '' ? options.cwd : process.cwd()
  const promptText = options && typeof options.promptText === 'string' ? options.promptText : ''
  let child
  try {
    child = spawn(participant.command, Array.isArray(participant.args) ? participant.args : [], {
      cwd,
      env: participant.env || process.env,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    })
  } catch (error) {
    return { result: Promise.reject(error), dispose: async () => {}, cancel: () => {} }
  }

  let stderr = ''
  if (child.stderr) {
    child.stderr.on('data', (chunk) => { stderr = appendStderr(stderr, chunk, 6000) })
    child.stderr.on('error', () => {})
  }

  let exitRecord
  let resolveProcess
  const processSettled = new Promise((resolve) => { resolveProcess = resolve })
  const settleProcess = (record) => {
    if (exitRecord !== undefined) return
    exitRecord = record
    resolveProcess(record)
  }
  child.once('error', (error) => { settleProcess({ code: null, signal: null, error }) })
  child.once('exit', (code, exitSignal) => { settleProcess({ code, signal: exitSignal, error: undefined }) })

  let closing = false
  const processFailure = processSettled.then((record) => {
    if (closing) return new Promise(() => {})
    const detail = record.error
      ? errorText(record.error)
      : 'ACP child exited (code ' + String(record.code) + ', signal ' + String(record.signal) + ')'
    return Promise.reject(new Error(detail))
  })
  processFailure.catch(() => {})

  let connection
  let sessionId
  let startupPrelude = ''
  let chunks = ''
  let aborted = false
  let rejectAbort
  const abortedPromise = new Promise((_, reject) => { rejectAbort = reject })
  abortedPromise.catch(() => {})

  const abortNow = () => {
    if (aborted) return
    aborted = true
    if (sessionId !== undefined && connection !== undefined) {
      try { void connection.agent.notify(methods.agent.session.cancel, { sessionId }).catch(() => {}) } catch { /* closing */ }
    }
    try { rejectAbort(abortError()) } catch { /* already settled */ }
  }

  if (signal) {
    if (signal.aborted) abortNow()
    else signal.addEventListener('abort', abortNow, { once: true })
  }

  const result = (async () => {
    try {
      const app = createAcpClientApp({ name: 'dsh-sidechat-pro-acp' })
        .onNotification(methods.client.session.update, ({ params }) => {
          const update = params && params.update
          if (update && update.sessionUpdate === 'agent_message_chunk') chunks += textOfContent(update.content)
          return Promise.resolve()
        })
        .onRequest(methods.client.session.requestPermission, ({ params }) => {
          if (participant.permission === 'allow' && params && Array.isArray(params.options)) {
            const option = params.options.find((item) => item && (item.kind === 'allow_once' || item.kind === 'allow_always'))
            if (option) return Promise.resolve({ outcome: { outcome: 'selected', optionId: option.optionId } })
          }
          return Promise.resolve({ outcome: { outcome: 'cancelled' } })
        })
      if (aborted) throw abortError()
      connection = app.connect(ndJsonStream(
        Writable.toWeb(child.stdin),
        Readable.toWeb(child.stdout),
      ))
      const agent = connection.agent

      await Promise.race([
        agent.request(methods.agent.initialize, {
          protocolVersion: PROTOCOL_VERSION,
          clientCapabilities: {},
        }),
        processFailure,
        abortedPromise,
      ])
      if (aborted) throw abortError()
      const session = await Promise.race([
        agent.request(methods.agent.session.new, { cwd, mcpServers: [] }),
        processFailure,
        abortedPromise,
      ])
      const sid = session && session.sessionId
      if (typeof sid !== 'string' || sid === '') throw new Error('ACP agent did not return a session id')
      sessionId = sid
      startupPrelude = session && session._meta && session._meta.piAcp
        && typeof session._meta.piAcp.startupInfo === 'string'
        ? session._meta.piAcp.startupInfo
        : ''
      if (aborted) throw abortError()
      const promptResult = await Promise.race([
        agent.request(methods.agent.session.prompt, {
          sessionId,
          prompt: [{ type: 'text', text: promptText }],
        }),
        processFailure,
        abortedPromise,
      ])
      const rawReason = promptResult && promptResult.stopReason
      const stopReason = mapStopReason(rawReason)
      const answer = startupPrelude !== '' && chunks.startsWith(startupPrelude)
        ? chunks.slice(startupPrelude.length).trimStart()
        : chunks
      return {
        output: [{ type: 'text', text: answer }],
        stopReason,
        ...(stopReason === 'completed' ? {} : {
          diagnostic: stopReason === 'aborted' ? 'ACP run cancelled' : 'ACP stop reason: ' + String(rawReason),
        }),
      }
    } catch (error) {
      if (aborted) throw abortError()
      const message = errorText(error)
      const detail = stderr.trim()
      throw new Error(message + (detail === '' ? '' : '\nACP stderr: ' + detail.slice(-1200)))
    } finally {
      if (signal) signal.removeEventListener('abort', abortNow)
    }
  })()
  result.catch(() => {})

  let cleanupPromise
  const dispose = () => {
    cleanupPromise ??= (async () => {
      closing = true
      try { child.stdin?.end() } catch { /* already closed */ }
      const exited = await Promise.race([processSettled.then(() => true), delay(800).then(() => false)])
      if (exited) return
      try { child.kill('SIGTERM') } catch { /* already exited */ }
      const terminated = await Promise.race([processSettled.then(() => true), delay(1500).then(() => false)])
      if (terminated) return
      try { child.kill('SIGKILL') } catch { /* already exited */ }
      await Promise.race([processSettled, delay(500)])
    })()
    return cleanupPromise
  }

  return { result, dispose, cancel: abortNow }
}
