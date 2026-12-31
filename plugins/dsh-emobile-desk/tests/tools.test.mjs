import test from 'node:test'
import assert from 'node:assert/strict'
import { createDeskStore } from '../lib/store.js'
import { createDeskTools, TOOL_NAMES } from '../lib/tools.js'
import { buildPromptText, resolveConfig } from '../lib/index.js'

function makeHarness() {
  const store = createDeskStore({})
  const fetchCalls = []
  let nextMessages = []
  let scanComplete = true
  const names = { 'uid:6491435565339152215': '邓茜茜', '1798077605707001964': '需求讨论群' }
  const bridge = {
    status: () => ({ available: true, path: '/tmp/emobile-cli', error: '' }),
    describe: async (key) => ({ key, name: names[key] || key, kind: key.startsWith('uid:') ? 'private' : 'group' }),
    fetchSince: async (key, sinceSec) => {
      fetchCalls.push({ key, sinceSec })
      return { ok: true, target: { key, name: names[key] || key, kind: key.startsWith('uid:') ? 'private' : 'group' }, messages: nextMessages.slice(), scanComplete }
    },
  }
  const currentTurns = new Map()
  const config = resolveConfig({})
  const tools = createDeskTools({ store, bridge, config, currentTurns })
  const byName = Object.fromEntries(tools.map((tool) => [tool.name, tool]))
  const call = (name, args, exec = {}) => byName[name].execute(args, exec)
  return {
    store, bridge, tools, byName, call, currentTurns, config, fetchCalls,
    setMessages(messages, scan = true) { nextMessages = messages; scanComplete = scan },
  }
}

test('all six tools are registered under the documented names', () => {
  const h = makeHarness()
  assert.deepEqual(h.tools.map((tool) => tool.name).sort(), Object.values(TOOL_NAMES).sort())
  for (const tool of h.tools) {
    assert.equal(typeof tool.description, 'string')
    assert.ok(tool.description.length > 10)
    assert.equal(typeof tool.output.render, 'function')
  }
})

test('follow add resolves the display name through the bridge and status lists it', async () => {
  const h = makeHarness()
  const added = await h.call('emobile_desk_follow', { action: 'add', key: 'uid:6491435565339152215', jiraKey: 'cloud-15492' })
  assert.equal(added.ok, true)
  assert.equal(added.created, true)
  assert.equal(added.follow.name, '邓茜茜')
  assert.equal(added.follow.kind, 'private')
  assert.equal(added.follow.jiraKey, 'CLOUD-15492')
  const group = await h.call('emobile_desk_follow', { action: 'add', key: '1798077605707001964', name: '需求讨论群', kind: 'group' })
  assert.equal(group.follow.kind, 'group')
  const listed = await h.call('emobile_desk_follow', { action: 'list' })
  assert.equal(listed.follows.length, 2)
  const status = await h.call('emobile_desk_status', {})
  assert.equal(status.follows.length, 2)
  assert.equal(status.emobile.available, true)
  const removed = await h.call('emobile_desk_follow', { action: 'remove', followId: added.follow.id })
  assert.equal(removed.removed.key, 'uid:6491435565339152215')
  assert.equal(h.store.snapshot().follows.length, 1)
  await assert.rejects(h.call('emobile_desk_follow', { action: 'remove', key: 'missing' }), /没有找到/)
})

