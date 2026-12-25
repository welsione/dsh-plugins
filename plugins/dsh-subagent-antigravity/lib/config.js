/**
 * Configuration surface and argv construction for the Antigravity subagent.
 *
 * The config mirrors the flags of the installed Antigravity CLI (`agy --help`)
 * so an operator can reason about a delegation by reading that help text.
 * Defaults deliberately leave model selection to Antigravity: Google renames
 * and retires models frequently, and a hard-coded stale model makes every
 * delegation fail with `status: ERROR`.
 *
 * @module dsh-subagent-antigravity/config
 */

import z from '@deepseek-ai/schemastery'

/** Registry name the provider registers on `ctx.subagents`. */
export const DEFAULT_PROVIDER_NAME = 'antigravity'
/** Empty means: do not pass `--model`; use the CLI's own selected model. */
export const DEFAULT_MODEL = ''
/** Overall wall-clock budget for one delegation. */
export const DEFAULT_TIMEOUT_MS = 15 * 60 * 1000
/** Grace between the process-termination tiers. */
export const DEFAULT_DISPOSE_GRACE_MS = 5000

/** The widest delay Node's timers accept without clamping. */
export const MAX_TIMER_DELAY_MS = 2_147_483_647

/** Reasoning effort values accepted by `agy --effort`; `''` means omit the flag. */
export const EFFORTS = Object.freeze(['', 'none', 'low', 'medium', 'high', 'xhigh', 'max'])
/** Execution modes accepted by `agy --mode`; `''` means omit the flag. */
export const MODES = Object.freeze(['', 'accept-edits', 'auto', 'plan'])

/**
 * Deployment settings for one Antigravity subagent provider instance.
 *
 * DSH validates the object with this Schemastery schema before calling
 * `apply(ctx, config)`, so defaults are filled and an invalid enum or
 * wrong-typed value fails loudly instead of being silently ignored.
 */
export const Config = z.object({
  /** Registry name on `ctx.subagents`; unique per profile. */
  providerName: z.string().min(1).default(DEFAULT_PROVIDER_NAME),
  /**
   * Absolute path to the `agy` executable, a bare name resolved through PATH,
   * or empty to auto-detect PATH plus the usual install locations.
   */
  command: z.string().default(''),
  /**
   * Model fixed for every delegation. Empty leaves the field out, so the
   * signed-in Antigravity CLI uses its own selected model. Run `agy models`
   * to list the models your account currently exposes.
   */
  model: z.string().default(DEFAULT_MODEL),
  /** Reasoning effort for the current CLI session; empty keeps the CLI default. */
  effort: z.union([...EFFORTS]).default(''),
  /** Agent execution mode for this session; empty keeps the CLI default. */
  mode: z.union([...MODES]).default(''),
  /**
   * Unattended autonomy: pass `--dangerously-skip-permissions` so the child
   * can edit files and run commands without a human approval channel, which
   * headless print mode cannot provide. Set this to `false` together with
   * `mode: plan` or otherwise review Antigravity's permission handling before
   * delegating autonomous work.
   */
  skipPermissions: z.boolean().default(true),
  /** Run the child in the CLI's own terminal sandbox (`--sandbox`). */
  sandbox: z.boolean().default(false),
  /** Overall wall-clock budget for one delegation, in milliseconds. */
  timeoutMs: z.number().default(DEFAULT_TIMEOUT_MS),
  /** Grace for the managed-range termination tiers after cancellation or timeout. */
  disposeGraceMs: z.number().default(DEFAULT_DISPOSE_GRACE_MS),
  /** Extra environment variables for the child process. */
  env: z.dict(z.string()).default({}),
  /** Extra CLI arguments appended verbatim, for forward compatibility. */
  extraArgs: z.array(z.string()).default([]),
})

/** True for a positive finite number. */
function positiveFinite(value) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
}

/**
 * Validate and normalize raw configuration, including calls made outside the
 * DSH loader (tests and programmatic mounts). Throws on invalid input.
 *
 * @param {Record<string, unknown> | undefined} raw - configuration as supplied by the loader.
 * @returns {ReturnType<typeof Config>} resolved configuration with trimmed text fields.
 */
export function resolveConfig(raw = {}) {
  const config = Config(raw === null || raw === undefined ? {} : raw)
  const providerName = config.providerName.trim()
  if (providerName === '') throw new Error('subagent-antigravity: providerName must not be blank')
  if (!positiveFinite(config.timeoutMs) || config.timeoutMs > MAX_TIMER_DELAY_MS) {
    throw new Error(`subagent-antigravity: timeoutMs must be a positive finite number no greater than ${MAX_TIMER_DELAY_MS}`)
  }
  if (!positiveFinite(config.disposeGraceMs) || config.disposeGraceMs > MAX_TIMER_DELAY_MS) {
    throw new Error(`subagent-antigravity: disposeGraceMs must be a positive finite number no greater than ${MAX_TIMER_DELAY_MS}`)
  }
  return {
    ...config,
    providerName,
    command: config.command.trim(),
    model: config.model.trim(),
  }
}

/**
 * Build the Antigravity CLI argument vector for one delegation.
 *
 * `--print` makes the CLI a one-shot subagent instead of a TUI. The prompt
 * travels as one argv element, so no shell quoting or injection surface exists,
 * and the CLI is spawned without a shell.
 *
 * @param {ReturnType<typeof Config>} config - resolved plugin configuration.
 * @param {string} prompt - the task text handed to the child.
 * @returns {string[]} argv for the `agy` executable.
 */
export function buildAntigravityArgs(config, prompt) {
  const args = ['--print', prompt, '--output-format', 'stream-json']
  if (config.model !== '') args.push('--model', config.model)
  if (config.effort !== '') args.push('--effort', config.effort)
  if (config.mode !== '') args.push('--mode', config.mode)
  if (config.sandbox) args.push('--sandbox')
  if (config.skipPermissions) args.push('--dangerously-skip-permissions')
  args.push(...config.extraArgs)
  return args
}
