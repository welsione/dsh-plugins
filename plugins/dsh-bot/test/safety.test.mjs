import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, makeRuntime, tempDir } from './helpers.mjs'

test('sensitive text pauses in confirming until approve or reject, with audit records', async () => {
  const dir = tempDir()
  const { registry, runtime } = makeRuntime(dir)
  try {
    const pending = await runtime.handleUserText('please rm -rf /tmp/demo')
    assert.equal(runtime.machine.state, 'confirming')
    assert.equal(pending.pendingConfirmation.status, 'confirming')
    const id = pending.pendingConfirmation.id
    const rejected = await runtime.handleUserText('/bot reject')
    assert.equal(rejected.confirmation.decision, 'reject')
    assert.equal(runtime.machine.state, 'idle')

    const again = await runtime.handleUserText('please rm -rf /tmp/demo')
    const approved = await runtime.decideConfirmation(again.pendingConfirmation.id, 'approve', 'test')
    assert.equal(approved.confirmation.decision, 'approve')
    assert.equal(approved.text, 'DSH model reply: please rm -rf /tmp/demo')
    const audit = readFileSync(join(dir, 'audit', 'safety.jsonl'), 'utf8')
    assert.match(audit, /confirm_requested/)
    assert.match(audit, /confirm_decided/)
    assert.equal(registry.getRoot().id, 'root')
  } finally {
    await runtime.dispose()
    cleanup(dir)
  }
})
