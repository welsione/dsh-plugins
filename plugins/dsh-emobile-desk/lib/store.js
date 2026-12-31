/**
 * Persistent state for dsh-emobile-desk.
 * Profile-scoped JSON, atomic writes, optimistic revision.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync, chmodSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { homedir } from 'node:os'
import { randomUUID } from 'node:crypto'

export const STATE_VERSION = 1
export const ISSUE_STATUSES = ['pending-reply', 'waiting-feedback', 'resolved']
export const MAX_DRAFT_ITEMS = 10
export const MAX_ITEM_CHARS = 4000

export class DeskError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'DeskError'
    this.code = code
  }
}

function uid(prefix) {
  return prefix + '_' + randomUUID().slice(0, 8)
}

export function resolveStateFile(config = {}, profileDir = undefined, env = process.env, homeDir = homedir()) {
  const configured = typeof config.stateFile === 'string' ? config.stateFile.trim() : ''
  if (configured !== '') return configured
  if (typeof profileDir === 'string' && profileDir.trim() !== '') return join(profileDir.trim(), 'emobile-desk-state.json')
  const dshHome = typeof env.DSH_HOME === 'string' && env.DSH_HOME.trim() !== '' ? env.DSH_HOME.trim() : join(homeDir, '.dsh')
  return join(dshHome, 'emobile-desk-state.json')
}

export function initialState(now = Date.now()) {
  return {
    version: STATE_VERSION,
    revision: 0,
    follows: [],
    issues: [],
    drafts: [],
    imRead: {},
    style: { text: '', updatedAt: 0 },
    updatedAt: now,
  }
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function normalizeWatermark(raw) {
  if (!isObject(raw) || !Number.isFinite(Number(raw.ts))) return null
  const msgids = Array.isArray(raw.msgids) ? raw.msgids.map(String) : []
  return { ts: Number(raw.ts), msgids, updatedAt: Number(raw.updatedAt) || 0 }
}

function normalizeFollow(raw) {
  if (!isObject(raw)) return null
  const key = typeof raw.key === 'string' ? raw.key.trim() : ''
  if (!key) return null
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : uid('f'),
    key,
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : key,
    kind: raw.kind === 'group' ? 'group' : 'private',
    jiraKey: typeof raw.jiraKey === 'string' ? raw.jiraKey : '',
    label: typeof raw.label === 'string' ? raw.label : '',
    watermark: normalizeWatermark(raw.watermark),
    lastSyncedAt: Number(raw.lastSyncedAt) || 0,
    addedAt: Number(raw.addedAt) || 0,
    updatedAt: Number(raw.updatedAt) || 0,
  }
}

function normalizeIssue(raw) {
  if (!isObject(raw)) return null
  const title = typeof raw.title === 'string' ? raw.title.trim() : ''
  if (!title) return null
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : uid('i'),
    title,
    status: ISSUE_STATUSES.includes(raw.status) ? raw.status : 'pending-reply',
    jiraKey: typeof raw.jiraKey === 'string' ? raw.jiraKey : '',
    note: typeof raw.note === 'string' ? raw.note : '',
    sourceKey: typeof raw.sourceKey === 'string' ? raw.sourceKey : '',
    sourceMsgid: typeof raw.sourceMsgid === 'string' ? raw.sourceMsgid : '',
    createdAt: Number(raw.createdAt) || 0,
    updatedAt: Number(raw.updatedAt) || 0,
  }
}

function normalizeItem(raw, index) {
  const text = isObject(raw) && typeof raw.text === 'string' ? raw.text : ''
  const status = isObject(raw) && ['pending', 'sending', 'sent', 'failed'].includes(raw.status) ? raw.status : 'pending'
  const item = {
    id: isObject(raw) && typeof raw.id === 'string' && raw.id ? raw.id : 'item-' + (index + 1),
    text,
    status: status === 'sending' ? 'failed' : status,
    uncertain: isObject(raw) ? raw.uncertain === true : false,
    error: isObject(raw) && typeof raw.error === 'string' ? raw.error : '',
    attempts: isObject(raw) && Number.isFinite(Number(raw.attempts)) ? Number(raw.attempts) : 0,
    sentAt: isObject(raw) ? Number(raw.sentAt) || 0 : 0,
    cliMsgId: isObject(raw) && typeof raw.cliMsgId === 'string' ? raw.cliMsgId : '',
  }
  if (status === 'sending') {
    item.uncertain = true
    item.error = item.error || '上次发送中断，结果未知，请在 e-mobile 确认是否已送达'
  }
  return item
}

function normalizeDraft(raw) {
  if (!isObject(raw)) return null
  if (typeof raw.id !== 'string' || !raw.id || typeof raw.targetKey !== 'string' || !raw.targetKey) return null
  const items = Array.isArray(raw.items) ? raw.items.filter(isObject).map(normalizeItem) : []
  const state = ['active', 'sending', 'partially-sent', 'sent', 'superseded'].includes(raw.state) ? raw.state : 'active'
  const draft = {
    id: raw.id,
    sessionId: typeof raw.sessionId === 'string' && raw.sessionId ? raw.sessionId : null,
    turn: typeof raw.turn === 'number' && Number.isFinite(raw.turn) ? raw.turn : null,
    targetKey: raw.targetKey,
    targetName: typeof raw.targetName === 'string' && raw.targetName ? raw.targetName : raw.targetKey,
    targetKind: raw.targetKind === 'group' ? 'group' : 'private',
    jiraKey: typeof raw.jiraKey === 'string' ? raw.jiraKey : '',
    note: typeof raw.note === 'string' ? raw.note : '',
    replyToMsgid: typeof raw.replyToMsgid === 'string' ? raw.replyToMsgid : '',
    items,
    state,
    version: Number(raw.version) || 1,
    createdAt: Number(raw.createdAt) || 0,
    updatedAt: Number(raw.updatedAt) || 0,
  }
  if (draft.state === 'sending') finalizeDraftState(draft)
  return draft
}

function normalizeLoaded(parsed, now) {
  if (!isObject(parsed)) throw new DeskError('STATE_INVALID', 'emobile-desk 状态文件不是 JSON 对象')
  if (Number(parsed.version) !== STATE_VERSION) {
    throw new DeskError('UNSUPPORTED_STATE_VERSION', '不支持的 emobile-desk 状态版本：' + String(parsed.version))
  }
  const state = initialState(now)
  state.revision = Number.isFinite(Number(parsed.revision)) ? Number(parsed.revision) : 0
  state.updatedAt = Number(parsed.updatedAt) || now
  state.follows = Array.isArray(parsed.follows) ? parsed.follows.map(normalizeFollow).filter(Boolean) : []
  state.issues = Array.isArray(parsed.issues) ? parsed.issues.map(normalizeIssue).filter(Boolean) : []
  state.drafts = Array.isArray(parsed.drafts) ? parsed.drafts.map(normalizeDraft).filter(Boolean) : []
  if (isObject(parsed.imRead)) {
    for (const [key, value] of Object.entries(parsed.imRead)) {
      if (!key || !isObject(value) || !Number.isFinite(Number(value.ts))) continue
      state.imRead[key] = {
        ts: Number(value.ts),
        msgids: Array.isArray(value.msgids) ? value.msgids.map(String) : [],
        updatedAt: Number(value.updatedAt) || 0,
      }
    }
  }
  if (isObject(parsed.style)) {
    state.style = {
      text: typeof parsed.style.text === 'string' ? parsed.style.text : '',
      updatedAt: Number(parsed.style.updatedAt) || 0,
    }
  }
  return state
}

export function createDeskStore({ file, now = () => Date.now() } = {}) {
  let state = initialState(now())
  if (file && existsSync(file)) {
    let parsed
    try {
      parsed = JSON.parse(readFileSync(file, 'utf8'))
    } catch (error) {
      throw new DeskError('STATE_INVALID', 'emobile-desk 状态文件解析失败：' + String(error.message || error))
    }
    state = normalizeLoaded(parsed, now())
  }

  function persist(next) {
    if (!file) return
    mkdirSync(dirname(file), { recursive: true })
    const tmp = file + '.tmp-' + process.pid + '-' + randomUUID().slice(0, 8)
    writeFileSync(tmp, JSON.stringify(next, null, 1), { encoding: 'utf8', mode: 0o600 })
    renameSync(tmp, file)
    try { chmodSync(file, 0o600) } catch {}
  }

  return {
    file,
    snapshot() { return structuredClone(state) },
    getDraft(id) {
      const found = state.drafts.find((draft) => draft.id === id)
      return found === undefined ? undefined : structuredClone(found)
    },
    getFollow(idOrKey) {
      const found = state.follows.find((follow) => follow.id === idOrKey || follow.key === idOrKey)
      return found === undefined ? undefined : structuredClone(found)
    },
    mutate(fn) {
      const next = structuredClone(state)
      const result = fn(next)
      next.revision = (Number.isFinite(next.revision) ? next.revision : 0) + 1
      next.updatedAt = now()
      persist(next)
      state = next
      return result === undefined ? undefined : structuredClone(result)
    },
  }
}

/* ----------------------------- follow operations ----------------------------- */

