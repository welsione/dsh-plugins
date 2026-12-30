/**
 * Slash commands and dynamic subagent delegation router for DeepSeek Harness.
 *
 * @module dsh-subagent-router
 */

import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import z from '@deepseek-ai/schemastery'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { createUsageLedger, parseSettlementRecord, resolveUsageLedgerFile, USAGE_API_PATH } from './usage-ledger.js'
import { createRunTracker } from './run-tracker.js'
import {
  createRouterStore,
  BUILTIN_TASK_TYPE_IDS,
  LEGACY_PROVIDER_KEYS,
  RouterError,
  resolveStateFile,
  validateProviderName,
} from './router-store.js'

/** Plugin id used by the loader and diagnostics. */
export const name = 'subagent-router'
/** Services the plugin needs: commands, subagents, model tools and the system prompt registry. */
export const inject = ['commands', 'subagents', 'tools', 'systemPrompt']

const AGENT_MANAGEMENT_MODES = ['off', 'read', 'routes', 'manage']

/** Deployment settings. Legacy provider fields are one-time migration inputs for old state. */
export const Config = z.object({
  codexProvider: z.string().min(1).default('codex'),
  antigravityProvider: z.string().min(1).default('antigravity'),
  zcodeProvider: z.string().min(1).default('zcode'),
  piProvider: z.string().min(1).default('pi'),
  usageLedgerFile: z.string().default(''),
  stateFile: z.string().default(''),
  agentRouterManagement: z.union([...AGENT_MANAGEMENT_MODES]).default('manage'),
  agentRouterAllowDelete: z.boolean().default(false),
})

/** Legacy command presets retained for shortcut compatibility and v1/v2 migration labels. */
export const SPECS = Object.freeze([
  Object.freeze({ command: 'codex', providerField: 'codexProvider', display: 'Codex', namePrefix: 'codex' }),
  Object.freeze({ command: 'antigravity', providerField: 'antigravityProvider', display: 'Antigravity', namePrefix: 'antigravity' }),
  Object.freeze({ command: 'zcode', providerField: 'zcodeProvider', display: 'ZCode', namePrefix: 'zcode' }),
  Object.freeze({ command: 'pi', providerField: 'piProvider', display: 'Pi', namePrefix: 'pi' }),
])
const SPEC_BY_COMMAND = new Map(SPECS.map((spec) => [spec.command, spec]))
const LEGACY_DISPLAY_BY_KEY = Object.fromEntries(SPECS.map((spec) => [spec.command, spec.display]))
const ROUTER_STATE_API_PATH = '/api/delegation-router/state'
const ROUTER_SETTINGS_API_PATH = '/api/delegation-router/settings'
const ROUTER_PREVIEW_API_PATH = '/api/delegation-router/preview'
const ROUTER_AGENTS_CHECK_API_PATH = '/api/delegation-router/agents/check'
const ROUTER_AGENTS_UPDATE_API_PATH = '/api/delegation-router/agents/update'
const ROUTER_MIGRATE_API_PATH = '/api/delegation-router/migrate'
const ROUTER_RUNS_API_PATH = '/api/delegation-router/runs'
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
  for (const spec of SPECS) resolved[spec.providerField] = config[spec.providerField].trim()
  for (const [field, value] of Object.entries(resolved)) {
    if (value === '') throw new Error(`dsh-subagent-router: ${field} must not be blank`)
  }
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

/** Read top-level Codex model/reasoning defaults, best effort (builtin_hint only). */
export function readCodexModelInfo(env = process.env, homeDir = homedir()) {
  try {
    const codexHome = typeof env.CODEX_HOME === 'string' && env.CODEX_HOME.trim() !== '' ? env.CODEX_HOME.trim() : join(homeDir, '.codex')
    const text = readFileSync(join(codexHome, 'config.toml'), 'utf8')
    let model
    let effort
    for (const line of text.split(/\r?\n/u)) {
      if (/^\s*\[/u.test(line)) break
      const modelMatch = line.match(/^\s*model\s*=\s*"([^"]+)"/u)
      if (modelMatch !== null) model = modelMatch[1]
      const effortMatch = line.match(/^\s*model_reasoning_effort\s*=\s*"([^"]+)"/u)
      if (effortMatch !== null) effort = effortMatch[1]
    }
    return { ...model === undefined ? {} : { model }, ...effort === undefined ? {} : { effort } }
  } catch { return {} }
}

