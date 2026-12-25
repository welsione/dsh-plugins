/**
 * Slash commands that explicitly start a registered subagent provider.
 *
 * `/codex <task>` and `/antigravity <task>` hand the task directly to the
 * matching provider through `ctx.subagents.startActivation` — no model turn is
 * needed to choose or fill a delegation tool call. The command returns as soon
 * as the child is published; the provider's completion notice arrives in the
 * parent conversation when the run settles.
 *
 * @module dsh-subagent-commands
 */

import { randomUUID } from 'node:crypto'
import z from '@deepseek-ai/schemastery'

/** Plugin id used by the loader and diagnostics. */
export const name = 'subagent-commands'
/** Services the plugin needs: the command registry and the subagent registry. */
export const inject = ['commands', 'subagents']

/** Deployment settings for the two explicit delegation commands. */
export const Config = z.object({
  /** Subagent provider name registered by the Codex subagent plugin. */
  codexProvider: z.string().min(1).default('codex'),
  /** Subagent provider name registered by the Antigravity subagent plugin. */
  antigravityProvider: z.string().min(1).default('antigravity'),
})

const SPECS = Object.freeze([
  Object.freeze({ command: 'codex', providerField: 'codexProvider', display: 'Codex', namePrefix: 'codex' }),
  Object.freeze({ command: 'antigravity', providerField: 'antigravityProvider', display: 'Antigravity', namePrefix: 'antigravity' }),
])

/**
 * Validate and normalize raw configuration, including calls made outside the
 * DSH loader (tests and programmatic mounts). Throws on invalid input.
 *
 * @param {Record<string, unknown> | undefined} raw - configuration as supplied by the loader.
 * @returns {{ codexProvider: string, antigravityProvider: string }} resolved settings.
 */
export function resolveConfig(raw = {}) {
  const config = Config(raw === null || raw === undefined ? {} : raw)
  const resolved = {
    codexProvider: config.codexProvider.trim(),
    antigravityProvider: config.antigravityProvider.trim(),
  }
  for (const [field, value] of Object.entries(resolved)) {
    if (value === '') throw new Error(`dsh-subagent-commands: ${field} must not be blank`)
  }
  return resolved
}

/** Build the short task label retained with the child. */
export function taskLabel(task) {
  const firstLine = task.split(/\r?\n/u, 1)[0].trim()
  if (firstLine === '') return 'Subagent task'
  return firstLine.length > 80 ? `${firstLine.slice(0, 77)}...` : firstLine
}

/** Build a human-readable usage error for one command. */
export function usageText(spec) {
  return `用法：/${spec.command} <任务描述>\n把任务显式交给 ${spec.display} 子代理执行（纯文本，一次性；不支持追问）。`
}

/** Build a unique, schema-valid child name for one invocation. */
function childName(prefix) {
  return `${prefix}-${randomUUID().slice(0, 8)}`
}

/**
 * Execute one explicit delegation command.
 *
 * @param {any} ctx - plugin context carrying `subagents`.
 * @param {{ codexProvider: string, antigravityProvider: string }} config - resolved settings.
 * @param {typeof SPECS[number]} spec - command metadata.
 * @param {any} invocation - DSH command invocation.
 * @param {AbortSignal} signal - plugin-lifetime signal passed to the activation.
 * @returns {Promise<{ kind: 'success' | 'error', text: string }>} command result shown by the UI.
 */
async function executeDelegation(ctx, config, spec, invocation, signal) {
  const task = invocation.rawInput.trim()
  if (task.length === 0) return { kind: 'error', text: usageText(spec) }
  if (invocation.signal.aborted) return { kind: 'error', text: '命令已取消。' }

  const providerName = config[spec.providerField]
  if (ctx.subagents.getProvider(providerName) === undefined) {
    return {
      kind: 'error',
      text: `无法执行 /${spec.command}：没有注册名为 "${providerName}" 的子代理提供方。请确认对应的子代理插件已安装并启用。`,
    }
  }

  try {
    const started = await ctx.subagents.startActivation({
      provider: providerName,
      label: taskLabel(task),
      name: childName(spec.namePrefix),
      prompt: [{ type: 'text', text: task }],
      parent: invocation.agent,
      signal,
      delivery: 'parent',
    })
    // The manager owns result settlement for parent-delivered activations.
    // Attach a catch only so a capture failure cannot surface as unhandled.
    void Promise.resolve(started.result).catch((error) => {
      ctx.logger?.warn?.(`dsh-subagent-commands: ${spec.display} result capture failed: ${error instanceof Error ? error.message : String(error)}`)
    })
    return {
      kind: 'success',
      text: `已启动 ${spec.display} 子代理「${started.name}」。完成后结果会回到当前会话。`,
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return { kind: 'error', text: `启动 ${spec.display} 子代理失败：${message}` }
  }
}

/**
 * Mount the slash-command plugin.
 *
 * @param {any} ctx - plugin context.
 * @param {Record<string, unknown> | undefined} rawConfig - profile configuration.
 */
export function apply(ctx, rawConfig) {
  const config = resolveConfig(rawConfig ?? {})

  // Children started from a command outlive the command invocation. Cancel
  // them only when this plugin itself is disposed.
  const lifetime = new AbortController()
  ctx.effect(() => () => {
    lifetime.abort(new Error('dsh-subagent-commands disposed'))
  }, 'dsh-subagent-commands lifetime')

  for (const spec of SPECS) {
    ctx.commands.register({
      name: spec.command,
      description: `显式把任务交给 ${spec.display} 子代理执行`,
      input: { hint: '任务描述（纯文本）' },
      handler: (invocation) => executeDelegation(ctx, config, spec, invocation, lifetime.signal),
    })
  }

  console.log(`[dsh-subagent-commands] plugin ready (commands: /${SPECS.map(spec => spec.command).join(', /')})`)
}

export { SPECS }
