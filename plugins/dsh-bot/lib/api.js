/**
 * Same-origin HTTP API used by the DSH plugin UI and local text clients.
 *
 * @module dsh-bot/api
 */

import { errorPayload } from './errors.js'
import { isRecord } from './validate.js'

export const API_PREFIX = '/api/dsh-bot'
const MAX_BODY_BYTES = 65536

async function readJson(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    const buffer = typeof chunk === 'string' ? Buffer.from(chunk) : chunk
    size += buffer.length
    if (size > MAX_BODY_BYTES) throw Object.assign(new Error('payload too large'), { status: 413 })
    chunks.push(buffer)
  }
  if (chunks.length === 0) return {}
  const raw = Buffer.concat(chunks).toString('utf8')
  if (raw.trim() === '') return {}
  const parsed = JSON.parse(raw)
  if (!isRecord(parsed)) throw Object.assign(new Error('body must be an object'), { status: 400 })
  return parsed
}

function send(res, status, body) {
  let payload
  let code = status
  try {
    payload = JSON.stringify(body)
  } catch (error) {
    code = 500
    payload = JSON.stringify({
      ok: false,
      error: { code: 'SERIALIZE_FAILED', message: error instanceof Error ? error.message : String(error) },
    })
  }
  res.writeHead(code, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  })
  res.end(payload)
}

/**
 * @param {ReturnType<import('./runtime.js').createBotRuntime>} runtime
 */
export function createApiHandler(runtime) {
  return async function handleApi(req, res) {
    try {
      const url = new URL(req.url || '/', 'http://127.0.0.1')
      const path = url.pathname.replace(/\/+$/u, '') || '/'
      if (req.method === 'GET' && (path === API_PREFIX + '/status' || path === '/status')) {
        send(res, 200, { ok: true, status: runtime.status() })
        return
      }
      if (req.method === 'GET' && (path === API_PREFIX + '/settings' || path === '/settings' || path === API_PREFIX + '/voice/config' || path === '/voice/config')) {
        send(res, 200, {
          ok: true,
          settings: runtime.settings.load(),
          catalog: runtime.catalog(),
          status: runtime.status(),
        })
        return
      }
      if (req.method !== 'POST') {
        send(res, 405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: 'POST required' } })
        return
      }
      const body = await readJson(req)
      const action = path.startsWith(API_PREFIX + '/') ? path.slice(API_PREFIX.length + 1) : path.replace(/^\//u, '')
      let result
      if (action === 'chat') result = await runtime.handleUserText(String(body.text ?? ''), { source: 'ui' })
      else if (action === 'switch') result = await runtime.executeCommand({ kind: 'switch', target: String(body.target ?? body.bot ?? '') })
      else if (action === 'root') result = await runtime.executeCommand({ kind: 'return_root' })
      else if (action === 'dispatch') result = await runtime.executeCommand({ kind: 'dispatch', bot: String(body.bot ?? ''), task: String(body.task ?? '') })
      else if (action === 'task') result = await runtime.executeCommand({ kind: 'check_task', taskId: String(body.taskId ?? '') })
      else if (action === 'stop') result = await runtime.executeCommand({ kind: 'stop_task', taskId: String(body.taskId ?? '') })
      else if (action === 'confirm') result = await runtime.executeCommand({ kind: 'confirm', id: body.id, decision: body.decision })
      else if (action === 'create') {
        result = await runtime.executeCommand({
          kind: 'create',
          id: body.id,
          name: body.name,
          workspace: body.workspace,
          aliases: body.aliases,
          persona: body.persona,
          capabilities: body.capabilities,
          systemPrompt: body.systemPrompt,
          syncSummaryToRoot: body.syncSummaryToRoot,
        })
      } else if (action === 'update') result = await runtime.executeCommand({ kind: 'update', id: body.id, patch: body.patch ?? body })
      else if (action === 'delete') result = await runtime.executeCommand({ kind: 'delete', id: body.id })
      else if (action === 'enable') result = await runtime.executeCommand({ kind: 'enable', id: body.id, enabled: body.enabled !== false })
      else if (action === 'barge-in') result = { status: runtime.bargeIn() }
      else if (action === 'settings' || action === 'voice/config') {
        const saved = runtime.settings.save(body.settings ?? body)
        runtime.notifyVoiceSettings?.(saved)
        runtime.emitState('settings_saved')
        result = { settings: saved }
      } else if (action === 'voice/preview') {
        result = { preview: true, botId: body.botId ?? runtime.switchboard.activeBot().id, voiceId: body.voiceId ?? 'default' }
      } else if (action === 'voice/switch') {
        const saved = runtime.settings.save({
          ...(body.layer === 'llm' || body.layer === 'fastBrain' ? { fastBrainProfile: body.profile } : {}),
          ...(body.layer === 'asr' ? { asrAdapter: body.profile } : {}),
          ...(body.layer === 'tts' ? { ttsAdapter: body.profile } : {}),
        })
        runtime.notifyVoiceSettings?.(saved)
        runtime.notifyVoiceSwitch?.({ layer: body.layer, profile: body.profile, botId: body.botId })
        result = { settings: saved }
      } else {
        send(res, 404, { ok: false, error: { code: 'NOT_FOUND', message: 'unknown action' } })
        return
      }
      send(res, 200, { ok: true, result, status: runtime.status() })
    } catch (error) {
      const status = error?.status ?? (error?.code === 'BOT_NOT_FOUND' || error?.code === 'TASK_NOT_FOUND' ? 404 : 400)
      send(res, status, { ok: false, error: errorPayload(error) })
    }
  }
}

export function isApiPath(url) {
  const path = String(url ?? '').split('?')[0]
  return path === API_PREFIX || path.startsWith(API_PREFIX + '/')
}
