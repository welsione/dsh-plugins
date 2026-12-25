/**
 * Minimal copies of the DSH 0.4 subagent seam helpers this provider uses.
 *
 * Adapted from `@deepseek-ai/dsh-subagent` 0.4.0-alpha.1 (MIT, DeepSeek AI):
 * `NO_START_CAPABILITIES`, `assertUsableCwd`, `settleRunResult`, and
 * `subprocessRunHandle`, plus the local `SubagentError` shape thrown by
 * `assertUsableCwd`. Keeping them local makes the plugin self-contained
 * (only `@deepseek-ai/schemastery` is a runtime dependency) and unit-testable
 * outside a DSH host, while preserving the same seam semantics as the official
 * out-of-process providers.
 *
 * @module dsh-subagent-antigravity/seam
 */

import { accessSync, constants, statSync } from 'node:fs'
import { isAbsolute } from 'node:path'

/** Maximum UTF-8 size of `SubagentResult.diagnostic` (4096 bytes). */
const MAX_SUBAGENT_DIAGNOSTIC_BYTES = 4_096
const DIAGNOSTIC_TRUNCATION_SUFFIX = '\n[diagnostic truncated]'
const utf8Encoder = new TextEncoder()
const utf8Decoder = new TextDecoder()

/**
 * Typed failure for the subagent seam. Mirrors the `SubagentError` contract
 * from `@deepseek-ai/dsh-subagent` without adding a runtime dependency.
 */
export class SubagentError extends Error {
  /**
   * @param {string} message - reason and next step for the caller.
   * @param {string} code - failure class.
   * @param {ErrorOptions} [options] - standard `cause` chaining.
   */
  constructor(message, code, options) {
    super(message, options)
    this.name = 'SubagentError'
    this.code = code
  }
}

/**
 * Capability advertisement of an out-of-process backend: none.
 * DSH 0.4 removed the `outputSchema` capability from the seam.
 */
export const NO_START_CAPABILITIES = Object.freeze({
  agentOptions: false,
  agentPreset: false,
  depthLimit: false,
})

/**
 * Limit provider-authored failure detail without splitting a UTF-8 sequence.
 * @param {string} diagnostic - safe diagnostic text produced by the provider.
 * @returns {string} the original text, or a visibly truncated value within the limit.
 */
function limitSubagentDiagnostic(diagnostic) {
  const bytes = utf8Encoder.encode(diagnostic)
  if (bytes.byteLength <= MAX_SUBAGENT_DIAGNOSTIC_BYTES) return diagnostic

  const suffixBytes = utf8Encoder.encode(DIAGNOSTIC_TRUNCATION_SUFFIX).byteLength
  let prefixBytes = MAX_SUBAGENT_DIAGNOSTIC_BYTES - suffixBytes
  while ((bytes[prefixBytes] & 0b1100_0000) === 0b1000_0000) {
    prefixBytes -= 1
  }
  return utf8Decoder.decode(bytes.subarray(0, prefixBytes)) + DIAGNOSTIC_TRUNCATION_SUFFIX
}

/** Enforce the byte limit on a provider-returned diagnostic. */
function normalizeSubagentDiagnostic(result) {
  return result.diagnostic === undefined
    ? result
    : { ...result, diagnostic: limitSubagentDiagnostic(result.diagnostic) }
}

/**
 * Whether `path` names an existing directory the harness can enter.
 * @param {string} path - candidate directory.
 * @returns {boolean} true when it is an enterable directory.
 */
function isEnterableDirectory(path) {
  try {
    if (!statSync(path).isDirectory()) return false
    accessSync(path, constants.X_OK)
    return true
  } catch {
    return false
  }
}

/**
 * Assert `cwd` can host the child: it is absolute and an enterable directory.
 * @param {string} prefix - diagnostic prefix.
 * @param {string} label - which source supplied the value.
 * @param {unknown} cwd - candidate directory.
 * @returns {string} the validated directory.
 * @throws {SubagentError} `INVALID_CWD` when `cwd` is relative or not enterable.
 */
export function assertUsableCwd(prefix, label, cwd) {
  if (typeof cwd !== 'string' || !isAbsolute(cwd)) {
    throw new SubagentError(`${prefix}: ${label} must be an absolute path: ${String(cwd)}`, 'INVALID_CWD')
  }
  if (!isEnterableDirectory(cwd)) {
    throw new SubagentError(`${prefix}: ${label} is not an accessible directory: ${cwd}`, 'INVALID_CWD')
  }
  return cwd
}

/**
 * Settle an out-of-process run result under the seam contract: `result` never
 * rejects after publication. A normally completed or rejected attempt resolves
 * as `aborted` when cancellation already settled locally; another rejection is
 * flattened to `stopReason: 'error'` through the contained diagnostic sink.
 * Provider-returned diagnostics use the same 4096-byte limit. The abort
 * listener is removed on every path.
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
    return parts.cancelled()
      ? { output: parts.collectOutput(), stopReason: 'aborted' }
      : normalizeSubagentDiagnostic(result)
  } catch (error) {
    if (parts.cancelled()) return { output: parts.collectOutput(), stopReason: 'aborted' }
    try {
      parts.onError?.(error instanceof Error ? error : new Error(String(error)), 'error')
    } catch {
      /* the diagnostic sink cannot reject the run result */
    }
    const collected = parts.collectDiagnostic?.()
    const diagnostic = collected === undefined ? undefined : limitSubagentDiagnostic(collected)
    return {
      output: parts.collectOutput(),
      ...diagnostic === undefined ? {} : { diagnostic },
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