test('catchup advances the watermark, previews without advancing and never advances incomplete scans', async () => {
  const h = makeHarness()
  await h.call('emobile_desk_follow', { action: 'add', key: 'uid:6491435565339152215' })
  h.setMessages([
    { msgid: 'm1', ts: 1000, sender: '她', mine: false, kind: '1001', content: '在吗', time: 't1' },
    { msgid: 'm2', ts: 1000, sender: '她', mine: false, kind: '1001', content: '有个问题', time: 't1' },
    { msgid: 'm3', ts: 1001, sender: '我', mine: true, kind: '1001', content: '在的', time: 't2' },
  ])
  const before = Math.floor(Date.now() / 1000)
  const first = await h.call('emobile_desk_catchup', {})
  const after = Math.floor(Date.now() / 1000)
  assert.equal(first.summary.newMessages, 3)
  assert.equal(first.targets[0].newCount, 3)
  assert.equal(first.targets[0].advanced, true)
  assert.equal(first.targets[0].watermark.ts, 1001)
  assert.deepEqual(first.targets[0].messages.map((m) => m.msgid), ['m1', 'm2', 'm3'])
  assert.ok(h.fetchCalls[0].sinceSec >= before - 3 * 86400 - 2 && h.fetchCalls[0].sinceSec <= after - 3 * 86400 + 2, 'first catch-up looks back initialLookbackDays')

  const second = await h.call('emobile_desk_catchup', {})
  assert.equal(second.summary.newMessages, 0)
  assert.equal(h.fetchCalls[1].sinceSec, 1001)

  h.setMessages([
    { msgid: 'm1', ts: 1000, content: '在吗' }, { msgid: 'm2', ts: 1000, content: '有个问题' },
    { msgid: 'm3', ts: 1001, content: '在的' }, { msgid: 'm4', ts: 1002, content: '新消息' },
  ])
  const preview = await h.call('emobile_desk_catchup', { advance: false })
  assert.equal(preview.targets[0].newCount, 1)
  assert.equal(preview.targets[0].advanced, false)
  assert.equal(preview.targets[0].watermark.ts, 1001)
  assert.equal(h.store.snapshot().follows[0].watermark.ts, 1001)

  const advanced = await h.call('emobile_desk_catchup', {})
  assert.equal(advanced.targets[0].newCount, 1)
  assert.equal(h.store.snapshot().follows[0].watermark.ts, 1002)

  h.setMessages([{ msgid: 'm5', ts: 1003, content: '截断' }], false)
  const incomplete = await h.call('emobile_desk_catchup', {})
  assert.equal(incomplete.targets[0].newCount, 1)
  assert.equal(incomplete.targets[0].advanced, false)
  assert.match(incomplete.targets[0].warning, /不推进/)
  assert.equal(h.store.snapshot().follows[0].watermark.ts, 1002)

  await assert.rejects(h.call('emobile_desk_catchup', { key: 'uid:404' }), /尚未关注/)
})

test('catchup without follows returns a hint instead of throwing', async () => {
  const h = makeHarness()
  const result = await h.call('emobile_desk_catchup', {})
  assert.deepEqual(result.targets, [])
  assert.match(result.hint, /emobile_desk_follow/)
})

test('issues and style tools work and validate', async () => {
  const h = makeHarness()
  const added = await h.call('emobile_desk_issues', { action: 'add', title: '认证页手机号未带入', jiraKey: 'CLOUD-15492', status: 'waiting-feedback', sourceKey: '1798077605707001964' })
  assert.equal(added.issue.status, 'waiting-feedback')
  await h.call('emobile_desk_issues', { action: 'add', title: '接口名称校验问题', status: 'pending-reply', jiraKey: 'CLOUD-15492' })
  const listed = await h.call('emobile_desk_issues', { action: 'list', jiraKey: 'CLOUD-15492' })
  assert.equal(listed.issues.length, 2)
  assert.equal(listed.counts['pending-reply'], 1)
  assert.equal(listed.counts['waiting-feedback'], 1)
  const resolved = await h.call('emobile_desk_issues', { action: 'update', issueId: added.issue.id, status: 'resolved', note: '已确认' })
  assert.equal(resolved.issue.status, 'resolved')
  const listedOpen = await h.call('emobile_desk_issues', { action: 'list' })
  assert.equal(listedOpen.issues.length, 1)
  const listedAll = await h.call('emobile_desk_issues', { action: 'list', includeResolved: true })
  assert.equal(listedAll.issues.length, 2)
  await assert.rejects(h.call('emobile_desk_issues', { action: 'add', title: 'x', status: 'bogus' }), /must be one of|未知的事项状态/)

  const saved = await h.call('emobile_desk_style', { action: 'save', text: '短句为主，少用句号；不用「好的」；群聊先给结论。' })
  assert.equal(saved.saved, true)
  const got = await h.call('emobile_desk_style', { action: 'get' })
  assert.match(got.text, /短句为主/)
  const status = await h.call('emobile_desk_status', {})
  assert.equal(status.style.saved, true)
})

