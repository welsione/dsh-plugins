/**
 * One-shot ZCode child lifecycle on the DSH subagent seam.
 *
 * Each delegation spawns a fresh `zcode --prompt <task> --json` process in the
 * parent workspace. ZCode prints one JSON result object on stdout after the
 * prompt completes; the runner settles exactly one `SubagentResult` with the
 * `response` field as the final answer. Startup failures reject `start()`
 * after provider-owned cleanup; failures after publication resolve through the
 * result as fixed, safe diagnostics instead of rejecting.
 *
 * @module dsh-subagent-zcode/run
 */

import { randomUUID } from 'node:crypto'
import {
  assertUsableCwd,
  settleRunResult,
  subprocessRunHandle,
} from './seam.js'

/** Cap on collected stdout; ZCode --json writes one complete JSON document. */
const MAX_STDOUT_CHARS = 16 * 1024 * 1024
/** Captured stderr only classifies failures; its text never reaches the model. */
const MAX_STDERR_CHARS = 16 * 1024
/** Provider-authored diagnostic ceiling (the seam also truncates at 4096 bytes). */
const MAX_DIAGNOSTIC_CHARS = 4096

/** Turn a thrown value into an Error. */
export function errorText(value) {
  return value instanceof Error ? value.message : String(value)
}

/** True for a plain object (not null / array). */
function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/**
 * Turn the textual blocks of a DSH prompt into the child's task text.
 * A one-shot ZCode run accepts only textual task blocks.
 *
 * @param {unknown} prompt - prompt blocks supplied by the subagent seam.
 * @returns {string} the joined, non-empty task text.
 */
export function promptText(prompt) {
  if (!Array.isArray(prompt) || prompt.length === 0) {
    throw new Error('subagent-zcode: the one-shot task must contain only text blocks')
  }
  const texts = []
  for (const block of prompt) {
    if (!isRecord(block) || block.type !== 'text' || typeof block.text !== 'string') {
      throw new Error('subagent-zcode: the one-shot task must contain only text blocks')
    }
    texts.push(block.text)
  }
  const text = texts.join('\n\n').trim()
  if (text === '') {
    throw new Error('subagent-zcode: the one-shot task must not be empty')
  }
  return text
}

/** Parse the single JSON result printed by `zcode --prompt ... --json`. */
export function parseZcodeJson(stdout) {
  const text = String(stdout ?? '').trim()
  if (text === '') return undefined
  try {
    const parsed = JSON.parse(text)
    return isRecord(parsed) ? parsed : undefined
  } catch {
    // Some CLI wrappers prepend or append a log line around the document.
    const start = text.indexOf('{')
    const end = text.lastIndexOf('}')
    if (start >= 0 && end > start) {
      try {
        const parsed = JSON.parse(text.slice(start, end + 1))
        return isRecord(parsed) ? parsed : undefined
      } catch { /* unparseable stdout is reported as invalid-result */ }
    }
    return undefined
  }
}

/** Extract a human diagnostic only for host-side classification (never returned). */
function reportedError(parsed) {
  if (!isRecord(parsed)) return ''
  const error = parsed.error
  if (typeof error === 'string') return error
  if (isRecord(error) && typeof error.message === 'string') return error.message
  if (typeof parsed.message === 'string') return parsed.message
  return ''
}

/** Enforce the diagnostic character ceiling without splitting surrogate pairs. */
function limitDiagnostic(text) {
  if (text.length <= MAX_DIAGNOSTIC_CHARS) return text
  return `${text.slice(0, MAX_DIAGNOSTIC_CHARS)}\n[diagnostic truncated]`
}

/**
 * Build one fixed, safe diagnostic line. Only coarse categories and fixed
 * guidance are included; raw stderr, protocol payloads, paths, and credentials
 * are never copied into a model-visible message.
 */
export function diagnosticText(stage, category, extra = '') {
  return limitDiagnostic(
    `Product subagent failure (product: ZCode; stage: ${stage}; category: ${category}`
    + `${extra === '' ? '' : `; ${extra}`})`,
  )
}

