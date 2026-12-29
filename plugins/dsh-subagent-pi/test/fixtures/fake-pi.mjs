#!/usr/bin/env node
// Fake pi CLI used by the run-layer tests. It emits the same strict JSONL
// events as `pi --print --mode json`, for controlled scenarios.
const scenario = process.argv[2] ?? 'success'
const emit = (event) => process.stdout.write(`${JSON.stringify(event)}\n`)
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms))
const message = (text, stopReason, extra = {}) => ({
  role: 'assistant',
  content: text === '' ? [] : [{ type: 'thinking', thinking: 'reasoning' }, { type: 'text', text }],
  stopReason,
  ...extra,
})
const turnEnd = (msg) => emit({ type: 'turn_end', message: msg, toolResults: [] })
const settled = (aborted = false) => emit({ type: 'agent_settled', aborted })

emit({ type: 'session', version: 3, id: 'fake-session', cwd: process.cwd() })
emit({ type: 'agent_start' })
emit({ type: 'turn_start' })

switch (scenario) {
  case 'success':
    emit({ type: 'message_end', message: message('PONG', 'stop') })
    turnEnd(message('PONG', 'stop'))
    emit({ type: 'agent_end', messages: [] })
    settled()
    break
  case 'multiline-thinking':
    turnEnd({ ...message('final\nanswer', 'stop'), content: [{ type: 'thinking', thinking: 'secret' }, { type: 'text', text: 'final\n' }, { type: 'text', text: 'answer' }] })
    settled()
    break
  case 'multi-turn':
    turnEnd(message('', 'toolUse'))
    emit({ type: 'turn_start' })
    turnEnd(message('tool result', 'stop'))
    settled()
    break
  case 'empty-success':
    turnEnd(message('', 'stop'))
    settled()
    break
  case 'quota-error':
    turnEnd(message('', 'error', { errorMessage: '429 rate limit exceeded' }))
    settled()
    break
  case 'auth-error':
    turnEnd(message('', 'error', { errorMessage: 'No API key found for provider anthropic' }))
    settled()
    break
  case 'config-error':
    turnEnd(message('', 'error', { errorMessage: 'Model nope is not available for provider x' }))
    settled()
    break
  case 'retry-failure':
    emit({ type: 'auto_retry_end', success: false, finalError: 'provider overloaded: 429 usage limit reached' })
    settled()
    break
  case 'length':
    turnEnd(message('partial text', 'length'))
    settled()
    break
  case 'aborted':
    turnEnd(message('partial text', 'aborted'))
    settled(true)
    break
  case 'no-settled':
    turnEnd(message('without settled', 'stop'))
    break
  case 'garbage':
    process.stdout.write('not json\n')
    break
  case 'sleep':
    await sleep(60_000)
    break
  case 'slow-success':
    await sleep(300)
    turnEnd(message('slow but done', 'stop'))
    settled()
    break
  default:
    turnEnd(message(`unknown scenario ${scenario}`, 'error', { errorMessage: 'unknown scenario' }))
    settled()
}
process.exit(0)
