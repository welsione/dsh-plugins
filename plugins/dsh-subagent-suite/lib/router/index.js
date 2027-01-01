/**
 * Generic dynamic subagent delegation router for DeepSeek Harness.
 *
 * @module dsh-subagent-router
 */

import { randomUUID } from 'node:crypto'
import z from '@deepseek-ai/schemastery'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { createUsageLedger, parseSettlementRecord, resolveUsageLedgerFile, USAGE_API_PATH } from './usage-ledger.js'
import { createRunTracker } from './run-tracker.js'
import {
  createRouterStore,
  BUILTIN_TASK_TYPE_IDS,
  RouterError,
  resolveStateFile,
  validateProviderName,
} from './router-store.js'

/** Plugin id used by the loader and diagnostics. */
export const name = 'subagent-router'
/** Services the plugin needs: subagents, model tools and the system prompt registry. */
export const inject = ['subagents', 'tools', 'systemPrompt']

const AGENT_MANAGEMENT_MODES = ['off', 'read', 'routes', 'manage']

/** Deployment settings. */
export const Config = z.object({
  usageLedgerFile: z.string().default(''),
  stateFile: z.string().default(''),
  agentRouterManagement: z.union([...AGENT_MANAGEMENT_MODES]).default('manage'),
  agentRouterAllowDelete: z.boolean().default(false),
})

const ROUTER_STATE_API_PATH = '/api/delegation-router/state'
const ROUTER_SETTINGS_API_PATH = '/api/delegation-router/settings'
const ROUTER_PREVIEW_API_PATH = '/api/delegation-router/preview'
const ROUTER_AGENTS_CHECK_API_PATH = '/api/delegation-router/agents/check'
const ROUTER_AGENTS_UPDATE_API_PATH = '/api/delegation-router/agents/update'
const CSRF_HEADER = 'x-dsh-router-csrf'
const AGENT_STATUS_UI = Object.freeze({
  disabled: { label: '已停用', badge: 'default' },
  unregistered: { label: '未注册', badge: 'warning' },
  unknown: { label: '状态未知', badge: 'default' },
  incompatible: { label: '不兼容', badge: 'error' },
  action_required: { label: '需用户操作', badge: 'warning' },
  not_ready: { label: '未就绪', badge: 'error' },
  ready: { label: '可用', badge: 'success' },
  unverified: { label: '已注册·待验证', badge: 'processing' },
})

/** Validate and normalize raw configuration, including programmatic mounts. */
export function resolveConfig(raw = {}) {
  const config = Config(raw === null || raw === undefined ? {} : raw)
  const resolved = {}
  resolved.usageLedgerFile = config.usageLedgerFile.trim()
  resolved.stateFile = config.stateFile.trim()
  resolved.agentRouterManagement = config.agentRouterManagement
  resolved.agentRouterAllowDelete = config.agentRouterAllowDelete === true
  return resolved
}

/** Build the short task label retained with the child. */
export function taskLabel(task) {
  const firstLine = task.split(/\r?\n/u, 1)[0].trim()
  if (firstLine === '') return 'Subagent task'
  return firstLine.length > 80 ? `${firstLine.slice(0, 77)}...` : firstLine
}

/** Unique, schema-valid execution child name independent of provider names and agent IDs. */
function childName() {
  return 'sa-' + randomUUID().slice(0, 8)
}

function sessionIdOf(agent) {
  try { const id = agent?.session?.id; return typeof id === 'string' ? id : undefined } catch { return undefined }
}

function formatClock(ms) {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return ''
  const date = new Date(ms)
  const pad = (value) => String(value).padStart(2, '0')
  return pad(date.getHours()) + ':' + pad(date.getMinutes())
}

function parseLimitWindows(limit) {
  const windows = []
  for (const [key, short, label, pattern] of [
    ['session', '5h', '5 小时窗口', /5h:(\d+(?:\.\d+)?)%/u],
    ['weekly', '7d', '7 天窗口', /7d:(\d+(?:\.\d+)?)%/u],
  ]) {
    const match = typeof limit === 'string' ? limit.match(pattern) : null
    if (match === null) continue
    const used = Number(match[1])
    if (!Number.isFinite(used)) continue
    const remaining = Math.max(0, Math.min(100, Math.round(100 - used)))
    windows.push({ key, label, short, remaining, usedPercent: used, note: '已用 ' + match[1] + '%', ...(remaining <= 10 ? { warn: true } : {}) })
  }
  return windows
}

function quotaViewFromWindows(windows, meta) {
  const list = Array.isArray(windows) ? windows : []
  const summary = list.map((w) => (w.short || w.label) + ' 剩余 ' + w.remaining + '%').join(' · ')
  const updatedAt = typeof meta.updatedAt === 'number' ? meta.updatedAt : undefined
  const detail = updatedAt !== undefined ? '更新 ' + formatClock(updatedAt) + ' · ' + (meta.sourceLabel || '') : (meta.detail || '')
  return { available: true, source: meta.source || 'none', sourceLabel: meta.sourceLabel || '', updatedAt, plan: meta.plan, windows: list, summary: meta.summary || summary, detail, warn: list.some((w) => w.warn === true || w.remaining <= 20), note: meta.note || '' }
}

function unreportedQuota(summary, detail, note = '') {
  return { available: false, source: 'none', sourceLabel: '', updatedAt: undefined, windows: [], summary, detail, warn: false, note }
}

function sortedTaskTypes(settings) {
  const types = Array.isArray(settings?.taskTypes) ? settings.taskTypes : []
  return [...types].sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || String(a.id).localeCompare(String(b.id)))
}

/** Group task definitions for the settings/route API. */
export function buildRouteGroups(settings) {
  const groups = Array.isArray(settings?.groups) ? settings.groups : []
  const byId = new Map(groups.map((group) => [group.id, group]))
  return sortedTaskTypes(settings).map((type) => ({
    key: type.id, label: type.label, hint: type.description || type.promptHint || '', types: [type.id],
    groupId: type.groupId, groupLabel: byId.get(type.groupId)?.label || type.groupId, builtin: BUILTIN_TASK_TYPE_IDS.includes(type.id),
  }))
}

function routePromptSummary(route, viewsById) {
  if (route === undefined || route === null) return ''
  const primary = route.primary === null ? undefined : viewsById.get(route.primary)
  const backup = route.backup === 'none' || route.backup === undefined ? undefined : viewsById.get(route.backup)
  if (primary?.routable === true) {
    return '首选 ' + route.primary + (backup?.routable === true ? '，备选 ' + route.backup : '，不设备选')
  }
  if (backup?.routable === true) {
    return '首选 ' + (route.primary === null ? '未配置' : route.primary) + ' 当前不可用，备选 ' + route.backup
  }
  return ''
}

function buildPromptText(settings, views = []) {
  const viewsById = new Map(views.map((view) => [view.id, view]))
  const lines = [
    '## 子代理委派',
    '当请求符合下列任务类型时，如果对应路由已启用且至少有一个可路由实例，请先调用 delegate 工具让子代理参与，不要自己先完成整个任务。',
    '按任务类型选择子代理（task_type 使用括号前的任务 ID 或查看 delegation_router_get）：',
  ]
  let any = false
  for (const type of sortedTaskTypes(settings)) {
    const route = settings.routes?.[type.id]
    if (route === undefined || route.enabled === false) continue
    const summary = routePromptSummary(route, viewsById)
    if (summary === '') continue
    const hint = [type.description, type.promptHint].filter((part) => typeof part === 'string' && part.trim() !== '').join('；')
    lines.push('- ' + type.label + ' [' + type.id + ']' + (hint === '' ? '' : '（' + hint + '）：') + summary)
    any = true
  }
  if (!any) return ''
  lines.push('先读必要上下文，再把目标、约束、验收标准写进 task；同一任务只派一次。')
  lines.push('只有 Router 在调用 startActivation 前的确定性预检失败时才会自动启用备选；一旦开始启动，任何失败都不得自动回退或自动重试，也不能由上层模型在同一轮自动补试；结果可能未知并可能已有副作用，需用户明确发起新请求。')
  lines.push('调用 delegate 后结束本轮并等待完成通知。简单明确的单点修改、补测试、改文档、格式化和小问答由主模型直接处理，无需委派；但涉及下一步规划、路线或优先级建议的请求属于规划类，不要当作简单小问答跳过。')
  return lines.join('\n')
}

