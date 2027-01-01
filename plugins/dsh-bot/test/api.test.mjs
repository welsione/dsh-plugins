import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { createBotHost } from '../lib/host.js'
import { cleanup, createMockDsh, tempDir } from './helpers.mjs'

test('HTTP API supports standalone text chat, switching, create, and confirmation', async () => {
  const dir = tempDir()
  const mock = createMockDsh()
  const host = await createBotHost({
    ctx: mock.ctx,
    config: {
      dataDir: dir,
      rootWorkspace: join(dir, 'root-ws'),
      wsHost: '127.0.0.1',
      wsPort: 0,
      autoStartWs: true,
      idleFallbackMs: 0,
    },
    startWs: true,
  })
  const base = 'http://127.0.0.1:' + host.config.wsPort + '/api/dsh-bot'
  try {
    const created = await fetch(base + '/create', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: 'notes', name: 'Notes', workspace: join(dir, 'notes'), persona: { themeColor: '#22C55E' } }),
    }).then((res) => res.json())
    assert.equal(created.ok, true)
    assert.equal(created.result.bot.themeColor, '#22C55E')

    const switched = await fetch(base + '/switch', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ target: 'notes' }),
    }).then((res) => res.json())
    assert.equal(switched.status.activeBot.id, 'notes')

    const chat = await fetch(base + '/chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: 'draft a title' }),
    }).then((res) => res.json())
    assert.equal(chat.result.text, 'DSH model reply: draft a title')
    assert.equal(chat.status.activeTranscript.some((item) => item.role === 'user' && item.text === 'draft a title'), true)

    const pending = await fetch(base + '/chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: 'rm -rf /tmp/api-demo' }),
    }).then((res) => res.json())
    assert.equal(pending.result.pendingConfirmation.status, 'confirming')
    const rejected = await fetch(base + '/confirm', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: pending.result.pendingConfirmation.id, decision: 'reject' }),
    }).then((res) => res.json())
    assert.equal(rejected.result.confirmation.decision, 'reject')
  } finally {
    await host.close()
    cleanup(dir)
  }
})