export function followAdd(state, input = {}, now = Date.now()) {
  const key = String(input.key ?? '').trim()
  if (!key) throw new DeskError('VALIDATION_ERROR', 'key 不能为空：单聊传 uid:<uid>，群聊传 group_id')
  const existing = state.follows.find((follow) => follow.key === key)
  const jiraKey = typeof input.jiraKey === 'string' ? input.jiraKey.trim().toUpperCase() : undefined
  if (existing) {
    if (typeof input.name === 'string' && input.name.trim()) existing.name = input.name.trim()
    if (jiraKey !== undefined) existing.jiraKey = jiraKey
    if (typeof input.label === 'string') existing.label = input.label.trim()
    existing.updatedAt = now
    return { follow: existing, created: false }
  }
  const kind = input.kind === 'group' || input.kind === 'private'
    ? input.kind
    : key.startsWith('uid:') ? 'private' : 'group'
  const follow = {
    id: uid('f'),
    key,
    name: typeof input.name === 'string' && input.name.trim() ? input.name.trim() : key,
    kind,
    jiraKey: jiraKey ?? '',
    label: typeof input.label === 'string' ? input.label.trim() : '',
    watermark: null,
    lastSyncedAt: 0,
    addedAt: now,
    updatedAt: now,
  }
  state.follows.push(follow)
  return { follow, created: true }
}

