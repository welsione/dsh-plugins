/**
 * Minimal copies of the DSH 0.3 subagent seam helpers this provider uses.
 *
 * Adapted from `@deepseek-ai/dsh-subagent` 0.3.0-rc.5 (MIT, DeepSeek AI):
 * `NO_START_CAPABILITIES`, `assertUsableCwd`, `settleRunResult`, and
 * `subprocessRunHandle`. Keeping them local makes the plugin self-contained
 * (only `@deepseek-ai/schemastery` is a runtime dependency) and unit-testable
 * outside a DSH host, while preserving the same seam semantics as the official
 * out-of-process providers.
 *
 * @module dsh-subagent-antigravity/seam
 */

import { accessSync, constants, statSync } from 'node:fs'
import { isAbsolute } from 'node:path'

/** Capability advertisement of an out-of-process backend: none. */
export const NO_START_CAPABILITIES = Object.freeze({
  agentOptions: false,
  agentPreset: false,
  outputSchema: false,
  depthLimit: false,
})

/**
 * Assert `cwd` can host the child: it is absolute and an enterable directory.
 * @param {string} prefix - diagnostic prefix.
 * @param {string} label - which source supplied the value.
 * @param {unknown} cwd - candidate directory.
 * @returns {string} the validated directory.
 */
export function assertUsableCwd(prefix, label, cwd) {
  if (typeof cwd !== 'string' || !isAbsolute(cwd)) {
    throw new Error(`${prefix}: ${label} must be an absolute path: ${String(cwd)}`)
  }
  let directory = false
  try {
    directory = statSync(cwd).isDirectory()
    if (directory) accessSync(cwd, constants.X_OK)
  } catch {
    directory = false
  }
  if (!directory) throw new Error(`${prefix}: ${label} is not an accessible directory: ${cwd}`)
  return cwd
}

/**
 * Settle an out-of-process run result under the seam contract: `result` never
 * rejects after publication. A normally completed or rejected attempt resolves
 * as `aborted` when cancellation already settled locally; another rejection is
 * flattened to `stopReason: 'error'` through the contained diagnostic sink.
 * The abort listener is removed on every path.
 *
 * @param {{
 *   attempt: () => Promise<object>,
 *   collectOutput: () => readonly object[],
 *   collectDiagnostic?: (() => string | undefined) | undefined,
 *   cancelled: () => boolean,
 *   onError?: ((error: Error, stopReason: string) => void) | undefined,
 *   signal: AbortSignal,
 *   onAbort: () => void,
 * }} parts
 * @returns {Promise<object>} the terminal result.
 */
export async function settleRunResult(parts) {
  try {
    const result = await parts.attempt()
    return parts.cancelled() ? { output: parts.collectOutput(), stopReason: 'aborted' } : result
  } catch (error) {
    if (parts.cancelled()) return { output: parts.collectOutput(), stopReason: 'aborted' }
    try {
      parts.onError?.(error instanceof Error ? error : new Error(String(error)), 'error')
    } catch {
      /* the diagnostic sink cannot reject the run result */
    }
    const collected = parts.collectDiagnostic?.()
    return {
      output: parts.collectOutput(),
      ...collected === undefined ? {} : { diagnostic: collected },
      stopReason: 'error',
    }
  } finally {
    parts.signal.removeEventListener('abort', parts.onAbort)
  }
}

/**
 * Publish the seam run handle for an out-of-process child. `dispose()` is
 * idempotent: it removes the abort listener, settles local cancellation, and
 * awaits the backend's teardown to actual exit.
 *
 * @param {{
 *   id: string,
 *   result: Promise<object>,
 *   signal: AbortSignal,
 *   onAbort: () => void,
 *   requestCancel: () => void,
 *   teardown: () => Promise<void>,
 * }} parts
 * @returns {{id: string, result: Promise<object>, dispose: () => Promise<void>}} the run handle.
 */
export function subprocessRunHandle(parts) {
  let disposal
  return {
    id: parts.id,
    result: parts.result,
    dispose() {
      if (disposal !== undefined) return disposal
      parts.signal.removeEventListener('abort', parts.onAbort)
      parts.requestCancel()
      disposal = parts.teardown()
      return disposal
    },
  }
}
