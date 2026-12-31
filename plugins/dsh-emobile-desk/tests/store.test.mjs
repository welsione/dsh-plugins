import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  DeskError, initialState, resolveStateFile, createDeskStore, followAdd, followRemove, planCatchup,
  issueAdd, issueUpdate, styleSave, createReplyDraft, updateDraftTexts, beginItemSend,
  settleItemSent, settleItemFailed, markUncertainOutcome, imMarkRead,
} from '../lib/store.js'

function withTempDir(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'emdesk-test-'))
  try { return fn(dir) } finally { rmSync(dir, { recursive: true, force: true }) }
}

test('resolveStateFile prefers config, then profile dir, then DSH_HOME', () => {
  assert.equal(resolveStateFile({ stateFile: '/tmp/x.json' }, '/profile', { DSH_HOME: '/dsh' }, '/home/u'), '/tmp/x.json')
  assert.equal(resolveStateFile({}, '/profile', { DSH_HOME: '/dsh' }, '/home/u'), '/profile/emobile-desk-state.json')
  assert.equal(resolveStateFile({}, undefined, { DSH_HOME: '/dsh' }, '/home/u'), '/dsh/emobile-desk-state.json')
  assert.equal(resolveStateFile({}, undefined, {}, '/home/u'), '/home/u/.dsh/emobile-desk-state.json')
})

test('followAdd / followRemove keep stable keys and infer kinds', () => {
  const state = initialState(1)
  const a = followAdd(state, { key: 'uid:6491435565339152215', name: '邓茜茜' }, 10)
  assert.equal(a.created, true)
  assert.equal(a.follow.kind, 'private')
  const b = followAdd(state, { key: '1798077605707001964', jiraKey: 'cloud-15492' }, 11)
  assert.equal(b.follow.kind, 'group')
  assert.equal(b.follow.jiraKey, 'CLOUD-15492')
  assert.equal(b.follow.name, '1798077605707001964')
  const again = followAdd(state, { key: 'uid:6491435565339152215', jiraKey: 'CLOUD-15492' }, 12)
  assert.equal(again.created, false)
  assert.equal(again.follow.jiraKey, 'CLOUD-15492')
  assert.equal(state.follows.length, 2)
  assert.throws(() => followAdd(state, { key: '' }), (error) => error instanceof DeskError && error.code === 'VALIDATION_ERROR')
  const removed = followRemove(state, { key: '1798077605707001964' }, 13)
  assert.equal(removed.removed.key, '1798077605707001964')
  assert.throws(() => followRemove(state, { followId: 'f_missing' }), (error) => error.code === 'NOT_FOUND')
})

test('planCatchup advances watermark, dedupes same-second messages and paginates', () => {
  const follow = { watermark: { ts: 100, msgids: ['m1'] } }
  const messages = [
    { msgid: 'm0', ts: 99 }, { msgid: 'm1', ts: 100 }, { msgid: 'm2', ts: 100 },
    { msgid: 'm3', ts: 101 }, { msgid: 'm2', ts: 100 },
  ]
  const preview = planCatchup({ ...follow, watermark: { ...follow.watermark, msgids: [...follow.watermark.msgids] } }, messages, { limit: 2, advance: false })
  assert.deepEqual(preview.messages.map((m) => m.msgid), ['m2', 'm3'])
  assert.equal(preview.totalFresh, 2)
  assert.equal(preview.hasMore, false)
  assert.equal(preview.advanced, false)

  const page1 = planCatchup(follow, messages, { limit: 1 })
  assert.deepEqual(page1.messages.map((m) => m.msgid), ['m2'])
  assert.equal(page1.hasMore, true)
  assert.equal(page1.advanced, true)
  assert.deepEqual(follow.watermark.msgids, ['m1', 'm2'])
  assert.equal(follow.watermark.ts, 100)
  const page2 = planCatchup(follow, messages, { limit: 1 })
  assert.deepEqual(page2.messages.map((m) => m.msgid), ['m3'])
  assert.equal(follow.watermark.ts, 101)
  assert.deepEqual(follow.watermark.msgids, ['m3'])
  const page3 = planCatchup(follow, messages, { limit: 1 })
  assert.deepEqual(page3.messages, [])
  assert.equal(page3.hasMore, false)
})

