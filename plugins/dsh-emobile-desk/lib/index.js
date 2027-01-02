/**
 * dsh-emobile-desk — e-mobile 跟进台 host plugin.
 *
 * Hosts the profile-scoped desk store, agent tools, style system prompt, the
 * model-send guard, and the Owner-authenticated local API used by the reply
 * card and the right-sidebar panel.
 *
 * @module dsh-emobile-desk
 */
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync, chmodSync } from 'node:fs'
import { dirname, join } from 'node:path'
import z from '@deepseek-ai/schemastery'
import {
  DeskError, resolveStateFile, createDeskStore, updateDraftTexts, markUncertainOutcome, imMarkRead, followRemove, issueUpdate,
} from './store.js'
import { createEmobileBridge } from './emobile.js'
import { createDeskTools, TOOL_NAMES } from './tools.js'
import { runDraftSend } from './sender.js'
import {
  IssueHoursError, IssueHoursStore, createIssueHoursTools, migrateLegacyLedgerSync, sumHours as sumHoursEntries,
} from './hours.js'

export const name = 'dsh-emobile-desk'
export const inject = ['tools', 'systemPrompt', 'sessions', 'agents']
export { TOOL_NAMES }

export const Config = z.object({
  emobileCliPath: z.string().default(''),
  stateFile: z.string().default(''),
  initialLookbackDays: z.number().default(3),
  maxMessagesPerCatchup: z.number().default(80),
  sendGapMs: z.number().default(600),
  guardModelSend: z.boolean().default(true),
  injectStylePrompt: z.boolean().default(true),
  watchEnabled: z.boolean().default(true),
  watchPollSec: z.number().default(20),
  hoursEnabled: z.boolean().default(true),
  hoursFile: z.string().default(''),
})

const ROUTE_BASE = '/api/emobile-desk'
const CSRF_HEADER = 'x-dsh-emobile-desk-csrf'
const MAX_BODY_BYTES = 262144

/** Validate and normalize plugin config, including programmatic mounts. */
export function resolveConfig(raw = {}) {
  const config = Config(raw === null || raw === undefined ? {} : raw)
  // Schemastery tolerates arbitrary values in some paths; clamp here.
  config.initialLookbackDays = Math.max(1, Math.min(30, Math.floor(Number(config.initialLookbackDays) || 3)))
  config.maxMessagesPerCatchup = Math.max(1, Math.min(300, Math.floor(Number(config.maxMessagesPerCatchup) || 80)))
  config.sendGapMs = Math.max(0, Math.min(5000, Math.floor(Number(config.sendGapMs) || 0)))
  config.emobileCliPath = String(config.emobileCliPath || '').trim()
  config.stateFile = String(config.stateFile || '').trim()
  config.guardModelSend = config.guardModelSend !== false
  config.injectStylePrompt = config.injectStylePrompt !== false
  config.watchEnabled = config.watchEnabled !== false
  config.watchPollSec = Math.max(10, Math.min(300, Math.floor(Number(config.watchPollSec) || 20)))
  config.hoursEnabled = config.hoursEnabled !== false
  config.hoursFile = String(config.hoursFile || '').trim()
  return config
}

function profileDirOf(ctx) {
  try {
    const profile = typeof ctx.get === 'function' ? ctx.get('profileContext') : ctx.profileContext
    return typeof profile?.dir === 'string' && profile.dir.trim() !== '' ? profile.dir : undefined
  } catch { return undefined }
}

export function buildPromptText(state, config = {}) {
  const lines = []
  lines.push('## e-mobile 跟进台（dsh-emobile-desk）')
  lines.push('MCP 的 emobile_* 工具继续负责底层读写（读指定时间窗、看截图、展开转发记录、搜索、查联系人）。跟进台工具在此之上记住关注对象、已读水位、待处理事项、风格档案与回复草稿：')
  lines.push('- emobile_desk_status：查看关注列表、未解决事项、草稿摘要与桥状态。开始跟进时先查。')
  lines.push('- emobile_desk_follow：关注 / 取消关注会话（key 用稳定键：单聊 uid:<uid>；群聊 group_id）。')
  lines.push('- emobile_desk_catchup：按已读水位增量拉取关注会话的新消息（一次调用返回结构化新消息与水位）。')
  lines.push('- emobile_desk_issues：登记 / 更新待处理事项（pending-reply 待回复、waiting-feedback 等待反馈、resolved 已解决）。')
  lines.push('- emobile_desk_style：读取 / 保存用户的说话风格档案（自动注入本提示）。')
  lines.push('- emobile_desk_reply_card：生成对话内回复卡片；用户在卡片里直接编辑每条文案并点击「发送」。')
  lines.push('规则：')
  lines.push('1. 用户说「看看最新消息 / 有什么新消息」：先 emobile_desk_catchup（可先 status 看水位），需要看截图、转发记录、更早上下文或搜索时继续用 emobile MCP 工具补。不要把整段聊天原文复述给用户，先归纳新增问题与变化。')
  lines.push('2. 用户说「拟一下 / 怎么回复」：保持已有风格档案的口吻与分条习惯；如需更新风格，用 emobile_get_style 采集素材后用 emobile_desk_style 保存。最终文案必须通过 emobile_desk_reply_card 交付（一条消息一个 item），并简短提示用户在卡片里编辑或点击发送。')
  lines.push('3. 不要调用 mcp__emobile__emobile_send_message（以及 forward/recall 等写工具，都会被守卫拒绝）；发送只能由用户在 e-mobile 消息页的输入框或回复卡片里完成。用户说「发送」时，请让其在卡片/消息页确认。')
  lines.push('4. 收到新消息或用户反馈后，用 emobile_desk_issues 维护事项状态；已解决的要标 resolved。')
  lines.push('5. 首次跟进某个私聊 / 群但不知道 key 时，用 emobile_list_sessions 或 emobile_lookup_contacts 查稳定键，再用 emobile_desk_follow 关注。')
  const follows = state.follows || []
  if (follows.length) {
    const shown = follows.slice(0, 12).map((f) => f.name + '(' + f.key + (f.jiraKey ? ' · ' + f.jiraKey : '') + ')').join('；')
    lines.push('当前已关注会话（' + follows.length + '）：' + shown + (follows.length > 12 ? ' 等' : ''))
  } else {
    lines.push('当前还没有关注任何会话。')
  }
  const openIssues = (state.issues || []).filter((issue) => issue.status !== 'resolved')
  if (openIssues.length) {
    lines.push('当前未解决事项（' + openIssues.length + '）：' + openIssues.slice(0, 12).map((issue) => '[' + issue.status + '] ' + issue.title + (issue.id ? ' <' + issue.id + '>' : '')).join('；') + (openIssues.length > 12 ? ' 等' : ''))
  }
  const styleText = state.style && typeof state.style.text === 'string' ? state.style.text.trim() : ''
  if (styleText) {
    lines.push('用户 e-mobile 说话风格档案（拟回复时必须遵循）：')
    lines.push(styleText)
  } else {
    lines.push('风格档案尚未保存：拟回复前先用 emobile_get_style 采集素材（必要时读用户的历史发言），归纳成可复用规则后用 emobile_desk_style 保存。')
  }
  if (config.guardModelSend !== false) {
    lines.push('发送守卫已开启：模型直接调用 emobile_send_message 会被拒绝；请始终通过 emobile_desk_reply_card 交付给用户确认。')
  }
  return lines.join('\n')
}

