import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { assistantText, promptText, startPiRun } from '../lib/run.js'

const HERE = dirname(fileURLToPath(import.meta.url))
const FIXTURE = join(HERE, 'fixtures', 'fake-pi.mjs')
const CWD = mkdtempSync(join(tmpdir(), 'dsh-pi-run-'))

/** Minimal adapter exposing Node child_process as the DSH subprocess seam handle. */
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
  return await startPiRun(
    { cwd: CWD, prompt: [{ type: 'text', text: 'fake task' }], signal },
    {
      command: process.execPath,
      args: [FIXTURE, scenario],
      cwd: CWD,
      env: {},
      graceMs: 1000,
      timeoutMs: overrides.timeoutMs ?? 20_000,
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

test('a successful run returns the final assistant text as one block', async () => {
  const run = await runScenario('success')
  assert.equal(typeof run.id, 'string')
  assert.deepEqual(await settle(run), { output: [{ type: 'text', text: 'PONG' }], stopReason: 'completed' })
})

test('text blocks are joined and thinking is excluded', async () => {
  const result = await settle(await runScenario('multiline-thinking'))
  assert.deepEqual(result, { output: [{ type: 'text', text: 'final\nanswer' }], stopReason: 'completed' })
})

test('multiple turns settle on the final assistant text (not the tool-use turn)', async () => {
  const result = await settle(await runScenario('multi-turn'))
  assert.deepEqual(result, { output: [{ type: 'text', text: 'tool result' }], stopReason: 'completed' })
})

test('an empty successful answer is an invalid-result error', async () => {
  const result = await settle(await runScenario('empty-success'))
  assert.equal(result.stopReason, 'error')
  assert.match(result.diagnostic, /stage: run; category: invalid-result/)
})

test('provider/auth/quota/configuration failures are classified without leaking raw text', async () => {
  const cases = [
    ['quota-error', 'quota', 'quota'],
    ['auth-error', 'auth', 'pi auth login'],
    ['config-error', 'configuration', 'pi --list-models'],
  ]
  for (const [scenario, category, hint] of cases) {
    const result = await settle(await runScenario(scenario))
    assert.equal(result.stopReason, 'error')
    assert.match(result.diagnostic, new RegExp(`category: ${category}`))
    assert.equal(result.diagnostic.includes(hint), true)
    assert.equal(result.diagnostic.includes('anthropic'), false)
    assert.equal(result.diagnostic.includes('nope is not available'), false)
  }
})

test('a retry failure without a turn message is classified as an error', async () => {
  const result = await settle(await runScenario('retry-failure'))
  assert.equal(result.stopReason, 'error')
  assert.match(result.diagnostic, /category: quota/)
})

test('length maps to max-tokens and explicit aborts map to aborted', async () => {
  const length = await settle(await runScenario('length'))
  assert.deepEqual(length, { output: [{ type: 'text', text: 'partial text' }], stopReason: 'max-tokens' })
  const aborted = await settle(await runScenario('aborted'))
  assert.deepEqual(aborted, { output: [{ type: 'text', text: 'partial text' }], stopReason: 'aborted' })
})

test('an exited process without agent_settled is a process-exit failure', async () => {
  const result = await settle(await runScenario('no-settled'))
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

test('dispose without a parent abort settles the run as aborted', async () => {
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
  const spawn = () => { spawned = true; throw new Error('must not spawn') }
  const request = { cwd: 'relative/path', prompt: [{ type: 'text', text: 'x' }], signal: new AbortController().signal }
  await assert.rejects(
    startPiRun(request, { command: 'pi', args: [], env: {}, graceMs: 1000, timeoutMs: 1000, spawn }),
    (error) => { assert.match(error.message, /must be an absolute path/); assert.equal(error.code, 'INVALID_CWD'); return true },
  )
  await assert.rejects(
    startPiRun({ ...request, cwd: join(CWD, 'does-not-exist') }, { command: 'pi', args: [], env: {}, graceMs: 1000, timeoutMs: 1000, spawn }),
    (error) => { assert.equal(error.code, 'INVALID_CWD'); return true },
  )
  assert.equal(spawned, false)
})

test('an aborted or non-text prompt is rejected before spawning', async () => {
  const baseSpec = { command: 'pi', args: [], cwd: CWD, env: {}, graceMs: 1000, timeoutMs: 1000, spawn: () => { throw new Error('must not spawn') } }
  await assert.rejects(startPiRun({ cwd: CWD, prompt: [{ type: 'image', data: 'x' }], signal: new AbortController().signal }, baseSpec), /only text blocks/)
  await assert.rejects(startPiRun({ cwd: CWD, prompt: [{ type: 'text', text: '   ' }], signal: new AbortController().signal }, baseSpec), /must not be empty/)
  const controller = new AbortController(); controller.abort()
  await assert.rejects(startPiRun({ cwd: CWD, prompt: [{ type: 'text', text: 'x' }], signal: controller.signal }, baseSpec), /aborted before the child started/)
})

test('a spawn failure rejects with a safe startup error and keeps the cause host-side', async () => {
  let reported
  await assert.rejects(
    startPiRun(
      { cwd: CWD, prompt: [{ type: 'text', text: 'x' }], signal: new AbortController().signal },
      {
        command: '/definitely/not/pi', args: [], cwd: CWD, env: {}, graceMs: 1000, timeoutMs: 1000,
        spawn: () => { throw new Error('spawn ENOENT /secret/path') },
        onError: (error) => { reported = error.message },
      },
    ),
    (error) => {
      assert.match(error.message, /failed to start the pi CLI child/)
      assert.equal(error.message.includes('/secret/path'), false)
      return true
    },
  )
  assert.match(reported, /spawn ENOENT/)
})

test('promptText and assistantText keep only visible text', () => {
  assert.equal(promptText([{ type: 'text', text: 'one' }, { type: 'text', text: 'two' }]), 'one\n\ntwo')
  assert.equal(promptText([{ type: 'text', text: '  one  ' }]), 'one')
  assert.throws(() => promptText([]), /only text blocks/)
  assert.throws(() => promptText([{ type: 'text', text: 'one' }, { type: 'image' }]), /only text blocks/)
  assert.throws(() => promptText(undefined), /only text blocks/)
  assert.equal(assistantText({ role: 'assistant', content: [{ type: 'thinking', thinking: 'hidden' }, { type: 'text', text: 'a' }, { type: 'text', text: 'b' }] }), 'ab')
  assert.equal(assistantText({ role: 'tool', content: [{ type: 'text', text: 'x' }] }), '')
})
