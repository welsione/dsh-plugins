/**
 * One-shot Antigravity child lifecycle on the DSH 0.4 subagent seam.
 *
 * Each delegation spawns a fresh `agy --print --output-format stream-json`
 * process in the parent workspace, reads its NDJSON event stream, and settles
 * exactly one `SubagentResult` with the final answer. Startup failures reject
 * `start()` after provider-owned cleanup; failures after publication resolve
 * through the result as fixed, safe diagnostics instead of rejecting.
 *
 * The seam helpers (`assertUsableCwd`, `settleRunResult`, `subprocessRunHandle`)
 * mirror the host's `@deepseek-ai/dsh-subagent` 0.4.0-alpha.1 package: they give the
 * same cancellation, never-rejecting result, and idempotent teardown semantics
 * as the official out-of-process providers (Codex / Claude Code).
 *
 * @module dsh-subagent-antigravity/run
 */

import { randomUUID } from 'node:crypto'
import {
  assertUsableCwd,
  settleRunResult,
  subprocessRunHandle,
} from './seam.js'

/** Per-line stdout cap; a runaway line is dropped instead of buffered forever. */
const MAX_LINE_CHARS = 1024 * 1024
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
 * A one-shot Antigravity run accepts only textual task blocks.
 *
 * @param {unknown} prompt - prompt blocks supplied by the subagent seam.
 * @returns {string} the joined, non-empty task text.
 */
export function promptText(prompt) {
  if (!Array.isArray(prompt) || prompt.length === 0) {
    throw new Error('subagent-antigravity: the one-shot task must contain only text blocks')
  }
  const texts = []
  for (const block of prompt) {
    if (!isRecord(block) || block.type !== 'text' || typeof block.text !== 'string') {
      throw new Error('subagent-antigravity: the one-shot task must contain only text blocks')
    }
    texts.push(block.text)
  }
  const text = texts.join('\n\n').trim()
  if (text === '') {
    throw new Error('subagent-antigravity: the one-shot task must not be empty')
  }
  return text
}

/** Read a finite non-negative numeric metric without coercing strings. */
function nonNegativeNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined
}

/**
 * Build one compact, model-visible usage line for a completed run.
 *
 * @param {unknown} value - terminal `result.usage` value.
 * @param {{ durationSeconds?: unknown, model?: string | undefined }} details - duration and configured model.
 * @returns {string | undefined} safe diagnostic line, or undefined when no metric exists.
 */
export function usageSummary(value, details = {}) {
  const usage = isRecord(value) ? value : undefined
  const total = usage === undefined ? undefined : nonNegativeNumber(usage.total_tokens)
  const input = usage === undefined ? undefined : nonNegativeNumber(usage.input_tokens)
  const output = usage === undefined ? undefined : nonNegativeNumber(usage.output_tokens)
  const thinking = usage === undefined ? undefined : nonNegativeNumber(usage.thinking_tokens)
  const cacheRead = usage === undefined ? undefined : nonNegativeNumber(usage.cache_read_tokens)
  const duration = nonNegativeNumber(details.durationSeconds)
  if (total === undefined && input === undefined && output === undefined && thinking === undefined && cacheRead === undefined && duration === undefined) {
    return undefined
  }
  const model = typeof details.model === 'string' && details.model.trim() !== '' ? details.model.trim() : 'CLI default'
  const parts = [`model=${model}`]
  if (total !== undefined) parts.push(`total=${total}`)
  if (input !== undefined) parts.push(`input=${input}`)
  if (output !== undefined) parts.push(`output=${output}`)
  if (thinking !== undefined) parts.push(`thinking=${thinking}`)
  if (cacheRead !== undefined) parts.push(`cache_read=${cacheRead}`)
  if (duration !== undefined) parts.push(`duration=${Number(duration.toFixed(2))}s`)
  return limitDiagnostic(`Usage: ${parts.join('; ')}`)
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
    `Product subagent failure (product: Antigravity; stage: ${stage}; category: ${category}`
    + `${extra === '' ? '' : `; ${extra}`})`,
  )
}