/** Best-effort Antigravity CLI selected model label from its rotating log. */
export function readAntigravityCliModel(homeDir = homedir()) {
  try {
    const text = readFileSync(join(homeDir, '.gemini', 'antigravity-cli', 'cli.log'), 'utf8')
    let label
    for (const line of text.split(/\r?\n/u)) {
      const match = line.match(/selected model override to backend: label="([^"]+)"/u)
      if (match !== null) label = match[1]
    }
    return label
  } catch { return undefined }
}

/** Legacy builtin model hint used only for the four migration presets. */
export function modelHint(spec, provider, homeDir = homedir()) {
  const configured = provider?.config?.model
  if (typeof configured === 'string' && configured.trim() !== '') return configured.trim()
  if (spec.command === 'codex') {
    const { model, effort } = readCodexModelInfo()
    const parts = [model, effort].filter(part => typeof part === 'string' && part !== '')
    if (parts.length > 0) return parts.join(' · ')
  }
  if (spec.command === 'antigravity') {
    const label = readAntigravityCliModel(homeDir)
    return label === undefined ? '跟随 CLI 默认设置' : `${label}（CLI 当前选择）`
  }
  return undefined
}

/** Build a human-readable usage error for one legacy command. */
export function usageText(spec) {
  return `用法：/${spec.command} <任务描述>\n把任务显式交给对应子智能体执行（纯文本，一次性；不支持追问）。`
}

/** Unique, schema-valid execution child name independent of provider names and agent IDs. */
function childName() {
  return 'sa-' + randomUUID().slice(0, 8)
}

function blankSessionKickoff(commandName, displayName, task, name, model) {
  const text = [
    `通过 /${commandName} 启动了 ${displayName} 子智能体「${name}」${model === undefined ? '' : `（模型：${model}）`}。`,
    '',
    '任务：',
    task,
    '',
    '子智能体正在后台运行，完成后会自动把结果送回本会话。请等待完成通知，不要重复启动或调用子智能体。',
  ].join('\n')
  return { id: randomUUID(), role: 'user', content: [{ type: 'text', text }], source: { kind: 'user' } }
}

