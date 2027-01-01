/**
 * Antigravity subagent provider for DeepSeek Harness 0.4.
 *
 * Registers one `ctx.subagents` provider that runs the official Google
 * Antigravity CLI (`agy --print --output-format stream-json`) as a fresh
 * one-shot child in the parent workspace, and pairs it with the generic
 * delegation tool as `subagent_antigravity`. The child keeps its own model,
 * tools, and permission mode; only its final answer returns to the parent.
 *
 * The provider is an out-of-process backend: it advertises no parent-enforced
 * start capabilities and does not inherit the parent conversation, matching
 * the official Codex / ACP subagent providers.
 *
 * @module dsh-subagent-antigravity
 */

import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { NO_START_CAPABILITIES, assertUsableCwd } from './seam.js'
import { resolveConfig, buildAntigravityArgs } from './config.js'
import { resolveAgyCommand } from './resolve.js'
import {
  antigravityStartupFailure,
  promptText,
  startAntigravityRun,
} from './run.js'

/**
 * Best-effort display label of the model the Antigravity CLI currently selects.
 * The CLI has no public query API; its rotating log records the selected label.
 * @returns {string | undefined} the last selected label, when available.
 */
function selectedCliModelLabel() {
  try {
    const text = readFileSync(join(homedir(), '.gemini', 'antigravity-cli', 'cli.log'), 'utf8')
    let label
    for (const line of text.split(/\r?\n/u)) {
      const match = line.match(/selected model override to backend: label="([^"]+)"/u)
      if (match !== null) label = match[1]
    }
    return label
  } catch {
    return undefined
  }
}

/** Plugin id used by the loader and diagnostics. */
export const name = 'subagent-antigravity'
/** Services the provider needs: the subagent registry and the process seam. */
export const inject = ['subagents', 'subprocess']

export { Config } from './config.js'

/** One registered Antigravity provider. */
class AntigravityProvider {
  /**
   * @param {string} providerName - registry name.
   * @param {any} ctx - plugin context.
   * @param {ReturnType<typeof resolveConfig>} config - resolved settings.
   */
  constructor(providerName, ctx, config) {
    this.name = providerName
    this.ctx = ctx
    this.config = config
    this.capabilities = NO_START_CAPABILITIES
    this.inheritsParentContext = false
  }

  /**
   * Start one delegation in a fresh Antigravity CLI process.
   *
   * @param {any} request - the seam's resolved start request.
   * @returns {Promise<any>} the published DSH subagent run handle.
   */
  async start(request) {
    let cwd
    try {
      cwd = assertUsableCwd('subagent-antigravity', 'child cwd', request.cwd)
    } catch (error) {
      if (request.signal.aborted) {
        throw new Error('subagent-antigravity: request was aborted before the child started')
      }
      throw antigravityStartupFailure(error)
    }

    // Prompt validation errors are safe text; a bad prompt is a caller error.
    const prompt = promptText(request.prompt)

    // Resolve at start, not only at apply: an operator may install `agy` or
    // change the configured command after the profile loaded.
    const resolution = resolveAgyCommand({ command: this.config.command })
    if (!resolution.ok) {
      throw new Error(`subagent-antigravity: ${resolution.error}`)
    }

    return startAntigravityRun(request, {
      command: resolution.command,
      args: buildAntigravityArgs(this.config, prompt),
      cwd,
      env: this.config.env,
      graceMs: this.config.disposeGraceMs,
      timeoutMs: this.config.timeoutMs,
      model: this.config.model || selectedCliModelLabel(),
      spawn: spec => this.ctx.subprocess.spawn(spec),
      onError: (error, stopReason) => {
        this.ctx.logger?.warn?.(
          `subagent-antigravity "${this.name}": child run failed (${stopReason}): ${error.message}`,
        )
      },
    })
  }
}

/**
 * Mount the Antigravity provider.
 *
 * A missing CLI is only a warning at load time: the host must still boot so
 * the operator can install `agy` or fix the command and reload. A delegation
 * attempted before then rejects with an actionable error.
 *
 * @param {any} ctx - plugin context.
 * @param {Record<string, unknown> | undefined} rawConfig - profile configuration.
 */
export function apply(ctx, rawConfig) {
  const config = resolveConfig(rawConfig ?? {})
  const probe = resolveAgyCommand({ command: config.command })
  if (probe.ok) {
    ctx.logger?.debug?.(`subagent-antigravity: using Antigravity CLI at ${probe.command} (${probe.source})`)
  } else {
    ctx.logger?.warn?.(`subagent-antigravity: ${probe.error}`)
  }
  ctx.subagents.registerProvider(new AntigravityProvider(config.providerName, ctx, config))
  console.log(`[dsh-subagent-antigravity] plugin ready (provider: ${config.providerName})`)
}

export { buildAntigravityArgs, resolveConfig } from './config.js'
export { resolveAgyCommand } from './resolve.js'
export { promptText, startAntigravityRun } from './run.js'
