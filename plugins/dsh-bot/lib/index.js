/**
 * dsh-bot — first-class Bot registry, text switchboard, delegation, safety
 * gate, and local WebSocket protocol for DeepSeek Harness.
 *
 * The Mac orb and HTML preview are optional visual clients. This plugin is a
 * complete standalone text experience inside DSH, CLI, and WebSocket clients.
 *
 * @module dsh-bot
 */

import z from '@deepseek-ai/schemastery'
import { resolveConfig } from './config.js'
import { createBotHost } from './host.js'
import { createBotTools, TOOL_NAMES } from './tools.js'
import { HELP_TEXT } from './commands.js'
import { API_PREFIX, createApiHandler } from './api.js'
import { serviceOf } from './cordis-services.js'
import { createBotCommand } from './commands-contract.js'
import { corsHeaders } from './auth.js'

export const name = 'dsh-bot'
export const inject = ['tools', 'systemPrompt']
export { Config } from './config.js'
export { TOOL_NAMES, HELP_TEXT }
export { createBotHost } from './host.js'
export { createBotRegistry } from './registry.js'
export { createBotRuntime } from './runtime.js'
export {
  activateBoundSession,
  describeSessionGrouping,
  owningGroupKey,
  isUngroupedSession,
  UNGROUPED_KEY,
} from './session-binding.js'

function profileDirOf(ctx) {
  try {
    const profile = serviceOf(ctx, 'profileContext')
    return typeof profile?.dir === 'string' && profile.dir.trim() !== '' ? profile.dir : undefined
  } catch {
    return undefined
  }
}

function promptText(runtime) {
  const status = runtime.status()
  const lines = [
    '## DSH Bot switchboard (dsh-bot)',
    'Bots are first-class: one root Bot plus workspace Bots. Default focus is root.',
    'Use text tools; the floating orb is optional.',
    '- bot_chat: talk to the active Bot or a named Bot',
    '- bot_switch / bot_return_root: change focus',
    '- dispatch_to_bot / check_bot_task / stop_bot_task: async workspace delegation',
    '- bot_confirm: approve or reject sensitive actions',
    '- bot_list / bot_status / bot_create: registry management',
    'Active bot: ' + status.activeBot.id + ' (' + status.activeBot.name + ', ' + status.activeBot.tier + ')',
    'Registered bots: ' + status.bots.map((bot) => bot.id).join(', '),
  ]
  return lines.join('\n')
}

/**
 * @param {any} ctx
 * @param {Record<string, unknown>} [rawConfig]
 */
export async function apply(ctx, rawConfig) {
  const config = resolveConfig(rawConfig ?? {}, { profileDir: profileDirOf(ctx) })
  const host = await createBotHost({ ctx, config, startWs: config.autoStartWs })
  const runtime = host.runtime

  const tools = ctx.tools
  if (tools !== undefined && typeof tools.register === 'function') {
    ctx.effect(() => {
      const disposers = createBotTools(runtime).map((tool) => tools.register(tool))
      return () => {
        for (const dispose of [...disposers].reverse()) {
          try { if (typeof dispose === 'function') dispose() } catch { /* ignore */ }
        }
      }
    }, 'dsh-bot: tools')
  }

  const systemPrompt = ctx.systemPrompt
  if (systemPrompt !== undefined && typeof systemPrompt.section === 'function') {
    ctx.effect(() => systemPrompt.section({
      name: 'dsh-bot:switchboard',
      order: 340,
      text: () => promptText(runtime),
      interpolate: false,
    }), 'dsh-bot: prompt')
  }

  const registerCommand = (scope) => {
    const commands = scope.commands ?? serviceOf(scope, 'commands')
    if (commands === undefined || typeof commands.register !== 'function') return
    scope.effect(() => commands.register(createBotCommand(runtime)), 'dsh-bot: command')
  }
  if (typeof ctx.inject === 'function') {
    ctx.inject(['commands'], (scope) => { registerCommand(scope) })
  } else {
    registerCommand(ctx)
  }

  if (typeof ctx.inject === 'function') {
    ctx.inject(['webServer'], (scope) => {
      const api = createApiHandler(runtime)
      const webServer = scope.webServer ?? serviceOf(scope, 'webServer')
      scope.effect(() => webServer.register({
        kind: 'prefix',
        path: API_PREFIX,
        handler: (req, res) => {
          const origin = typeof req.headers?.origin === 'string' ? req.headers.origin : undefined
          if (origin !== undefined && origin !== '') {
            let allowed = false
            try {
              const parsed = new URL(origin)
              allowed = parsed.host === req.headers.host
            } catch { allowed = false }
            if (!allowed) {
              res.writeHead(403, { 'content-type': 'application/json; charset=utf-8' })
              res.end(JSON.stringify({ ok: false, error: { code: 'ORIGIN_FORBIDDEN', message: 'cross-origin dsh-bot requests are rejected' } }))
              return
            }
          }
          for (const [key, value] of Object.entries(corsHeaders(req))) res.setHeader(key, value)
          if (req.method === 'OPTIONS') {
            res.writeHead(204)
            res.end()
            return
          }
          void api(req, res)
        },
      }), 'dsh-bot: UI API')
    })
  }

  ctx.effect(() => () => {
    void host.close()
  }, 'dsh-bot: host')

  if (host.ws !== undefined) {
    ctx.logger?.info?.('dsh-bot ready on ws://' + host.config.wsHost + ':' + host.config.wsPort)
  } else if (config.autoStartWs) {
    ctx.logger?.warn?.('dsh-bot tools and /bot are active, but the local host did not bind: ' + (host.hostError?.message ?? 'unavailable'))
  }
  // Cordis treats a plugin return value as an effect. A plain host object is
  // rejected as `Invalid effect`, so expose the host on the disposer instead.
  const dispose = () => host.close()
  dispose.host = host
  return dispose
}

export { resolveConfig, z }
