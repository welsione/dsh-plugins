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
    const profile = typeof ctx.get === 'function' ? ctx.get('profileContext') : ctx.profileContext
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

  if (ctx.tools !== undefined && typeof ctx.tools.register === 'function') {
    ctx.effect(() => {
      const disposers = createBotTools(runtime).map((tool) => ctx.tools.register(tool))
      return () => {
        for (const dispose of [...disposers].reverse()) {
          try { if (typeof dispose === 'function') dispose() } catch { /* ignore */ }
        }
      }
    }, 'dsh-bot: tools')
  }

  if (ctx.commands !== undefined && typeof ctx.commands.register === 'function') {
    ctx.effect(() => ctx.commands.register({
      name: 'bot',
      description: 'Text switchboard for dsh-bot: chat, switch, dispatch, confirm',
      async execute(input) {
        const text = typeof input === 'string' ? input : String(input?.text ?? input?.args ?? '')
        const payload = text.trim() === '' ? '/bot help' : (text.trim().startsWith('/bot') ? text : '/bot ' + text)
        return runtime.handleUserText(payload, { source: 'command' })
      },
    }), 'dsh-bot: command')
  }

  if (ctx.systemPrompt !== undefined && typeof ctx.systemPrompt.section === 'function') {
    ctx.effect(() => ctx.systemPrompt.section({
      name: 'dsh-bot:switchboard',
      order: 340,
      text: () => promptText(runtime),
      interpolate: false,
    }), 'dsh-bot: prompt')
  }

  if (typeof ctx.inject === 'function') {
    ctx.inject(['webServer'], (scope) => {
      const api = createApiHandler(runtime)
      scope.effect(() => scope.webServer.register({
        kind: 'prefix',
        path: API_PREFIX,
        handler: (req, res) => { void api(req, res) },
      }), 'dsh-bot: UI API')
    })
  }

  ctx.effect(() => () => {
    void host.close()
  }, 'dsh-bot: host')

  ctx.logger?.info?.('dsh-bot ready on ws://' + host.config.wsHost + ':' + host.config.wsPort)
  return host
}

export { resolveConfig, z }