/** Map an Antigravity terminal status to the harness stop-reason vocabulary. */
export function mapTerminalStatus(status) {
  switch (String(status ?? '').toUpperCase()) {
    case 'SUCCESS':
      return 'completed'
    case 'CANCELLED':
    case 'CANCELED':
      return 'aborted'
    case 'MAX_TOKENS':
    case 'MAX_TOKENS_EXCEEDED':
      return 'max-tokens'
    case 'REFUSAL':
    case 'REFUSED':
      return 'refusal'
    default:
      return 'error'
  }
}

/** Coarse category from an internal failure string (never copied to the model). */
function categorizeText(text) {
  const value = String(text ?? '')
  if (/permission|denied|approval|not allowed|forbidden/i.test(value)) return 'permission'
  if (/not logged|not signed|sign[\s-]?in|log[\s-]?in|authenticat|credential|token source/i.test(value)) return 'auth'
  if (/quota|rate[\s_-]?limit|resource[\s_-]?exhausted|\b429\b/i.test(value)) return 'quota'
  if (/invalid model|unknown model|unrecognized model|no models|model .*(?:not|unavailable)/i.test(value)) return 'configuration'
  if (/timed? ?out|timeout/i.test(value)) return 'timeout'
  return ''
}

/** Category for a non-success terminal status or stderr, from closed facts only. */
function terminalCategory(status, detailText) {
  const normalized = String(status ?? '').toUpperCase()
  if (normalized.includes('TIMEOUT')) return 'timeout'
  if (normalized.includes('QUOTA') || normalized.includes('RATE') || normalized.includes('LIMIT')) return 'quota'
  return categorizeText(detailText) || 'product-error'
}

