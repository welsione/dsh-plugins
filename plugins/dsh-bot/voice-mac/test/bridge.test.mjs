import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { createBotHost } from '../../lib/host.js'
import { cleanup, createMockDsh, tempDir, waitFor as waitHost } from '../../test/helpers.mjs'
import { createSlowBrain } from '../lib/brains/slow.js'
import { createTestEngine, waitFor } from './helpers.mjs'

test('authenticated dsh-bot WebSocket bridge round-trips barge_in, confirm, telemetry, and task events', async () => {
  const dir = tempDir('dsh-bot-voice-')
  const mock = createMockDsh({ turnDelayMs: 40 })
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
  host.registry.create({ id: 'notes', name: 'Notes', workspace: join(dir, 'notes'), aliases: ['note'] })

  const slow = createSlowBrain({
    host: '127.0.0.1',
    port: host.config.wsPort,
    token: host.authToken,
    dataDir: dir,
  })
  const received = []
  slow.onEvent((event) => received.push(event))

  const { engine, audio } = createTestEngine({
    connectSlow: true,
    slowBrain: slow,
    dshBotPort: host.config.wsPort,
    dshBotToken: host.authToken,
    dshBotDataDir: dir,
    replyFor: async () => 'Voice bridge reply.',
  })

  try {
    await engine.start()
    await waitFor(() => received.some((event) => event.type === 'hello'))

    slow.ping()
    await waitFor(() => received.some((event) => event.type === 'pong'))

    slow.telemetry({ inputLevel: 0.33, outputLevel: 0.11, state: 'listening', interrupt: 'none' })
    await waitHost(() => host.runtime.status().voice.inputLevel === 0.33)
    assert.equal(host.runtime.status().voice.outputLevel, 0.11)

    slow.userInput('hello from voice bridge', 'voice')
    await waitFor(() => received.some((event) => event.type === 'text_done' && String(event.text).includes('hello from voice bridge')))

    slow.userInput('stream a longer reply for barge in testing please', 'voice')
    await waitFor(() => received.some((event) => event.type === 'text_delta'))
    slow.bargeIn({ spokenOffset: 4, spokenText: 'DSH ' })
    await waitHost(() => host.runtime.machine.state === 'idle' || host.runtime.machine.state === 'interrupted' || host.runtime.machine.state === 'listening')
    const transcript = host.runtime.status().activeTranscript
    const assistant = [...transcript].reverse().find((item) => item.role === 'assistant')
    if (assistant !== undefined) assert.equal(assistant.text.startsWith('DSH ') || assistant.text.length <= 8 || assistant.truncated === true, true)

    slow.userInput('please rm -rf /tmp/voice-bridge', 'voice')
    const confirm = await waitFor(() => received.find((event) => event.type === 'confirm_request'))
    slow.confirm(confirm.confirmation.id, 'reject')
    await waitFor(() => received.some((event) => event.type === 'confirm_resolved' && event.confirmation.decision === 'reject'))

    slow.dispatch('notes', 'write a summary')
    await waitFor(() => received.some((event) => event.type === 'task_complete' && event.task.status === 'completed'))

    const observer = []
    const client = new WebSocket('ws://127.0.0.1:' + host.config.wsPort + '/?token=' + encodeURIComponent(host.authToken))
    client.addEventListener('message', (event) => observer.push(JSON.parse(String(event.data))))
    await waitFor(() => observer.some((event) => event.type === 'hello'))
    slow.telemetry({ inputLevel: 0.5, outputLevel: 0.25, state: 'speaking', interrupt: 'none' })
    await waitFor(() => observer.some((event) => event.type === 'audio_level' && event.inputLevel === 0.5 && event.outputLevel === 0.25))
    client.close()

    await engine.speak('Orb amplitude check.')
    await waitFor(() => received.some((event) => event.type === 'audio_level' || event.type === 'status'))
    void audio
  } finally {
    await engine.stop()
    slow.close()
    await host.close()
    cleanup(dir)
  }
})