test('planCatchup never advances on an incomplete scan', () => {
  const follow = { watermark: { ts: 50, msgids: [] } }
  const out = planCatchup(follow, [{ msgid: 'n1', ts: 60 }], { scanComplete: false })
  assert.equal(out.advanced, false)
  assert.equal(out.messages.length, 1)
  assert.match(out.warning, /不推进/)
  assert.equal(follow.watermark.ts, 50)
})

test('issue and style operations validate inputs', () => {
  const state = initialState(1)
  const { issue } = issueAdd(state, { title: '认证页手机号未带入', jiraKey: 'cloud-15492', status: 'waiting-feedback' }, 20)
  assert.equal(issue.status, 'waiting-feedback')
  assert.equal(issue.jiraKey, 'CLOUD-15492')
  assert.throws(() => issueAdd(state, { title: '' }), (error) => error.code === 'VALIDATION_ERROR')
  issueUpdate(state, { issueId: issue.id, status: 'resolved', note: '已确认' }, 21)
  assert.equal(issue.status, 'resolved')
  assert.equal(issue.note, '已确认')
  assert.throws(() => issueUpdate(state, { issueId: issue.id, status: 'bogus' }), (error) => error.code === 'VALIDATION_ERROR')
  assert.throws(() => issueUpdate(state, { issueId: 'i_missing', status: 'resolved' }), (error) => error.code === 'NOT_FOUND')
  styleSave(state, { text: '  短句，少用句号  ' }, 30)
  assert.equal(state.style.text, '短句，少用句号')
  assert.equal(state.style.updatedAt, 30)
})

test('draft lifecycle: supersede, edit rules, send settlement and uncertain confirmation', () => {
  const state = initialState(1)
  const { draft } = createReplyDraft(state, {
    sessionId: 'sess-1', turn: 7, targetKey: 'uid:1', targetName: '邓茜茜', targetKind: 'private',
    items: [{ text: '第一条' }, { text: '第二条' }],
  }, 100)
  assert.equal(draft.items.length, 2)
  assert.equal(draft.state, 'active')
  assert.equal(updateDraftTexts(state, draft.id, [{ id: 'item-1', text: '改过的第一条' }], 101).draft.version, 2)
  assert.throws(() => updateDraftTexts(state, draft.id, [{ id: 'item-1', text: '   ' }]), (error) => error.code === 'VALIDATION_ERROR')
  assert.throws(() => updateDraftTexts(state, draft.id, [{ id: 'nope', text: 'x' }]), (error) => error.code === 'NOT_FOUND')

  // New draft on the same target supersedes the old unfinished card.
  const { draft: newer } = createReplyDraft(state, {
    sessionId: 'sess-1', turn: 9, targetKey: 'uid:1', targetName: '邓茜茜', items: [{ text: '新卡片' }],
  }, 110)
  assert.equal(state.drafts.find((d) => d.id === draft.id).state, 'superseded')
  assert.throws(() => updateDraftTexts(state, draft.id, [{ id: 'item-1', text: 'x' }]), (error) => error.code === 'DRAFT_SUPERSEDED')

  beginItemSend(state, newer.id, 'item-1', 111)
  assert.equal(state.drafts.find((d) => d.id === newer.id).state, 'sending')
  settleItemSent(state, newer.id, 'item-1', { cliMsgId: 'c1' }, 112)
  assert.equal(state.drafts.find((d) => d.id === newer.id).state, 'sent')
  assert.throws(() => updateDraftTexts(state, newer.id, [{ id: 'item-1', text: 'x' }]), (error) => error.code === 'DRAFT_SENT')

  const { draft: d3 } = createReplyDraft(state, { targetKey: 'group:9', items: [{ text: 'a' }, { text: 'b' }] }, 200)
  beginItemSend(state, d3.id, 'item-1', 201)
  settleItemSent(state, d3.id, 'item-1', {}, 202)
  beginItemSend(state, d3.id, 'item-2', 203)
  settleItemFailed(state, d3.id, 'item-2', { error: '网络错误', uncertain: true }, 204)
  let current = state.drafts.find((d) => d.id === d3.id)
  assert.equal(current.state, 'partially-sent')
  assert.equal(current.items[1].uncertain, true)
  assert.equal(current.items[1].attempts, 0)
  assert.throws(() => updateDraftTexts(state, d3.id, [{ id: 'item-2', text: 'x' }]), (error) => error.code === 'DRAFT_UNCERTAIN')
  assert.throws(() => markUncertainOutcome(state, d3.id, 'item-1', 'sent'), (error) => error.code === 'NOT_UNCERTAIN')
  markUncertainOutcome(state, d3.id, 'item-2', 'failed', 205)
  current = state.drafts.find((d) => d.id === d3.id)
  assert.equal(current.items[1].uncertain, false)
  assert.equal(current.items[1].attempts, 1)
  assert.equal(current.items[1].status, 'failed')
  beginItemSend(state, d3.id, 'item-2', 206)
  settleItemSent(state, d3.id, 'item-2', {}, 207)
  assert.equal(state.drafts.find((d) => d.id === d3.id).state, 'sent')
})

