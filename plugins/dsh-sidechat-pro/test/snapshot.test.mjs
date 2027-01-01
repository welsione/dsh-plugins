import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import {
  formatConversationSnapshot,
  injectReferenceMessage,
  latestUserTurnText,
  syntheticAssistantChunks,
  name,
  inject,
} from '../lib/index.js'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

function user(text, kind = 'user') {
  return { role: 'user', source: { kind }, content: [{ type: 'text', text }] }
}
function assistant(content) {
  return { role: 'assistant', source: { kind: 'model' }, content }
}
function tool(text, toolCallId = 'call-1', isError = false) {
  return { role: 'tool', source: { kind: 'tool' }, toolCallId, isError, content: [{ type: 'text', text }] }
}

test('host exports expected plugin identity and services', () => {
  assert.equal(name, 'dsh-side-chat-pro')
  assert.deepEqual(inject, ['sessions', 'agents', 'llm', 'sessionPersistence'])
})

test('snapshot keeps user, assistant and tool-result content but hides system and context injections', () => {
  const messages = [
    { role: 'system', source: { kind: 'system-prompt' }, content: [{ type: 'text', text: 'SECRET SYSTEM' }] },
    { role: 'developer', source: { kind: 'developer' }, content: [{ type: 'text', text: 'DEVELOPER ONLY' }] },
    user('hello main'),
    user('runtime context', 'runtime-context'),
    assistant([
      { type: 'reasoning', text: 'hidden reasoning' },
      { type: 'text', text: 'working on it' },
      { type: 'tool-call', id: 'call-1', name: 'read', arguments: '{"path":"a.txt"}' },
    ]),
    tool('file contents'),
    assistant([{ type: 'text', text: 'final answer' }]),
  ]
  const out = formatConversationSnapshot(messages, { sourceSessionId: 'session-1', capturedAt: '2026-01-01T00:00:00.000Z' })
  assert.match(out.text, /MAIN CONVERSATION SNAPSHOT/)
  assert.match(out.text, /hello main/)
  assert.match(out.text, /working on it/)
  assert.match(out.text, /Tool call: read/)
  assert.match(out.text, /file contents/)
  assert.match(out.text, /final answer/)
  assert.doesNotMatch(out.text, /SECRET SYSTEM/)
  assert.doesNotMatch(out.text, /DEVELOPER ONLY/)
  assert.doesNotMatch(out.text, /runtime context/)
  assert.doesNotMatch(out.text, /hidden reasoning/)
  assert.equal(out.messageCount, 4)
  assert.ok(out.text.length <= 24000)
})

test('snapshot respects the character budget and keeps the newest sections', () => {
  const messages = []
  for (let i = 0; i < 40; i += 1) messages.push(user('message-' + i + '-' + 'x'.repeat(2000)))
  const out = formatConversationSnapshot(messages, { maxChars: 4000, maxMessageChars: 2000 })
  assert.ok(out.text.length <= 4300)
  assert.match(out.text, /message-39-/)
  assert.match(out.text, /omitted to fit the snapshot budget/)
})

test('injectReferenceMessage places the reference after system/developer messages without mutating input', () => {
  const original = [
    { role: 'system', content: [] },
    { role: 'developer', content: [] },
    { role: 'user', content: [] },
  ]
  const ref = { id: 'ref', role: 'user', content: [{ type: 'text', text: 'REF' }], source: { kind: 'user' } }
  const output = injectReferenceMessage(original, ref)
  assert.equal(original.length, 3)
  assert.deepEqual(output.map(m => m.id ?? m.role), ['system', 'developer', 'ref', 'user'])
})

test('latestUserTurnText reads the current user prompt and ignores history and runtime context', () => {
  const messages = [
    user('old prompt'),
    assistant([{ type: 'text', text: 'old answer' }]),
    user('current prompt'),
    user('runtime context injection', 'runtime-context'),
  ]
  assert.equal(latestUserTurnText(messages), 'current prompt')
  assert.equal(latestUserTurnText(messages.concat(assistant([{ type: 'text', text: 'already answered' }]))), undefined)
  assert.equal(latestUserTurnText([
    { role: 'user', content: [{ type: 'text', text: 'first part' }] },
    { role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'second part' }] },
  ]), 'first part\n\nsecond part')
})

test('syntheticAssistantChunks describe one complete text response', () => {
  const chunks = syntheticAssistantChunks('combined group reply')
  assert.deepEqual(chunks.map(chunk => chunk.type), ['block-start', 'text-delta', 'block-end', 'finish'])
  assert.equal(chunks[1].text, 'combined group reply')
  assert.deepEqual(chunks[2].block, { type: 'text', text: 'combined group reply' })
  assert.deepEqual(chunks[3].reason, { kind: 'stop' })
})

test('plugin metadata and bundle files are present', () => {
  const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'))
  assert.equal(pkg.name, 'dsh-sidechat-pro')
  assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml')
  assert.equal(pkg.dsh.client.platform, 'web')
  assert.equal(pkg.dsh.client.immediately, true)
  assert.match(pkg.engines.dsh, /0\.4\.0-rc\.2/)
  assert.ok(existsSync(resolve(root, 'lib/client.js')))
  assert.ok(existsSync(resolve(root, 'cordis.patch.yml')))
  const patch = readFileSync(resolve(root, 'cordis.patch.yml'), 'utf8')
  assert.match(patch, /name: dsh-sidechat-pro/)
  const client = readFileSync(resolve(root, 'lib/client.js'), 'utf8')
  assert.match(client, /dsh-side-chat-pro/)
  assert.match(client, /conversation\.content/)
  assert.match(client, /conversation\.chat\.assistant-actions/)
  assert.match(client, /sidebar\.right\.tab\.guide\.entry/)
  assert.match(client, /session\.prompt/)
})