export function followRemove(state, input = {}, now = Date.now()) {
  const index = state.follows.findIndex((follow) =>
    (typeof input.followId === 'string' && input.followId !== '' && follow.id === input.followId)
    || (typeof input.key === 'string' && input.key !== '' && follow.key === input.key))
  if (index === -1) throw new DeskError('NOT_FOUND', '没有找到这个已关注会话')
  const [removed] = state.follows.splice(index, 1)
  return { removed, removedAt: now }
}

export function planCatchup(follow, rawMessages = [], options = {}) {
  const limit = Math.max(1, Math.floor(Number(options.limit) || 80))
  const scanComplete = options.scanComplete !== false
  const advance = options.advance !== false
  const now = Number(options.now) || Date.now()
  const watermark = follow.watermark && Number.isFinite(Number(follow.watermark.ts)) ? follow.watermark : null
  const seenAtWatermark = new Set(Array.isArray(watermark?.msgids) ? watermark.msgids : [])
  const sorted = rawMessages
    .filter((message) => message && typeof message.msgid === 'string' && message.msgid !== '' && Number.isFinite(Number(message.ts)))
    .slice()
    .sort((a, b) => Number(a.ts) - Number(b.ts) || (a.msgid < b.msgid ? -1 : a.msgid > b.msgid ? 1 : 0))
  const fresh = []
  const freshIds = new Set()
  for (const message of sorted) {
    if (freshIds.has(message.msgid)) continue
    if (watermark) {
      if (Number(message.ts) < watermark.ts) continue
      if (Number(message.ts) === watermark.ts && seenAtWatermark.has(message.msgid)) continue
    }
    freshIds.add(message.msgid)
    fresh.push(message)
  }
  const page = fresh.slice(0, limit)
  const hasMore = fresh.length > page.length
  const warning = scanComplete ? '' : '历史扫描未覆盖完整时间窗（消息较多被截断），本次不推进已读水位。'
  let advanced = false
  if (scanComplete && advance) {
    const last = page[page.length - 1]
    if (last) {
      const lastTs = Number(last.ts)
      const pageAtLastTs = page.filter((message) => Number(message.ts) === lastTs).map((message) => message.msgid)
      // Advancing within the same second keeps the earlier seen ids at that second.
      const msgids = watermark && watermark.ts === lastTs
        ? [...new Set([...seenAtWatermark, ...pageAtLastTs])]
        : pageAtLastTs
      follow.watermark = { ts: lastTs, msgids, updatedAt: now }
      advanced = true
    }
    follow.lastSyncedAt = now
    follow.updatedAt = now
  }
  return { messages: page, totalFresh: fresh.length, hasMore, advanced, scanComplete, warning }
}