test('store persists atomically with revisions and recovers interrupted sends as uncertain', () => {
  withTempDir((dir) => {
    const file = join(dir, 'state.json')
    const store = createDeskStore({ file, now: () => 1000 })
    store.mutate((state) => followAdd(state, { key: 'uid:1', name: '甲' }, 1000))
    assert.equal(store.snapshot().revision, 1)
    const reloaded = createDeskStore({ file })
    assert.equal(reloaded.snapshot().follows[0].name, '甲')
    assert.equal(reloaded.snapshot().revision, 1)

    // Simulate a crash while an item was in 'sending'.
    const raw = JSON.parse(readFileSync(file, 'utf8'))
    raw.drafts = [{
      id: 'd_crash', sessionId: 's', turn: 1, targetKey: 'uid:1', targetName: '甲', targetKind: 'private',
      jiraKey: '', note: '', replyToMsgid: '',
      items: [{ id: 'item-1', text: 'hello', status: 'sending', uncertain: false, error: '', attempts: 0, sentAt: 0, cliMsgId: '' }],
      state: 'sending', version: 1, createdAt: 1, updatedAt: 2,
    }]
    writeFileSync(file, JSON.stringify(raw))
    const recovered = createDeskStore({ file })
    const draft = recovered.getDraft('d_crash')
    assert.equal(draft.items[0].status, 'failed')
    assert.equal(draft.items[0].uncertain, true)
    assert.equal(draft.state, 'active')
    writeFileSync(join(dir, 'broken.json'), '{not json')
    assert.throws(() => createDeskStore({ file: join(dir, 'broken.json') }), (error) => error.code === 'STATE_INVALID')
    writeFileSync(join(dir, 'v99.json'), JSON.stringify({ version: 99 }))
    assert.throws(() => createDeskStore({ file: join(dir, 'v99.json') }), (error) => error.code === 'UNSUPPORTED_STATE_VERSION')
  })
})
test('imMarkRead keeps a per-chat local read watermark and merges same-second ids', () => {
  const state = initialState(1)
  const first = imMarkRead(state, 'uid:1', 100, ['m1'], 10)
  assert.equal(first.read.ts, 100)
  assert.deepEqual(first.read.msgids, ['m1'])
  // older timestamps never move the watermark backwards
  imMarkRead(state, 'uid:1', 90, ['m0'], 11)
  assert.equal(state.imRead['uid:1'].ts, 100)
  // same second merges ids
  imMarkRead(state, 'uid:1', 100, ['m2'], 12)
  assert.deepEqual(state.imRead['uid:1'].msgids, ['m1', 'm2'])
  // newer timestamp resets the id set
  imMarkRead(state, 'uid:1', 105, ['m3'], 13)
  assert.deepEqual(state.imRead['uid:1'].msgids, ['m3'])
  // other chat independent
  imMarkRead(state, '1798', 100, [], 14)
  assert.equal(state.imRead['1798'].ts, 100)
  assert.throws(() => imMarkRead(state, '', 1), (error) => error.code === 'VALIDATION_ERROR')
  assert.throws(() => imMarkRead(state, 'uid:1', Number.NaN), (error) => error.code === 'VALIDATION_ERROR')
})

test('store persists imRead watermarks across reloads', () => {
  withTempDir((dir) => {
    const file = join(dir, 'state.json')
    const store = createDeskStore({ file })
    store.mutate((state) => imMarkRead(state, 'group:1', 500, ['a', 'b'], 5))
    const reloaded = createDeskStore({ file })
    assert.equal(reloaded.snapshot().imRead['group:1'].ts, 500)
    assert.deepEqual(reloaded.snapshot().imRead['group:1'].msgids, ['a', 'b'])
  })
})