/** Coarse category from an internal failure string (never copied to the model). */
function categorizeText(text) {
  const value = String(text ?? '')
  if (/permission|denied|approval|not allowed|forbidden/i.test(value)) return 'permission'
  if (/not logged|not signed|sign[\s-]?in|log[\s-]?in|unauthor|authenticat|credential|token source|\b401\b/i.test(value)) return 'auth'
  if (/quota|rate[\s_-]?limit|resource[\s_-]?exhausted|\b429\b|usage limit/i.test(value)) return 'quota'
  if (/invalid model|unknown model|unrecognized model|no models|model .*(?:not|unavailable)|invalid option|unknown option|unknown command|invalid argument/i.test(value)) return 'configuration'
  if (/timed? ?out|timeout/i.test(value)) return 'timeout'
  return ''
}

/** Fixed operator guidance for a failure category. */
function categoryHint(category) {
  switch (category) {
    case 'auth':
      return 'the ZCode CLI is not signed in; run "zcode login" once in a terminal'
    case 'quota':
      return 'the signed-in ZCode account has no quota for this model right now'
    case 'permission':
      return 'headless mode cannot prompt for permissions; check the configured "mode"'
    case 'configuration':
      return 'check the configured "mode"/extraArgs and run "zcode --help"'
    case 'timeout':
      return 'increase timeoutMs or split the task into smaller parts'
    default:
      return ''
  }
}

/** Append the category hint when one exists. */
function withHint(diagnostic, category) {
  const hint = categoryHint(category)
  return hint === '' ? diagnostic : `${diagnostic}; ${hint}`
}

/**
 * Hide an unpublished Host failure behind fixed safe startup facts.
 * @param {unknown} cause - original failure retained as the error cause.
 * @returns {Error} safe startup failure.
 */
export function zcodeStartupFailure(cause) {
  return new Error(
    'subagent-zcode: failed to start the ZCode CLI child; check the "command" setting and run "zcode --version"',
    { cause },
  )
}

/**
 * Start one fresh ZCode child and publish its one-shot run handle.
 *
 * @param {{cwd?: string, prompt: unknown, signal: AbortSignal}} request - the seam start request.
 * @param {{
 *   command: string,
 *   args: string[],
 *   cwd: string,
 *   env: Record<string, string>,
 *   graceMs: number,
 *   timeoutMs: number,
 *   spawn: (spec: {
 *     argv: string[], cwd: string,
 *     stdio: {stdin: 'pipe', stdout: 'pipe', stderr: 'pipe'},
 *     graceMs: number, env: Record<string, string>,
 *   }) => {
 *     stdin?: { end?: () => void } | undefined,
 *     stdout: { on: Function, off?: Function } | undefined,
 *     stderr?: { on: Function, off?: Function } | undefined,
 *     done: Promise<{exitCode?: number | null, signal?: string | null}>,
 *     waitForExit: (signal?: AbortSignal) => Promise<boolean>,
 *     terminate: () => void,
 *   },
 *   onError?: (error: Error, stopReason: string) => void,
 * }} spec - resolved spawn specification.
 * @returns {Promise<{id: string, result: Promise<object>, dispose: () => Promise<void>}>} the published run handle.
 */
