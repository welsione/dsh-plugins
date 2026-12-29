import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { parseZcodeJson, promptText, startZcodeRun } from '../lib/run.js'

const HERE = dirname(fileURLToPath(import.meta.url))
const FIXTURE = join(HERE, 'fixtures', 'fake-zcode.mjs')
const CWD = mkdtempSync(join(tmpdir(), 'dsh-zcode-run-'))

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
  return await startZcodeRun(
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

test('a successful run returns the response (including pretty JSON) as one text block', async () => {
  const run = await runScenario('success')
  assert.equal(typeof run.id, 'string')
  assert.deepEqual(await settle(run), { output: [{ type: 'text', text: 'PONG' }], stopReason: 'completed' })
  const pretty = await settle(await runScenario('pretty-success'))
  assert.deepEqual(pretty, { output: [{ type: 'text', text: 'pretty answer' }], stopReason: 'completed' })
})

test('a log line before the JSON document does not lose the result', async () => {
  const result = await settle(await runScenario('prefixed-log'))
  assert.equal(result.stopReason, 'completed')
  assert.deepEqual(result.output, [{ type: 'text', text: 'after log' }])
})

test('an empty successful response is an invalid-result error', async () => {
  const result = await settle(await runScenario('empty-success'))
  assert.equal(result.stopReason, 'error')
  assert.match(result.diagnostic, /stage: run; category: invalid-result/)
})

test('an auth failure is classified without leaking raw stderr', async () => {
  const result = await settle(await runScenario('auth-error'))
  assert.equal(result.stopReason, 'error')
  assert.match(result.diagnostic, /category: auth/)
  assert.match(result.diagnostic, /zcode login/)
  assert.equal(result.diagnostic.includes('Please run'), false)
})

test('a quota failure is classified', async () => {
  const result = await settle(await runScenario('quota-error'))
  assert.equal(result.stopReason, 'error')
  assert.match(result.diagnostic, /category: quota/)
})

test('a configuration error is classified', async () => {
  const result = await settle(await runScenario('config-error'))
  assert.equal(result.stopReason, 'error')
  assert.match(result.diagnostic, /category: configuration/)
  assert.equal(result.diagnostic.includes('--mode warp'), false)
})

test('a non-zero exit keeps partial response but marks the run as failed', async () => {
  const result = await settle(await runScenario('partial-failure'))
  assert.equal(result.stopReason, 'error')
  assert.deepEqual(result.output, [{ type: 'text', text: 'partial answer' }])
  assert.match(result.diagnostic, /category: permission/)
})

test('garbage or response-less stdout is reported as an error, not a silent success', async () => {
  for (const scenario of ['garbage', 'no-response']) {
    const result = await settle(await runScenario(scenario))
    assert.equal(result.stopReason, 'error')
    assert.match(result.diagnostic, /category: invalid-result/)
  }
})

test('a process killed by a signal is a process-exit failure with the signal fact', async () => {
  const result = await settle(await runScenario('signal-exit'))
  assert.equal(result.stopReason, 'error')
  assert.match(result.diagnostic, /category: process-exit/)
  assert.match(result.diagnostic, /signal: SIGTERM/)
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
    startZcodeRun(request, { command: 'zcode', args: [], env: {}, graceMs: 1000, timeoutMs: 1000, spawn }),
    (error) => { assert.match(error.message, /must be an absolute path/); assert.equal(error.code, 'INVALID_CWD'); return true },
  )
  await assert.rejects(
    startZcodeRun({ ...request, cwd: join(CWD, 'does-not-exist') }, { command: 'zcode', args: [], env: {}, graceMs: 1000, timeoutMs: 1000, spawn }),
    (error) => { assert.equal(error.code, 'INVALID_CWD'); return true },
  )
  assert.equal(spawned, false)
})

test('an aborted or non-text prompt is rejected before spawning', async () => {
  const baseSpec = { command: 'zcode', args: [], cwd: CWD, env: {}, graceMs: 1000, timeoutMs: 1000, spawn: () => { throw new Error('must not spawn') } }
  await assert.rejects(startZcodeRun({ cwd: CWD, prompt: [{ type: 'image', data: 'x' }], signal: new AbortController().signal }, baseSpec), /only text blocks/)
  await assert.rejects(startZcodeRun({ cwd: CWD, prompt: [{ type: 'text', text: '   ' }], signal: new AbortController().signal }, baseSpec), /must not be empty/)
  const controller = new AbortController(); controller.abort()
  await assert.rejects(startZcodeRun({ cwd: CWD, prompt: [{ type: 'text', text: 'x' }], signal: controller.signal }, baseSpec), /aborted before the child started/)
})

test('a spawn failure rejects with a safe startup error and keeps the cause host-side', async () => {
  let reported
  await assert.rejects(
    startZcodeRun(
      { cwd: CWD, prompt: [{ type: 'text', text: 'x' }], signal: new AbortController().signal },
      {
        command: '/definitely/not/zcode', args: [], cwd: CWD, env: {}, graceMs: 1000, timeoutMs: 1000,
        spawn: () => { throw new Error('spawn ENOENT /secret/path') },
        onError: (error) => { reported = error.message },
      },
    ),
    (error) => {
      assert.match(error.message, /failed to start the ZCode CLI child/)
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

test('parseZcodeJson prefers the exact document and accepts a log prefix', () => {
  assert.deepEqual(parseZcodeJson(' {"response":"ok"} '), { response: 'ok' })
  assert.deepEqual(parseZcodeJson('log line\n{"response":"ok"}\n'), { response: 'ok' })
  assert.equal(parseZcodeJson('not json'), undefined)
  assert.equal(parseZcodeJson('[]'), undefined)
})