/** Fixed operator guidance for a failure category. */
function categoryHint(category) {
  switch (category) {
    case 'auth':
      return 'the Antigravity CLI is not signed in; run "agy login" once in a terminal'
    case 'quota':
      return 'the signed-in Antigravity account has no quota for this model right now'
    case 'permission':
      return 'headless mode cannot prompt for permissions; keep skipPermissions enabled or use mode plan'
    case 'configuration':
      return 'check the configured model with "agy models", or clear model to use the CLI default'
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
export function antigravityStartupFailure(cause) {
  return new Error(
    'subagent-antigravity: failed to start the Antigravity CLI child; check the "command" setting and run "agy --version"',
    { cause },
  )
}

/**
 * Start one fresh Antigravity child and publish its one-shot run handle.
 *
 * @param {{cwd?: string, prompt: unknown, signal: AbortSignal}} request - the seam start request.
 * @param {{
 *   command: string,
 *   args: string[],
 *   cwd: string,
 *   env: Record<string, string>,
 *   graceMs: number,
 *   timeoutMs: number,
 *   model?: string | undefined,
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
export async function startAntigravityRun(request, spec) {
  const prompt = promptText(request.prompt)
  if (request.signal.aborted) {
    throw new Error('subagent-antigravity: request was aborted before the child started')
  }
  const cwd = assertUsableCwd('subagent-antigravity', 'child cwd', request.cwd ?? spec.cwd)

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
    throw antigravityStartupFailure(error)
  }
  if (child.stdout === undefined) {
    try { child.terminate() } catch { /* best-effort rollback */ }
    throw antigravityStartupFailure(new Error('the subprocess implementation did not provide piped stdout'))
  }

  // --print carries the prompt in argv, so stdin is unused.
  try { child.stdin?.end?.() } catch { /* stdin is unused in print mode */ }

  let buffer = ''
  let assistantText = ''
  let stderrText = ''
  let terminalEvent
  let settled = false
  let cancelled = false
  let processOutcome
  let processError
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

  /** The selected answer: the terminal response when present, else streamed deltas. */
  const collectOutput = () => {
    const response = typeof terminalEvent?.response === 'string' ? terminalEvent.response.trim() : ''
    const text = response !== '' ? response : assistantText.trim()
    return text === '' ? [] : [{ type: 'text', text }]
  }

  const failureResult = (diagnostic) => ({
    output: collectOutput(),
    diagnostic,
    stopReason: 'error',
  })

  /** Build the SubagentResult from a terminal `result` event. */
  const buildTerminalResult = () => {
    const status = terminalEvent?.status
    const stopReason = mapTerminalStatus(status)
    const output = collectOutput()

    const deniedActions = Array.isArray(terminalEvent?.denied_actions) ? terminalEvent.denied_actions.length : 0
    if (deniedActions > 0 && stopReason !== 'aborted') {
      return failureResult(withHint(
        diagnosticText('run', 'permission', `deniedActions: ${deniedActions}`),
        'permission',
      ))
    }
    if (stopReason === 'completed') {
      if (output.length === 0) return failureResult(diagnosticText('run', 'invalid-result'))
      const usage = usageSummary(terminalEvent?.usage, {
        durationSeconds: terminalEvent?.duration_seconds,
        model: spec.model,
      })
      return usage === undefined ? { output, stopReason } : { output, stopReason, diagnostic: usage }
    }
    if (stopReason === 'aborted') return { output, stopReason }


    const detailText = [
      typeof terminalEvent?.error === 'string' ? terminalEvent.error : '',
      typeof terminalEvent?.finished_reason === 'string' ? terminalEvent.finished_reason : '',
      stderrText,
    ].join('\n')
    const category = terminalCategory(status, detailText)
    return {
      output,
      diagnostic: withHint(diagnosticText('run', category), category),
      stopReason,
    }
  }

  /** Feed one parsed NDJSON event into the run state. */
  const handleEvent = (event) => {
    if (!isRecord(event)) return
    if (event.event === 'result' && isRecord(event.result)) {
      terminalEvent = event.result
      settle(buildTerminalResult())
      return
    }
    if (event.event === 'step_update' && isRecord(event.step_update)) {
      const update = event.step_update
      if (update.step_type === 'agent_response' && typeof update.text_delta === 'string' && update.text_delta !== '') {
        assistantText += update.text_delta
      }
    }
  }

  /** Parse one complete stdout line; malformed or foreign lines are ignored. */
  const consumeLine = (rawLine) => {
    const line = rawLine.trim()
    if (line === '') return
    let event
    try {
      event = JSON.parse(line)
    } catch {
      return
    }
    handleEvent(event)
  }

  const onStdout = (chunk) => {
    if (settled) return
    buffer += chunk.toString()
    let index
    while ((index = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, index)
      buffer = buffer.slice(index + 1)
      consumeLine(line)
      if (settled) return
    }
    // Drop an unbounded line rather than growing the host heap forever.
    if (buffer.length > MAX_LINE_CHARS) buffer = ''
  }

  /** Capture stderr for classification only; its text never leaves the host. */
  const onStderr = (chunk) => {
    if (stderrText.length >= MAX_STDERR_CHARS) return
    stderrText += chunk.toString().slice(0, MAX_STDERR_CHARS - stderrText.length)
  }

  child.stdout.on('data', onStdout)
  child.stderr?.on?.('data', onStderr)

  /** Flush a final unterminated stdout line when the child closes its pipe. */
  const flushStdout = () => {
    if (settled) return
    const line = buffer.trim()
    buffer = ''
    if (line !== '') consumeLine(line)
  }

  /** Build the result when the process ends without a terminal `result` frame. */
  const finishProcessExit = () => {
    if (settled) return
    let category = categorizeText(stderrText) || 'process-exit'
    if (processError !== undefined && categorizeText(stderrText) === '') category = 'unknown'
    const facts = []
    if (processOutcome !== undefined && processOutcome !== null && Number.isInteger(processOutcome.exitCode)) {
      facts.push(`exitCode: ${processOutcome.exitCode}`)
    }
    if (processOutcome !== undefined && processOutcome !== null
      && typeof processOutcome.signal === 'string' && processOutcome.signal !== '') {
      facts.push(`signal: ${processOutcome.signal}`)
    }
    const diagnostic = withHint(diagnosticText('process', category, facts.join('; ')), category)
    settle({ output: collectOutput(), diagnostic, stopReason: 'error' })
  }

  // Observe the managed process exit. A terminal frame always wins; process
  // close only settles failure when no `result` frame was observed.
  void child.done.then(
    (value) => {
      processOutcome = value
      if (settled) return
      flushStdout()
      if (settled) return
      finishProcessExit()
    },
    (error) => {
      processError = error
      if (settled) return
      flushStdout()
      if (settled) return
      finishProcessExit()
    },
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
