#!/usr/bin/env node
// Fake ZCode CLI used by the run-layer tests. It emits the same single-JSON
// response shape as `zcode --prompt <task> --json`, for controlled scenarios.
const scenario = process.argv[2] ?? 'success'

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

function respond(response, extra = {}) {
  process.stdout.write(`${JSON.stringify({ sessionId: 'sess_fake', traceId: 'trace_fake', turnId: 'turn_fake', response, ...extra })}\n`)
}

switch (scenario) {
  case 'success':
    respond('PONG')
    process.exit(0)
    break
  case 'pretty-success':
    process.stdout.write(`${JSON.stringify({ sessionId: 'sess_fake', response: 'pretty answer' }, null, 2)}\n`)
    process.exit(0)
    break
  case 'prefixed-log':
    process.stdout.write('zcode: warming caches\n')
    respond('after log')
    process.exit(0)
    break
  case 'empty-success':
    respond('')
    process.exit(0)
    break
  case 'partial-failure':
    respond('partial answer')
    process.stderr.write('Error: permission denied for tool Bash\n')
    process.exit(1)
    break
  case 'auth-error':
    process.stderr.write('Error: not logged in. Please run zcode login first.\n')
    process.exit(1)
    break
  case 'quota-error':
    process.stderr.write('Error: 429 usage limit exceeded for this account\n')
    process.exit(1)
    break
  case 'config-error':
    process.stdout.write(`${JSON.stringify({ error: { message: 'unknown option: --mode warp' } })}\n`)
    process.exit(2)
    break
  case 'garbage':
    process.stdout.write('not json\n')
    process.exit(0)
    break
  case 'no-response':
    process.stdout.write(`${JSON.stringify({ sessionId: 'sess_fake' })}\n`)
    process.exit(0)
    break
  case 'sleep':
    await sleep(60_000)
    process.exit(0)
    break
  case 'signal-exit':
    process.kill(process.pid, 'SIGTERM')
    await sleep(1000)
    break
  case 'slow-success':
    await sleep(300)
    respond('slow but done')
    process.exit(0)
    break
  default:
    respond(`unknown scenario ${scenario}`)
    process.exit(1)
}