/* ------------------------------ IM read state ------------------------------- */

export function imMarkRead(state, key, ts, msgids = [], now = Date.now()) {
  const k = String(key ?? '').trim()
  if (!k) throw new DeskError('VALIDATION_ERROR', '缺少会话 key')
  const t = Number(ts)
  if (!Number.isFinite(t) || t < 0) throw new DeskError('VALIDATION_ERROR', 'ts 无效')
  if (!isObject(state.imRead)) state.imRead = {}
  const previous = state.imRead[k]
  if (previous && t < previous.ts) return { read: previous }
  const ids = Array.isArray(msgids) ? [...new Set(msgids.map(String))].slice(0, 200) : []
  const mergedIds = previous && previous.ts === t ? [...new Set([...(previous.msgids || []), ...ids])] : ids
  const entry = { ts: t, msgids: mergedIds, updatedAt: now }
  state.imRead[k] = entry
  return { read: entry }
}

/* ------------------------------ issue operations ----------------------------- */

export function issueAdd(state, input = {}, now = Date.now()) {
  const title = String(input.title ?? '').trim()
  if (!title) throw new DeskError('VALIDATION_ERROR', '事项标题 title 不能为空')
  const status = input.status === undefined ? 'pending-reply' : String(input.status)
  if (!ISSUE_STATUSES.includes(status)) throw new DeskError('VALIDATION_ERROR', '未知的事项状态：' + status)
  const issue = {
    id: uid('i'),
    title,
    status,
    jiraKey: typeof input.jiraKey === 'string' ? input.jiraKey.trim().toUpperCase() : '',
    note: typeof input.note === 'string' ? input.note : '',
    sourceKey: typeof input.sourceKey === 'string' ? input.sourceKey : '',
    sourceMsgid: typeof input.sourceMsgid === 'string' ? input.sourceMsgid : '',
    createdAt: now,
    updatedAt: now,
  }
  state.issues.push(issue)
  return { issue }
}

export function issueUpdate(state, input = {}, now = Date.now()) {
  const issue = state.issues.find((entry) => entry.id === input.issueId)
  if (!issue) throw new DeskError('NOT_FOUND', '没有找到这个事项：' + String(input.issueId ?? ''))
  if (input.title !== undefined) {
    const title = String(input.title).trim()
    if (!title) throw new DeskError('VALIDATION_ERROR', '事项标题不能为空')
    issue.title = title
  }
  if (input.status !== undefined) {
    if (!ISSUE_STATUSES.includes(input.status)) throw new DeskError('VALIDATION_ERROR', '未知的事项状态：' + String(input.status))
    issue.status = input.status
  }
  if (input.jiraKey !== undefined) issue.jiraKey = String(input.jiraKey).trim().toUpperCase()
  if (input.note !== undefined) issue.note = String(input.note)
  if (input.sourceKey !== undefined) issue.sourceKey = String(input.sourceKey)
  if (input.sourceMsgid !== undefined) issue.sourceMsgid = String(input.sourceMsgid)
  issue.updatedAt = now
  return { issue }
}

/* ------------------------------ style operations ----------------------------- */

export function styleSave(state, input = {}, now = Date.now()) {
  const text = typeof input.text === 'string' ? input.text.trim() : ''
  if (text.length > 12000) throw new DeskError('VALIDATION_ERROR', '风格档案过长（上限 12000 字符）')
  state.style = { text, updatedAt: now }
  return { style: state.style }
}

/* ------------------------------ draft operations ----------------------------- */

