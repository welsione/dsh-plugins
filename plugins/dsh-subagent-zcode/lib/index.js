/**
 * ZCode subagent provider for DeepSeek Harness (0.3.0-rc.5 and the 0.4 line).
 *
 * Registers one `ctx.subagents` provider that runs the ZCode CLI
 * (`zcode --prompt <task> --json`) as a fresh one-shot child in the parent
 * workspace, and pairs it with the generic delegation tool as
 * `subagent_zcode`. The child keeps its own login, model, tools and
 * permission mode; only its final answer returns to the parent.
 *
 * The provider is an out-of-process backend: it advertises no parent-enforced
 * start capabilities and does not inherit the parent conversation, matching
 * the official Codex / ACP subagent providers.
 *
 * @module dsh-subagent-zcode
 */

import { NO_START_CAPABILITIES, assertUsableCwd } from './seam.js'
import { resolveConfig, buildZcodeArgs } from './config.js'
import { resolveZcodeCommand } from './resolve.js'
import {
  zcodeStartupFailure,
  promptText,
  startZcodeRun,
} from './run.js'

/** Plugin id used by the loader and diagnostics. */
export const name = 'subagent-zcode'
/** Services the provider needs: the subagent registry and the process seam. */
export const inject = ['subagents', 'subprocess']

export { Config } from './config.js'

/** One registered ZCode provider. */
class ZCodeProvider {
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
   * Start one delegation in a fresh ZCode CLI process.
   *
   * @param {any} request - the seam's resolved start request.
   * @returns {Promise<any>} the published DSH subagent run handle.
   */
  async start(request) {
    let cwd
    try {
      cwd = assertUsableCwd('subagent-zcode', 'child cwd', request.cwd)
    } catch (error) {
      if (request.signal.aborted) {
        throw new Error('subagent-zcode: request was aborted before the child started')
      }
      throw zcodeStartupFailure(error)
    }

    // Prompt validation errors are safe text; a bad prompt is a caller error.
    const prompt = promptText(request.prompt)

    // Resolve at start, not only at apply: an operator may install `zcode` or
    // change the configured command after the profile loaded.
    const resolution = resolveZcodeCommand({ command: this.config.command })
    if (!resolution.ok) {
      throw new Error(`subagent-zcode: ${resolution.error}`)
    }

    return startZcodeRun(request, {
      command: resolution.command,
      args: buildZcodeArgs(this.config, prompt),
      cwd,
      env: this.config.env,
      graceMs: this.config.disposeGraceMs,
      timeoutMs: this.config.timeoutMs,
      spawn: spec => this.ctx.subprocess.spawn(spec),
      onError: (error, stopReason) => {
        this.ctx.logger?.warn?.(
          `subagent-zcode "${this.name}": child run failed (${stopReason}): ${error.message}`,
        )
      },
    })
  }
}

/**
 * Mount the ZCode provider.
 *
 * A missing CLI is only a warning at load time: the host must still boot so
 * the operator can install `zcode` or fix the command and reload. A delegation
 * attempted before then rejects with an actionable error.
 *
 * @param {any} ctx - plugin context.
 * @param {Record<string, unknown> | undefined} rawConfig - profile configuration.
 */
export function apply(ctx, rawConfig) {
  const config = resolveConfig(rawConfig ?? {})
  const probe = resolveZcodeCommand({ command: config.command })
  if (probe.ok) {
    ctx.logger?.debug?.(`subagent-zcode: using ZCode CLI at ${probe.command} (${probe.source})`)
  } else {
    ctx.logger?.warn?.(`subagent-zcode: ${probe.error}`)
  }
  ctx.subagents.registerProvider(new ZCodeProvider(config.providerName, ctx, config))
  console.log(`[dsh-subagent-zcode] plugin ready (provider: ${config.providerName})`)
}

export { buildZcodeArgs, resolveConfig } from './config.js'
export { resolveZcodeCommand } from './resolve.js'
export { promptText, startZcodeRun } from './run.js'