function buildToolDescription() {
  return [
    '把任务委派给子智能体并按当前任务类型路由启动。默认按当前路由选首选；仅 Router 在调用 startActivation 前的预检失败（不存在、停用、未注册、不兼容）可按路由使用备选。已调用启动后的任何失败绝不自动回退或重试。',
    'task_type 必须是当前已启用的任务类型 ID；可参考系统提示中的「子代理委派」列表，或调用 delegation_router_get 查看当前任务类型、动态子智能体与路由。',
    '当请求属于方案设计、代码/设计评审、疑难排查、第二意见、摘要/提取/样板或其它已定义任务类型时优先调用；简单明确的单点修改、补测试、改文档和小问答由主模型直接完成。',
    '调用前先读必要上下文；task 必须是自包含的完整说明（目标、背景/关键文件、约束、验收标准和期望输出）。',
    'provider 可选：接受子智能体 ID，且只能选择当前任务路由中的主/备且在 Owner 授予 allowMainAgentRouting=true 的实例。',
    '子智能体实例可由主 Agent 在有管理权限时通过 delegation_agent_update 自动配置；本工具只负责按当前路由启动。',
    '调用后结束本轮并等待完成通知；同一任务不要重复启动，执行失败后不要自动补试。',
  ].join('\n')
}

const REMINDER_PATTERNS = Object.freeze({
  plan: /方案|规划|架构|选型|设计思路|拆解|路线图|计划|\bplan(?:ning)?\b|\barchitecture\b|\bdesign\b|\broadmap\b|\bproposal\b/iu,
  review: /评审|审查|\breview(?:ing)?\b|\baudit\b|代码检查|检查一下|看一下.*(?:问题|风险|代码|页面|设计)|分析.*(?:问题|代码|方案|页面|设计)|风险|sanity check/iu,
  hard_debug: /疑难|排查|根因|定位.*(?:问题|bug)|报错|异常|崩溃|不工作|错误|\bbug\b|\berror\b|\bexception\b|\bcrash\b|\bdebug(?:ging)?\b|\btroubleshoot(?:ing)?\b|\bflaky\b|\bregression\b/iu,
  second_opinion: /第二意见|另一种方案|另一个角度|交叉验证|再确认|second[- ]?opinion|cross[- ]?check|sanity check/iu,
  summarize: /摘要|总结|概括|\bsummarize\b|\bsummary\b/iu,
  extract: /提取|抽取|整理.*(?:日志|信息|要点)|\bextract(?:ion)?\b/iu,
  boilerplate: /样板|模板代码|脚手架|\bboilerplate\b|\bscaffold\b/iu,
})

function keywordMatches(keyword, text) {
  if (typeof keyword !== 'string' || keyword.trim() === '') return false
  const value = keyword.trim().toLowerCase()
  const haystack = text.toLowerCase()
  if (/^[a-z0-9 _-]+$/u.test(value)) {
    const escaped = value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
    return new RegExp('(?:^|[^a-z0-9])' + escaped + '(?:$|[^a-z0-9])', 'u').test(haystack)
  }
  return haystack.includes(value)
}

function directUserText(messages) {
  const texts = []
  for (const message of messages) {
    if (message?.source?.kind !== 'user') continue
    const blocks = typeof message.content === 'string' ? [{ type: 'text', text: message.content }] : (Array.isArray(message.content) ? message.content : [])
    const text = blocks.filter((block) => block?.type === 'text' && typeof block.text === 'string').map((block) => block.text).join('\n').trim()
    if (text === '' || text.startsWith('/')) continue
    texts.push(text)
  }
  return texts.join('\n').slice(0, 20000)
}

function matchReminderTypes(text, settings, views) {
  const viewsById = new Map(views.map((view) => [view.id, view]))
  const matched = []
  for (const type of sortedTaskTypes(settings)) {
    const route = settings.routes?.[type.id]
    if (route === undefined || route.enabled === false) continue
    if (routePromptSummary(route, viewsById) === '') continue
    const pattern = REMINDER_PATTERNS[type.id]
    if ((pattern !== undefined && pattern.test(text)) || (Array.isArray(type.keywords) && type.keywords.some((keyword) => keywordMatches(keyword, text)))) matched.push(type.id)
  }
  return matched
}

function buildReminderText(settings, matchedTypes, views) {
  const viewsById = new Map(views.map((view) => [view.id, view]))
  const typeById = new Map(sortedTaskTypes(settings).map((type) => [type.id, type]))
  const labels = [...new Set(matchedTypes.map((type) => typeById.get(type)?.label || type))]
  const mapping = [...new Set(matchedTypes.map((type) => {
    const route = settings.routes[type]
    const summary = routePromptSummary(route, viewsById)
    return summary === '' ? '' : (typeById.get(type)?.label || type) + ' → ' + summary
  }).filter((line) => line !== ''))]
  return [
    '<system-reminder>',
    '本轮请求看起来涉及可委派的子代理工作：' + labels.join('、') + '。',
    '如果确实适合委派，请先调用 delegate 工具再开始本任务（' + mapping.join('；') + '）；同一任务只派一次，调用后结束本轮等待结果。',
    '只允许在 Router 启动前预检失败时使用路由备选；已调用启动后的失败不要自动重试。',
    '如果只是简单问答或明确的单点修改，可以忽略本提醒直接完成。',
    '</system-reminder>',
  ].join('\n')
}

function createReminderMessage(settings, matchedTypes, views) {
  const typeById = new Map(sortedTaskTypes(settings).map((type) => [type.id, type]))
  const labels = [...new Set(matchedTypes.map((type) => typeById.get(type)?.label || type))]
  return createUserMessage({
    content: [{ type: 'text', text: buildReminderText(settings, matchedTypes, views) }],
    source: { kind: 'delegation-reminder', form: 'notice', summary: '委派提醒：' + labels.join(' / ') },
  })
}

function isRootSessionAgent(ctx, agent) {
  try {
    if (typeof ctx.subagents?.namesOf !== 'function') return true
    const names = ctx.subagents.namesOf(agent)
    return names === undefined || names.parent === undefined
  } catch { return false }
}

function toRecordView(entry, tasksById, viewsById) {
  const rawProvider = typeof entry.provider === 'string' ? entry.provider : undefined
  const agentId = typeof entry.agentId === 'string' ? entry.agentId : undefined
  const view = agentId === undefined ? undefined : viewsById.get(agentId)
  const task = typeof entry.taskId === 'string' ? tasksById.get(entry.taskId) : undefined
  const type = entry.taskType || task?.type || 'task'
  const failed = typeof entry.stopReason === 'string' && entry.stopReason !== '' && entry.stopReason !== 'completed'
  const status = failed ? 'failed' : entry.fallbackUsed ? 'fallback' : 'success'
  const source = entry.source || (typeof entry.taskId === 'string' ? 'router' : 'unassigned')
  const agentLabel = entry.agentDisplayName || view?.name || entry.providerName || '未归属'
  const providerName = entry.providerName || (entry.agentId !== undefined ? viewsById.get(entry.agentId)?.providerName : undefined)
  return {
    id: entry.id,
    task: entry.taskId || null,
    at: entry.at,
    title: entry.title || task?.title || '命令委派',
    type,
    typeLabel: entry.taskTypeLabel || task?.typeLabel || '',
    agentId: agentId || '',
    providerName: providerName || '',
    agentLabel,
    providerLabel: agentLabel,
    provider: rawProvider || providerName || agentId || 'unassigned',
    source,
    chain: entry.fallbackUsed ? '首选不可用 · 已启用备选' : (source === 'native' ? '原生工具' : source === 'unassigned' ? '未归属' : '首选'),
    child: entry.name || task?.attempts?.find((attempt) => attempt.id === entry.attemptId)?.childName || '',
    model: entry.model || '',
    total: entry.total,
    input: entry.input,
    cached: entry.cached,
    output: entry.output,
    reasoning: entry.reasoning ?? entry.thinking,
    context: entry.contextWindow,
    duration: entry.durationSeconds,
    status,
    quota: typeof entry.limit === 'string' && entry.limit !== '' ? entry.limit : '未上报',
    stopReason: typeof entry.stopReason === 'string' ? entry.stopReason : '',
    prompt: task?.prompt || '',
    attemptId: entry.attemptId,
    attemptNumber: entry.attemptNumber,
    fallbackUsed: Boolean(entry.fallbackUsed),
  }
}