function readJsonBody(req, limit = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    let settled = false
    const fail = (error) => { if (settled) return; settled = true; reject(error) }
    req.on('data', (chunk) => {
      if (settled) return
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      size += buf.length
      if (size > limit) { fail(new DeskError('VALIDATION_ERROR', '请求体过大')); try { req.destroy?.() } catch {}; return }
      chunks.push(buf)
    })
    req.on('end', () => {
      if (settled) return
      settled = true
      const body = Buffer.concat(chunks).toString('utf8')
      if (body.trim() === '') { resolve({}); return }
      try { resolve(JSON.parse(body)) } catch { reject(new DeskError('VALIDATION_ERROR', '请求体不是有效 JSON')) }
    })
    req.on('error', () => fail(new DeskError('VALIDATION_ERROR', '读取请求体失败')))
  })
}

function readRawBody(req, limit = 26 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    let settled = false
    const fail = (error) => { if (settled) return; settled = true; reject(error) }
    req.on('data', (chunk) => {
      if (settled) return
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      size += buf.length
      if (size > limit) {
        fail(new DeskError('VALIDATION_ERROR', '文件过大（上限 ' + Math.floor(limit / 1024 / 1024) + 'MB）'))
        try { req.destroy?.() } catch {}
        return
      }
      chunks.push(buf)
    })
    req.on('end', () => { if (settled) return; settled = true; resolve(Buffer.concat(chunks)) })
    req.on('error', () => fail(new DeskError('VALIDATION_ERROR', '读取请求体失败')))
  })
}

function publicDraft(draft) {
  return {
    id: draft.id,
    sessionId: draft.sessionId,
    turn: draft.turn,
    targetKey: draft.targetKey,
    targetName: draft.targetName,
    targetKind: draft.targetKind,
    jiraKey: draft.jiraKey,
    note: draft.note,
    replyToMsgid: draft.replyToMsgid,
    state: draft.state,
    version: draft.version,
    createdAt: draft.createdAt,
    updatedAt: draft.updatedAt,
    items: draft.items.map((item) => ({
      id: item.id,
      text: item.text,
      status: item.status,
      uncertain: item.uncertain,
      error: item.error,
      attempts: item.attempts,
      sentAt: item.sentAt,
      cliMsgId: item.cliMsgId,
    })),
  }
}

function publicState(store, bridge) {
  const state = store.snapshot()
  return {
    revision: state.revision,
    updatedAt: state.updatedAt,
    follows: state.follows.map((follow) => ({
      id: follow.id,
      key: follow.key,
      name: follow.name,
      kind: follow.kind,
      jiraKey: follow.jiraKey,
      label: follow.label,
      watermark: follow.watermark ? { ts: follow.watermark.ts } : null,
      lastSyncedAt: follow.lastSyncedAt || 0,
      addedAt: follow.addedAt || 0,
    })),
    issues: state.issues.map((issue) => ({
      id: issue.id,
      title: issue.title,
      status: issue.status,
      jiraKey: issue.jiraKey,
      note: issue.note,
      sourceKey: issue.sourceKey || '',
      sourceMsgid: issue.sourceMsgid || '',
      updatedAt: issue.updatedAt || 0,
    })),
    drafts: state.drafts.map(publicDraft),
    style: { saved: state.style.text.trim() !== '', updatedAt: state.style.updatedAt || 0 },
    bridge: bridge.status(),
  }
}

function errorStatus(error) {
  const code = error instanceof DeskError ? error.code : 'INTERNAL'
  if (code === 'NOT_FOUND') return 404
  if (code === 'VALIDATION_ERROR') return 400
  if (code === 'FORBIDDEN') return 403
  if (code === 'DRAFT_SUPERSEDED' || code === 'DRAFT_SENDING' || code === 'DRAFT_SENT' || code === 'DRAFT_UNCERTAIN' || code === 'DRAFT_SENT_ITEM' || code === 'NOT_UNCERTAIN' || code === 'SEND_UNCERTAIN') return 409
  if (code === 'EMOBILE_UNAVAILABLE') return 503
  if (code === 'SEND_FAILED' || code === 'IM_FAILED') return 502
  return 500
}

