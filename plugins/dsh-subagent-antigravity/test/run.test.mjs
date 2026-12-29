import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { promptText, startAntigravityRun } from '../lib/run.js'

const HERE = dirname(fileURLToPath(import.meta.url))
const FIXTURE = join(HERE, 'fixtures', 'fake-agy.mjs')
const CWD = mkdtempSync(join(tmpdir(), 'dsh-agy-run-'))

/**
 * Minimal adapter that makes Node's child_process look like the DSH subprocess
 * seam handle: streams, `done` ({exitCode, signal}), `waitForExit`, `terminate`.
 */
function nodeSpawn(spec) {
  const child = spawn(spec.argv[0], spec.argv.slice(1), {
    cwd: spec.cwd,
    env: spec.env,
    stdio: ['pipe', 'pipe', 'pipe'],
  })
  let exited = false
  const done = new Promise(resolve => {
    child.on('close', (exitCode, signal) => {
      exited = true
      resolve({ exitCode, signal })
    })
  })
  return {
    stdin: child.stdin,
    stdout: child.stdout,
    stderr: child.stderr,
    done,
    async waitForExit(signal) {
      if (exited) return true
      return await new Promise(resolve => {
        child.once('close', () => resolve(true))
        if (signal !== undefined) signal.addEventListener('abort', () => resolve(false), { once: true })
      })
    },
    terminate() {
      if (!exited) child.kill('SIGTERM')
    },
  }
}

/** Run the fixture scenario through the real run layer. */
async function runScenario(scenario, overrides = {}) {
  const signal = overrides.signal ?? new AbortController().signal
  return await startAntigravityRun(
    { cwd: CWD, prompt: [{ type: 'text', text: 'fake task' }], signal },
    {
      command: process.execPath,
      args: [FIXTURE, scenario],
      cwd: CWD,
      env: {},
      graceMs: 1000,
      timeoutMs: overrides.timeoutMs ?? 20_000,
      model: overrides.model,
      spawn: overrides.spawn ?? nodeSpawn,
      onError: overrides.onError,
    },
  )
}

/** Collect one result and always dispose the run. */
async function settle(run) {
  try {
    return await run.result
  } finally {
    await run.dispose()
  }
}

test('a successful run returns the final answer as one text block', async () => {
  const run = await runScenario('success')
  assert.equal(typeof run.id, 'string')
  const result = await settle(run)
  assert.deepEqual(result, { output: [{ type: 'text', text: 'PONG' }], stopReason: 'completed' })
})

test('a completed run returns its model and token usage as a diagnostic line', async () => {
  const result = await settle(await runScenario('usage-success', { model: 'gemini-4-neon-high' }))
  assert.equal(result.stopReason, 'completed')
  assert.deepEqual(result.output, [{ type: 'text', text: 'PONG' }])
  assert.match(result.diagnostic, /^Usage: model=gemini-4-neon-high/)
  assert.match(result.diagnostic, /total=15895/)
  assert.match(result.diagnostic, /input=15875/)
  assert.match(result.diagnostic, /output=20/)
  assert.match(result.diagnostic, /thinking=18/)
  assert.match(result.diagnostic, /cache_read=0/)
  assert.match(result.diagnostic, /duration=5\.25s/)
})

test('a usage report without a configured model says CLI default', async () => {
  const result = await settle(await runScenario('usage-success'))
  assert.match(result.diagnostic, /^Usage: model=CLI default/)
})

test('the terminal response wins over streamed deltas', async () => {
  const result = await settle(await runScenario('response-only'))
  assert.deepEqual(result, { output: [{ type: 'text', text: 'done from response' }], stopReason: 'completed' })
})

test('an empty successful answer is an error result, not a silent success', async () => {
  const result = await settle(await runScenario('empty-success'))
  assert.equal(result.stopReason, 'error')
  assert.match(result.diagnostic, /stage: run; category: invalid-result/)
})

test('a failed status is a generic product-error by default', async () => {
  const result = await settle(await runScenario('failure'))
  assert.equal(result.stopReason, 'error')
  assert.match(result.diagnostic, /stage: run; category: product-error/)
  assert.deepEqual(result.output, [{ type: 'text', text: 'partial' }])
})

test('an invalid-model error is classified as configuration without leaking raw text', async () => {
  const result = await settle(await runScenario('invalid-model'))
  assert.equal(result.stopReason, 'error')
  assert.match(result.diagnostic, /category: configuration/)
  assert.match(result.diagnostic, /agy models/)
  assert.equal(result.diagnostic.includes('gemini-4-argon-medium'), false)
  assert.equal(result.diagnostic.includes('Available models'), false)
})

test('terminal stop reasons map onto the harness vocabulary', async () => {
  assert.equal((await settle(await runScenario('refusal'))).stopReason, 'refusal')
  assert.equal((await settle(await runScenario('max-tokens'))).stopReason, 'max-tokens')
  assert.equal((await settle(await runScenario('cancelled'))).stopReason, 'aborted')
})

test('denied headless permissions are reported with the right hint', async () => {
  const result = await settle(await runScenario('denied'))
  assert.equal(result.stopReason, 'error')
  assert.match(result.diagnostic, /category: permission/)
  assert.match(result.diagnostic, /skipPermissions/)
})

