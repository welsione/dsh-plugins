/**
 * Shared host wiring for the DSH plugin, standalone server, and tests.
 *
 * @module dsh-bot/host
 */

import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { resolveConfig } from './config.js'
import { createBotRegistry } from './registry.js'
import { createBotRuntime } from './runtime.js'
import { parseInbound, validateInbound, outbound } from './protocol.js'
import { createWebSocketServer } from './websocket.js'
import { errorPayload } from './errors.js'
import { createApiHandler, isApiPath } from './api.js'

const PLUGIN_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

function serveFile(res, file, type) {
  res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' })
  res.end(readFileSync(file))
}

function profileDirOf(ctx) {
  try {
    const profile = typeof ctx?.get === 'function' ? ctx.get('profileContext') : ctx?.profileContext
    return typeof profile?.dir === 'string' && profile.dir.trim() !== '' ? profile.dir : undefined
  } catch {
    return undefined
  }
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
  const registry = createBotRegistry({ dataDir: config.dataDir, rootWorkspace: config.rootWorkspace })
  if (config.createRootOnStart) registry.ensureRoot()
  const runtime = createBotRuntime({ registry, config, ctx, now: options.now, turnTimeoutMs: options.turnTimeoutMs })

  const api = createApiHandler(runtime)
  let ws
  if (options.startWs ?? config.autoStartWs) {
    ws = createWebSocketServer({
      host: config.wsHost,
      port: config.wsPort,
      async onHttp(req, res, clientCount) {
        const path = String(req.url ?? '').split('?')[0]
        if (isApiPath(req.url)) {
          res.setHeader('access-control-allow-origin', '*')
          res.setHeader('access-control-allow-headers', 'content-type')
          if (req.method === 'OPTIONS') {
            res.writeHead(204)
            res.end()
            return
          }
          await api(req, res)
          return
        }
        if (path === '/ui' || path === '/ui-preview.html') {
          serveFile(res, join(PLUGIN_ROOT, 'ui-preview.html'), 'text/html; charset=utf-8')
          return
        }
        if (path === '/orb' || path === '/orb-preview.html') {
          serveFile(res, join(PLUGIN_ROOT, 'orb-mac', 'orb-preview.html'), 'text/html; charset=utf-8')
          return
        }
        if (path === '/health' || path === '/') {
          res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' })
          res.end(JSON.stringify({ ok: true, service: 'dsh-bot', clients: clientCount }))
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
    runtime.onEvent((event) => ws.broadcast(event))
    const address = await ws.listen()
    config.wsPort = address.port
  }

  return {
    config,
    registry,
    runtime,
    ws,
    async close() {
      await runtime.dispose()
      if (ws !== undefined) await ws.close()
    },
  }
}