function pruneDrafts(state) {
  if (state.drafts.length <= 80) return
  const removable = state.drafts
    .map((draft, index) => ({ draft, index }))
    .filter(({ draft }) => draft.state === 'superseded' || draft.state === 'sent')
    .sort((a, b) => a.draft.createdAt - b.draft.createdAt)
  while (state.drafts.length > 80 && removable.length) {
    const victim = removable.shift()
    const index = state.drafts.indexOf(victim.draft)
    if (index !== -1) state.drafts.splice(index, 1)
  }
}

export function createReplyDraft(state, input = {}, now = Date.now()) {
  const targetKey = String(input.targetKey ?? '').trim()
  if (!targetKey) throw new DeskError('VALIDATION_ERROR', '缺少会话目标')
  if (!Array.isArray(input.items) || input.items.length === 0) throw new DeskError('VALIDATION_ERROR', 'items 至少需要一条消息文案')
  if (input.items.length > MAX_DRAFT_ITEMS) throw new DeskError('VALIDATION_ERROR', 'items 最多 ' + MAX_DRAFT_ITEMS + ' 条消息')
  const items = input.items.map((raw, index) => {
    if (!isObject(raw) || typeof raw.text !== 'string') throw new DeskError('VALIDATION_ERROR', 'items[' + index + '].text 必须是字符串')
    const text = raw.text
    if (text.trim() === '') throw new DeskError('VALIDATION_ERROR', 'items[' + index + '].text 不能为空')
    if (text.length > MAX_ITEM_CHARS) throw new DeskError('VALIDATION_ERROR', 'items[' + index + '].text 过长（上限 ' + MAX_ITEM_CHARS + ' 字符）')
    return {
      id: 'item-' + (index + 1),
      text,
      status: 'pending',
      uncertain: false,
      error: '',
      attempts: 0,
      sentAt: 0,
      cliMsgId: '',
    }
  })
  for (const draft of state.drafts) {
    if (draft.targetKey === targetKey && draft.state !== 'superseded' && draft.state !== 'sent') {
      draft.state = 'superseded'
      draft.updatedAt = now
    }
  }
  const draft = {
    id: uid('d'),
    sessionId: typeof input.sessionId === 'string' && input.sessionId ? input.sessionId : null,
    turn: typeof input.turn === 'number' && Number.isFinite(input.turn) ? input.turn : null,
    targetKey,
    targetName: typeof input.targetName === 'string' && input.targetName ? input.targetName : targetKey,
    targetKind: input.targetKind === 'group' ? 'group' : 'private',
    jiraKey: typeof input.jiraKey === 'string' ? input.jiraKey.trim().toUpperCase() : '',
    note: typeof input.note === 'string' ? input.note : '',
    replyToMsgid: typeof input.replyToMsgid === 'string' ? input.replyToMsgid : '',
    items,
    state: 'active',
    version: 1,
    createdAt: now,
    updatedAt: now,
  }
  state.drafts.push(draft)
  pruneDrafts(state)
  return { draft }
}

export function updateDraftTexts(state, draftId, patches, now = Date.now()) {
  const draft = state.drafts.find((entry) => entry.id === draftId)
  if (!draft) throw new DeskError('NOT_FOUND', '草稿不存在：' + String(draftId ?? ''))
  if (draft.state === 'superseded') throw new DeskError('DRAFT_SUPERSEDED', '该回复卡片已被新的卡片替代，不能再编辑')
  if (draft.state === 'sending') throw new DeskError('DRAFT_SENDING', '正在发送中，请稍候')
  if (draft.state === 'sent') throw new DeskError('DRAFT_SENT', '该草稿已全部发送，不能再编辑')
  if (!Array.isArray(patches)) throw new DeskError('VALIDATION_ERROR', 'items 必须是数组')
  let changed = false
  for (const patch of patches) {
    if (!isObject(patch) || typeof patch.id !== 'string' || typeof patch.text !== 'string') {
      throw new DeskError('VALIDATION_ERROR', 'items 每项需要 { id, text }')
    }
    const item = draft.items.find((entry) => entry.id === patch.id)
    if (!item) throw new DeskError('NOT_FOUND', '草稿中没有这一条：' + patch.id)
    if (patch.text === item.text) continue
    if (item.status === 'sent') throw new DeskError('DRAFT_SENT_ITEM', '已发送的消息不能再编辑')
    if (item.status === 'sending') throw new DeskError('DRAFT_SENDING', '正在发送中，请稍候')
    if (item.uncertain) throw new DeskError('DRAFT_UNCERTAIN', '该条发送状态不确定，请先确认是否已送达')
    if (patch.text.trim() === '') throw new DeskError('VALIDATION_ERROR', '消息内容不能为空')
    if (patch.text.length > MAX_ITEM_CHARS) throw new DeskError('VALIDATION_ERROR', '消息内容过长（上限 ' + MAX_ITEM_CHARS + ' 字符）')
    item.text = patch.text
    changed = true
  }
  if (changed) {
    draft.version += 1
    draft.updatedAt = now
  }
  return { draft }
}

