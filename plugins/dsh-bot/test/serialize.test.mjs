import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { createBotHost } from '../lib/host.js'
import { cleanup, createMockDsh, tempDir, waitFor } from './helpers.mjs'

test('HTTP and WebSocket chat serialize cleanly when the live DSH handle rejects toJSON', async () => {
  const dir = tempDir()
  const mock = createMockDsh({ modelReply: (text) => 'serial:' + text })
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
  const auth = { 'content-type': 'application/json', authorization: 'Bearer ' + host.authToken }
  try {
    const chat = await fetch('http://127.0.0.1:' + host.config.wsPort + '/api/dsh-bot/chat', {
      method: 'POST',
      headers: auth,
      body: JSON.stringify({ text: 'serialize http' }),
    })
    assert.equal(chat.status, 200)
    const payload = await chat.json()
    assert.equal(payload.ok, true)
    assert.equal(payload.result.text, 'serial:serialize http')
    assert.equal(payload.result.session.handle, undefined)
    assert.equal(typeof payload.result.session.sessionId, 'string')
    assert.deepEqual(Object.keys(payload.result.session).sort(), ['created', 'cwd', 'kind', 'origin', 'parentSession', 'sessionId', 'workspaceId'])
    JSON.stringify(payload)

    const messages = []
    const ws = await new Promise((resolve, reject) => {
      const socket = new WebSocket('ws://127.0.0.1:' + host.config.wsPort + '/?token=' + encodeURIComponent(host.authToken))
      socket.addEventListener('message', (event) => messages.push(JSON.parse(String(event.data))))
      socket.addEventListener('open', () => resolve(socket))
      socket.addEventListener('error', reject)
    })
    ws.send(JSON.stringify({ type: 'user_input', text: 'serialize websocket', source: 'text' }))
    const done = await waitFor(() => messages.find((item) => item.type === 'text_done' && item.text === 'serial:serialize websocket'))
    assert.equal(done.text, 'serial:serialize websocket')
    const turn = await waitFor(() => messages.find((item) => item.type === 'event' && item.name === 'turn_result'))
    assert.equal(turn.result.session.handle, undefined)
    assert.equal(typeof turn.result.session.sessionId, 'string')
    assert.equal(messages.some((item) => item.type === 'error'), false)
    ws.close()
  } finally {
    await host.close()
    cleanup(dir)
  }
})
