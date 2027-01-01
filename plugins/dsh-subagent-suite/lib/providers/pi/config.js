/**
 * Configuration surface and argv construction for the pi subagent.
 *
 * The config mirrors the headless flags of the installed pi CLI
 * (`pi --help`). Defaults leave the model choice to pi's own settings and
 * credentials; optional model, thinking and extra args are passed through.
 *
 * @module dsh-subagent-pi/config
 */

import z from '@deepseek-ai/schemastery'

/** Registry name the provider registers on `ctx.subagents`. */
export const DEFAULT_PROVIDER_NAME = 'pi'
/** Overall wall-clock budget for one delegation. */
export const DEFAULT_TIMEOUT_MS = 15 * 60 * 1000
/** Grace between the process-termination tiers. */
export const DEFAULT_DISPOSE_GRACE_MS = 5000
/** The widest delay Node's timers accept without clamping. */
export const MAX_TIMER_DELAY_MS = 2_147_483_647

/** Thinking levels accepted by `pi --thinking`; '' omits the flag. */
export const THINKING_LEVELS = Object.freeze(['', 'off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'])

/**
 * Deployment settings for one pi subagent provider instance.
 *
 * DSH validates the object with this Schemastery schema before calling
 * `apply(ctx, config)`, so defaults are filled and an invalid enum or
 * wrong-typed value fails loudly instead of being silently ignored.
 */
export const Config = z.object({
  /** Registry name on `ctx.subagents`; unique per profile. */
  providerName: z.string().min(1).default(DEFAULT_PROVIDER_NAME),
  /**
   * Absolute path to the `pi` executable, a bare name resolved through PATH,
   * or empty to auto-detect PATH plus the usual install locations.
   */
  command: z.string().default(''),
  /** Optional model pattern or provider/id (passed to `--model`). */
  model: z.string().default(''),
  /** Optional provider id for `--model` lookup (requires `model`). */
  provider: z.string().default(''),
  /** Thinking level passed as `--thinking`; empty omits the flag. */
  thinking: z.union([...THINKING_LEVELS]).default(''),
  /**
   * Run without persisting a pi session (`--no-session`). Defaults to true so
   * each delegation is a fresh, ephemeral one-shot run.
   */
  ephemeral: z.boolean().default(true),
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
  if (providerName === '') throw new Error('subagent-pi: providerName must not be blank')
  const model = config.model.trim()
  const provider = config.provider.trim()
  if (provider !== '' && model === '') {
    throw new Error('subagent-pi: model must be set when provider is set')
  }
  if (!positiveFinite(config.timeoutMs) || config.timeoutMs > MAX_TIMER_DELAY_MS) {
    throw new Error(`subagent-pi: timeoutMs must be a positive finite number no greater than ${MAX_TIMER_DELAY_MS}`)
  }
  if (!positiveFinite(config.disposeGraceMs) || config.disposeGraceMs > MAX_TIMER_DELAY_MS) {
    throw new Error(`subagent-pi: disposeGraceMs must be a positive finite number no greater than ${MAX_TIMER_DELAY_MS}`)
  }
  return {
    ...config,
    providerName,
    command: config.command.trim(),
    model,
    provider,
  }
}

/**
 * Build the pi CLI argument vector for one delegation.
 *
 * `--print` runs the prompt without opening the TUI, `--mode json` selects the
 * strict JSONL event stream, and `--no-session` keeps the run ephemeral. The
 * task travels after `--` as one argv element, so no shell quoting or option
 * injection surface exists and the CLI is spawned without a shell.
 *
 * @param {ReturnType<typeof Config>} config - resolved plugin configuration.
 * @param {string} prompt - the task text handed to the child.
 * @returns {string[]} argv for the `pi` executable.
 */
export function buildPiArgs(config, prompt) {
  const args = ['--print', '--mode', 'json']
  if (config.ephemeral) args.push('--no-session')
  if (config.provider !== '') args.push('--provider', config.provider)
  if (config.model !== '') args.push('--model', config.model)
  if (config.thinking !== '') args.push('--thinking', config.thinking)
  args.push(...config.extraArgs)
  args.push('--', prompt)
  return args
}