export function finalizeDraftState(draft) {
  if (draft.state === 'superseded') return draft
  if (draft.items.some((item) => item.status === 'sending')) {
    draft.state = 'sending'
    return draft
  }
  if (draft.items.length > 0 && draft.items.every((item) => item.status === 'sent')) draft.state = 'sent'
  else if (draft.items.some((item) => item.status === 'sent')) draft.state = 'partially-sent'
  else draft.state = 'active'
  return draft
}

export function beginItemSend(state, draftId, itemId, now = Date.now()) {
  const draft = state.drafts.find((entry) => entry.id === draftId)
  if (!draft) throw new DeskError('NOT_FOUND', '草稿不存在')
  if (draft.state === 'superseded') throw new DeskError('DRAFT_SUPERSEDED', '该回复卡片已被新的卡片替代')
  const item = draft.items.find((entry) => entry.id === itemId)
  if (!item) throw new DeskError('NOT_FOUND', '草稿中没有这一条：' + String(itemId))
  if (item.status === 'sent') throw new DeskError('DRAFT_SENT_ITEM', '该条已发送')
  item.status = 'sending'
  item.error = ''
  draft.state = 'sending'
  draft.updatedAt = now
  return { draft }
}

export function settleItemSent(state, draftId, itemId, info = {}, now = Date.now()) {
  const draft = state.drafts.find((entry) => entry.id === draftId)
  if (!draft) return null
  const item = draft.items.find((entry) => entry.id === itemId)
  if (!item) return null
  item.status = 'sent'
  item.error = ''
  item.uncertain = false
  item.sentAt = now
  if (info.cliMsgId) item.cliMsgId = String(info.cliMsgId)
  finalizeDraftState(draft)
  draft.updatedAt = now
  return { draft }
}

export function settleItemFailed(state, draftId, itemId, info = {}, now = Date.now()) {
  const draft = state.drafts.find((entry) => entry.id === draftId)
  if (!draft) return null
  const item = draft.items.find((entry) => entry.id === itemId)
  if (!item) return null
  item.status = 'failed'
  item.error = String(info.error ?? '发送失败')
  item.uncertain = info.uncertain === true
  if (!item.uncertain) item.attempts = (Number(item.attempts) || 0) + 1
  finalizeDraftState(draft)
  draft.updatedAt = now
  return { draft }
}

export function markUncertainOutcome(state, draftId, itemId, outcome, now = Date.now()) {
  const draft = state.drafts.find((entry) => entry.id === draftId)
  if (!draft) throw new DeskError('NOT_FOUND', '草稿不存在')
  const item = draft.items.find((entry) => entry.id === itemId)
  if (!item) throw new DeskError('NOT_FOUND', '草稿中没有这一条：' + String(itemId))
  if (!item.uncertain) throw new DeskError('NOT_UNCERTAIN', '该条不在待确认状态')
  if (outcome === 'sent') {
    item.status = 'sent'
    item.uncertain = false
    item.error = ''
    item.sentAt = now
  } else if (outcome === 'failed') {
    item.status = 'failed'
    item.uncertain = false
    item.error = '用户已确认未送达'
    item.attempts = (Number(item.attempts) || 0) + 1
  } else {
    throw new DeskError('VALIDATION_ERROR', 'outcome 只能是 sent 或 failed')
  }
  finalizeDraftState(draft)
  draft.updatedAt = now
  return { draft }
}