test('reply card tool binds the draft to session and turn and supersedes the previous card', async () => {
  const h = makeHarness()
  await h.call('emobile_desk_follow', { action: 'add', key: 'uid:6491435565339152215', jiraKey: 'CLOUD-15492' })
  h.currentTurns.set('sess-1', 7)
  const first = await h.call('emobile_desk_reply_card', {
    target: 'uid:6491435565339152215',
    items: [{ text: '第一条' }, { text: '第二条' }],
    note: '请确认',
  }, { agent: { id: 'sess-1' } })
  assert.equal(first.state, 'active')
  assert.equal(first.items.length, 2)
  assert.equal(first.targetName, '邓茜茜')
  assert.equal(first.jiraKey, 'CLOUD-15492')
  const stored = h.store.getDraft(first.draftId)
  assert.equal(stored.sessionId, 'sess-1')
  assert.equal(stored.turn, 7)
  assert.equal(stored.note, '请确认')
  assert.deepEqual(stored.items.map((item) => item.id), ['item-1', 'item-2'])
  const meta = h.byName.emobile_desk_reply_card.output.presentationMeta({}, first)
  assert.deepEqual(meta, { draftId: first.draftId, targetName: '邓茜茜', targetKind: 'private' })

  h.currentTurns.set('sess-1', 9)
  const second = await h.call('emobile_desk_reply_card', {
    target: 'uid:6491435565339152215', items: [{ text: '新卡片' }],
  }, { agent: { id: 'sess-1' } })
  assert.notEqual(second.draftId, first.draftId)
  assert.equal(h.store.getDraft(first.draftId).state, 'superseded')
  assert.equal(h.store.getDraft(second.draftId).turn, 9)

  await assert.rejects(h.call('emobile_desk_reply_card', { target: 'uid:1', items: [{ text: 'x' }] }, {}), /还没有关注/)
  await assert.rejects(h.call('emobile_desk_reply_card', { target: 'uid:6491435565339152215', items: [] }, {}), /至少需要一条/)
  await assert.rejects(h.call('emobile_desk_reply_card', { target: 'uid:6491435565339152215', items: [{ text: '   ' }] }, {}), /不能为空/)
  const noAgent = await h.call('emobile_desk_reply_card', { target: 'uid:6491435565339152215', items: [{ text: '独立卡片' }] }, {})
  assert.equal(h.store.getDraft(noAgent.draftId).sessionId, null)
})

test('resolveConfig clamps values and buildPromptText injects style, follows and guard rules', () => {
  const config = resolveConfig({ sendGapMs: 999999, maxMessagesPerCatchup: 0, initialLookbackDays: 99 })
  assert.equal(config.sendGapMs, 5000)
  assert.equal(config.maxMessagesPerCatchup, 80)
  assert.equal(config.initialLookbackDays, 30)
  assert.equal(resolveConfig({}).guardModelSend, true)

  const h = makeHarness()
  h.store.mutate((state) => {
    state.follows.push({ id: 'f_1', key: 'uid:1', name: '邓茜茜', kind: 'private', jiraKey: 'CLOUD-15492', label: '', watermark: null, lastSyncedAt: 0, addedAt: 1, updatedAt: 1 })
    state.style = { text: '短句为主，不用「好的」', updatedAt: 1 }
    state.issues.push({ id: 'i_1', title: '认证页手机号未带入', status: 'waiting-feedback', jiraKey: 'CLOUD-15492', note: '', sourceKey: '', sourceMsgid: '', createdAt: 1, updatedAt: 1 })
  })
  const prompt = buildPromptText(h.store.snapshot(), config)
  assert.match(prompt, /emobile_desk_reply_card/)
  assert.match(prompt, /emobile_desk_catchup/)
  assert.match(prompt, /短句为主，不用「好的」/)
  assert.match(prompt, /邓茜茜\(uid:1 · CLOUD-15492\)/)
  assert.match(prompt, /认证页手机号未带入/)
  assert.match(prompt, /发送守卫/)
  assert.match(prompt, /emobile_send_message/)
})