function profileDirOf(ctx) {
  try {
    const profile = typeof ctx.get === 'function' ? ctx.get('profileContext') : ctx.profileContext
    return typeof profile?.dir === 'string' && profile.dir.trim() !== '' ? profile.dir : undefined
  } catch { return undefined }
}

function readJsonBody(req, limit = 65536) {
  return new Promise((resolve, reject) => {
    let body = ''
    let settled = false
    const fail = (error) => { if (settled) return; settled = true; reject(error) }
    req.on('data', (chunk) => {
      if (settled) return
      body += chunk
      if (body.length > limit) { fail(new Error('请求体过大')); try { req.destroy?.() } catch {} }
    })
    req.on('end', () => {
      if (settled) return
      settled = true
      if (body.trim() === '') { resolve({}); return }
      try { resolve(JSON.parse(body)) } catch { reject(new Error('请求体不是有效 JSON')) }
    })
    req.on('error', () => fail(new Error('读取请求体失败')))
  })
}

/** Mount the dynamic subagent delegation router plugin. */
export function apply(ctx, rawConfig) {
  const config = resolveConfig(rawConfig ?? {})
  const profileDir = profileDirOf(ctx)
  const unscopedState = profileDir === undefined && config.stateFile === ''
  const stateFile = resolveStateFile(config, profileDir)
  const usageFile = resolveUsageLedgerFile(config, profileDir)
  const usageReadOnly = profileDir === undefined && config.usageLedgerFile === ''
  const store = createRouterStore({
    file: stateFile,
    ...(unscopedState ? { readOnlyReason: '无法确定当前 profile 归属且未显式配置 stateFile；禁止回退到共享可写状态' } : {}),
    onError: (error) => {
      ctx.logger?.warn?.('dsh-subagent-router: router state unavailable (safe diagnostic)')
      try { console.warn?.('[dsh-subagent-router] state warning code=' + (error?.code || 'STATE_ERROR')) } catch {}
    },
  })
  const ledger = createUsageLedger({
    file: usageFile,
    readOnly: usageReadOnly,
    onError: () => { ctx.logger?.warn?.('dsh-subagent-router: usage ledger unavailable (safe diagnostic)') },
  })
  const lastSuccess = new Map()
  const lastStartFailure = new Map()
  const csrfToken = randomUUID()

  function providerStateFor(providerName) {
    try {
      const provider = ctx.subagents?.getProvider?.(providerName)
      if (provider === undefined) return { registration: 'unregistered', provider: undefined, compatible: false }
      const compatible = provider.continuable !== true && typeof provider.start === 'function'
      return { registration: 'registered', provider, compatible, ...(provider.continuable === true ? { continuable: true } : {}) }
    } catch {
      return { registration: 'unknown', provider: undefined, compatible: false }
    }
  }

  function providerLookupError(ps) {
    if (ps.registration === 'unknown') return new RouterError('PROVIDER_LOOKUP_FAILED', '暂时无法检查该 Provider 注册状态')
    if (ps.registration === 'unregistered') return new RouterError('PROVIDER_NOT_REGISTERED', 'Provider 尚未注册；请先在 DSH 插件管理中安装并启用对应插件')
    if (!ps.compatible) return ps.continuable ? new RouterError('UNSUPPORTED_CONTINUABLE_PROVIDER', '延续型 Provider（如 spawn/fork）不适用于一次性委派') : new RouterError('INCOMPATIBLE_PROVIDER', '该 Provider 缺少可调用的 start')
    return undefined
  }

  function assertBindableProvider(providerName) {
    validateProviderName(providerName)
    const ps = providerStateFor(providerName)
    const error = providerLookupError(ps)
    if (error !== undefined) throw error
    return ps
  }

  function preflightAgent(agent) {
    if (!agent.enabled) return { ok: false, code: 'AGENT_DISABLED', message: '子智能体已停用：' + agent.id }
    const ps = providerStateFor(agent.providerName)
    if (ps.registration === 'unknown') return { ok: false, code: 'PROVIDER_LOOKUP_FAILED', message: '暂时无法检查子智能体提供方：' + agent.providerName }
    if (ps.registration === 'unregistered') return { ok: false, code: 'PROVIDER_NOT_REGISTERED', message: '子智能体提供方 "' + agent.providerName + '" 未注册' }
    if (!ps.compatible) return { ok: false, code: ps.continuable ? 'UNSUPPORTED_CONTINUABLE_PROVIDER' : 'INCOMPATIBLE_PROVIDER', message: ps.continuable ? '延续型子智能体不适用于一次性委派：' + agent.id : '子智能体不兼容（缺少 start）：' + agent.id }
    return { ok: true, ps }
  }

  function quotaForAgent(agent, entries, now) {
    const matching = entries.filter((entry) => entry && entry.agentId === agent.id)
    const latest = matching.find((entry) => typeof entry.limit === 'string' && /(?:5h|7d):\d/u.test(entry.limit))
    if (latest === undefined) {
      return { ...unreportedQuota('未上报', '尚未收到该子智能体的额度上报'), status: 'unreported', stale: false }
    }
    const windows = parseLimitWindows(latest.limit)
    if (windows.length === 0) return { ...unreportedQuota('未上报', '尚未收到有效的额度窗口上报'), status: 'unreported', stale: false }
    const q = quotaViewFromWindows(windows, { source: 'usage', sourceLabel: '子智能体上报', updatedAt: latest.at })
    let ageLimit = 24 * 60 * 60 * 1000
    if (windows.some((w) => w.short === '5h')) ageLimit = Math.min(ageLimit, 5 * 60 * 60 * 1000)
    if (windows.some((w) => w.short === '7d')) ageLimit = Math.min(ageLimit, 7 * 24 * 60 * 60 * 1000)
    const stale = typeof latest.at === 'number' && now - latest.at > ageLimit
    return { ...q, status: stale ? 'stale' : 'reported', stale, ...(stale ? { staleNotice: '旧值 · 上次更新 ' + formatClock(latest.at) + '，可能已过期' } : {}) }
  }

  function usageForAgent(agent, entries, now) {
    const since = now - 7 * 24 * 60 * 60 * 1000
    const recent = entries.filter((entry) => entry && typeof entry.at === 'number' && entry.at >= since && entry.agentId === agent.id)
    let tokens = 0
    let reportedCount = 0
    let durationSum = 0
    let durationCount = 0
    for (const entry of recent) {
      if (typeof entry.total === 'number' && Number.isFinite(entry.total)) { tokens += entry.total; reportedCount += 1 }
      if (typeof entry.durationSeconds === 'number' && entry.durationSeconds > 0) { durationSum += entry.durationSeconds; durationCount += 1 }
    }
    return { count: recent.length, tokens, reportedCount, unreportedCount: recent.length - reportedCount, ...(durationCount > 0 ? { avgDuration: durationSum / durationCount } : {}) }
  }

  function buildAgentViews(settings, entries = []) {
    const now = Date.now()
    const usedBy = new Map()
    for (const [typeId, route] of Object.entries(settings.routes || {})) {
      if (typeof route.primary === 'string') {
        const list = usedBy.get(route.primary) || []
        if (!list.includes(typeId)) list.push(typeId)
        usedBy.set(route.primary, list)
      }
      if (typeof route.backup === 'string' && route.backup !== 'none' && route.backup !== route.primary) {
        const list = usedBy.get(route.backup) || []
        if (!list.includes(typeId)) list.push(typeId)
        usedBy.set(route.backup, list)
      }
    }
    return (Array.isArray(settings.agents) ? settings.agents : []).map((agent) => {
      const ps = providerStateFor(agent.providerName)
      const success = lastSuccess.get(agent.id)
      const failure = lastStartFailure.get(agent.id)
      const successValid = success !== undefined && ps.registration === 'registered' && ps.compatible === true && success.provider === ps.provider && success.bindingEpoch === agent.bindingEpoch
      const failureValid = failure !== undefined && ps.registration === 'registered' && ps.compatible === true && failure.provider === ps.provider && failure.bindingEpoch === agent.bindingEpoch && (now - failure.at) < 24 * 60 * 60 * 1000
      const routable = agent.enabled === true && ps.registration === 'registered' && ps.compatible === true
      let status
      if (!agent.enabled) status = 'disabled'
      else if (ps.registration === 'unregistered') status = 'unregistered'
      else if (ps.registration === 'unknown') status = 'unknown'
      else if (!ps.compatible) status = 'incompatible'
      else if (failureValid) status = 'not_ready'
      else if (successValid) status = 'ready'
      else status = 'unverified'
      const modelEntry = entries.find((entry) => entry && entry.agentId === agent.id && typeof entry.model === 'string' && entry.model !== '')
      const quota = quotaForAgent(agent, entries, now)
      const usage7 = usageForAgent(agent, entries, now)
      const refs = usedBy.get(agent.id) || []
      return {
        key: agent.id,
        id: agent.id,
        command: agent.id,
        name: agent.displayName,
        displayName: agent.displayName,
        sub: ps.registration === 'registered' ? '手动接入' : '手动接入 · 未注册',
        enabled: agent.enabled,
        allowMainAgentRouting: agent.allowMainAgentRouting,
        providerName: agent.providerName,
        bindingEpoch: agent.bindingEpoch,
        registered: ps.registration === 'registered',
        registration: ps.registration,
        compatible: ps.compatible === true,
        routable,
        available: routable,
        status,
        statusLabel: AGENT_STATUS_UI[status].label,
        statusBadge: AGENT_STATUS_UI[status].badge,
        usedByRoutes: refs,
        model: modelEntry?.model || '未上报',
        modelState: modelEntry === undefined ? { status: 'unreported' } : { status: 'reported', value: modelEntry.model, source: 'usage' },
        auth: { status: 'unreported', label: '未上报' },
        account: '由 Provider 管理',
        quota,
        usage7,
        note: quota.note || '',
      }
    })
  }

  function resolveAgentForProvider(providerName) {
    const agent = store.getSettings().agents.find((entry) => entry.providerName === providerName)
    return agent === undefined ? undefined : { id: agent.id, bindingEpoch: agent.bindingEpoch, displayName: agent.displayName }
  }

  function onTerminal(terminal) {
    if (!terminal || terminal.status !== 'success' || typeof terminal.agentId !== 'string') return
    const agent = store.getSettings().agents.find((entry) => entry.id === terminal.agentId)
    if (agent === undefined) return
    if (typeof terminal.bindingEpoch === 'number' && terminal.bindingEpoch !== agent.bindingEpoch) return
    const ps = providerStateFor(agent.providerName)
    if (ps.registration !== 'registered' || !ps.compatible) return
    lastSuccess.set(agent.id, { provider: ps.provider, bindingEpoch: agent.bindingEpoch, at: Date.now() })
    lastStartFailure.delete(agent.id)
  }

  function recordStartFailure(agent) {
    const ps = providerStateFor(agent.providerName)
    if (ps.registration === 'registered' && ps.compatible) lastStartFailure.set(agent.id, { provider: ps.provider, bindingEpoch: agent.bindingEpoch, at: Date.now() })
  }

  function applyAgentOperation(op, expectedRevision) {
    if (op === null || typeof op !== 'object' || Array.isArray(op)) throw new RouterError('VALIDATION_ERROR', '缺少 operation')
    let result
    let agent
    if (op.type === 'bind') {
      assertBindableProvider(op.providerName)
      result = store.bindAgent({ displayName: op.displayName, providerName: op.providerName, enabled: op.enabled, allowMainAgentRouting: op.allowMainAgentRouting === true }, { expectedRevision })
      agent = result.agent
    } else if (op.type === 'rename') {
      result = store.updateAgent(op.id, { displayName: op.displayName }, { expectedRevision })
    } else if (op.type === 'enable' || op.type === 'disable') {
      result = store.updateAgent(op.id, { enabled: op.type === 'enable' }, { expectedRevision })
    } else if (op.type === 'setMainAgentRouting') {
      const allowed = op.allowed ?? op.allowMainAgentRouting
      result = store.updateAgent(op.id, { allowMainAgentRouting: allowed }, { expectedRevision })
    } else if (op.type === 'remove') {
      result = store.removeAgent(op.id, { expectedRevision })
      lastSuccess.delete(op.id)
      lastStartFailure.delete(op.id)
    } else {
      throw new RouterError('VALIDATION_ERROR', '未知的子智能体操作')
    }
    refreshPromptSection()
    return { result, agent }
  }

  const tracker = createRunTracker({
    store,
    ledger,
    parseSettlementRecord,
    resolveAgentByProvider: resolveAgentForProvider,
    onTerminal,
    onError: () => { ctx.logger?.warn?.('dsh-subagent-router: lifecycle attribution failed (safe diagnostic)') },
  })

  function buildRouterState() {
    const settings = store.getSettings()
    const entries = ledger.snapshot()
    const tasks = store.snapshotTasks()
    const views = buildAgentViews(settings, entries)
    const viewsById = new Map(views.map((view) => [view.id, view]))
    const tasksById = new Map(tasks.map((task) => [task.id, task]))
    const records = entries.map((entry) => toRecordView(entry, tasksById, viewsById))
    return {
      version: 3,
      generatedAt: Date.now(),
      revision: store.getRevision(),
      settings,
      tasks,
      records,
      agents: views,
      providers: views,
      promptPreview: buildPromptText(settings, views),
      routeGroups: buildRouteGroups(settings),
      taskTypes: Object.fromEntries(settings.taskTypes.map((type) => [type.id, type.label])),
      taskTypeList: sortedTaskTypes(settings).map((type) => ({
        id: type.id, label: type.label, description: type.description || '', promptHint: type.promptHint || '',
        keywords: Array.isArray(type.keywords) ? [...type.keywords] : [], groupId: type.groupId, order: type.order, builtin: BUILTIN_TASK_TYPE_IDS.includes(type.id),
      })),
      permissions: routerPermissions(),
      capabilities: { aiOnboarding: false, controlledInstall: false },
      store: store.getStateInfo(),
    }
  }

  function usageSnapshot() {
    const settings = store.getSettings()
    const entries = ledger.snapshot()
    const views = buildAgentViews(settings, entries)
    return { version: 1, generatedAt: Date.now(), agents: views, providers: views, entries }
  }

  function providerDirectory() {
    const settings = store.getSettings()
    const views = buildAgentViews(settings, [])
    return views.map((view) => ({ key: view.id, name: view.name, providerName: view.providerName, registered: view.registered, compatible: view.compatible, routable: view.routable, available: view.routable, allowMainAgentRouting: view.allowMainAgentRouting }))
  }

  function routerPermissions() {
    const mode = config.agentRouterManagement
    return {
      mode,
      canRead: mode !== 'off',
      canUpdate: mode === 'routes' || mode === 'manage',
      canManageTaskTypes: mode === 'manage',
      canManageTasks: mode === 'manage',
      canManageTriggers: mode === 'manage',
      canDeleteTaskTypes: mode === 'manage' && config.agentRouterAllowDelete === true,
      canManageAgents: mode === 'manage',
      canRemoveAgents: mode === 'manage' && config.agentRouterAllowDelete === true,
    }
  }

  function isRootAgentStrict(agent) {
    if (agent === undefined) return false
    if (typeof ctx.subagents?.namesOf !== 'function') return false
    try {
      const names = ctx.subagents.namesOf(agent)
      return names !== undefined && names !== null && names.parent === undefined
    } catch { return false }
  }

  function asToolError(error) {
    if (error instanceof RouterError) return new Error(error.code + ': ' + error.message)
    return new Error('操作失败')
  }

  function refreshPromptSection() {
    if (typeof disposePromptSection === 'function') {
      try { disposePromptSection() } catch {}
      disposePromptSection = undefined
    }
    if (ctx.systemPrompt === undefined || typeof ctx.systemPrompt.section !== 'function') return
    try {
      const settings = store.getSettings()
      if (settings.triggers?.systemPrompt !== true) return
      const text = buildPromptText(settings, buildAgentViews(settings, []))
      if (text === '') return
      disposePromptSection = ctx.systemPrompt.section({ name: 'delegation-router', order: 300, text, interpolate: false })
    } catch { ctx.logger?.warn?.('dsh-subagent-router: prompt section unavailable') }
  }

  function promptRefreshOnProviderChange() {
    try { refreshPromptSection() } catch { /* never break provider registration */ }
  }

  let disposePromptSection
  refreshPromptSection()
  if (ctx.systemPrompt !== undefined && typeof ctx.systemPrompt.section === 'function') {
    ctx.effect(() => () => {
      if (typeof disposePromptSection === 'function') { disposePromptSection(); disposePromptSection = undefined }
    }, 'dsh-subagent-router: prompt section')
  }
  if (typeof ctx.on === 'function') {
    ctx.on('subagent/provider-added', promptRefreshOnProviderChange)
    ctx.on('subagent/provider-removed', promptRefreshOnProviderChange)
    ctx.on('subagent/start', (info) => { try { tracker.observeStart(info) } catch { /* safe */ } })
    ctx.on('subagent/end', (info) => { try { tracker.observeEnd(info) } catch { /* safe */ } })
    ctx.on('session/event', (session, event) => { try { tracker.observeSettlement(session, event) } catch { /* safe */ } })
    ctx.on('agent/pre-step', async (payload, next) => {
      const decision = await next()
      try {
        if (decision.kind === 'reject') return decision
        if (!Array.isArray(decision.messages)) return decision
        if (payload?.signal?.aborted === true) return decision
        const settings = store.getSettings()
        if (settings.triggers?.reminder !== true) return decision
        if (!Array.isArray(payload?.messages) || payload.messages.length === 0) return decision
        if (!isRootSessionAgent(ctx, payload.agent)) return decision
        const present = decision.messages.filter((message) => message?.source?.kind === 'user' && payload.messages.some((claimed) => claimed?.id === message.id))
        if (present.length === 0) return decision
        const text = directUserText(present)
        if (text === '') return decision
        const views = buildAgentViews(settings, [])
        const matched = matchReminderTypes(text, settings, views)
        if (matched.length === 0) return decision
        const reminder = createReminderMessage(settings, matched, views)
        const presentIds = new Set(present.map((message) => message.id))
        const lastPresentIndex = decision.messages.findLastIndex((message) => presentIds.has(message.id))
        const messages = [...decision.messages]
        messages.splice(lastPresentIndex + 1, 0, reminder)
        return { ...decision, messages }
      } catch { return decision }
    })
  }

  function createAttemptForFailure(taskId, agent, candidateId, slot, message) {
    try {
      const attempt = store.addAttempt(taskId, {
        agentId: agent?.id ?? candidateId,
        ...(agent === undefined ? {} : { agentDisplayName: agent.displayName, providerName: agent.providerName, bindingEpoch: agent.bindingEpoch }),
        slot,
        childName: '',
        status: 'starting',
      })
      if (attempt !== undefined) store.finishAttempt(taskId, attempt.id, 'failed', message)
    } catch { /* the outer delegate reports persistence safely */ }
  }

  async function launchAgent({ agent, slot, taskId, taskText, title, parent, signal }) {
    const name = childName()
    let attempt
    try {
      attempt = store.addAttempt(taskId, {
        agentId: agent.id,
        agentDisplayName: agent.displayName,
        providerName: agent.providerName,
        bindingEpoch: agent.bindingEpoch,
        slot,
        childName: name,
        status: 'starting',
      })
    } catch {
      throw new RouterError('PERSIST_FAILED', '无法保存任务尝试，未启动子代理')
    }
    if (!attempt) throw new RouterError('PERSIST_FAILED', '无法保存任务尝试，未启动子代理')
    try { signal?.throwIfAborted?.() } catch {
      try { store.finishAttempt(taskId, attempt.id, 'failed', '委派已取消') } catch {}
      throw new RouterError('CANCELLED', '委派已取消')
    }
    let started
    let startedCalled = false
    try {
      startedCalled = true
      started = await ctx.subagents.startActivation({
        provider: agent.providerName,
        label: title,
        name,
        prompt: [{ type: 'text', text: taskText }],
        parent,
        signal,
        delivery: 'parent',
      })
      if (!started || typeof started.childId !== 'string') {
        const message = '无法确认子代理身份（结果未知，未自动重试）'
        try { store.finishAttempt(taskId, attempt.id, 'failed', message) } catch {}
        recordStartFailure(agent)
        throw new RouterError('START_FAILED', message)
      }
      tracker.registerAttempt({
        taskId,
        attemptId: attempt.id,
        agentId: agent.id,
        providerName: agent.providerName,
        bindingEpoch: agent.bindingEpoch,
        childId: started.childId,
        childName: started.name,
      })
      void Promise.resolve(started.result).catch(() => {
        ctx.logger?.warn?.('dsh-subagent-router: activation result capture failed (safe diagnostic)')
      })
      return { attempt, started, name: started.name }
    } catch (error) {
      if (error instanceof RouterError && error.code === 'START_FAILED') throw error
      const aborted = signal?.aborted === true
      const message = aborted ? '委派已取消' : '无法启动子代理：提供方拒绝了启动请求（结果可能未知，未自动重试）'
      try {
        store.finishAttempt(taskId, attempt.id, 'failed', message)
        store.finishTask(taskId, 'failed', message)
      } catch { /* record failure already reported */ }
      recordStartFailure(agent)
      throw new RouterError(aborted ? 'CANCELLED' : 'START_FAILED', startedCalled ? message : message)
    }
  }

  if (ctx.tools !== undefined && typeof ctx.tools.register === 'function') {
    const delegateTool = defineTool({
      name: 'delegate',
      host: 'independent',
      description: buildToolDescription(),
      parameters: {
        task_type: { type: 'string', required: true, description: '任务类型 ID（当前已定义的任务类型见系统提示「子代理委派」或 delegation_router_get）' },
        task: { type: 'string', required: true, description: '完整自包含的任务说明：目标、背景/关键文件、约束、验收标准和期望输出' },
        provider: { type: 'string', description: '可选：子智能体 ID；普通主 Agent 仅能选择当前路由主/备中 allowMainAgentRouting 为 true 的实例' },
      },
      output: {
        schema: {
          type: 'object', additionalProperties: false,
          properties: { name: { type: 'string', required: true }, provider: { type: 'string', required: true }, fallback: { type: 'boolean', required: true } },
        },
        render: (_args, value) => {
          const settings = store.getSettings()
          const agent = settings.agents.find((entry) => entry.id === value.provider)
          const display = agent?.displayName || value.provider
          return [{ type: 'text', text: '已启动 ' + display + ' 子智能体 ' + value.name + (value.fallback ? '（首选启动前预检不可用，已启用备选）' : '') + '。完成后结果会通过完成通知回到本会话；请结束本轮等待通知，不要重复启动；执行失败后不要自动补试。' }]
        },
      },
      async execute(args, exec) {
        if (exec.agent === undefined) throw new Error('delegate 需要主 Agent 会话上下文')
        const taskType = args.task_type
        const taskText = typeof args.task === 'string' ? args.task.trim() : ''
        if (taskText === '') throw new Error('task 不能为空')
        const settings = store.getSettings()
        const typeDef = settings.taskTypes.find((type) => type.id === taskType)
        if (typeDef === undefined) throw new Error('未知的 task_type：' + String(taskType))
        const route = settings.routes[taskType]
        if (route === undefined || route.enabled === false) throw new Error('task_type ' + taskType + ' 的路由已停用')
        const routeIds = []
        if (route.primary !== null) routeIds.push(route.primary)
        if (route.backup !== 'none' && route.backup !== route.primary) routeIds.push(route.backup)
        if (routeIds.length === 0) throw new Error('task_type ' + taskType + ' 的路由没有可用子智能体')
        const requestedRaw = typeof args.provider === 'string' && args.provider.trim() !== '' ? args.provider.trim() : undefined
        const requestedId = requestedRaw === undefined ? undefined : requestedRaw.toLowerCase()
        let candidates
        if (requestedId !== undefined) {
          const requestedAgent = settings.agents.find((entry) => entry.id === requestedId)
          if (requestedAgent === undefined) throw new Error('未知的子智能体：' + requestedRaw)
          if (!routeIds.includes(requestedId)) throw new Error('provider 必须是当前任务路由的主/备子智能体（' + routeIds.join('、') + '）：' + requestedRaw)
          if (requestedAgent.allowMainAgentRouting !== true) throw new Error('FORBIDDEN：该子智能体未授权普通主 Agent 显式指定：' + requestedId)
          candidates = [{ id: requestedId, slot: requestedId === route.primary ? 'primary' : 'backup' }]
        } else {
          candidates = []
          if (route.primary !== null) candidates.push({ id: route.primary, slot: 'primary' })
          if (route.backup !== 'none' && route.backup !== route.primary) candidates.push({ id: route.backup, slot: 'backup' })
        }
        const title = taskLabel(taskText)
        let task
        try {
          task = store.createTask({ title, type: taskType, typeLabel: typeDef.label, sessionId: exec.agent ? sessionIdOf(exec.agent) : undefined, prompt: taskText })
        } catch {
          throw new Error('无法记录委派任务，未启动子代理')
        }
        let lastError
        for (const candidate of candidates) {
          if (exec.signal?.aborted) { lastError = new Error('委派已取消'); break }
          const agent = settings.agents.find((entry) => entry.id === candidate.id)
          if (agent === undefined) {
            const message = '子智能体不存在：' + candidate.id
            createAttemptForFailure(task.id, undefined, candidate.id, candidate.slot, message)
            lastError = new Error(message)
            if (requestedId !== undefined) break
            continue
          }
          const pre = preflightAgent(agent)
          if (!pre.ok) {
            createAttemptForFailure(task.id, agent, candidate.id, candidate.slot, pre.message)
            lastError = new Error(pre.message)
            if (requestedId !== undefined || pre.code === 'PROVIDER_LOOKUP_FAILED') break
            continue
          }
          try {
            const launched = await launchAgent({ agent, slot: candidate.slot, taskId: task.id, taskText, title, parent: exec.agent, signal: exec.signal })
            return { name: launched.name, provider: agent.id, fallback: candidate.slot === 'backup' }
          } catch (error) {
            lastError = error instanceof RouterError ? new Error(error.message) : new Error('无法启动子代理（结果可能未知，未自动重试）')
            break
          }
        }
        const message = lastError ? lastError.message : '没有可用的子智能体'
        try { store.finishTask(task.id, 'failed', message) } catch { /* safe */ }
        throw new Error(message)
      },
    })
    ctx.effect(() => ctx.tools.register(delegateTool), 'dsh-subagent-router: delegate tool')

    if (config.agentRouterManagement !== 'off') {
      const routerGetTool = defineTool({
        name: 'delegation_router_get',
        host: 'independent',
        description: '查看当前委派路由配置：任务类型、动态子智能体、首选/备选、启用状态、触发开关、状态摘要与当前 revision。只读。仅主 Agent 可调用。修改路由用 delegation_router_update；管理子智能体（绑定、启停、路由授权、移除）用 delegation_agent_update。修改前先调用本工具获取 expected_revision。',
        parameters: {
          task_type: { type: 'string', description: '可选：只返回指定任务类型 ID' },
          include_disabled: { type: 'boolean', description: '是否包含已停用的任务类型，默认 false' },
          include_providers: { type: 'boolean', description: '是否包含动态子智能体状态，默认 false' },
        },
        output: {
          schema: { type: 'object', additionalProperties: true, properties: { revision: { type: 'number', required: true }, taskTypes: { type: 'array', required: true, items: { type: 'json' } }, routes: { type: 'object', required: true, additionalProperties: true }, triggers: { type: 'object', required: true, additionalProperties: true }, permissions: { type: 'object', required: true, additionalProperties: true } } },
          render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }],
        },
        async execute(args, exec) {
          try {
            if (!isRootAgentStrict(exec.agent)) throw new RouterError('FORBIDDEN', 'delegation_router_get 仅主 Agent 可调用')
            if (config.agentRouterManagement === 'off') throw new RouterError('FORBIDDEN', '主 Agent 路由管理已关闭')
            const settings = store.getSettings()
            const includeDisabled = args.include_disabled === true
            let types = sortedTaskTypes(settings)
            if (typeof args.task_type === 'string' && args.task_type !== '') {
              const found = types.find((type) => type.id === args.task_type)
              if (found === undefined) throw new RouterError('UNKNOWN_TASK_TYPE', '未知任务类型：' + args.task_type)
              if (!includeDisabled && settings.routes[found.id]?.enabled === false) types = []
              else types = [found]
            } else if (!includeDisabled) types = types.filter((type) => settings.routes[type.id]?.enabled !== false)
            const routes = {}
            for (const type of types) routes[type.id] = { ...settings.routes[type.id] }
            const result = {
              revision: store.getRevision(),
              taskTypes: types.map((type) => ({ id: type.id, label: type.label, description: type.description || '', promptHint: type.promptHint || '', keywords: [...(type.keywords || [])], groupId: type.groupId, order: type.order, builtin: BUILTIN_TASK_TYPE_IDS.includes(type.id) })),
              routes,
              triggers: { ...settings.triggers },
              permissions: routerPermissions(),
              store: store.getStateInfo(),
            }
            if (args.include_providers === true) result.providers = providerDirectory()
            return result
          } catch (error) { throw asToolError(error) }
        },
      })
      ctx.effect(() => ctx.tools.register(routerGetTool), 'dsh-subagent-router: router get tool')

      if (config.agentRouterManagement === 'routes' || config.agentRouterManagement === 'manage') {
        const routerUpdateTool = defineTool({
          name: 'delegation_router_update',
          host: 'independent',
          description: [
            '修改委派路由配置和任务类型。仅主 Agent 可调用。管理子智能体实例请使用 delegation_agent_update；不能修改 allowMainAgentRouting。',
            '先调用 delegation_router_get 读取当前 revision，再提交 expected_revision 与 operations；任何一项校验失败则整批不生效。',
            '支持 op：set_route、set_enabled、set_triggers、create_task_type、update_task_type、delete_task_type、reset_task_type。',
            '主 Agent 只能将路由目标指向 allowMainAgentRouting=true 的已接入实例；可先通过 delegation_agent_update 设置 allow_main_agent_routing=true。接入协助会话永远无权限。',
            '可用 dry_run=true 只预览变更不写入。',
          ].join('\n'),
          parameters: {
            expected_revision: { type: 'number', required: true, description: 'delegation_router_get 返回的 current revision' },
            operations: { type: 'array', required: true, items: { type: 'json' }, description: '操作列表，每项为带 op 字段的对象' },
            dry_run: { type: 'boolean', description: '只校验并返回变更，不写入配置' },
            reason: { type: 'string', description: '可选：本次修改原因（写入日志）' },
          },
          output: {
            schema: { type: 'object', additionalProperties: true, properties: { ok: { type: 'boolean', required: true }, updated: { type: 'boolean', required: true }, revision: { type: 'number', required: true }, changes: { type: 'array', required: true, items: { type: 'string' } }, warnings: { type: 'array', items: { type: 'string' } } } },
            render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }],
          },
          async execute(args, exec) {
            try {
              if (!isRootAgentStrict(exec.agent)) throw new RouterError('FORBIDDEN', 'delegation_router_update 只允许主 Agent 调用')
              if (config.agentRouterManagement === 'read' || config.agentRouterManagement === 'off') throw new RouterError('FORBIDDEN', '当前配置不允许主 Agent 修改路由')
              const ops = Array.isArray(args.operations) ? args.operations : []
              if (ops.length === 0) throw new RouterError('VALIDATION_ERROR', 'operations 不能为空')
              for (const op of ops) assertOperationAllowed(op)
              const settingsBefore = store.getSettings()
              const allowedIds = new Set(settingsBefore.agents.filter((agent) => agent.allowMainAgentRouting === true).map((agent) => agent.id))
              const assertAllowedTarget = (id) => {
                if (id === undefined || id === null || id === '' || id === 'none') return
                if (typeof id !== 'string') throw new RouterError('VALIDATION_ERROR', '目标必须是 Agent ID 或 null')
                if (!allowedIds.has(id)) throw new RouterError('FORBIDDEN', '普通主 Agent 未获授权选择该子智能体：' + id)
              }
              for (const op of ops) {
                if (op.op === 'set_route') {
                  assertAllowedTarget(op.primary)
                  assertAllowedTarget(op.backup)
                  if (op.primary === undefined && op.enabled === true) {
                    const before = settingsBefore.routes[op.task_type]
                    if (before && before.enabled !== true) assertAllowedTarget(before.primary)
                  }
                } else if (op.op === 'set_enabled' && op.enabled === true) {
                  const before = settingsBefore.routes[op.task_type]
                  if (before && before.enabled !== true) assertAllowedTarget(before.primary)
                } else if (op.op === 'create_task_type') {
                  assertAllowedTarget(op.primary)
                  assertAllowedTarget(op.backup)
                }
              }
              const dryRun = args.dry_run === true
              const result = store.applyOperations(ops, { expectedRevision: args.expected_revision, dryRun })
              if (result.applied) {
                refreshPromptSection()
                const reason = typeof args.reason === 'string' && args.reason.trim() !== '' ? args.reason.trim().slice(0, 200) : ''
                ctx.logger?.info?.('dsh-subagent-router: router updated revision=' + result.revision + (reason === '' ? '' : ' reason=' + reason))
              }
              return { ok: true, updated: result.applied, applied: result.applied, revision: result.revision, changes: result.changes, warnings: [] }
            } catch (error) { throw asToolError(error) }
          },
        })
        ctx.effect(() => ctx.tools.register(routerUpdateTool), 'dsh-subagent-router: router update tool')
      }

      if (config.agentRouterManagement === 'manage') {
        const agentUpdateTool = defineTool({
          name: 'delegation_agent_update',
          host: 'independent',
          description: [
            '管理 Router 中的子智能体实例。仅主 Agent 可调用，需要 agentRouterManagement=manage。',
            '先调用 delegation_router_get 读取 current revision；修改时提交 expected_revision。',
            'action：bind 需要 provider_name，可选 display_name、enabled、allow_main_agent_routing；rename 需要 id 和 display_name；enable/disable 需要 id；set_routing_permission 需要 id 和 allow_main_agent_routing；remove 需要 id 且需 agentRouterAllowDelete=true。',
            'bind 会验证 Provider 已注册且兼容；allow_main_agent_routing 控制主 Agent 能否将该实例设为路由目标或显式选择，自动配置并纳入路由时设为 true。',
            '每次只执行一个操作；成功返回新的 revision，可用 delegation_router_update 继续配置路由。',
          ].join('\n'),
          parameters: {
            expected_revision: { type: 'number', required: true, description: 'delegation_router_get 返回的 current revision' },
            action: { type: 'string', required: true, enum: ['bind', 'rename', 'enable', 'disable', 'set_routing_permission', 'remove'], description: '要执行的子智能体管理操作' },
            provider_name: { type: 'string', description: 'bind 时的精确 Provider 标识（区分大小写）' },
            id: { type: 'string', description: 'rename/enable/disable/set_routing_permission/remove 的目标 Agent ID' },
            display_name: { type: 'string', description: 'bind 或 rename 时的显示名称' },
            enabled: { type: 'boolean', description: 'bind 时是否启用，默认 true' },
            allow_main_agent_routing: { type: 'boolean', description: 'bind/set_routing_permission 时是否允许主 Agent 选择该实例' },
          },
          output: {
            schema: { type: 'object', additionalProperties: true, properties: { ok: { type: 'boolean', required: true }, updated: { type: 'boolean', required: true }, revision: { type: 'number', required: true }, changes: { type: 'array', required: true, items: { type: 'string' } } } },
            render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }],
          },
          async execute(args, exec) {
            try {
              if (!isRootAgentStrict(exec.agent)) throw new RouterError('FORBIDDEN', 'delegation_agent_update 只允许主 Agent 调用')
              if (config.agentRouterManagement !== 'manage') throw new RouterError('FORBIDDEN', '当前配置不允许主 Agent 管理子智能体')
              if (args.action === 'remove' && config.agentRouterAllowDelete !== true) throw new RouterError('FORBIDDEN', '当前配置不允许主 Agent 移除子智能体')
              let op
              if (args.action === 'bind') {
                op = { type: 'bind', providerName: args.provider_name, displayName: args.display_name, enabled: args.enabled, allowMainAgentRouting: args.allow_main_agent_routing === true }
              } else if (args.action === 'rename') {
                op = { type: 'rename', id: args.id, displayName: args.display_name }
              } else if (args.action === 'enable' || args.action === 'disable') {
                op = { type: args.action, id: args.id }
              } else if (args.action === 'set_routing_permission') {
                op = { type: 'setMainAgentRouting', id: args.id, allowed: args.allow_main_agent_routing }
              } else if (args.action === 'remove') {
                op = { type: 'remove', id: args.id }
              } else {
                throw new RouterError('VALIDATION_ERROR', '未知的 action：' + String(args.action))
              }
              const { result, agent } = applyAgentOperation(op, args.expected_revision)
              if (result.applied) ctx.logger?.info?.('dsh-subagent-router: agent updated action=' + args.action + ' revision=' + result.revision)
              return { ok: true, updated: result.applied, revision: store.getRevision(), changes: result.changes, ...(agent === undefined ? {} : { agent }) }
            } catch (error) { throw asToolError(error) }
          },
        })
        ctx.effect(() => ctx.tools.register(agentUpdateTool), 'dsh-subagent-router: agent update tool')
      }
    }
  }

  const OPERATION_MODE = Object.freeze({ set_route: 'routes', set_enabled: 'routes', set_triggers: 'manage', create_task_type: 'manage', update_task_type: 'manage', delete_task_type: 'manage', reset_task_type: 'manage' })
  const MODE_RANK = Object.freeze({ off: 0, read: 1, routes: 2, manage: 3 })
  function assertOperationAllowed(op) {
    const required = OPERATION_MODE[op?.op]
    if (required === undefined) throw new RouterError('FORBIDDEN', '不允许主 Agent 执行该操作')
    if (MODE_RANK[config.agentRouterManagement] < MODE_RANK[required]) throw new RouterError('FORBIDDEN', '当前 agentRouterManagement 不允许该级操作')
    if (op?.op === 'delete_task_type' && config.agentRouterAllowDelete !== true) throw new RouterError('FORBIDDEN', '当前配置不允许删除任务类型')
  }

  // Settings/usage HTTP API follows webServer lifetime. Headless has no API.
  if (typeof ctx.inject === 'function') {
    ctx.inject(['webServer'], (webCtx) => {
      webCtx.effect(() => {
        const disposers = []
        const sendJson = (res, status, body, extraHeaders = {}) => {
          res.statusCode = status
          res.setHeader('content-type', 'application/json; charset=utf-8')
          res.setHeader('cache-control', 'no-store')
          for (const [key, value] of Object.entries(extraHeaders)) res.setHeader(key, value)
          res.end(JSON.stringify(body))
        }
        const isOwner = (peer) => peer?.principal?.kind === 'owner'
        const requireOwner = (peer, res) => {
          if (isOwner(peer)) return true
          sendJson(res, 403, { ok: false, code: 'OWNER_REQUIRED', error: '需要 Owner 权限' })
          return false
        }
        const sameOrigin = (req) => {
          const headers = req?.headers || {}
          const fetchSite = headers['sec-fetch-site']
          if (fetchSite !== undefined && fetchSite !== 'same-origin') return false
          const origin = headers.origin
          if (origin !== undefined) {
            try { if (new URL(origin).host !== headers.host) return false } catch { return false }
          }
          return true
        }
        const requireWriteSecurity = (req, res) => {
          if (!sameOrigin(req)) { sendJson(res, 403, { ok: false, code: 'FORBIDDEN', error: '跨源写入已拒绝' }); return false }
          const token = req?.headers?.[CSRF_HEADER]
          if (typeof token !== 'string' || token !== csrfToken) { sendJson(res, 403, { ok: false, code: 'FORBIDDEN', error: 'CSRF 校验失败' }); return false }
          return true
        }
        const routeErrorStatus = (code) => {
          if (code === 'FORBIDDEN' || code === 'OWNER_REQUIRED') return 403
          if (code === 'REVISION_CONFLICT' || code === 'MIGRATION_CONFLICT' || code === 'DUPLICATE_AGENT' || code === 'DUPLICATE_BINDING') return 409
          if (code === 'PERSIST_FAILED' || code === 'STATE_UNAVAILABLE' || code === 'UNSUPPORTED_STATE_VERSION' || code === 'STATE_INVALID') return 500
          if (code === 'LOCK_TIMEOUT') return 503
          return 400
        }
        const sendRouterError = (res, error) => {
          const code = error instanceof RouterError ? error.code : 'INTERNAL'
          const message = error instanceof RouterError ? error.message : '操作失败'
          if (!(error instanceof RouterError)) ctx.logger?.warn?.('dsh-subagent-router: request failed code=' + code)
          sendJson(res, routeErrorStatus(code), { ok: false, code, error: message })
          return undefined
        }
        const readBody = async (req) => {
          try {
            const body = await readJsonBody(req)
            if (body === null || typeof body !== 'object' || Array.isArray(body)) throw new RouterError('VALIDATION_ERROR', '请求体必须是对象')
            return body
          } catch (error) {
            if (error instanceof RouterError) throw error
            throw new RouterError('VALIDATION_ERROR', error instanceof Error ? error.message : '无效的请求体')
          }
        }
        disposers.push(webCtx.webServer.register({
          kind: 'exact', path: ROUTER_STATE_API_PATH, auth: 'required',
          handler: (req, res, peer) => {
            if (!requireOwner(peer, res)) return
            if (req.method !== 'GET') { sendJson(res, 405, { ok: false, code: 'METHOD_NOT_ALLOWED', error: '只允许 GET' }, { allow: 'GET' }); return }
            try { sendJson(res, 200, { ...buildRouterState(), csrfToken }) } catch { sendJson(res, 500, { ok: false, code: 'STATE_INVALID', error: '无法读取子智能体状态' }) }
          },
        }))
        disposers.push(webCtx.webServer.register({
          kind: 'exact', path: USAGE_API_PATH, auth: 'required',
          handler: (req, res, peer) => {
            if (!requireOwner(peer, res)) return
            if (req.method !== 'GET') { sendJson(res, 405, { ok: false, code: 'METHOD_NOT_ALLOWED', error: '只允许 GET' }, { allow: 'GET' }); return }
            try { sendJson(res, 200, usageSnapshot()) } catch { sendJson(res, 500, { ok: false, code: 'STATE_INVALID', error: '无法读取用量' }) }
          },
        }))
        disposers.push(webCtx.webServer.register({
          kind: 'exact', path: ROUTER_SETTINGS_API_PATH, auth: 'required',
          handler: async (req, res, peer) => {
            if (!requireOwner(peer, res)) return
            if (req.method !== 'POST') { sendJson(res, 405, { ok: false, code: 'METHOD_NOT_ALLOWED', error: '只允许 POST' }, { allow: 'POST' }); return }
            if (!requireWriteSecurity(req, res)) return
            try {
              const body = await readBody(req)
              const revision = body.revision ?? body.expectedRevision ?? body.expected_revision
              store.updateSettings({ routes: body.routes, triggers: body.triggers, operations: body.operations, revision }, { expectedRevision: revision })
              refreshPromptSection()
              const settings = store.getSettings()
              const views = buildAgentViews(settings, ledger.snapshot())
              sendJson(res, 200, { ok: true, revision: store.getRevision(), settings, agents: views, promptPreview: buildPromptText(settings, views), routeGroups: buildRouteGroups(settings), taskTypes: Object.fromEntries(settings.taskTypes.map((type) => [type.id, type.label])), taskTypeList: settings.taskTypes.map((type) => ({ id: type.id, label: type.label, description: type.description || '', promptHint: type.promptHint || '', keywords: [...(type.keywords || [])], groupId: type.groupId, order: type.order, builtin: BUILTIN_TASK_TYPE_IDS.includes(type.id) })), store: store.getStateInfo() })
            } catch (error) { sendRouterError(res, error) }
          },
        }))
        disposers.push(webCtx.webServer.register({
          kind: 'exact', path: ROUTER_AGENTS_CHECK_API_PATH, auth: 'required',
          handler: async (req, res, peer) => {
            if (!requireOwner(peer, res)) return
            if (req.method !== 'POST') { sendJson(res, 405, { ok: false, code: 'METHOD_NOT_ALLOWED', error: '只允许 POST' }, { allow: 'POST' }); return }
            try {
              const body = await readBody(req)
              validateProviderName(body.providerName)
              const ps = providerStateFor(body.providerName)
              sendJson(res, 200, { ok: true, providerName: body.providerName, registration: ps.registration, registered: ps.registration === 'registered', compatible: ps.compatible === true, routable: ps.registration === 'registered' && ps.compatible === true, ...(ps.continuable ? { continuable: true } : {}) })
            } catch (error) { sendRouterError(res, error) }
          },
        }))
        disposers.push(webCtx.webServer.register({
          kind: 'exact', path: ROUTER_AGENTS_UPDATE_API_PATH, auth: 'required',
          handler: async (req, res, peer) => {
            if (!requireOwner(peer, res)) return
            if (req.method !== 'POST') { sendJson(res, 405, { ok: false, code: 'METHOD_NOT_ALLOWED', error: '只允许 POST' }, { allow: 'POST' }); return }
            if (!requireWriteSecurity(req, res)) return
            try {
              const body = await readBody(req)
              const expectedRevision = body.expectedRevision ?? body.revision
              if (expectedRevision === undefined) throw new RouterError('EXPECTED_REVISION_REQUIRED', '缺少 revision')
              const { result, agent } = applyAgentOperation(body.operation, expectedRevision)
              const settings = store.getSettings()
              sendJson(res, 200, { ok: true, revision: store.getRevision(), updated: result.applied, changes: result.changes, ...(agent === undefined ? {} : { agent }), settings, agents: buildAgentViews(settings, ledger.snapshot()), store: store.getStateInfo() })
            } catch (error) { sendRouterError(res, error) }
          },
        }))
        disposers.push(webCtx.webServer.register({
          kind: 'exact', path: ROUTER_PREVIEW_API_PATH, auth: 'required',
          handler: async (req, res, peer) => {
            if (!requireOwner(peer, res)) return
            if (req.method !== 'POST') { sendJson(res, 405, { ok: false, code: 'METHOD_NOT_ALLOWED', error: '只允许 POST' }, { allow: 'POST' }); return }
            try {
              const body = await readBody(req)
              const revision = body.revision ?? body.expectedRevision ?? body.expected_revision
              const settings = store.updateSettings({ routes: body.routes, triggers: body.triggers, operations: body.operations, ...(revision === undefined ? {} : { revision }) }, { dryRun: true, ...(revision === undefined ? {} : { expectedRevision: revision }) })
              const views = buildAgentViews(settings, ledger.snapshot())
              sendJson(res, 200, { ok: true, promptPreview: buildPromptText(settings, views), settings, agents: views })
            } catch (error) { sendRouterError(res, error) }
          },
        }))
        return () => {
          for (const dispose of disposers) { try { if (typeof dispose === 'function') dispose() } catch { /* auxiliary */ } }
        }
      }, 'dsh-subagent-router: settings API')
    })
  }

  console.log('[dsh-subagent-router] plugin ready (dynamic delegate router)')
}
