#!/usr/bin/env node
/**
 * Minimal ACP agent bridge for the ZCode CLI.
 *
 * Spawned only by dsh-sidechat-pro's private ACP executor. It presents one
 * ACP session per request and runs `zcode --prompt <task> --json` in that
 * session's working directory. ZCode's CLI output is mapped to one assistant
 * text update before the prompt completes.
 */
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { Readable, Writable } from 'node:stream'
import {
  agent as createAcpAgent,
  methods,
  ndJsonStream,
  PROTOCOL_VERSION,
} from '@agentclientprotocol/sdk'

const sessions = new Map()
const children = new Set()

function errorText(error) {
  return error instanceof Error ? error.message : String(error)
}

function parseZcodeJson(stdout) {
  const text = String(stdout ?? '').trim()
  if (text === '') return undefined
  try {
    const parsed = JSON.parse(text)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : undefined
  } catch {
    const start = text.indexOf('{')
    const end = text.lastIndexOf('}')
    if (start < 0 || end <= start) return undefined
    try {
      const parsed = JSON.parse(text.slice(start, end + 1))
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : undefined
    } catch { return undefined }
  }
}

function reportedZcodeError(parsed, stderr) {
  if (parsed && parsed.error) {
    if (typeof parsed.error === 'string' && parsed.error.trim() !== '') return parsed.error.trim()
    if (parsed.error && typeof parsed.error.message === 'string') return parsed.error.message
  }
  if (parsed && typeof parsed.message === 'string' && parsed.message.trim() !== '') return parsed.message.trim()
  const text = String(stderr ?? '').trim()
  return text === '' ? 'zcode returned no result' : text.slice(-1500)
}

function runZcode(task, cwd, signal) {
  const command = process.env.DSH_SIDECHAT_ZCODE_COMMAND || 'zcode'
  return new Promise((resolve, reject) => {
    let child
    try {
      child = spawn(command, ['--prompt', task, '--json'], {
        cwd,
        env: process.env,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      })
    } catch (error) {
      reject(new Error('cannot start zcode: ' + errorText(error)))
      return
    }
    children.add(child)
    let stdout = ''
    let stderr = ''
    let settled = false
    let abortTimer
    const cleanup = () => {
      children.delete(child)
      if (abortTimer !== undefined) { clearTimeout(abortTimer); abortTimer = undefined }
      signal?.removeEventListener('abort', onAbort)
    }
    const finish = (fn, value) => {
      if (settled) return
      settled = true
      cleanup()
      fn(value)
    }
    const onAbort = () => {
      try { child.kill('SIGTERM') } catch { /* already exited */ }
      abortTimer = setTimeout(() => { try { child.kill('SIGKILL') } catch { /* already exited */ } }, 1500)
      abortTimer.unref?.()
      finish(reject, new Error('zcode prompt aborted'))
    }
    if (signal) {
      if (signal.aborted) { onAbort(); return }
      signal.addEventListener('abort', onAbort, { once: true })
    }
    child.stdout.on('data', (chunk) => {
      stdout += String(chunk)
      if (stdout.length > 16 * 1024 * 1024) stdout = stdout.slice(-16 * 1024 * 1024)
    })
    child.stderr.on('data', (chunk) => {
      stderr += String(chunk)
      if (stderr.length > 64 * 1024) stderr = stderr.slice(-64 * 1024)
    })
    child.once('error', (error) => { finish(reject, new Error('cannot start zcode: ' + errorText(error))) })
    child.once('close', (code, exitSignal) => {
      if (settled) return
      const parsed = parseZcodeJson(stdout)
      if (code === 0 && parsed && typeof parsed.response === 'string' && parsed.response.trim() !== '') {
        finish(resolve, parsed.response.trim())
        return
      }
      if (code === 0 && parsed && parsed.response === '') {
        finish(resolve, '')
        return
      }
      const detail = reportedZcodeError(parsed, stderr)
      finish(reject, new Error('zcode failed (code ' + String(code) + ', signal ' + String(exitSignal) + '): ' + detail))
    })
  })
}

const app = createAcpAgent({ name: 'dsh-sidechat-pro-zcode-acp' })
  .onRequest(methods.agent.initialize, async () => ({
    protocolVersion: PROTOCOL_VERSION,
    agentInfo: { name: 'dsh-sidechat-pro-zcode-acp', title: 'ZCode via sidechat private ACP bridge', version: '0.2.0' },
    agentCapabilities: {
      loadSession: false,
      promptCapabilities: { image: false, audio: false, embeddedContext: false },
    },
    authMethods: [],
  }))
  .onRequest(methods.agent.session.new, async (ctx) => {
    const cwd = ctx.params && typeof ctx.params.cwd === 'string' && ctx.params.cwd !== '' ? ctx.params.cwd : process.cwd()
    const sessionId = 'zcode-acp-' + randomUUID()
    sessions.set(sessionId, { cwd, controller: new AbortController() })
    return { sessionId }
  })
  .onNotification(methods.agent.session.cancel, async (ctx) => {
    const session = sessions.get(ctx.params?.sessionId)
    if (session) session.controller.abort()
  })
  .onRequest(methods.agent.session.prompt, async (ctx) => {
    const params = ctx.params || {}
    const session = sessions.get(params.sessionId)
    if (!session) throw new Error('unknown ACP session')
    const texts = []
    for (const block of Array.isArray(params.prompt) ? params.prompt : []) {
      if (block && block.type === 'text' && typeof block.text === 'string') texts.push(block.text)
    }
    const task = texts.join('\n\n').trim()
    if (task === '') throw new Error('empty prompt')
    const controller = new AbortController()
    session.controller = controller
    const onConnectionAbort = () => controller.abort()
    ctx.signal.addEventListener('abort', onConnectionAbort, { once: true })
    try {
      const response = await runZcode(task, session.cwd, controller.signal)
      if (controller.signal.aborted) return { stopReason: 'cancelled' }
      if (response !== '') {
        await ctx.client.notify(methods.client.session.update, {
          sessionId: params.sessionId,
          update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: response } },
        })
      }
      return { stopReason: 'end_turn' }
    } catch (error) {
      if (controller.signal.aborted || ctx.signal.aborted) return { stopReason: 'cancelled' }
      throw error
    } finally {
      ctx.signal.removeEventListener('abort', onConnectionAbort)
    }
  })

const connection = app.connect(ndJsonStream(
  Writable.toWeb(process.stdout),
  Readable.toWeb(process.stdin),
))

function abortChildren() {
  for (const child of children) {
    try { child.kill('SIGTERM') } catch { /* already exited */ }
  }
}
process.on('SIGTERM', () => { abortChildren(); process.exit(0) })
process.on('SIGINT', () => { abortChildren(); process.exit(0) })
process.stdin.on('end', () => {
  for (const session of sessions.values()) session.controller.abort()
  abortChildren()
})
connection.closed.finally(() => { abortChildren() })
