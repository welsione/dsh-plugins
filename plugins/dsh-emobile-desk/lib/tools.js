/**
 * Agent-facing tools of dsh-emobile-desk. All state goes through the shared
 * desk store; reading messages and sending go through the emobile bridge.
 */
import { defineTool } from '@deepseek-ai/dsh-tools'
import {
  DeskError, ISSUE_STATUSES, followAdd, followRemove, planCatchup, issueAdd, issueUpdate, styleSave, createReplyDraft,
} from './store.js'

export const TOOL_NAMES = Object.freeze({
  status: 'emobile_desk_status',
  follow: 'emobile_desk_follow',
  catchup: 'emobile_desk_catchup',
  issues: 'emobile_desk_issues',
  style: 'emobile_desk_style',
  replyCard: 'emobile_desk_reply_card',
})

const jsonOutput = {
  schema: { type: 'json' },
  render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 1) }],
}

function isoAt(tsSeconds) {
  return Number.isFinite(Number(tsSeconds)) && Number(tsSeconds) > 0 ? new Date(Number(tsSeconds) * 1000).toISOString() : null
}

function followView(follow) {
  return {
    id: follow.id,
    key: follow.key,
    name: follow.name,
    kind: follow.kind,
    jiraKey: follow.jiraKey,
    label: follow.label,
    watermark: follow.watermark ? { ts: follow.watermark.ts, at: isoAt(follow.watermark.ts) } : null,
    lastSyncedAt: follow.lastSyncedAt || null,
    addedAt: follow.addedAt || null,
  }
}

function issueView(issue) {
  return {
    id: issue.id,
    title: issue.title,
    status: issue.status,
    jiraKey: issue.jiraKey,
    note: issue.note,
    sourceKey: issue.sourceKey,
    sourceMsgid: issue.sourceMsgid,
    createdAt: issue.createdAt || null,
    updatedAt: issue.updatedAt || null,
  }
}

function draftSummary(draft) {
  const items = draft.items
  return {
    id: draft.id,
    targetKey: draft.targetKey,
    targetName: draft.targetName,
    targetKind: draft.targetKind,
    jiraKey: draft.jiraKey,
    state: draft.state,
    version: draft.version,
    itemCount: items.length,
    sentCount: items.filter((item) => item.status === 'sent').length,
    failedCount: items.filter((item) => item.status === 'failed').length,
    uncertainCount: items.filter((item) => item.uncertain).length,
    updatedAt: draft.updatedAt || null,
  }
}

function fail(error) {
  if (error instanceof DeskError) return new Error(error.message)
  return error instanceof Error ? error : new Error(String(error))
}