export async function startZcodeRun(request, spec) {
  const prompt = promptText(request.prompt)
  if (request.signal.aborted) {
    throw new Error('subagent-zcode: request was aborted before the child started')
  }
  const cwd = assertUsableCwd('subagent-zcode', 'child cwd', request.cwd ?? spec.cwd)

  let child
  try {
    child = spec.spawn({
      argv: [spec.command, ...spec.args],
      cwd,
      stdio: { stdin: 'pipe', stdout: 'pipe', stderr: 'pipe' },
      graceMs: spec.graceMs,
      env: spec.env,
    })
  } catch (error) {
    try { spec.onError?.(new Error(errorText(error)), 'error') } catch { /* diagnostic sink is auxiliary */ }
    throw zcodeStartupFailure(error)
  }
  if (child.stdout === undefined) {
    try { child.terminate() } catch { /* best-effort rollback */ }
    throw zcodeStartupFailure(new Error('the subprocess implementation did not provide piped stdout'))
  }

  // --prompt carries the prompt in argv, so stdin is unused.
  try { child.stdin?.end?.() } catch { /* stdin is unused in prompt mode */ }

  let stdoutText = ''
  let stderrText = ''
  let settled = false
  let cancelled = false
  let responseText = ''
  let timer
  let resolveOutcome
  const outcome = new Promise(resolve => { resolveOutcome = resolve })

  /** Resolve the terminal outcome exactly once and release the timeout timer. */
  const settle = (result) => {
    if (settled) return
    settled = true
    if (timer !== undefined) {
      clearTimeout(timer)
      timer = undefined
    }
    resolveOutcome(result)
  }

  const collectOutput = () => responseText === ''
    ? []
    : [{ type: 'text', text: responseText }]

  const failureResult = (diagnostic) => ({
    output: collectOutput(),
    diagnostic,
    stopReason: 'error',
  })

  const onStdout = (chunk) => {
    if (settled) return
    if (stdoutText.length < MAX_STDOUT_CHARS) {
      stdoutText += chunk.toString().slice(0, MAX_STDOUT_CHARS - stdoutText.length)
    }
  }

  /** Capture stderr for classification only; its text never leaves the host. */
  const onStderr = (chunk) => {
    if (stderrText.length >= MAX_STDERR_CHARS) return
    stderrText += chunk.toString().slice(0, MAX_STDERR_CHARS - stderrText.length)
  }

  child.stdout.on('data', onStdout)
  child.stderr?.on?.('data', onStderr)

  /** Build the result when the process ends: parse its one JSON document. */
  const finishFromExit = (processOutcome, processError) => {
    if (settled) return
    const parsed = parseZcodeJson(stdoutText)
    if (typeof parsed?.response === 'string') responseText = parsed.response.trim()
    const exitCode = processOutcome?.exitCode
    const signal = processOutcome?.signal
    const failed = processError !== undefined
      || (typeof exitCode === 'number' && exitCode !== 0)
      || (typeof signal === 'string' && signal !== '')
    const detail = [reportedError(parsed), stderrText].join('\n')

    if (!failed) {
      if (responseText !== '') {
        settle({ output: collectOutput(), stopReason: 'completed' })
        return
      }
      const category = categorizeText(detail) || 'invalid-result'
      settle(failureResult(withHint(diagnosticText('run', category), category)))
      return
    }

    let category = categorizeText(detail) || 'process-exit'
    if (processError !== undefined && category === 'process-exit') category = 'unknown'
    const facts = []
    if (Number.isInteger(exitCode)) facts.push(`exitCode: ${exitCode}`)
    if (typeof signal === 'string' && signal !== '') facts.push(`signal: ${signal}`)
    settle(failureResult(withHint(diagnosticText('process', category, facts.join('; ')), category)))
  }

  // Observe the managed process exit; ZCode reports its result only there.
  void child.done.then(
    (value) => { finishFromExit(value, undefined) },
    (error) => { finishFromExit(undefined, error) },
  )

  if (spec.timeoutMs > 0) {
    timer = setTimeout(() => {
      timer = undefined
      if (settled) return
      settle(failureResult(withHint(diagnosticText('run', 'timeout'), 'timeout')))
      try { child.terminate() } catch { /* termination races a natural exit */ }
    }, spec.timeoutMs)
  }

  /**
   * Local cancellation: settle the result as aborted and ask the managed
   * process to stop. Also used as `dispose()`'s cancel hook.
   */
  const onAbort = () => {
    cancelled = true
    if (settled) return
    settle({ output: collectOutput(), stopReason: 'aborted' })
    try { child.terminate() } catch { /* already exited */ }
  }
  request.signal.addEventListener('abort', onAbort, { once: true })

  /**
   * Tear the managed range down to quiescence. Idempotent; the seam's run
   * handle memoizes this call.
   */
  let teardownPromise
  const teardown = () => {
    if (teardownPromise !== undefined) return teardownPromise
    teardownPromise = (async () => {
      request.signal.removeEventListener('abort', onAbort)
      if (timer !== undefined) {
        clearTimeout(timer)
        timer = undefined
      }
      try { child.stdout?.off?.('data', onStdout) } catch { /* stream may be destroyed */ }
      try { child.stderr?.off?.('data', onStderr) } catch { /* stream may be destroyed */ }
      try { child.terminate() } catch { /* already exited */ }
      try {
        await child.waitForExit()
      } finally {
        await child.done.catch(() => {})
      }
    })()
    return teardownPromise
  }

  const result = settleRunResult({
    attempt: () => outcome,
    collectOutput: () => collectOutput(),
    cancelled: () => cancelled,
    onError: spec.onError,
    signal: request.signal,
    onAbort,
  })

  return subprocessRunHandle({
    id: randomUUID(),
    result,
    signal: request.signal,
    onAbort,
    requestCancel: onAbort,
    teardown,
  })
}
