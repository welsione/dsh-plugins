import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createDeskStore, createReplyDraft, markUncertainOutcome, beginItemSend, settleItemSent, settleItemFailed,
} from '../lib/store.js'
import { runDraftSend, idempotencyKeyFor } from '../lib/sender.js'

function setup(items, targetKey = 'uid:1') {
  const store = createDeskStore({})
  const { draft } = store.mutate((state) => createReplyDraft(state, { targetKey, targetName: '甲', targetKind: 'private', items }, 100))
  return { store, draft }
}

test('sends items in order with a gap and marks the draft sent', async () => {
  const { store, draft } = setup([{ text: '第一条' }, { text: '第二条' }, { text: '第三条' }])
  const calls = []
  const sleeps = []
  const bridge = {
    status: () => ({ available: true, path: '/tmp', error: '' }),
    sendText: async (key, text, idem) => { calls.push({ key, text, idem }); return { sent: true, cliMsgId: 'c' + calls.length } },
  }
  const result = await runDraftSend({ store, bridge, draftId: draft.id, config: { sendGapMs: 5 }, sleep: async (ms) => { sleeps.push(ms) } })
  assert.equal(result.state, 'sent')
  assert.deepEqual(result.items.map((item) => item.status), ['sent', 'sent', 'sent'])
  assert.deepEqual(calls.map((call) => call.text), ['第一条', '第二条', '第三条'])
  assert.equal(new Set(calls.map((call) => call.idem)).size, 3)
  assert.deepEqual(sleeps, [5, 5])
  assert.equal(result.items[0].cliMsgId, 'c1')
})

test('stops at the first definite failure and retries only unsent items with a fresh key', async () => {
  const { store, draft } = setup([{ text: 'A' }, { text: 'B' }, { text: 'C' }])
  const calls = []
  let failSecond = true
  const bridge = {
    status: () => ({ available: true, path: '/tmp', error: '' }),
    sendText: async (key, text, idem) => {
      calls.push({ key, text, idem })
      if (text === 'B' && failSecond) throw new Error('发送失败 ret=500')
      return { sent: true, cliMsgId: 'c' + calls.length }
    },
  }
  const first = await runDraftSend({ store, bridge, draftId: draft.id, config: { sendGapMs: 0 }, sleep: async () => {} })
  assert.equal(first.state, 'partially-sent')
  assert.deepEqual(first.items.map((item) => item.status), ['sent', 'failed', 'pending'])
  assert.equal(first.items[1].attempts, 1)
  assert.equal(first.items[1].uncertain, false)
  assert.match(first.items[1].error, /发送失败/)
  assert.equal(calls.length, 2)
  const failedKey = calls[1].idem

  failSecond = false
  const second = await runDraftSend({ store, bridge, draftId: draft.id, config: { sendGapMs: 0 }, sleep: async () => {} })
  assert.equal(second.state, 'sent')
  assert.deepEqual(second.items.map((item) => item.status), ['sent', 'sent', 'sent'])
  assert.equal(calls.length, 4)
  assert.equal(calls[2].text, 'B')
  assert.notEqual(calls[2].idem, failedKey)
  assert.equal(calls[3].text, 'C')
})

test('an uncertain outcome is never retried automatically and waits for user confirmation', async () => {
  const { store, draft } = setup([{ text: 'X' }])
  const calls = []
  const bridge = {
    status: () => ({ available: true, path: '/tmp', error: '' }),
    sendText: async (key, text, idem) => {
      calls.push({ key, text, idem })
      const error = new Error('发送后未收到回执')
      error.mayHaveSent = true
      throw error
    },
  }
  const first = await runDraftSend({ store, bridge, draftId: draft.id, config: { sendGapMs: 0 }, sleep: async () => {} })
  assert.equal(first.state, 'active')
  assert.equal(first.items[0].status, 'failed')
  assert.equal(first.items[0].uncertain, true)
  assert.equal(first.items[0].attempts, 0)
  await assert.rejects(
    runDraftSend({ store, bridge, draftId: draft.id, config: { sendGapMs: 0 }, sleep: async () => {} }),
    (error) => error.code === 'DRAFT_UNCERTAIN',
  )
  assert.equal(calls.length, 1)

  store.mutate((state) => markUncertainOutcome(state, draft.id, 'item-1', 'failed', 300))
  const retried = await runDraftSend({ store, bridge, draftId: draft.id, config: { sendGapMs: 0 }, sleep: async () => {} })
  assert.equal(retried.items[0].uncertain, true)
  assert.equal(calls.length, 2)
  assert.notEqual(calls[1].idem, calls[0].idem)
})

test('marking an uncertain item as delivered completes the draft without sending again', () => {
  const { store, draft } = setup([{ text: 'X' }])
  store.mutate((state) => {
    beginItemSend(state, draft.id, 'item-1', 10)
    settleItemFailed(state, draft.id, 'item-1', { error: '回执超时', uncertain: true }, 11)
  })
  assert.equal(store.getDraft(draft.id).items[0].status, 'failed')
  const done = store.mutate((state) => markUncertainOutcome(state, draft.id, 'item-1', 'sent', 14))
  assert.equal(done.draft.items[0].status, 'sent')
  assert.equal(done.draft.state, 'sent')
})

test('superseded drafts cannot be sent', async () => {
  const { store, draft } = setup([{ text: 'A' }])
  store.mutate((state) => createReplyDraft(state, { targetKey: 'uid:1', targetName: '甲', items: [{ text: 'B' }] }, 200))
  const bridge = { status: () => ({ available: true, path: '/tmp', error: '' }), sendText: async () => ({ sent: true }) }
  await assert.rejects(
    runDraftSend({ store, bridge, draftId: draft.id, config: { sendGapMs: 0 }, sleep: async () => {} }),
    (error) => error.code === 'DRAFT_SUPERSEDED',
  )
})

test('text edits sent with the send request are persisted before dispatch', async () => {
  const { store, draft } = setup([{ text: '旧文案' }])
  const calls = []
  const bridge = {
    status: () => ({ available: true, path: '/tmp', error: '' }),
    sendText: async (key, text, idem) => { calls.push({ text, idem }); return { sent: true, cliMsgId: 'c1' } },
  }
  const result = await runDraftSend({
    store, bridge, draftId: draft.id, items: [{ id: 'item-1', text: '新文案' }], config: { sendGapMs: 0 }, sleep: async () => {},
  })
  assert.deepEqual(calls.map((call) => call.text), ['新文案'])
  assert.equal(result.items[0].text, '新文案')
  assert.equal(result.state, 'sent')
})

test('idempotency keys include draft, item, attempt and content hash', () => {
  const draft = { id: 'd_1', targetKey: 'uid:1' }
  const item = { id: 'item-1', text: 'hello' }
  const k1 = idempotencyKeyFor(draft, item, 1)
  const k2 = idempotencyKeyFor(draft, item, 2)
  const k3 = idempotencyKeyFor(draft, { id: 'item-1', text: 'hello!' }, 1)
  assert.match(k1, /^emdesk-d_1-item-1-1-[0-9a-f]{12}$/)
  assert.notEqual(k1, k2)
  assert.notEqual(k1, k3)
})
