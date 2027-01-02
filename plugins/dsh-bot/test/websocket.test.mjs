import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { createBotHost } from '../lib/host.js'
import { cleanup, createMockDsh, tempDir, waitFor } from './helpers.mjs'

function openClient(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url)
    const messages = []
    ws.addEventListener('message', (event) => {
      messages.push(JSON.parse(String(event.data)))
    })
    ws.addEventListener('open', () => resolve({ ws, messages }))
    ws.addEventListener('error', reject)
  })
}

function send(ws, payload) {
  ws.send(JSON.stringify(payload))
}

test('real WebSocket client-server round trip covers ping, text chat, switch, barge_in, and confirm_action', async () => {
  const dir = tempDir()
  const mock = createMockDsh({ turnDelayMs: 60 })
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
  host.registry.create({ id: 'coder', name: 'Coder', workspace: join(dir, 'coder'), aliases: ['code'] })
  const url = 'ws://127.0.0.1:' + host.config.wsPort + '/?token=' + encodeURIComponent(host.authToken)
  const client = await openClient(url)
  try {
    await waitFor(() => client.messages.some((item) => item.type === 'hello'))
    send(client.ws, { type: 'ping' })
    await waitFor(() => client.messages.some((item) => item.type === 'pong'))

    send(client.ws, { type: 'user_input', text: 'hello from websocket', source: 'text' })
    await waitFor(() => client.messages.some((item) => item.type === 'text_done' && item.text === 'DSH model reply: hello from websocket'))

    send(client.ws, { type: 'switch_bot', target: 'code' })
    await waitFor(() => client.messages.some((item) => item.type === 'event' && item.name === 'switched'))
    assert.equal(host.runtime.switchboard.activeBot().id, 'coder')

    send(client.ws, { type: 'return_root' })
    await waitFor(() => host.runtime.switchboard.activeBot().id === 'root')

    send(client.ws, { type: 'user_input', text: 'please rm -rf /tmp/ws-demo' })
    const confirm = await waitFor(() => client.messages.find((item) => item.type === 'confirm_request'))
    assert.equal(host.runtime.machine.state, 'confirming')
    send(client.ws, { type: 'confirm_action', id: confirm.confirmation.id, decision: 'reject' })
    await waitFor(() => client.messages.some((item) => item.type === 'confirm_resolved' && item.confirmation.decision === 'reject'))

    send(client.ws, { type: 'user_input', text: 'stream a longer reply for barge in testing please' })
    await waitFor(() => client.messages.some((item) => item.type === 'text_delta'))
    send(client.ws, { type: 'barge_in' })
    await waitFor(() => host.runtime.machine.state === 'idle')

    send(client.ws, { type: 'dispatch_task', bot: 'coder', task: 'write a summary' })
    await waitFor(() => client.messages.some((item) => item.type === 'task_complete' && item.task.status === 'completed'))

    send(client.ws, { type: 'status' })
    const status = await waitFor(() => client.messages.find((item) => item.type === 'status' && item.status?.activeBot))
    assert.equal(status.status.activeBot.id, 'root')
  } finally {
    client.ws.close()
    await host.close()
    cleanup(dir)
  }
})