function isBlankAgent(ctx, agent) {
  try {
    const agents = typeof ctx.get === 'function' ? ctx.get('agents') : undefined
    if (agents === undefined || typeof agents.turnBoundaryOf !== 'function') return false
    const boundary = agents.turnBoundaryOf(agent.session)
    return boundary.openTurnStartSeq === null && boundary.lastTurn === 0
  } catch { return false }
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

function planDisplay(plan) {
  if (typeof plan !== 'string' || plan.trim() === '') return undefined
  const normalized = plan.trim().toLowerCase()
  if (normalized === 'plus') return 'ChatGPT Plus'
  if (normalized === 'pro') return 'ChatGPT Pro'
  if (normalized === 'team') return 'ChatGPT Team'
  return 'ChatGPT ' + plan.trim()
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
    'provider 可选：接受子智能体 ID 或兼容旧别名，且只能选择当前任务路由中的主/备且在 Owner 授予 allowMainAgentRouting=true 的实例。普通主 Agent 不能管理子智能体实例、CLI、环境或配置。',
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

function legacyModelInfo(agent, provider) {
  const spec = agent.origin === 'legacy' ? SPEC_BY_COMMAND.get(agent.id) : undefined
  if (spec === undefined) return { label: '未上报', actual: undefined }
  if (spec.command === 'codex') {
    const hint = provider === undefined ? undefined : modelHint(spec, provider)
    return { label: hint || '由 Codex 配置决定', actual: hint }
  }
  if (spec.command === 'antigravity') {
    const hint = provider === undefined ? undefined : modelHint(spec, provider)
    return { label: hint || '由 CLI 当前选择', actual: hint === undefined || hint === '跟随 CLI 默认设置' ? undefined : hint }
  }
  if (spec.command === 'pi') {
    const configured = typeof provider?.config?.model === 'string' && provider.config.model.trim() !== '' ? provider.config.model.trim() : undefined
    return { label: configured || '由 Pi 自身配置决定', actual: configured }
  }
  return { label: '由 zcode 自身选择', actual: undefined }
}

function legacyModelValue(agent, provider) {
  return legacyModelInfo(agent, provider).actual
}

function toRecordView(entry, tasksById, viewsById) {
  const rawProvider = typeof entry.provider === 'string' ? entry.provider : undefined
  const fallbackView = entry.agentId === undefined && rawProvider !== undefined ? viewsById.get(rawProvider) : undefined
  const agentId = typeof entry.agentId === 'string' ? entry.agentId : fallbackView?.id
  const view = agentId === undefined ? undefined : viewsById.get(agentId)
  const task = typeof entry.taskId === 'string' ? tasksById.get(entry.taskId) : undefined
  const type = entry.taskType || task?.type || 'command'
  const failed = typeof entry.stopReason === 'string' && entry.stopReason !== '' && entry.stopReason !== 'completed'
  const status = failed ? 'failed' : entry.fallbackUsed ? 'fallback' : 'success'
  const source = entry.source || (typeof entry.taskId === 'string' ? 'router' : (entry.provider !== undefined || entry.agentId !== undefined ? 'legacy' : 'unassigned'))
  const agentLabel = entry.agentDisplayName || view?.name || (agentId !== undefined ? viewsById.get(agentId)?.name : undefined) || (rawProvider !== undefined ? LEGACY_DISPLAY_BY_KEY[rawProvider] : undefined) || entry.providerName || '未归属'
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
    chain: entry.fallbackUsed ? '首选不可用 · 已启用备选' : (type === 'command' ? '命令委派' : source === 'native' ? '原生工具' : source === 'legacy' ? '历史旧记录' : source === 'unassigned' ? '未归属' : '首选'),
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

/** Mount the merged slash-command + dynamic delegation router plugin. */
export function apply(ctx, rawConfig) {
  const config = resolveConfig(rawConfig ?? {})
  const profileDir = profileDirOf(ctx)
  const unscopedState = profileDir === undefined && config.stateFile === ''
  const legacyFileDefault = resolveStateFile({}, undefined, process.env, homedir())
  const stateFile = resolveStateFile(config, profileDir)
  const legacyFile = stateFile === legacyFileDefault ? undefined : legacyFileDefault
  const usageFile = resolveUsageLedgerFile(config, profileDir)
  const legacyUsageFile = resolveUsageLedgerFile({}, undefined, process.env, homedir())
  const usageReadOnly = profileDir === undefined && config.usageLedgerFile === ''
  const legacyProviders = Object.fromEntries(SPECS.map((spec) => [spec.command, config[spec.providerField]]))
  const providerRegistered = (providerName) => {
    try { return ctx.subagents?.getProvider?.(providerName) !== undefined } catch { return false }
  }
  const store = createRouterStore({
    file: stateFile,
    ...(legacyFile === undefined ? {} : { legacyFile }),
    legacyProviders,
    providerRegistered,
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
  const runInstanceId = randomUUID()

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
    const matching = entries.filter((entry) => entry && (entry.agentId === agent.id || (agent.origin === 'legacy' && entry.agentId === undefined && (entry.provider === agent.id || entry.providerName === agent.providerName))))
    const latest = matching.find((entry) => typeof entry.limit === 'string' && /(?:5h|7d):\d/u.test(entry.limit))
    if (latest === undefined) {
      const detail = agent.origin === 'legacy' && agent.id === 'pi' ? '由 Pi 自身配置决定' : agent.origin === 'legacy' && agent.id === 'zcode' ? '由 zcode 账号管理' : '尚未收到该子智能体的额度上报'
      return { ...unreportedQuota('未上报', detail), status: 'unreported', stale: false }
    }
    const windows = parseLimitWindows(latest.limit)
    if (windows.length === 0) return { ...unreportedQuota('未上报', '尚未收到有效的额度窗口上报'), status: 'unreported', stale: false }
    const planMatch = latest.limit.match(/^([a-zA-Z]+)/u)
    const q = quotaViewFromWindows(windows, { source: 'usage', sourceLabel: '子智能体上报', updatedAt: latest.at, ...(agent.origin === 'legacy' && agent.id === 'codex' && planMatch ? { plan: planDisplay(planMatch[1]) } : {}) })
    let ageLimit = 24 * 60 * 60 * 1000
    if (windows.some((w) => w.short === '5h')) ageLimit = Math.min(ageLimit, 5 * 60 * 60 * 1000)
    if (windows.some((w) => w.short === '7d')) ageLimit = Math.min(ageLimit, 7 * 24 * 60 * 60 * 1000)
    const stale = typeof latest.at === 'number' && now - latest.at > ageLimit
    return { ...q, status: stale ? 'stale' : 'reported', stale, ...(stale ? { staleNotice: '旧值 · 上次更新 ' + formatClock(latest.at) + '，可能已过期' } : {}) }
  }

  function usageForAgent(agent, entries, now) {
    const since = now - 7 * 24 * 60 * 60 * 1000
    const recent = entries.filter((entry) => entry && typeof entry.at === 'number' && entry.at >= since && (entry.agentId === agent.id || (agent.origin === 'legacy' && entry.agentId === undefined && (entry.provider === agent.id || entry.providerName === agent.providerName))))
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
      const modelInfo = legacyModelInfo(agent, ps.provider)
      const quota = quotaForAgent(agent, entries, now)
      const usage7 = usageForAgent(agent, entries, now)
      const refs = usedBy.get(agent.id) || []
      const originLabel = agent.origin === 'legacy' ? '迁移预设' : '手动接入'
      return {
        key: agent.id,
        id: agent.id,
        command: agent.id,
        name: agent.displayName,
        displayName: agent.displayName,
        sub: originLabel + (ps.registration === 'registered' ? '' : ' · 未注册'),
        origin: agent.origin,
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
        model: modelInfo.label,
        modelState: { status: modelInfo.actual === undefined ? 'unreported' : 'reported', ...(modelInfo.actual === undefined ? {} : { value: modelInfo.actual, source: 'builtin_hint' }) },
        auth: { status: 'unreported', label: '未上报' },
        account: agent.origin === 'legacy' ? (agent.id === 'codex' ? (quota.plan || '—') : agent.id === 'antigravity' ? 'Google 账号（由 agy 管理）' : agent.id === 'pi' ? '由 Pi 自身配置决定' : 'zcode 账号') : '由 Provider 管理',
        quota,
        usage7,
        note: quota.note || '',
      }
    })
  }

  function resolveAgentForProvider(providerName) {
    const agent = store.getSettings().agents.find((entry) => entry.providerName === providerName)
    return agent === undefined ? undefined : { id: agent.id, bindingEpoch: agent.bindingEpoch, displayName: agent.displayName, origin: agent.origin }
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

  const tracker = createRunTracker({
    store,
    ledger,
    parseSettlementRecord,
    resolveAgentByProvider: resolveAgentForProvider,
    onTerminal,
    onError: () => { ctx.logger?.warn?.('dsh-subagent-router: lifecycle attribution failed (safe diagnostic)') },
  })
  if (typeof ctx.effect === 'function') {
    ctx.effect(() => () => {
      try { tracker.dispose() } catch { /* auxiliary */ }
    }, 'dsh-subagent-router: run tracker')
  }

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

  function importLegacyUsage() {
    if (legacyUsageFile === usageFile || !existsSync(legacyUsageFile)) return
    try {
      const parsed = JSON.parse(readFileSync(legacyUsageFile, 'utf8'))
      if (!Array.isArray(parsed?.entries)) return
      for (const entry of parsed.entries) ledger.add(entry)
    } catch { ctx.logger?.warn?.('dsh-subagent-router: legacy usage import skipped (safe diagnostic)') }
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

  async function launchAgent({ agent, slot, taskId, taskText, title, parent, signal, provider }) {
    const name = childName()
    const model = legacyModelValue(agent, provider)
    let attempt
    try {
      attempt = store.addAttempt(taskId, {
        agentId: agent.id,
        agentDisplayName: agent.displayName,
        providerName: agent.providerName,
        bindingEpoch: agent.bindingEpoch,
        slot,
        childName: name,
        model,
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
      try {
        tracker.registerAttempt({
          taskId,
          attemptId: attempt.id,
          agentId: agent.id,
          providerName: agent.providerName,
          bindingEpoch: agent.bindingEpoch,
          childId: started.childId,
          childName: started.name,
        })
      } catch {
        // Bookkeeping must never turn a successfully started child into a
        // failed launch (which would invite an unwanted retry).
        try {
          store.bindAttempt(taskId, attempt.id, {
            childId: started.childId,
            childSessionId: started.childId,
            childName: started.name,
            status: 'running',
          })
        } catch { /* safe diagnostic only */ }
      }
      void Promise.resolve(started.result).catch(() => {
        ctx.logger?.warn?.('dsh-subagent-router: activation result capture failed (safe diagnostic)')
      })
      return { attempt, started, name: started.name, model }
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

  async function executeDelegation(spec, invocation) {
    const taskText = invocation.rawInput.trim()
    if (taskText.length === 0) return { kind: 'error', text: usageText(spec) }
    if (invocation.signal?.aborted) return { kind: 'error', text: '命令已取消。' }
    const settings = store.getSettings()
    const agent = settings.agents.find((entry) => entry.id === spec.command)
    if (agent === undefined) {
      return { kind: 'error', text: `无法执行 /${spec.command}：当前没有已接入的兼容旧实例「${spec.command}」。请在「接入 Agent」中先手动接入。` }
    }
    const pre = preflightAgent(agent)
    if (!pre.ok) return { kind: 'error', text: `无法执行 /${spec.command}：${pre.message}` }
    let task
    try {
      task = store.createTask({ title: taskLabel(taskText), type: 'command', sessionId: sessionIdOf(invocation.agent), prompt: taskText })
    } catch {
      return { kind: 'error', text: `无法执行 /${spec.command}：无法记录任务，未启动子代理。` }
    }
    try {
      const signal = new AbortController().signal
      const launched = await launchAgent({ agent, slot: 'command', taskId: task.id, taskText, title: taskLabel(taskText), parent: invocation.agent, signal, provider: pre.ps.provider })
      if (isBlankAgent(ctx, invocation.agent) && typeof invocation.agent.followup === 'function') {
        try { invocation.agent.followup(blankSessionKickoff(spec.command, agent.displayName, taskText, launched.name, launched.model)) } catch { ctx.logger?.warn?.('dsh-subagent-router: blank-session kickoff failed') }
      }
      return {
        kind: 'success',
        text: `已启动 ${agent.displayName} 子智能体「${launched.name}」${launched.model === undefined ? '' : `（模型：${launched.model}）`}。完成后结果会回到当前会话。`,
      }
    } catch (error) {
      const safe = error instanceof RouterError ? error.message : '启动子代理失败（结果可能未知，未自动重试）'
      return { kind: 'error', text: `无法执行 /${spec.command}：${safe}` }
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
        provider: { type: 'string', description: '可选：子智能体 ID 或兼容旧别名；普通主 Agent 仅能选择当前路由主/备中 allowMainAgentRouting 为 true 的实例' },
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
            const launched = await launchAgent({ agent, slot: candidate.slot, taskId: task.id, taskText, title, parent: exec.agent, signal: exec.signal, provider: pre.ps.provider })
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
        description: '查看当前委派路由配置：任务类型、动态子智能体、首选/备选、启用状态、触发开关、状态摘要与当前 revision。只读。仅主 Agent 可调用，修改前先调用本工具获取 expected_revision。',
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
            '修改委派路由配置。仅主 Agent 可调用。不能管理子智能体实例、CLI、环境或 Provider 配置，也不能修改 allowMainAgentRouting。',
            '先调用 delegation_router_get 读取当前 revision，再提交 expected_revision 与 operations；任何一项校验失败则整批不生效。',
            '支持 op：set_route、set_enabled、set_triggers、create_task_type、update_task_type、delete_task_type、reset_task_type。',
            '主 Agent 只能将路由目标指向 allowMainAgentRouting=true 的已接入实例；接入协助会话永远无权限。',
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

  for (const spec of SPECS) {
    ctx.commands.register({
      name: spec.command,
      description: '显式把任务交给兼容子智能体实例执行',
      input: { hint: '任务描述（纯文本）' },
      handler: (invocation) => executeDelegation(spec, invocation),
    })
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
          kind: 'exact', path: ROUTER_RUNS_API_PATH, auth: 'required',
          handler: (req, res, peer) => {
            if (!requireOwner(peer, res)) return
            if (req.method !== 'GET') { sendJson(res, 405, { ok: false, code: 'METHOD_NOT_ALLOWED', error: '只允许 GET' }, { allow: 'GET' }); return }
            let sessionId
            try {
              const url = new URL(typeof req.url === 'string' && req.url !== '' ? req.url : '/', 'http://localhost')
              const ids = url.searchParams.getAll('sessionId')
              if (ids.length !== 1) {
                sendJson(res, 400, { ok: false, code: 'INVALID_SESSION_ID', error: '必须提供唯一的 sessionId' })
                return
              }
              sessionId = ids[0]
            } catch {
              sendJson(res, 400, { ok: false, code: 'INVALID_SESSION_ID', error: '无效的请求地址' })
              return
            }
            if (typeof sessionId !== 'string' || sessionId.trim() === '' || sessionId.length > 512 || /[\u0000-\u001f\u007f]/u.test(sessionId)) {
              sendJson(res, 400, { ok: false, code: 'INVALID_SESSION_ID', error: 'sessionId 无效' })
              return
            }
            try {
              sendJson(res, 200, { ok: true, instanceId: runInstanceId, ...tracker.snapshotRuns(sessionId) })
            } catch {
              sendJson(res, 500, { ok: false, code: 'STATE_INVALID', error: '无法读取子智能体运行状态' })
            }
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
              const op = body.operation
              if (op === null || typeof op !== 'object' || Array.isArray(op)) throw new RouterError('VALIDATION_ERROR', '缺少 operation')
              let result
              let agent = undefined
              let agentId = op.id
              if (op.type === 'bind') {
                const ps = assertBindableProvider(op.providerName)
                result = store.bindAgent({ displayName: op.displayName, providerName: op.providerName, enabled: op.enabled, allowMainAgentRouting: op.allowMainAgentRouting === true }, { expectedRevision })
                agent = result.agent
                agentId = agent?.id
              } else if (op.type === 'rename') {
                result = store.updateAgent(op.id, { displayName: op.displayName }, { expectedRevision })
              } else if (op.type === 'enable' || op.type === 'disable') {
                result = store.updateAgent(op.id, { enabled: op.type === 'enable' }, { expectedRevision })
              } else if (op.type === 'setMainAgentRouting') {
                const allowed = op.allowed ?? op.allowMainAgentRouting
                result = store.updateAgent(op.id, { allowMainAgentRouting: allowed }, { expectedRevision })
              } else if (op.type === 'remove') {
                result = store.removeAgent(op.id, { expectedRevision })
                lastSuccess.delete(op.id); lastStartFailure.delete(op.id)
              } else {
                throw new RouterError('VALIDATION_ERROR', '未知的子智能体操作')
              }
              refreshPromptSection()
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
        disposers.push(webCtx.webServer.register({
          kind: 'exact', path: ROUTER_MIGRATE_API_PATH, auth: 'required',
          handler: async (req, res, peer) => {
            if (!requireOwner(peer, res)) return
            if (req.method !== 'POST') { sendJson(res, 405, { ok: false, code: 'METHOD_NOT_ALLOWED', error: '只允许 POST' }, { allow: 'POST' }); return }
            if (!requireWriteSecurity(req, res)) return
            try {
              const body = await readBody(req)
              const action = body.action
              if (action === 'importLegacy' || action === 'import_legacy') {
                try {
                  const imported = store.importLegacy()
                  importLegacyUsage()
                  refreshPromptSection()
                  sendJson(res, 200, { ok: true, imported: true, revision: imported.revision, store: store.getStateInfo(), settings: store.getSettings(), agents: buildAgentViews(store.getSettings(), ledger.snapshot()) })
                } catch (error) {
                  if (error instanceof RouterError && error.code === 'MIGRATION_CONFLICT') {
                    sendJson(res, 409, { ok: false, code: 'MIGRATION_CONFLICT', error: error.message, store: store.getStateInfo() })
                  } else { throw error }
                }
              } else if (action === 'resolveConflicts' || action === 'resolve_conflicts') {
                const revision = body.expectedRevision ?? body.revision
                const result = store.resolveMigrationConflicts(body.choices || {}, { expectedRevision: revision })
                refreshPromptSection()
                sendJson(res, 200, { ok: true, updated: result.applied, revision: result.revision, changes: result.changes, settings: result.settings, agents: buildAgentViews(result.settings, ledger.snapshot()), store: store.getStateInfo() })
              } else {
                throw new RouterError('VALIDATION_ERROR', '未知的迁移操作')
              }
            } catch (error) { sendRouterError(res, error) }
          },
        }))
        return () => {
          for (const dispose of disposers) { try { if (typeof dispose === 'function') dispose() } catch { /* auxiliary */ } }
        }
      }, 'dsh-subagent-router: settings API')
    })
  }

  console.log('[dsh-subagent-router] plugin ready (commands: /' + SPECS.map((spec) => spec.command).join(', /') + '; dynamic delegate router)')
}