test('an exited process without a terminal frame is a process-exit failure', async () => {
  const result = await settle(await runScenario('no-result'))
  assert.equal(result.stopReason, 'error')
  assert.match(result.diagnostic, /category: process-exit/)
  assert.match(result.diagnostic, /exitCode: 0/)
})

test('garbage stdout does not crash the runner', async () => {
  const result = await settle(await runScenario('garbage'))
  assert.equal(result.stopReason, 'error')
})

test('the configured timeout settles the run and terminates the child', async () => {
  const started = Date.now()
  const result = await settle(await runScenario('sleep', { timeoutMs: 400 }))
  assert.equal(result.stopReason, 'error')
  assert.match(result.diagnostic, /stage: run; category: timeout/)
  assert.equal(Date.now() - started < 15_000, true)
})

test('cancellation through the request signal resolves as aborted', async () => {
  const controller = new AbortController()
  const run = await runScenario('sleep', { signal: controller.signal })
  setTimeout(() => controller.abort(), 200)
  const result = await settle(run)
  assert.equal(result.stopReason, 'aborted')
  assert.equal(result.output.length, 0)
})

test('dispose without a parent abort settles the run as aborted (out-of-process seam)', async () => {
  const run = await runScenario('sleep')
  await run.dispose()
  const result = await run.result
  assert.equal(result.stopReason, 'aborted')
  await run.dispose()
})

test('a run that already finished still reports its captured answer after dispose', async () => {
  const run = await runScenario('success')
  const result = await run.result
  await run.dispose()
  await run.dispose()
  assert.deepEqual(result.output, [{ type: 'text', text: 'PONG' }])
  assert.equal(result.stopReason, 'completed')
})

test('starting with a relative or missing cwd fails safely before spawning', async () => {
  let spawned = false
  const spawn = () => {
    spawned = true
    throw new Error('must not spawn')
  }
  const request = { cwd: 'relative/path', prompt: [{ type: 'text', text: 'x' }], signal: new AbortController().signal }
  await assert.rejects(
    startAntigravityRun(request, { command: 'agy', args: [], env: {}, graceMs: 1000, timeoutMs: 1000, spawn }),
    (error) => {
      assert.match(error.message, /must be an absolute path/)
      assert.equal(error.name, 'SubagentError')
      assert.equal(error.code, 'INVALID_CWD')
      return true
    },
  )
  await assert.rejects(
    startAntigravityRun(
      { ...request, cwd: join(CWD, 'does-not-exist') },
      { command: 'agy', args: [], env: {}, graceMs: 1000, timeoutMs: 1000, spawn },
    ),
    (error) => {
      assert.match(error.message, /not an accessible directory/)
      assert.equal(error.name, 'SubagentError')
      assert.equal(error.code, 'INVALID_CWD')
      return true
    },
  )
  assert.equal(spawned, false)
})

test('an aborted or non-text prompt is rejected before spawning', async () => {
  const baseSpec = { command: 'agy', args: [], cwd: CWD, env: {}, graceMs: 1000, timeoutMs: 1000, spawn: () => { throw new Error('must not spawn') } }
  await assert.rejects(
    startAntigravityRun({ cwd: CWD, prompt: [{ type: 'image', data: 'x' }], signal: new AbortController().signal }, baseSpec),
    /only text blocks/,
  )
  await assert.rejects(
    startAntigravityRun({ cwd: CWD, prompt: [{ type: 'text', text: '   ' }], signal: new AbortController().signal }, baseSpec),
    /must not be empty/,
  )
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(
    startAntigravityRun({ cwd: CWD, prompt: [{ type: 'text', text: 'x' }], signal: controller.signal }, baseSpec),
    /aborted before the child started/,
  )
})

test('a spawn failure rejects with a safe startup error and keeps the cause host-side', async () => {
  let reported
  await assert.rejects(
    startAntigravityRun(
      { cwd: CWD, prompt: [{ type: 'text', text: 'x' }], signal: new AbortController().signal },
      {
        command: '/definitely/not/agy', args: [], cwd: CWD, env: {}, graceMs: 1000, timeoutMs: 1000,
        spawn: () => { throw new Error('spawn ENOENT /secret/path') },
        onError: (error) => { reported = error.message },
      },
    ),
    (error) => {
      assert.match(error.message, /failed to start the Antigravity CLI child/)
      assert.equal(error.message.includes('/secret/path'), false)
      return true
    },
  )
  assert.match(reported, /spawn ENOENT/)
})

test('promptText joins text blocks and rejects non-text blocks', () => {
  assert.equal(promptText([{ type: 'text', text: 'one' }, { type: 'text', text: 'two' }]), 'one\n\ntwo')
  assert.equal(promptText([{ type: 'text', text: '  one  ' }]), 'one')
  assert.throws(() => promptText([]), /only text blocks/)
  assert.throws(() => promptText([{ type: 'text', text: 'one' }, { type: 'image' }]), /only text blocks/)
  assert.throws(() => promptText(undefined), /only text blocks/)
})
