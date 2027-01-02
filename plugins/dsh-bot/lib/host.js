/**
 * Shared host wiring for the DSH plugin, standalone server, and tests.
 *
 * @module dsh-bot/host
 */

import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { resolveConfig } from './config.js'
import { createBotRegistry } from './registry.js'
import { createBotRuntime } from './runtime.js'
import { parseInbound, validateInbound, outbound } from './protocol.js'
import { createWebSocketServer } from './websocket.js'
import { errorPayload } from './errors.js'
import { createApiHandler, isApiPath, API_PREFIX } from './api.js'
import { serviceOf } from './cordis-services.js'
import { authorizeRequest, corsHeaders, loadOrCreateToken } from './auth.js'

const PLUGIN_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

function serveFile(res, file, type) {
  res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' })
  res.end(readFileSync(file))
}

function profileDirOf(ctx) {
  const profile = serviceOf(ctx, 'profileContext')
  return typeof profile?.dir === 'string' && profile.dir.trim() !== '' ? profile.dir : undefined
}

function reject(res, decision) {
  const payload = JSON.stringify({ ok: false, error: { code: decision.code, message: decision.message } })
  res.writeHead(decision.status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(payload)
}

/**
 * @param {object} [options]
 * @param {any} [options.ctx]
 * @param {object} [options.config]
 * @param {boolean} [options.startWs]
 */
export async function createBotHost(options = {}) {
  const ctx = options.ctx
  const config = resolveConfig(options.config ?? {}, { profileDir: profileDirOf(ctx) })
  const token = loadOrCreateToken(config.dataDir)
  const registry = createBotRegistry({ dataDir: config.dataDir, rootWorkspace: config.rootWorkspace })
  if (config.createRootOnStart) registry.ensureRoot()
  const runtime = createBotRuntime({ registry, config, ctx, now: options.now, turnTimeoutMs: options.turnTimeoutMs })

  const api = createApiHandler(runtime)
  let ws
  let hostError
  if (options.startWs ?? config.autoStartWs) {
    const serverOptions = (port) => ({
      host: config.wsHost,
      port,
      authorizeUpgrade(req) {
        return authorizeRequest(req, token, { requireToken: true })
      },
      async onHttp(req, res, clientCount) {
        for (const [key, value] of Object.entries(corsHeaders(req))) res.setHeader(key, value)
        if (req.method === 'OPTIONS') {
          const preflight = authorizeRequest(req, token, { requireToken: false })
          if (!preflight.ok) {
            reject(res, preflight)
            return
          }
          res.writeHead(204)
          res.end()
          return
        }
        const path = String(req.url ?? '').split('?')[0]
        if (path === API_PREFIX + '/session') {
          const gate = authorizeRequest(req, token, { requireToken: false })
          if (!gate.ok) {
            reject(res, gate)
            return
          }
          const payload = JSON.stringify({ ok: true, token })
          res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
          res.end(payload)
          return
        }
        if (isApiPath(req.url)) {
          const gate = authorizeRequest(req, token, { requireToken: true })
          if (!gate.ok) {
            reject(res, gate)
            return
          }
          await api(req, res)
          return
        }
        const pageGate = authorizeRequest(req, token, { requireToken: false })
        if (!pageGate.ok) {
          reject(res, pageGate)
          return
        }
        if (path === '/ui' || path === '/ui-preview.html') {
          serveFile(res, join(PLUGIN_ROOT, 'ui-preview.html'), 'text/html; charset=utf-8')
          return
        }
        if (path === '/settings' || path === '/settings.html') {
          serveFile(res, join(PLUGIN_ROOT, 'settings.html'), 'text/html; charset=utf-8')
          return
        }
        if (path === '/orb' || path === '/orb-preview.html') {
          serveFile(res, join(PLUGIN_ROOT, 'orb-mac', 'orb-preview.html'), 'text/html; charset=utf-8')
          return
        }
        if (path === '/favicon.ico') {
          res.writeHead(204)
          res.end()
          return
        }
        if (path === '/health' || path === '/') {
          const payload = JSON.stringify({ ok: true, service: 'dsh-bot', clients: clientCount })
          res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' })
          res.end(payload)
          return
        }
        res.writeHead(426, { 'content-type': 'text/plain; charset=utf-8' })
        res.end('Upgrade Required')
      },
      onConnect(client) {
        client.send(outbound('hello', { status: runtime.status() }))
        runtime.emitState('client_connected')
      },
      async onMessage(client, raw) {
        try {
          const parsed = parseInbound(raw)
          const command = validateInbound(parsed)
          const reply = await runtime.handleInbound(command)
          client.send(reply)
        } catch (error) {
          client.send(outbound('error', errorPayload(error)))
        }
      },
    })
    const preferred = config.wsPort
    const candidates = preferred === 0
      ? [0]
      : [preferred, ...Array.from({ length: 10 }, (_, index) => preferred + index + 1), 0]
    for (const port of candidates) {
      const candidate = createWebSocketServer(serverOptions(port))
      try {
        const address = await candidate.listen()
        ws = candidate
        config.wsPort = address.port
        hostError = undefined
        break
      } catch (error) {
        hostError = error
        try { await candidate.close() } catch { /* the failed listener may already be closed */ }
        if (error?.code !== 'EADDRINUSE' && error?.code !== 'EACCES') break
      }
    }
    if (ws !== undefined) {
      runtime.onEvent((event) => ws.broadcast(event))
      try {
        writeFileSync(join(config.dataDir, 'local-host.json'), JSON.stringify({
          host: config.wsHost,
          port: config.wsPort,
        }) + '\n', { mode: 0o600 })
      } catch { /* discovery file is best effort */ }
    } else {
      ctx?.logger?.warn?.('dsh-bot local host unavailable: ' + (hostError?.message ?? 'listen failed'))
    }
  }

  return {
    config,
    registry,
    runtime,
    ws,
    hostError,
    authToken: token,
    async close() {
      await runtime.dispose()
      if (ws !== undefined) await ws.close()
    },
  }
}