export function createDeskTools({ store, bridge, config, currentTurns, readTurn }) {
  const statusTool = defineTool({
    name: TOOL_NAMES.status,
    description: '查看 e-mobile 跟进台状态：已关注会话与已读水位、待处理事项、回复草稿摘要、风格档案是否已保存、emobile-cli 桥是否可用。跟进任务开始时先调用它。',
    parameters: {},
    output: jsonOutput,
    async execute() {
      const state = store.snapshot()
      return {
        follows: state.follows.map(followView),
        openIssues: state.issues.filter((issue) => issue.status !== 'resolved').map(issueView),
        resolvedIssueCount: state.issues.filter((issue) => issue.status === 'resolved').length,
        drafts: state.drafts.slice(-8).map(draftSummary),
        style: { saved: state.style.text.trim() !== '', updatedAt: state.style.updatedAt || null },
        emobile: bridge.status(),
      }
    },
  })

  const followTool = defineTool({
    name: TOOL_NAMES.follow,
    description: '管理已关注会话（关注 / 取消关注 / 查看）。关注后 emobile_desk_catchup 才能按水位增量读取这些会话的新消息。key 必须是稳定键：单聊 uid:<对端uid>，群聊 group_id。',
    parameters: {
      action: { type: 'string', required: true, enum: ['list', 'add', 'remove'], description: 'list 查看；add 关注（重复添加会更新名称/Jira 号）；remove 取消关注' },
      key: { type: 'string', description: '会话稳定键：单聊 uid:<uid>，群聊 group_id' },
      name: { type: 'string', description: '会话显示名（群名或联系人名）；add 时省略会尝试通过 emobile-cli 解析' },
      kind: { type: 'string', enum: ['private', 'group'], description: '可省略：以 uid: 开头视为私聊，纯数字视为群聊' },
      jiraKey: { type: 'string', description: '关联的 Jira 单号，如 CLOUD-15492' },
      label: { type: 'string', description: '备注标签' },
      followId: { type: 'string', description: 'remove 时用关注项 id 指定' },
    },
    output: jsonOutput,
    async execute(args) {
      try {
        if (args.action === 'list') {
          const state = store.snapshot()
          return { follows: state.follows.map(followView) }
        }
        if (args.action === 'add') {
          const key = String(args.key ?? '').trim()
          if (!key) throw new DeskError('VALIDATION_ERROR', 'add 需要 key（单聊 uid:<uid>，群聊 group_id）')
          let name = typeof args.name === 'string' ? args.name.trim() : ''
          let kind = args.kind === 'group' || args.kind === 'private' ? args.kind : undefined
          if ((!name || !kind) && bridge.status().available) {
            try {
              const info = await bridge.describe(key)
              if (!name && info && info.name) name = info.name
              if (!kind && info && info.kind) kind = info.kind
            } catch {}
          }
          const out = store.mutate((state) => followAdd(state, {
            key,
            ...(name ? { name } : {}),
            ...(kind ? { kind } : {}),
            ...(typeof args.jiraKey === 'string' ? { jiraKey: args.jiraKey } : {}),
            ...(typeof args.label === 'string' ? { label: args.label } : {}),
          }, Date.now()))
          return { ok: true, created: out.created, follow: followView(out.follow) }
        }
        if (args.action === 'remove') {
          if (!args.followId && !args.key) throw new DeskError('VALIDATION_ERROR', 'remove 需要 followId 或 key')
          const out = store.mutate((state) => followRemove(state, {
            ...(args.followId ? { followId: args.followId } : {}),
            ...(args.key ? { key: args.key } : {}),
          }, Date.now()))
          return { ok: true, removed: followView(out.removed) }
        }
        throw new DeskError('VALIDATION_ERROR', '未知的 action：' + String(args.action))
      } catch (error) { throw fail(error) }
    },
  })

  const catchupTool = defineTool({
    name: TOOL_NAMES.catchup,
    description: '按已读水位增量拉取已关注会话的新消息（只读 e-mobile 消息，不推进客户端已读）。不指定 followId/key 时处理所有已关注会话。返回每个会话的新消息（msgid/时间/发送人/正文，含自己发的作为上下文）、新数量、是否还有更多、最新水位与告警；仅在分页完整时推进水位。',
    parameters: {
      followId: { type: 'string', description: '只处理这个关注项 id' },
      key: { type: 'string', description: '只处理这个会话稳定键（须已关注）' },
      days: { type: 'number', description: '按最近 N 天重看（忽略已读水位的时间起点，但仍按水位去重）；不传时首次拉取默认 config.initialLookbackDays 天' },
      limit: { type: 'number', description: '每个会话本次最多返回多少条新消息（默认 config.maxMessagesPerCatchup）' },
      advance: { type: 'boolean', description: '是否推进已读水位，默认 true；传 false 只预览' },
    },
    output: jsonOutput,
    async execute(args) {
      const advance = args.advance !== false
      let follows
      const state = store.snapshot()
      if (typeof args.followId === 'string' && args.followId.trim()) {
        const found = state.follows.find((f) => f.id === args.followId.trim())
        if (!found) throw new Error('没有找到该关注项：' + args.followId)
        follows = [found]
      } else if (typeof args.key === 'string' && args.key.trim()) {
        const found = state.follows.find((f) => f.key === args.key.trim())
        if (!found) throw new Error('该会话尚未关注，请先 emobile_desk_follow 添加：' + args.key)
        follows = [found]
      } else {
        follows = state.follows
      }
      const checkedAt = new Date().toISOString()
      if (!follows.length) {
        return { checkedAt, targets: [], summary: { targets: 0, newMessages: 0, hasMoreTargets: 0 }, hint: '还没有关注任何会话：先用 emobile_desk_follow 添加（key：单聊 uid:<uid>，群聊 group_id）' }
      }
      const nowSec = Math.floor(Date.now() / 1000)
      const lookbackDays = Math.max(1, Math.min(30, Number(args.days) || Number(config.initialLookbackDays) || 3))
      const limit = Math.max(1, Math.min(300, Number(args.limit) || Number(config.maxMessagesPerCatchup) || 80))
      const targets = []
      let newMessages = 0
      let hasMoreTargets = 0
      for (const follow of follows) {
        try {
          const sinceSec = Number(args.days) > 0 ? nowSec - Math.floor(Number(args.days) * 86400) : (follow.watermark ? follow.watermark.ts : nowSec - lookbackDays * 86400)
          const res = await bridge.fetchSince(follow.key, sinceSec, { maxPages: 40 })
          if (!res.ok) {
            targets.push({ followId: follow.id, key: follow.key, name: follow.name, error: String(res.error || '读取失败') })
            continue
          }
          let plan
          let watermark
          if (!advance) {
            const copy = structuredClone(follow)
            plan = planCatchup(copy, res.messages || [], { limit, scanComplete: res.scanComplete !== false, advance: false })
            watermark = copy.watermark
          } else {
            const out = store.mutate((s) => {
              const f = s.follows.find((x) => x.id === follow.id)
              if (!f) throw new DeskError('NOT_FOUND', '关注项已不存在：' + follow.name)
              if (res.target && res.target.name && res.target.name !== f.name) f.name = res.target.name
              const p = planCatchup(f, res.messages || [], { limit, scanComplete: res.scanComplete !== false, advance: true })
              return { plan: p, watermark: f.watermark }
            })
            plan = out.plan
            watermark = out.watermark
          }
          newMessages += plan.messages.length
          if (plan.hasMore) hasMoreTargets++
          const target = {
            followId: follow.id,
            key: follow.key,
            name: res.target?.name || follow.name,
            kind: follow.kind,
            newCount: plan.messages.length,
            totalFresh: plan.totalFresh,
            hasMore: plan.hasMore,
            advanced: plan.advanced,
            watermark: watermark ? { ts: watermark.ts, at: isoAt(watermark.ts) } : null,
            messages: plan.messages,
          }
          if (follow.jiraKey) target.jiraKey = follow.jiraKey
          if (res.skipped) target.skipped = String(res.skipped)
          if (plan.warning) target.warning = plan.warning
          targets.push(target)
        } catch (error) {
          targets.push({ followId: follow.id, key: follow.key, name: follow.name, error: String(error?.message || error) })
        }
      }
      return { checkedAt, targets, summary: { targets: follows.length, newMessages, hasMoreTargets } }
    },
  })

  const issuesTool = defineTool({
    name: TOOL_NAMES.issues,
    description: '登记、更新、查看 e-mobile 跟进中的待处理事项（不涉及具体消息正文）。状态：pending-reply 待回复、waiting-feedback 等待对方反馈、resolved 已解决。',
    parameters: {
      action: { type: 'string', required: true, enum: ['list', 'add', 'update'], description: '操作类型' },
      issueId: { type: 'string', description: 'update 时必填' },
      title: { type: 'string', description: '事项摘要（add 必填）' },
      status: { type: 'string', enum: ISSUE_STATUSES, description: '待回复 / 等待反馈 / 已解决' },
      jiraKey: { type: 'string', description: '关联 Jira 单号；list 时作为过滤条件' },
      note: { type: 'string', description: '备注 / 结论' },
      sourceKey: { type: 'string', description: '来源会话稳定键' },
      sourceMsgid: { type: 'string', description: '来源消息 msgid' },
      includeResolved: { type: 'boolean', description: 'list 时是否包含已解决（默认 false）' },
    },
    output: jsonOutput,
    async execute(args) {
      try {
        if (args.action === 'list') {
          const state = store.snapshot()
          const jira = typeof args.jiraKey === 'string' && args.jiraKey.trim() ? args.jiraKey.trim().toUpperCase() : ''
          const all = state.issues.filter((issue) => !jira || issue.jiraKey === jira)
          const counts = { 'pending-reply': 0, 'waiting-feedback': 0, 'resolved': 0 }
          for (const issue of all) counts[issue.status] = (counts[issue.status] || 0) + 1
          const list = all.filter((issue) => args.includeResolved === true || issue.status !== 'resolved').map(issueView)
          return { issues: list, counts, total: all.length }
        }
        if (args.action === 'add') {
          const out = store.mutate((state) => issueAdd(state, {
            title: args.title,
            ...(args.status ? { status: args.status } : {}),
            ...(typeof args.jiraKey === 'string' ? { jiraKey: args.jiraKey } : {}),
            ...(typeof args.note === 'string' ? { note: args.note } : {}),
            ...(typeof args.sourceKey === 'string' ? { sourceKey: args.sourceKey } : {}),
            ...(typeof args.sourceMsgid === 'string' ? { sourceMsgid: args.sourceMsgid } : {}),
          }, Date.now()))
          return { ok: true, issue: issueView(out.issue) }
        }
        if (args.action === 'update') {
          if (!args.issueId) throw new DeskError('VALIDATION_ERROR', 'update 需要 issueId')
          const out = store.mutate((state) => issueUpdate(state, {
            issueId: args.issueId,
            ...(args.title !== undefined ? { title: args.title } : {}),
            ...(args.status !== undefined ? { status: args.status } : {}),
            ...(args.jiraKey !== undefined ? { jiraKey: args.jiraKey } : {}),
            ...(args.note !== undefined ? { note: args.note } : {}),
            ...(args.sourceKey !== undefined ? { sourceKey: args.sourceKey } : {}),
            ...(args.sourceMsgid !== undefined ? { sourceMsgid: args.sourceMsgid } : {}),
          }, Date.now()))
          return { ok: true, issue: issueView(out.issue) }
        }
        throw new DeskError('VALIDATION_ERROR', '未知的 action：' + String(args.action))
      } catch (error) { throw fail(error) }
    },
  })

  const styleTool = defineTool({
    name: TOOL_NAMES.style,
    description: '读取或保存用户的 e-mobile 说话风格档案。风格档案会注入系统提示，拟回复时必须遵循；首次可用 MCP 工具 emobile_get_style 采集素材，再把归纳出的规则（句长、标点、表情、称呼、分条习惯、私聊/群聊差异）用本工具保存。',
    parameters: {
      action: { type: 'string', required: true, enum: ['get', 'save'], description: 'get 读取；save 保存（传空 text 可清空）' },
      text: { type: 'string', description: 'save 时必填：归纳好的风格规则文本（建议增量整理，不要照抄原话样本里的业务内容）' },
      note: { type: 'string', description: '可选备注（来源/时间）' },
    },
    output: jsonOutput,
    async execute(args) {
      try {
        if (args.action === 'get') {
          const state = store.snapshot()
          return { saved: state.style.text.trim() !== '', text: state.style.text, updatedAt: state.style.updatedAt || null }
        }
        if (args.action === 'save') {
          if (typeof args.text !== 'string') throw new DeskError('VALIDATION_ERROR', 'save 需要 text（字符串）')
          const out = store.mutate((state) => styleSave(state, { text: args.text }, Date.now()))
          return { ok: true, saved: out.style.text !== '', length: out.style.text.length, updatedAt: out.style.updatedAt }
        }
        throw new DeskError('VALIDATION_ERROR', '未知的 action：' + String(args.action))
      } catch (error) { throw fail(error) }
    },
  })

  const replyCardTool = defineTool({
    name: TOOL_NAMES.replyCard,
    description: '生成一张对话内回复卡片（用户可直接在卡片里编辑每条文案并点击「发送」）。拟定好的回复必须通过它交付：items 按发送顺序一条消息一项（1-10 条），不要拆成模型自述。同一会话旧的未完成卡片会被新卡片替代；不要调用 emobile_send_message（会被发送守卫拒绝）。',
    parameters: {
      target: { type: 'string', required: true, description: '已关注会话的 followId 或稳定 key（uid:<uid> / group_id）' },
      items: { type: 'array', required: true, items: { type: 'json' }, description: '按发送顺序排列的消息文案数组，每项是 { "text": "..." }，1-10 项' },
      jiraKey: { type: 'string', description: '关联 Jira 单号；省略则沿用关注项的' },
      note: { type: 'string', description: '给用户看的卡片说明（可选）' },
      replyToMsgid: { type: 'string', description: '可选：要回复的那条消息 msgid（仅作记录）' },
    },
    output: {
      schema: { type: 'json' },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
      presentationMeta: (_args, value) => ({ draftId: value.draftId, targetName: value.targetName, targetKind: value.targetKind }),
    },
    async execute(args, exec) {
      try {
        const state = store.snapshot()
        const selector = String(args.target ?? '').trim()
        if (!selector) throw new DeskError('VALIDATION_ERROR', 'target 不能为空')
        const follow = state.follows.find((f) => f.id === selector || f.key === selector)
        if (!follow) throw new DeskError('NOT_FOUND', '该会话还没有关注：' + selector + '；请先用 emobile_desk_follow 添加稳定键（单聊 uid:<uid>，群聊 group_id）')
        if (!Array.isArray(args.items)) throw new DeskError('VALIDATION_ERROR', 'items 必须是数组')
        const sessionId = exec && exec.agent && typeof exec.agent.id === 'string' ? exec.agent.id : null
        let turn = sessionId && currentTurns ? currentTurns.get(sessionId) : undefined
        if (sessionId && !Number.isFinite(Number(turn)) && typeof readTurn === 'function') {
          try { turn = readTurn(sessionId) } catch {}
        }
        const out = store.mutate((s) => createReplyDraft(s, {
          sessionId,
          turn: typeof turn === 'number' && Number.isFinite(turn) ? turn : null,
          targetKey: follow.key,
          targetName: follow.name,
          targetKind: follow.kind,
          jiraKey: typeof args.jiraKey === 'string' && args.jiraKey.trim() ? args.jiraKey.trim().toUpperCase() : follow.jiraKey,
          note: typeof args.note === 'string' ? args.note : '',
          replyToMsgid: typeof args.replyToMsgid === 'string' ? args.replyToMsgid : '',
          items: args.items,
        }, Date.now()))
        const draft = out.draft
        return {
          draftId: draft.id,
          turn: draft.turn,
          targetKey: draft.targetKey,
          targetName: draft.targetName,
          targetKind: draft.targetKind,
          jiraKey: draft.jiraKey,
          version: draft.version,
          state: draft.state,
          items: draft.items.map((item) => ({ id: item.id, text: item.text, status: item.status })),
          instruction: '回复卡片已显示在对话中。请让用户在卡片里直接编辑并点击「发送」；不要调用 emobile_send_message，也不要重复生成同一张卡片。',
        }
      } catch (error) { throw fail(error) }
    },
  })

  return [statusTool, followTool, catchupTool, issuesTool, styleTool, replyCardTool]
}
