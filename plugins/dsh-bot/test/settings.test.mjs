import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createBotHost } from '../lib/host.js'
import { cleanup, tempDir } from './helpers.mjs'

test('authenticated settings API persists visual voice config and rejects missing tokens', async () => {
  const dir = tempDir()
  const host = await createBotHost({
    config: {
      dataDir: dir,
      rootWorkspace: join(dir, 'root'),
      wsHost: '127.0.0.1',
      wsPort: 0,
      autoStartWs: true,
      idleFallbackMs: 0,
    },
    startWs: true,
  })
  const base = 'http://127.0.0.1:' + host.config.wsPort
  try {
    const denied = await fetch(base + '/api/dsh-bot/settings')
    assert.equal(denied.status, 401)

    const page = await fetch(base + '/settings')
    assert.equal(page.status, 200)
    const html = await page.text()
    assert.match(html, /id="preview"/)
    assert.match(html, /Keep-alive/)
    assert.match(html, /Fast brain/)
    assert.equal(html.includes('voice-config.json'), false)

    const headers = { authorization: 'Bearer ' + host.authToken, 'content-type': 'application/json' }
    const initial = await fetch(base + '/api/dsh-bot/settings', { headers }).then((res) => res.json())
    assert.equal(initial.ok, true)
    assert.equal(initial.settings.fastBrainProfile, 'mock')
    assert.ok(initial.catalog.llm.some((item) => item.id === 'splash-fast'))

    const saved = await fetch(base + '/api/dsh-bot/voice/config', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        settings: {
          fastBrainProfile: 'splash-fast',
          asrAdapter: 'sherpa-onnx-paraformer',
          ttsAdapter: 'kokoro',
          keepAlive: true,
          vadThreshold: 0.12,
          interruptUrgent: true,
          safetyLevel: 'strict',
        },
      }),
    }).then((res) => res.json())
    assert.equal(saved.ok, true)
    assert.equal(saved.result.settings.fastBrainProfile, 'splash-fast')
    assert.equal(saved.result.settings.ttsAdapter, 'kokoro')

    const disk = JSON.parse(readFileSync(join(dir, 'voice-config.json'), 'utf8'))
    assert.equal(disk.asrAdapter, 'sherpa-onnx-paraformer')
    assert.equal(disk.safetyLevel, 'strict')

    const switched = await fetch(base + '/api/dsh-bot/voice/switch', {
      method: 'POST',
      headers,
      body: JSON.stringify({ layer: 'llm', profile: 'ollama' }),
    }).then((res) => res.json())
    assert.equal(switched.result.settings.fastBrainProfile, 'ollama')
  } finally {
    await host.close()
    cleanup(dir)
  }
})
