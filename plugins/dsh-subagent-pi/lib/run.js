/**
 * One-shot pi child lifecycle on the DSH subagent seam.
 *
 * Each delegation spawns a fresh `pi --print --mode json --no-session -- <task>`
 * process in the parent workspace and reads its strict JSONL event stream.
 * `agent_settled` is the terminal boundary. The final answer is the last
 * non-empty assistant text, normally in the last `turn_end.message`.
 *
 * @module dsh-subagent-pi/run
 */

import { randomUUID } from 'node:crypto'
import {
  assertUsableCwd,
  settleRunResult,
  subprocessRunHandle,
} from './seam.js'

/** Per-line stdout cap; the system message in message_start can be large. */
const MAX_LINE_CHARS = 4 * 1024 * 1024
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
 * A one-shot pi run accepts only textual task blocks.
 *
 * @param {unknown} prompt - prompt blocks supplied by the subagent seam.
 * @returns {string} the joined, non-empty task text.
 */
export function promptText(prompt) {
  if (!Array.isArray(prompt) || prompt.length === 0) {
    throw new Error('subagent-pi: the one-shot task must contain only text blocks')
  }
  const texts = []
  for (const block of prompt) {
    if (!isRecord(block) || block.type !== 'text' || typeof block.text !== 'string') {
      throw new Error('subagent-pi: the one-shot task must contain only text blocks')
    }
    texts.push(block.text)
  }
  const text = texts.join('\n\n').trim()
  if (text === '') {
    throw new Error('subagent-pi: the one-shot task must not be empty')
  }
  return text
}

/** Extract the visible text blocks of one pi assistant message. */
export function assistantText(message) {
  if (!isRecord(message) || message.role !== 'assistant' || !Array.isArray(message.content)) return ''
  let text = ''
  for (const block of message.content) {
    if (isRecord(block) && block.type === 'text' && typeof block.text === 'string') text += block.text
  }
  return text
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
    `Product subagent failure (product: Pi; stage: ${stage}; category: ${category}`
    + `${extra === '' ? '' : `; ${extra}`})`,
  )
}

/** Coarse category from an internal failure string (never copied to the model). */
function categorizeText(text) {
  const value = String(text ?? '')
  if (/permission|denied|approval|not allowed|forbidden/i.test(value)) return 'permission'
  if (/not logged|not signed|sign[\s-]?in|log[\s-]?in|no api key|api key|unauthor|authenticat|credential|token source|\b401\b/i.test(value)) return 'auth'
  if (/quota|rate[\s_-]?limit|resource[\s_-]?exhausted|\b429\b|usage limit/i.test(value)) return 'quota'
  if (/invalid model|unknown model|unrecognized model|no models|model .*(?:not|unavailable)|unknown provider|no provider|no matching model/i.test(value)) return 'configuration'
  if (/timed? ?out|timeout/i.test(value)) return 'timeout'
  return ''
}

/** Fixed operator guidance for a failure category. */
function categoryHint(category) {
  switch (category) {
    case 'auth':
      return 'the pi CLI has no usable credential for the selected model; run "pi auth login <provider>" or check the configured model'
    case 'quota':
      return 'the selected pi provider has no quota right now'
    case 'permission':
      return 'pi tools run with the permission of the child process; check the configured tool restrictions'
    case 'configuration':
      return 'check the configured "model"/"provider"/"thinking" and run "pi --list-models"'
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
export function piStartupFailure(cause) {
  return new Error(
    'subagent-pi: failed to start the pi CLI child; check the "command" setting and run "pi --version"',
    { cause },
  )
}

/**
 * Start one fresh pi child and publish its one-shot run handle.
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
export async function startPiRun(request, spec) {
  const prompt = promptText(request.prompt)
  if (request.signal.aborted) {
    throw new Error('subagent-pi: request was aborted before the child started')
  }
  const cwd = assertUsableCwd('subagent-pi', 'child cwd', request.cwd ?? spec.cwd)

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
    throw piStartupFailure(error)
  }
  if (child.stdout === undefined) {
    try { child.terminate() } catch { /* best-effort rollback */ }
    throw piStartupFailure(new Error('the subprocess implementation did not provide piped stdout'))
  }

  // The prompt is positional after `--`; stdin is unused.
  try { child.stdin?.end?.() } catch { /* stdin is unused in print mode */ }

  let buffer = ''
  let stderrText = ''
  let responseText = ''
  let lastTurnMessage
  let retryFailure = ''
  let settled = false
  let cancelled = false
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

  const collectOutput = () => responseText.trim() === ''
    ? []
    : [{ type: 'text', text: responseText.trim() }]

  const failureResult = (diagnostic) => ({
    output: collectOutput(),
    diagnostic,
    stopReason: 'error',
  })

  /** Build the result at pi's `agent_settled` terminal boundary. */
  const finishSettled = (aborted) => {
    if (settled) return
    const message = isRecord(lastTurnMessage) ? lastTurnMessage : undefined
    const stopReason = typeof message?.stopReason === 'string' ? message.stopReason : ''
    if (aborted || stopReason === 'aborted') {
      settle({ output: collectOutput(), stopReason: 'aborted' })
      return
    }
    if (stopReason === 'length') {
      settle({ output: collectOutput(), stopReason: 'max-tokens' })
      return
    }
    if (stopReason === 'error' || (stopReason === '' && retryFailure !== '')) {
      const detail = [
        typeof message?.errorMessage === 'string' ? message.errorMessage : '',
        retryFailure,
        stderrText,
      ].join('\n')
      const category = categorizeText(detail) || 'product-error'
      settle(failureResult(withHint(diagnosticText('run', category), category)))
      return
    }
    if (responseText.trim() !== '') {
      settle({ output: collectOutput(), stopReason: 'completed' })
      return
    }
    settle(failureResult(diagnosticText('run', 'invalid-result')))
  }

  /** Feed one JSONL record into the run state. */
  const handleEvent = (event) => {
    if (!isRecord(event)) return
    switch (event.type) {
      case 'turn_end': {
        const message = event.message
        if (!isRecord(message) || message.role !== 'assistant') return
        lastTurnMessage = message
        const text = assistantText(message)
        if (text !== '') responseText = text
        return
      }
      case 'auto_retry_end':
        if (event.success === false && typeof event.finalError === 'string') retryFailure = event.finalError
        return
      case 'agent_settled':
        finishSettled(event.aborted === true)
        return
      default:
        return
    }
  }

  /** Parse one complete stdout line; malformed or foreign lines are ignored. */
  const consumeLine = (rawLine) => {
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine
    const trimmed = line.trim()
    if (trimmed === '') return
    let event
    try {
      event = JSON.parse(trimmed)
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

  /** Build the result when the process ends without an `agent_settled` record. */
  const finishProcessExit = (processOutcome, processError) => {
    if (settled) return
    flushStdout()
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
    settle(failureResult(withHint(diagnosticText('process', category, facts.join('; ')), category)))
  }

  // Observe the managed process exit. `agent_settled` always wins; process
  // close only settles failure when no terminal record was observed.
  void child.done.then(
    (value) => { finishProcessExit(value, undefined) },
    (error) => { finishProcessExit(undefined, error) },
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
