/**
 * Configuration surface and argv construction for the ZCode subagent.
 *
 * The config mirrors the headless flags of the installed ZCode CLI
 * (`zcode --help`). Defaults leave the model choice to ZCode: it keeps its own
 * settings and credentials, and the caller only decides the task text.
 *
 * @module dsh-subagent-zcode/config
 */

import z from '@deepseek-ai/schemastery'

/** Registry name the provider registers on `ctx.subagents`. */
export const DEFAULT_PROVIDER_NAME = 'zcode'
/** Overall wall-clock budget for one delegation. */
export const DEFAULT_TIMEOUT_MS = 15 * 60 * 1000
/** Grace between the process-termination tiers. */
export const DEFAULT_DISPOSE_GRACE_MS = 5000
/** The widest delay Node's timers accept without clamping. */
export const MAX_TIMER_DELAY_MS = 2_147_483_647

/** Permission modes accepted by `zcode --mode`; '' omits the flag. */
export const MODES = Object.freeze(['', 'build', 'edit', 'plan', 'yolo', 'guarded'])

/**
 * Deployment settings for one ZCode subagent provider instance.
 *
 * DSH validates the object with this Schemastery schema before calling
 * `apply(ctx, config)`, so defaults are filled and an invalid enum or
 * wrong-typed value fails loudly instead of being silently ignored.
 */
export const Config = z.object({
  /** Registry name on `ctx.subagents`; unique per profile. */
  providerName: z.string().min(1).default(DEFAULT_PROVIDER_NAME),
  /**
   * Absolute path to the `zcode` executable, a bare name resolved through
   * PATH, or empty to auto-detect PATH plus the usual install locations.
   */
  command: z.string().default(''),
  /**
   * Permission mode passed as `--mode <mode>`. Empty omits the flag, leaving
   * ZCode's own default (yolo for `--prompt`).
   */
  mode: z.union([...MODES]).default(''),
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
  if (providerName === '') throw new Error('subagent-zcode: providerName must not be blank')
  if (!positiveFinite(config.timeoutMs) || config.timeoutMs > MAX_TIMER_DELAY_MS) {
    throw new Error(`subagent-zcode: timeoutMs must be a positive finite number no greater than ${MAX_TIMER_DELAY_MS}`)
  }
  if (!positiveFinite(config.disposeGraceMs) || config.disposeGraceMs > MAX_TIMER_DELAY_MS) {
    throw new Error(`subagent-zcode: disposeGraceMs must be a positive finite number no greater than ${MAX_TIMER_DELAY_MS}`)
  }
  return {
    ...config,
    providerName,
    command: config.command.trim(),
  }
}

/**
 * Build the ZCode CLI argument vector for one delegation.
 *
 * `--prompt` runs a single headless prompt; `--json` makes the CLI print one
 * machine-readable result object on stdout. The prompt travels as one argv
 * element, so no shell quoting or injection surface exists, and the CLI is
 * spawned without a shell.
 *
 * @param {ReturnType<typeof Config>} config - resolved plugin configuration.
 * @param {string} prompt - the task text handed to the child.
 * @returns {string[]} argv for the `zcode` executable.
 */
export function buildZcodeArgs(config, prompt) {
  const args = ['--prompt', prompt, '--json']
  if (config.mode !== '') args.push('--mode', config.mode)
  args.push(...config.extraArgs)
  return args
}