export function apply(ctx, rawConfig) {
  console.log('[dsh-emobile-desk] plugin ready')
  const config = resolveConfig(rawConfig ?? {})
  const profileDir = profileDirOf(ctx)
  const stateFile = resolveStateFile(config, profileDir)
  const store = createDeskStore({ file: stateFile })
  const bridge = createEmobileBridge({ cliPath: config.emobileCliPath, logger: ctx.logger })
  const hoursFile = config.hoursFile || join(profileDir || dirname(stateFile), 'issue-hours.json')
  const hoursStore = config.hoursEnabled ? new IssueHoursStore(hoursFile) : null
  if (hoursStore) {
    try {
      const migrated = migrateLegacyLedgerSync({ targetFile: hoursFile, logger: ctx.logger })
      if (migrated.migrated) ctx.logger?.info?.('[dsh-emobile-desk] 工时记录迁移完成：' + migrated.entries + ' 条，合计 ' + migrated.totalHours + ' 工时')
    } catch (error) {
      ctx.logger?.warn?.('[dsh-emobile-desk] 工时记录迁移失败：' + String(error?.message || error))
    }
  }
  const currentTurns = new Map()
  const sendLocks = new Map()
  const csrfToken = randomUUID()

  ctx.effect(() => () => { try { bridge.dispose() } catch {} }, 'dsh-emobile-desk: emobile bridge')

  // Remember each session's active turn number so reply cards bind to a turn.
  ctx.on('session/event', (session, event) => {
    if (!event || event.type !== 'turn/start') return
    try {
      const id = session?.id ?? session?.header?.id
      if (id !== undefined && Number.isFinite(Number(event.data?.turn))) currentTurns.set(String(id), Number(event.data.turn))
      if (currentTurns.size > 500) {
        const first = currentTurns.keys().next().value
        if (first !== undefined) currentTurns.delete(first)
      }
    } catch {}
  })

  if (config.injectStylePrompt) {
    ctx.effect(() => ctx.systemPrompt.section({
      name: 'emobile-desk:workflow',
      order: 320,
      text: () => buildPromptText(store.snapshot(), config),
      interpolate: false,
      replacement: 'e-mobile 跟进台状态已更新。',
      retirement: 'e-mobile 跟进台已卸载，其流程与风格规则不再适用。',
    }), 'dsh-emobile-desk: workflow prompt')
  }

  if (hoursStore) {
    ctx.effect(() => ctx.systemPrompt.section({
      name: 'emobile-desk:hours',
      order: 321,
      text: [
        '## e-mobile 问题工时记录（issue_hours_*）',
        '当你在 DSH 中处理、排查或回复用户在 e-mobile 里被问到的问题时，完成后自动调用 issue_hours_save 记录一次，不要先询问用户；先调用 issue_hours_list 查看相关日期已有记录，同一问题带原 id 更新，避免重复新增。',
        'requester 只填实际找我的人名（群聊填 @你的那个人，私聊填对方姓名，不写公司或群名）；date 填对方第一次为这件事找我的上海本地日期 YYYY-MM-DD；summary 用一句不超过 100 字的中文摘要写清谁、哪个客户或系统、要解决什么问题；hours 按 1 工时 = 8 小时折算、保留一位小数（0.1 起，可超过 1），依据实际处理动作保守估算。',
        '保留用户人工修改的工时与摘要；仅当用户明确要求不记录、只是浏览消息或泛泛讨论、或没有实际处理时，才不记录。issue_hours_delete 仅在确认重复或记错时使用。',
      ].join('\n'),
      interpolate: false,
      replacement: 'e-mobile 工时记录规则已更新。',
      retirement: 'e-mobile 工时记录规则不再适用。',
    }), 'dsh-emobile-desk: hours prompt')
  }

  // currentTurns misses turns that started before the plugin loaded (e.g. HMR mid-turn);
  // fall back to the newest durable turn/start in the session log.
  const readTurn = (sessionId) => {
    const known = currentTurns.get(sessionId)
    if (Number.isFinite(Number(known))) return Number(known)
    try {
      const sessions = ctx.sessions || (ctx.get && ctx.get('sessions'))
      const agents = ctx.agents || (ctx.get && ctx.get('agents'))
      const session = sessions && typeof sessions.get === 'function' ? sessions.get(sessionId) : undefined
      if (!session) return undefined
      const boundary = agents && typeof agents.turnBoundaryOf === 'function' ? agents.turnBoundaryOf(session) : undefined
      if (boundary && Number.isFinite(Number(boundary.lastTurn))) return Number(boundary.lastTurn)
    } catch {}
    return undefined
  }

  const tools = createDeskTools({ store, bridge, config, currentTurns, readTurn })
  if (hoursStore) tools.push(...createIssueHoursTools(hoursStore))
  ctx.effect(() => {
    const disposers = tools.map((tool) => ctx.tools.register(tool))
    return () => {
      for (const dispose of [...disposers].reverse()) {
        try { if (typeof dispose === 'function') dispose() } catch {}
      }
    }
  }, 'dsh-emobile-desk: tools')

  if (config.guardModelSend) {
    ctx.effect(() => ctx.tools.guard((exec) => {
      const toolName = String(exec?.name ?? '')
      const blocked = ['emobile_send_message', 'emobile_forward_messages', 'emobile_recall_message']
        .some((suffix) => toolName === suffix || toolName.endsWith('__' + suffix))
      if (blocked) {
        return 'e-mobile 写操作已被发送守卫拦截：消息只能由用户在 DSH 的 e-mobile 消息页或回复卡片里确认后发送；模型不能直接发送、转发或撤回。'
      }
      return undefined
    }), 'dsh-emobile-desk: send guard')
  }

  const watchFile = stateFile ? join(dirname(stateFile), 'emobile-desk-watch.json') : ''
  const watchStore = (() => {
    const fresh = () => ({ version: 1, sessions: {}, stats: { polls: 0, events: 0, messages: 0 }, alerts: [], settings: { desktop: true }, startedAt: Date.now() })
    if (!watchFile || !existsSync(watchFile)) return fresh()
    try {
      const parsed = JSON.parse(readFileSync(watchFile, 'utf8'))
      if (!parsed || typeof parsed !== 'object') return fresh()
      return {
        ...fresh(),
        sessions: parsed.sessions && typeof parsed.sessions === 'object' ? parsed.sessions : {},
        stats: { polls: 0, events: 0, messages: 0, ...(parsed.stats && typeof parsed.stats === 'object' ? parsed.stats : {}) },
        alerts: Array.isArray(parsed.alerts) ? parsed.alerts.filter((entry) => entry && typeof entry.id === 'string' && typeof entry.session_key === 'string') : [],
        settings: { desktop: !(parsed.settings && parsed.settings.desktop === false) },
        startedAt: Number(parsed.startedAt) || Date.now(),
      }
    } catch { return fresh() }
  })()
  const watcher = { busy: false, lastPollAt: Number(watchStore.lastPollAt) || 0, lastError: '' }

  function persistWatch() {
    if (!watchFile) return
    try {
      mkdirSync(dirname(watchFile), { recursive: true })
      const out = {
        version: 1,
        sessions: watchStore.sessions,
        stats: watchStore.stats,
        alerts: watchStore.alerts.slice(0, 100),
        settings: watchStore.settings,
        lastPollAt: watcher.lastPollAt,
        startedAt: watchStore.startedAt,
      }
      const tmp = watchFile + '.tmp-' + process.pid
      writeFileSync(tmp, JSON.stringify(out, null, 1), { encoding: 'utf8', mode: 0o600 })
      renameSync(tmp, watchFile)
      try { chmodSync(watchFile, 0o600) } catch {}
    } catch (error) {
      try { ctx.logger?.warn?.('dsh-emobile-desk: 保存提醒状态失败：' + String(error?.message || error)) } catch {}
    }
  }

  async function pollWatch() {
    if (!config.watchEnabled) return { skipped: true, events: 0 }
    if (watcher.busy) return { skipped: true, events: 0 }
    watcher.busy = true
    try {
      const result = await bridge.pollNewMessages(watchStore, { cfg: { maxMessagesPerSession: 20 } })
      const events = Array.isArray(result?.events) ? result.events : []
      let added = 0
      for (const event of events) {
        if (!event || typeof event.id !== 'string' || typeof event.session_key !== 'string') continue
        if (watchStore.alerts.some((entry) => entry.id === event.id)) continue
        watchStore.alerts.unshift({ ...event, read: false, receivedAt: Date.now() })
        added++
      }
      if (watchStore.alerts.length > 100) watchStore.alerts.length = 100
      watcher.lastPollAt = Date.now()
      watcher.lastError = ''
      persistWatch()
      return { events: added }
    } catch (error) {
      watcher.lastError = String(error && error.message ? error.message : error)
      try { ctx.logger?.warn?.('dsh-emobile-desk: 监听轮询失败：' + watcher.lastError) } catch {}
      persistWatch()
      return { error: watcher.lastError, events: 0 }
    } finally {
      watcher.busy = false
    }
  }

  function publicNotify() {
    return {
      enabled: config.watchEnabled,
      polling: watcher.busy,
      pollSec: config.watchPollSec,
      lastPollAt: watcher.lastPollAt,
      lastError: watcher.lastError,
      desktop: watchStore.settings.desktop !== false,
      unreadCount: watchStore.alerts.filter((entry) => entry.read !== true).length,
      alerts: watchStore.alerts.slice(0, 50),
    }
  }

  if (config.watchEnabled) {
    ctx.effect(() => {
      let disposed = false
      const initial = setTimeout(() => { if (!disposed) void pollWatch() }, 5000)
      const timer = setInterval(() => { if (!disposed) void pollWatch() }, config.watchPollSec * 1000)
      return () => { disposed = true; clearTimeout(initial); clearInterval(timer) }
    }, 'dsh-emobile-desk: watcher')
  }

  async function sendDraftSafely({ draftId, items }) {
    if (sendLocks.has(draftId)) throw new DeskError('DRAFT_SENDING', '正在发送中，请稍候')
    const promise = runDraftSend({ store, bridge, draftId, items, config })
    sendLocks.set(draftId, promise)
    try { return await promise } finally { sendLocks.delete(draftId) }
  }

  // Local web API for the reply card and the right-sidebar panel. Owner-only,
  // same-origin + CSRF protected. Absent in headless compositions.
  if (typeof ctx.inject === 'function') {
    ctx.inject(['webServer'], (webCtx) => {
      webCtx.effect(() => {
        const disposers = []
        const sendJson = (res, status, body) => {
          if (res.writableEnded) return
          res.statusCode = status
          res.setHeader('content-type', 'application/json; charset=utf-8')
          res.setHeader('cache-control', 'no-store')
          res.end(JSON.stringify(body))
        }
        const isOwner = (peer) => peer?.principal?.kind === 'owner'
        const requireOwner = (peer, res) => {
          if (isOwner(peer)) return true
          sendJson(res, 403, { ok: false, error: { code: 'OWNER_REQUIRED', message: '需要 Owner 权限' } })
          return false
        }
        const sameOrigin = (req) => {
          const headers = req?.headers || {}
          const fetchSite = headers['sec-fetch-site']
          if (fetchSite !== undefined && fetchSite !== 'same-origin' && fetchSite !== 'none') return false
          const origin = headers.origin
          if (origin !== undefined) {
            try { if (new URL(origin).host !== headers.host) return false } catch { return false }
          }
          return true
        }
        const requireWriteSecurity = (req, res) => {
          if (!sameOrigin(req)) {
            sendJson(res, 403, { ok: false, error: { code: 'FORBIDDEN', message: '跨源写入已拒绝' } })
            return false
          }
          const token = req?.headers?.[CSRF_HEADER]
          if (typeof token !== 'string' || token !== csrfToken) {
            sendJson(res, 403, { ok: false, error: { code: 'FORBIDDEN', message: 'CSRF 校验失败' } })
            return false
          }
          return true
        }
        const wrap = (handler) => async (req, res, peer) => {
          try {
            if (!requireOwner(peer, res)) return
            await handler(req, res)
          } catch (error) {
            const code = error instanceof DeskError ? error.code : 'INTERNAL'
            const message = error instanceof DeskError ? error.message : (error instanceof Error ? error.message : String(error))
            if (!(error instanceof DeskError)) ctx.logger?.warn?.('dsh-emobile-desk: API failed: ' + message)
            if (!res.headersSent) sendJson(res, errorStatus(error), { ok: false, error: { code, message } })
            else if (!res.writableEnded) res.end()
          }
        }
        disposers.push(webCtx.webServer.register({
          kind: 'exact',
          path: ROUTE_BASE + '/state',
          auth: 'required',
          handler: wrap(async (req, res) => {
            if (req.method !== 'GET') { sendJson(res, 405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: '只允许 GET' } }); return }
            sendJson(res, 200, { ok: true, csrfToken, ...publicState(store, bridge) })
          }),
        }))
        disposers.push(webCtx.webServer.register({
          kind: 'exact',
          path: ROUTE_BASE + '/draft/update',
          auth: 'required',
          handler: wrap(async (req, res) => {
            if (req.method !== 'POST') { sendJson(res, 405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: '只允许 POST' } }); return }
            if (!requireWriteSecurity(req, res)) return
            const body = await readJsonBody(req)
            const draftId = typeof body.draftId === 'string' ? body.draftId : ''
            if (!draftId) throw new DeskError('VALIDATION_ERROR', '缺少 draftId')
            store.mutate((state) => updateDraftTexts(state, draftId, body.items, Date.now()))
            sendJson(res, 200, { ok: true, draft: publicDraft(store.getDraft(draftId)) })
          }),
        }))
        disposers.push(webCtx.webServer.register({
          kind: 'exact',
          path: ROUTE_BASE + '/draft/send',
          auth: 'required',
          handler: wrap(async (req, res) => {
            if (req.method !== 'POST') { sendJson(res, 405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: '只允许 POST' } }); return }
            if (!requireWriteSecurity(req, res)) return
            const body = await readJsonBody(req)
            const draftId = typeof body.draftId === 'string' ? body.draftId : ''
            if (!draftId) throw new DeskError('VALIDATION_ERROR', '缺少 draftId')
            const draft = await sendDraftSafely({ draftId, items: Array.isArray(body.items) ? body.items : undefined })
            sendJson(res, 200, { ok: true, draft: publicDraft(draft) })
          }),
        }))
        disposers.push(webCtx.webServer.register({
          kind: 'exact',
          path: ROUTE_BASE + '/draft/mark',
          auth: 'required',
          handler: wrap(async (req, res) => {
            if (req.method !== 'POST') { sendJson(res, 405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: '只允许 POST' } }); return }
            if (!requireWriteSecurity(req, res)) return
            const body = await readJsonBody(req)
            const draftId = typeof body.draftId === 'string' ? body.draftId : ''
            const itemId = typeof body.itemId === 'string' ? body.itemId : ''
            if (!draftId || !itemId) throw new DeskError('VALIDATION_ERROR', '缺少 draftId 或 itemId')
            store.mutate((state) => markUncertainOutcome(state, draftId, itemId, body.outcome, Date.now()))
            sendJson(res, 200, { ok: true, draft: publicDraft(store.getDraft(draftId)) })
          }),
        }))
        disposers.push(webCtx.webServer.register({
          kind: 'exact',
          path: ROUTE_BASE + '/im/sessions',
          auth: 'required',
          handler: wrap(async (req, res) => {
            if (req.method !== 'GET') { sendJson(res, 405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: '只允许 GET' } }); return }
            let list
            try { list = await bridge.listSessions() } catch (error) { throw new DeskError('IM_FAILED', '读取会话列表失败：' + String(error?.message || error)) }
            const snapshot = store.snapshot()
            const imRead = snapshot.imRead || {}
            const followed = new Set(snapshot.follows.map((follow) => follow.key))
            const sessions = list.sessions.map((session) => {
              const read = session.readable && session.key ? imRead[session.key] : undefined
              const localUnread = session.readable
                ? (read ? session.lastActivity > read.ts : session.unread > 0)
                : session.unread > 0
              return { ...session, followed: session.key ? followed.has(session.key) : false, readAt: read ? read.ts : 0, localUnread }
            })
            sendJson(res, 200, { ok: true, sessions, updatedAt: Date.now(), bridge: bridge.status() })
          }),
        }))
        disposers.push(webCtx.webServer.register({
          kind: 'exact',
          path: ROUTE_BASE + '/im/messages',
          auth: 'required',
          handler: wrap(async (req, res) => {
            if (req.method !== 'GET') { sendJson(res, 405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: '只允许 GET' } }); return }
            const url = new URL(req.url || '/', 'http://localhost')
            const key = String(url.searchParams.get('key') || '').trim()
            if (!key) throw new DeskError('VALIDATION_ERROR', '缺少 key')
            const sinceTs = Number(url.searchParams.get('sinceTs') || 0)
            const before = String(url.searchParams.get('before') || '')
            const limit = Number(url.searchParams.get('limit') || 40)
            let data
            try {
              data = await bridge.fetchChat({
                key,
                sinceSec: Number.isFinite(sinceTs) && sinceTs > 0 ? sinceTs : undefined,
                beforeMsgid: before || undefined,
                maxNum: limit,
              })
            } catch (error) { throw new DeskError('IM_FAILED', '读取消息失败：' + String(error?.message || error)) }
            sendJson(res, 200, { ok: true, key, target: data.target, messages: data.messages, hasMore: data.hasMore === true, skipped: data.skipped })
          }),
        }))
        disposers.push(webCtx.webServer.register({
          kind: 'exact',
          path: ROUTE_BASE + '/im/send',
          auth: 'required',
          handler: wrap(async (req, res) => {
            if (req.method !== 'POST') { sendJson(res, 405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: '只允许 POST' } }); return }
            if (!requireWriteSecurity(req, res)) return
            const body = await readJsonBody(req)
            const key = typeof body.key === 'string' ? body.key.trim() : ''
            const text = typeof body.text === 'string' ? body.text : ''
            if (!key) throw new DeskError('VALIDATION_ERROR', '缺少会话 key')
            if (text.trim() === '') throw new DeskError('VALIDATION_ERROR', '消息内容不能为空')
            if (text.length > 4000) throw new DeskError('VALIDATION_ERROR', '消息内容过长（上限 4000 字符）')
            const rawClientId = typeof body.clientId === 'string' ? body.clientId.trim() : ''
            const clientId = /^[A-Za-z0-9_-]{6,80}$/.test(rawClientId) ? rawClientId : randomUUID()
            const replyToMsgid = typeof body.replyToMsgid === 'string' ? body.replyToMsgid.trim() : ''
            const replyMode = body.replyMode === 'quote' ? 'quote' : 'reply'
            const mentions = Array.isArray(body.mentions) ? body.mentions.map(String).map((m) => m.trim()).filter(Boolean).slice(0, 30) : []
            const options = {}
            if (replyToMsgid) { options.replyToMsgid = replyToMsgid; options.replyMode = replyMode }
            if (mentions.length) options.mentions = mentions
            let result
            try {
              result = await bridge.sendText(key, text, 'im-' + key + '-' + clientId, options)
            } catch (error) {
              if (error && error.mayHaveSent === true) {
                throw new DeskError('SEND_UNCERTAIN', '发送结果不确定：消息可能已送达，请刷新确认后再决定是否重发。')
              }
              throw new DeskError('SEND_FAILED', '发送失败：' + String(error?.message || error))
            }
            sendJson(res, 200, { ok: true, result })
          }),
        }))
        disposers.push(webCtx.webServer.register({
          kind: 'exact',
          path: ROUTE_BASE + '/im/read',
          auth: 'required',
          handler: wrap(async (req, res) => {
            if (req.method !== 'POST') { sendJson(res, 405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: '只允许 POST' } }); return }
            if (!requireWriteSecurity(req, res)) return
            const body = await readJsonBody(req)
            const key = typeof body.key === 'string' ? body.key.trim() : ''
            const ts = Number(body.ts)
            if (!key) throw new DeskError('VALIDATION_ERROR', '缺少会话 key')
            if (!Number.isFinite(ts) || ts < 0) throw new DeskError('VALIDATION_ERROR', 'ts 无效')
            const msgids = Array.isArray(body.msgids) ? body.msgids.map(String) : []
            const out = store.mutate((state) => imMarkRead(state, key, ts, msgids, Date.now()))
            sendJson(res, 200, { ok: true, read: out.read })
          }),
        }))
        disposers.push(webCtx.webServer.register({
          kind: 'exact',
          path: ROUTE_BASE + '/im/members',
          auth: 'required',
          handler: wrap(async (req, res) => {
            if (req.method !== 'GET') { sendJson(res, 405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: '只允许 GET' } }); return }
            const url = new URL(req.url || '/', 'http://localhost')
            const key = String(url.searchParams.get('key') || '').trim()
            if (!key) throw new DeskError('VALIDATION_ERROR', '缺少会话 key')
            let members = []
            try { members = await bridge.groupMembers(key) } catch (error) { throw new DeskError('IM_FAILED', '读取群成员失败：' + String(error?.message || error)) }
            sendJson(res, 200, { ok: true, members })
          }),
        }))
        disposers.push(webCtx.webServer.register({
          kind: 'exact',
          path: ROUTE_BASE + '/im/forward',
          auth: 'required',
          handler: wrap(async (req, res) => {
            if (req.method !== 'POST') { sendJson(res, 405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: '只允许 POST' } }); return }
            if (!requireWriteSecurity(req, res)) return
            const body = await readJsonBody(req)
            const fromKey = typeof body.fromKey === 'string' ? body.fromKey.trim() : ''
            const toKey = typeof body.toKey === 'string' ? body.toKey.trim() : ''
            const msgid = typeof body.msgid === 'string' ? body.msgid.trim() : ''
            if (!fromKey || !toKey || !msgid) throw new DeskError('VALIDATION_ERROR', '缺少 fromKey / toKey / msgid')
            let result
            try { result = await bridge.forwardMessage({ fromKey, toKey, msgid }) } catch (error) { throw new DeskError('SEND_FAILED', '转发失败：' + String(error?.message || error)) }
            sendJson(res, 200, { ok: true, result })
          }),
        }))
        disposers.push(webCtx.webServer.register({
          kind: 'exact',
          path: ROUTE_BASE + '/follow/issue',
          auth: 'required',
          handler: wrap(async (req, res) => {
            if (req.method !== 'POST') { sendJson(res, 405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: '只允许 POST' } }); return }
            if (!requireWriteSecurity(req, res)) return
            const body = await readJsonBody(req)
            const issueId = typeof body.issueId === 'string' ? body.issueId : ''
            const status = typeof body.status === 'string' ? body.status : ''
            if (!issueId || !status) throw new DeskError('VALIDATION_ERROR', '缺少 issueId 或 status')
            const out = store.mutate((state) => issueUpdate(state, { issueId, status }, Date.now()))
            sendJson(res, 200, { ok: true, issue: out.issue })
          }),
        }))
        disposers.push(webCtx.webServer.register({
          kind: 'exact',
          path: ROUTE_BASE + '/follow/remove',
          auth: 'required',
          handler: wrap(async (req, res) => {
            if (req.method !== 'POST') { sendJson(res, 405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: '只允许 POST' } }); return }
            if (!requireWriteSecurity(req, res)) return
            const body = await readJsonBody(req)
            const key = typeof body.key === 'string' ? body.key.trim() : ''
            const followId = typeof body.followId === 'string' ? body.followId.trim() : ''
            if (!key && !followId) throw new DeskError('VALIDATION_ERROR', '缺少 key 或 followId')
            const out = store.mutate((state) => followRemove(state, { ...(key ? { key } : {}), ...(followId ? { followId } : {}) }, Date.now()))
            sendJson(res, 200, { ok: true, removed: out.removed })
          }),
        }))
        disposers.push(webCtx.webServer.register({
          kind: 'exact',
          path: ROUTE_BASE + '/im/recall',
          auth: 'required',
          handler: wrap(async (req, res) => {
            if (req.method !== 'POST') { sendJson(res, 405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: '只允许 POST' } }); return }
            if (!requireWriteSecurity(req, res)) return
            const body = await readJsonBody(req)
            const key = typeof body.key === 'string' ? body.key.trim() : ''
            const msgid = typeof body.msgid === 'string' ? body.msgid.trim() : ''
            if (!key || !msgid) throw new DeskError('VALIDATION_ERROR', '缺少 key 或 msgid')
            let result
            try { result = await bridge.recallMessage({ key, msgid }) } catch (error) { throw new DeskError('SEND_FAILED', '撤回失败：' + String(error?.message || error)) }
            sendJson(res, 200, { ok: true, result })
          }),
        }))
        disposers.push(webCtx.webServer.register({
          kind: 'exact',
          path: ROUTE_BASE + '/im/search',
          auth: 'required',
          handler: wrap(async (req, res) => {
            if (req.method !== 'GET') { sendJson(res, 405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: '只允许 GET' } }); return }
            const url = new URL(req.url || '/', 'http://localhost')
            const q = String(url.searchParams.get('q') || '').trim()
            if (!q) throw new DeskError('VALIDATION_ERROR', '缺少搜索关键词 q')
            const key = String(url.searchParams.get('key') || '').trim()
            const limit = Number(url.searchParams.get('limit') || 50)
            const days = Number(url.searchParams.get('days') || 30)
            let data
            try { data = await bridge.searchMessages({ keyword: q, ...(key ? { key } : {}), limit, days }) } catch (error) { throw new DeskError('IM_FAILED', '搜索消息失败：' + String(error?.message || error)) }
            sendJson(res, 200, { ok: true, ...data })
          }),
        }))
        disposers.push(webCtx.webServer.register({
          kind: 'exact',
          path: ROUTE_BASE + '/im/contacts',
          auth: 'required',
          handler: wrap(async (req, res) => {
            if (req.method !== 'GET') { sendJson(res, 405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: '只允许 GET' } }); return }
            const url = new URL(req.url || '/', 'http://localhost')
            const q = String(url.searchParams.get('q') || '').trim()
            if (!q) throw new DeskError('VALIDATION_ERROR', '缺少搜索关键词 q')
            const limit = Number(url.searchParams.get('limit') || 20)
            const online = url.searchParams.get('online') === '1'
            let data
            try { data = await bridge.searchContacts({ keyword: q, limit, online }) } catch (error) { throw new DeskError('IM_FAILED', '搜索同事失败：' + String(error?.message || error)) }
            sendJson(res, 200, { ok: true, ...data })
          }),
        }))
        disposers.push(webCtx.webServer.register({
          kind: 'exact',
          path: ROUTE_BASE + '/flows',
          auth: 'required',
          handler: wrap(async (req, res) => {
            if (req.method !== 'GET') { sendJson(res, 405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: '只允许 GET' } }); return }
            const url = new URL(req.url || '/', 'http://localhost')
            const kind = String(url.searchParams.get('kind') || 'todo')
            const page = Number(url.searchParams.get('page') || 1)
            const limit = Number(url.searchParams.get('limit') || 20)
            const keyword = String(url.searchParams.get('keyword') || '').trim()
            let data
            try { data = await bridge.listFlows({ kind, page, limit, keyword }) } catch (error) { throw new DeskError('IM_FAILED', '读取流程列表失败：' + String(error?.message || error)) }
            sendJson(res, 200, { ok: true, ...data })
          }),
        }))
        disposers.push(webCtx.webServer.register({
          kind: 'exact',
          path: ROUTE_BASE + '/flow',
          auth: 'required',
          handler: wrap(async (req, res) => {
            if (req.method !== 'GET') { sendJson(res, 405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: '只允许 GET' } }); return }
            const url = new URL(req.url || '/', 'http://localhost')
            const requestId = String(url.searchParams.get('requestId') || '').trim()
            if (!requestId) throw new DeskError('VALIDATION_ERROR', '缺少 requestId')
            let info
            try { info = await bridge.getFlowDetail(requestId) } catch (error) { throw new DeskError('IM_FAILED', '读取流程详情失败：' + String(error?.message || error)) }
            sendJson(res, 200, { ok: true, flow: info })
          }),
        }))
        const mapHoursError = (error) => {
          if (error instanceof IssueHoursError) {
            if (error.code === 'issue-hours/not-found') return new DeskError('NOT_FOUND', '工时记录不存在（可能已在其他窗口删除）')
            if (error.code === 'issue-hours/validation' || error.code === 'issue-hours/bad-request') {
              const field = error.details && error.details.field ? String(error.details.field) + ' ' : ''
              const reason = error.details && error.details.reason ? String(error.details.reason) : String(error.message || '')
              return new DeskError('VALIDATION_ERROR', '工时记录参数无效：' + field + reason)
            }
            return new DeskError('HOURS_ERROR', String(error.message || '工时记录操作失败'))
          }
          return error
        }
        const hoursSnapshotJson = (snapshot) => ({
          revision: snapshot.revision,
          entries: snapshot.entries,
          count: snapshot.entries.length,
          totalHours: sumHoursEntries(snapshot.entries),
        })
        disposers.push(webCtx.webServer.register({
          kind: 'exact',
          path: ROUTE_BASE + '/hours',
          auth: 'required',
          handler: wrap(async (req, res) => {
            if (req.method !== 'GET') { sendJson(res, 405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: '只允许 GET' } }); return }
            if (!hoursStore) throw new DeskError('VALIDATION_ERROR', '工时记录已在配置中关闭')
            const url = new URL(req.url || '/', 'http://localhost')
            const from = String(url.searchParams.get('from') || '').trim()
            const to = String(url.searchParams.get('to') || '').trim()
            let snapshot
            try { snapshot = await hoursStore.snapshot() } catch (error) { throw mapHoursError(error) }
            const entries = (from || to)
              ? snapshot.entries.filter((entry) => (!from || entry.date >= from) && (!to || entry.date <= to))
              : snapshot.entries
            sendJson(res, 200, { ok: true, ...hoursSnapshotJson({ revision: snapshot.revision, entries }) })
          }),
        }))
        disposers.push(webCtx.webServer.register({
          kind: 'exact',
          path: ROUTE_BASE + '/hours/save',
          auth: 'required',
          handler: wrap(async (req, res) => {
            if (req.method !== 'POST') { sendJson(res, 405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: '只允许 POST' } }); return }
            if (!requireWriteSecurity(req, res)) return
            if (!hoursStore) throw new DeskError('VALIDATION_ERROR', '工时记录已在配置中关闭')
            const body = await readJsonBody(req)
            const payload = {}
            for (const key of ['id', 'requester', 'date', 'summary', 'hours']) {
              if (body && body[key] !== undefined) payload[key] = body[key]
            }
            let result
            try { result = await hoursStore.saveWithResult(payload) } catch (error) { throw mapHoursError(error) }
            sendJson(res, 200, {
              ok: true,
              entry: result.entry,
              created: result.created,
              changed: result.changed,
              ...hoursSnapshotJson(result.snapshot),
            })
          }),
        }))
        disposers.push(webCtx.webServer.register({
          kind: 'exact',
          path: ROUTE_BASE + '/hours/delete',
          auth: 'required',
          handler: wrap(async (req, res) => {
            if (req.method !== 'POST') { sendJson(res, 405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: '只允许 POST' } }); return }
            if (!requireWriteSecurity(req, res)) return
            if (!hoursStore) throw new DeskError('VALIDATION_ERROR', '工时记录已在配置中关闭')
            const body = await readJsonBody(req)
            let snapshot
            try { snapshot = await hoursStore.remove({ id: body && body.id }) } catch (error) { throw mapHoursError(error) }
            sendJson(res, 200, { ok: true, deletedId: String(body.id), ...hoursSnapshotJson(snapshot) })
          }),
        }))
        disposers.push(webCtx.webServer.register({
          kind: 'exact',
          path: ROUTE_BASE + '/notify',
          auth: 'required',
          handler: wrap(async (req, res) => {
            if (req.method !== 'GET') { sendJson(res, 405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: '只允许 GET' } }); return }
            sendJson(res, 200, { ok: true, ...publicNotify() })
          }),
        }))
        disposers.push(webCtx.webServer.register({
          kind: 'exact',
          path: ROUTE_BASE + '/notify/ack',
          auth: 'required',
          handler: wrap(async (req, res) => {
            if (req.method !== 'POST') { sendJson(res, 405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: '只允许 POST' } }); return }
            if (!requireWriteSecurity(req, res)) return
            const body = await readJsonBody(req)
            const ids = Array.isArray(body.ids) ? body.ids.map(String) : null
            let changed = 0
            for (const alert of watchStore.alerts) {
              if (alert.read === true) continue
              if (ids && !ids.includes(String(alert.id))) continue
              alert.read = true
              changed++
            }
            persistWatch()
            sendJson(res, 200, { ok: true, changed, ...publicNotify() })
          }),
        }))
        disposers.push(webCtx.webServer.register({
          kind: 'exact',
          path: ROUTE_BASE + '/notify/settings',
          auth: 'required',
          handler: wrap(async (req, res) => {
            if (req.method !== 'POST') { sendJson(res, 405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: '只允许 POST' } }); return }
            if (!requireWriteSecurity(req, res)) return
            const body = await readJsonBody(req)
            if (typeof body.desktop === 'boolean') watchStore.settings.desktop = body.desktop
            persistWatch()
            sendJson(res, 200, { ok: true, ...publicNotify() })
          }),
        }))
        disposers.push(webCtx.webServer.register({
          kind: 'exact',
          path: ROUTE_BASE + '/notify/poll',
          auth: 'required',
          handler: wrap(async (req, res) => {
            if (req.method !== 'POST') { sendJson(res, 405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: '只允许 POST' } }); return }
            if (!requireWriteSecurity(req, res)) return
            await pollWatch()
            sendJson(res, 200, { ok: true, ...publicNotify() })
          }),
        }))
        disposers.push(webCtx.webServer.register({
          kind: 'exact',
          path: ROUTE_BASE + '/im/media',
          auth: 'required',
          handler: wrap(async (req, res) => {
            if (req.method !== 'GET') { sendJson(res, 405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: '只允许 GET' } }); return }
            const url = new URL(req.url || '/', 'http://localhost')
            const key = String(url.searchParams.get('key') || '')
            const msgid = String(url.searchParams.get('msgid') || '')
            const fileid = String(url.searchParams.get('fileid') || '')
            const thumb = url.searchParams.get('thumb') === '1'
            const name = String(url.searchParams.get('name') || 'file')
            let got
            try { got = await bridge.downloadMedia({ key, msgid, fileid, thumb }) } catch (error) { throw new DeskError('IM_FAILED', '下载附件失败：' + String(error?.message || error)) }
            const ascii = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_')
            res.statusCode = 200
            res.setHeader('content-type', got.mime || 'application/octet-stream')
            res.setHeader('content-length', String(got.buf.length))
            res.setHeader('cache-control', 'private, max-age=300')
            res.setHeader('content-disposition', String(got.mime || '').startsWith('image/')
              ? 'inline; filename="' + ascii + '"'
              : 'attachment; filename="' + ascii + '"; filename*=UTF-8\'\'' + encodeURIComponent(name))
            res.end(got.buf)
          }),
        }))
        disposers.push(webCtx.webServer.register({
          kind: 'exact',
          path: ROUTE_BASE + '/im/send-media',
          auth: 'required',
          handler: wrap(async (req, res) => {
            if (req.method !== 'POST') { sendJson(res, 405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: '只允许 POST' } }); return }
            if (!requireWriteSecurity(req, res)) return
            const url = new URL(req.url || '/', 'http://localhost')
            const key = String(url.searchParams.get('key') || '').trim()
            const name = String(url.searchParams.get('name') || 'file').trim() || 'file'
            const clientIdRaw = String(url.searchParams.get('clientId') || '').trim()
            if (!key) throw new DeskError('VALIDATION_ERROR', '缺少会话 key')
            const buf = await readRawBody(req)
            if (!buf || !buf.length) throw new DeskError('VALIDATION_ERROR', '文件为空')
            const clientId = /^[A-Za-z0-9_-]{6,80}$/.test(clientIdRaw) ? clientIdRaw : randomUUID()
            let result
            try {
              result = await bridge.sendMedia({ key, buf, name, idempotencyKey: 'imfile-' + key + '-' + clientId })
            } catch (error) {
              if (error && error.mayHaveSent === true) throw new DeskError('SEND_UNCERTAIN', '发送结果不确定：附件可能已送达，请刷新确认后再决定是否重发。')
              throw new DeskError('SEND_FAILED', '附件发送失败：' + String(error?.message || error))
            }
            sendJson(res, 200, { ok: true, result })
          }),
        }))
        return () => {
          for (const dispose of disposers) { try { if (typeof dispose === 'function') dispose() } catch {} }
        }
      }, 'dsh-emobile-desk: HTTP API')
    })
  }
}
