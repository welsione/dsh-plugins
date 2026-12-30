/**
 * Slash commands that explicitly start a registered subagent provider.
 *
 * `/codex <task>` and `/antigravity <task>` hand the task directly to the
 * matching provider through `ctx.subagents.startActivation` — no model turn is
 * needed to choose or fill a delegation tool call. The command returns as soon
 * as the child is published; the provider's completion notice arrives in the
 * parent conversation when the run settles.
 *
 * @module dsh-subagent-router
 */

import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import z from '@deepseek-ai/schemastery'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import {
  createUsageLedger,
  parseSettlementRecord,
  resolveUsageLedgerFile,
  USAGE_API_PATH,
} from './usage-ledger.js'
import {
  createRouterStore,
  BUILTIN_TASK_TYPE_IDS,
  RouterError,
  resolveStateFile,
  PROVIDER_KEYS,
} from './router-store.js'

/** Plugin id used by the loader and diagnostics. */
export const name = 'subagent-router'
/** Services the plugin needs: commands, subagents, model tools and the system prompt registry. */
export const inject = ['commands', 'subagents', 'tools', 'systemPrompt']

const AGENT_MANAGEMENT_MODES = ['off', 'read', 'routes', 'manage']

/** Deployment settings for the explicit delegation commands. */
export const Config = z.object({
  /** Subagent provider name registered by the Codex subagent plugin. */
  codexProvider: z.string().min(1).default('codex'),
  /** Subagent provider name registered by the Antigravity subagent plugin. */
  antigravityProvider: z.string().min(1).default('antigravity'),
  /** Subagent provider name registered by the ZCode subagent plugin. */
  zcodeProvider: z.string().min(1).default('zcode'),
  /** Subagent provider name registered by the pi subagent plugin. */
  piProvider: z.string().min(1).default('pi'),
  /** Optional local JSON ledger path for the Settings usage page; empty uses $DSH_HOME/subagent-usage.json. */
  usageLedgerFile: z.string().default(''),
  /** Optional router state file path; empty uses $DSH_HOME/delegation-router-state.json. */
  stateFile: z.string().default(''),
  /** What the main Agent may do with the delegation router: off / read / routes / manage. */
  agentRouterManagement: z.union([...AGENT_MANAGEMENT_MODES]).default('manage'),
  /** Whether the main Agent may delete custom task types in manage mode. */
  agentRouterAllowDelete: z.boolean().default(false),
})

const SPECS = Object.freeze([
  Object.freeze({ command: 'codex', providerField: 'codexProvider', display: 'Codex', namePrefix: 'codex' }),
  Object.freeze({ command: 'antigravity', providerField: 'antigravityProvider', display: 'Antigravity', namePrefix: 'antigravity' }),
  Object.freeze({ command: 'zcode', providerField: 'zcodeProvider', display: 'ZCode', namePrefix: 'zcode' }),
  Object.freeze({ command: 'pi', providerField: 'piProvider', display: 'Pi', namePrefix: 'pi' }),
])

/**
 * Validate and normalize raw configuration, including calls made outside the
 * DSH loader (tests and programmatic mounts). Throws on invalid input.
 *
 * @param {Record<string, unknown> | undefined} raw - configuration as supplied by the loader.
 * @returns {Record<string, string>} resolved provider name by config field.
 */
export function resolveConfig(raw = {}) {
  const config = Config(raw === null || raw === undefined ? {} : raw)
  /** @type {Record<string, string>} */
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

/**
 * Read the model and reasoning-effort defaults from Codex's native config.toml.
 * Only top-level scalar assignments are considered; missing or unreadable files
 * simply yield no hint.
 *
 * @param {Record<string, string | undefined>} [env] - environment carrying optional CODEX_HOME.
 * @param {string} [homeDir] - user home used when CODEX_HOME is unset.
 * @returns {{ model?: string, effort?: string }} resolved top-level values.
 */
export function readCodexModelInfo(env = process.env, homeDir = homedir()) {
  try {
    const codexHome = typeof env.CODEX_HOME === 'string' && env.CODEX_HOME.trim() !== ''
      ? env.CODEX_HOME.trim()
      : join(homeDir, '.codex')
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
    return {
      ...model === undefined ? {} : { model },
      ...effort === undefined ? {} : { effort },
    }
  } catch {
    return {}
  }
}

/**
 * Best-effort read of the model label that the Antigravity CLI reports as its
 * selected model. The CLI has no public query API; its rotating log is the
 * only local record. Missing logs simply fall back to "CLI default".
 *
 * @param {string} [homeDir] - user home containing .gemini/antigravity-cli/cli.log.
 * @returns {string | undefined} selected display label, e.g. "Gemini Neon (High)".
 */
export function readAntigravityCliModel(homeDir = homedir()) {
  try {
    const text = readFileSync(join(homeDir, '.gemini', 'antigravity-cli', 'cli.log'), 'utf8')
    let label
    for (const line of text.split(/\r?\n/u)) {
      const match = line.match(/selected model override to backend: label="([^"]+)"/u)
      if (match !== null) label = match[1]
    }
    return label
  } catch {
    return undefined
  }
}

/** Describe the configured/default model shown in a command acknowledgement. */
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

/** Build a human-readable usage error for one command. */
export function usageText(spec) {
  return `用法：/${spec.command} <任务描述>\n把任务显式交给 ${spec.display} 子代理执行（纯文本，一次性；不支持追问）。`
}

/** Build a unique, schema-valid child name for one invocation. */
function childName(prefix) {
  return `${prefix}-${randomUUID().slice(0, 8)}`
}

/** Build the user-role note that starts a turn for a blank new-session composer. */
function blankSessionKickoff(spec, task, name, model) {
  const text = [
    `通过 /${spec.command} 启动了 ${spec.display} 子代理「${name}」${model === undefined ? '' : `（模型：${model}）`}。`,
    '',
    '任务：',
    task,
    '',
    '子代理正在后台运行，完成后会自动把结果送回本会话。请等待完成通知，不要重复启动或调用子代理。',
  ].join('\n')
  return {
    id: randomUUID(),
    role: 'user',
    content: [{ type: 'text', text }],
    source: { kind: 'user' },
  }
}

/** Whether the exact live agent has not started its first turn yet (new-session hero). */
function isBlankAgent(ctx, agent) {
  try {
    const agents = typeof ctx.get === 'function' ? ctx.get('agents') : undefined
    if (agents === undefined || typeof agents.turnBoundaryOf !== 'function') return false
    const boundary = agents.turnBoundaryOf(agent.session)
    return boundary.openTurnStartSeq === null && boundary.lastTurn === 0
  } catch {
    return false
  }
}

const PROVIDER_FIELD_BY_KEY = Object.freeze({
  codex: 'codexProvider',
  antigravity: 'antigravityProvider',
  zcode: 'zcodeProvider',
  pi: 'piProvider',
})
const PROVIDER_DISPLAY_BY_KEY = Object.freeze({ codex: 'Codex', antigravity: 'Antigravity', zcode: 'ZCode', pi: 'Pi' })
const ROUTER_STATE_API_PATH = '/api/delegation-router/state'
const ROUTER_SETTINGS_API_PATH = '/api/delegation-router/settings'
const ROUTER_PREVIEW_API_PATH = '/api/delegation-router/preview'

function providerNameForKey(key, config) {
  const field = PROVIDER_FIELD_BY_KEY[key]
  return field === undefined ? key : config[field]
}

function providerDisplayFor(key) {
  return PROVIDER_DISPLAY_BY_KEY[key] || key
}

function sessionIdOf(agent) {
  try {
    const id = agent?.session?.id
    return typeof id === 'string' ? id : undefined
  } catch {
    return undefined
  }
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
    windows.push({
      key, label, short, remaining, usedPercent: used,
      note: '已用 ' + match[1] + '%',
      ...(remaining <= 10 ? { warn: true } : {}),
    })
  }
  return windows
}

function quotaViewFromWindows(windows, meta) {
  const list = Array.isArray(windows) ? windows : []
  const summary = list.map((w) => (w.short || w.label) + ' 剩余 ' + w.remaining + '%').join(' · ')
  const updatedAt = typeof meta.updatedAt === 'number' ? meta.updatedAt : undefined
  const detail = updatedAt !== undefined
    ? '更新 ' + formatClock(updatedAt) + ' · ' + (meta.sourceLabel || '')
    : (meta.detail || '')
  return {
    available: true,
    source: meta.source || 'none',
    sourceLabel: meta.sourceLabel || '',
    updatedAt,
    plan: meta.plan,
    windows: list,
    summary: meta.summary || summary,
    detail,
    warn: list.some((w) => w.warn === true || w.remaining <= 20),
    note: meta.note || '',
  }
}

function unreportedQuota(summary, detail, note = '') {
  return {
    available: false,
    source: 'none',
    sourceLabel: '',
    updatedAt: undefined,
    windows: [],
    summary,
    detail,
    warn: false,
    note,
  }
}

function sortedTaskTypes(settings) {
  const types = Array.isArray(settings?.taskTypes) ? settings.taskTypes : []
  return [...types].sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || String(a.id).localeCompare(String(b.id)))
}

function buildRouteGroups(settings) {
  const groups = Array.isArray(settings?.groups) ? settings.groups : []
  const byId = new Map(groups.map((group) => [group.id, group]))
  return sortedTaskTypes(settings).map((type) => ({
    key: type.id,
    label: type.label,
    hint: type.description || type.promptHint || '',
    types: [type.id],
    groupId: type.groupId,
    groupLabel: byId.get(type.groupId)?.label || type.groupId,
    builtin: BUILTIN_TASK_TYPE_IDS.includes(type.id),
  }))
}

function routeSummary(route) {
  if (route === undefined || route === null) return ''
  const backup = route.backup === 'none' || route.backup === undefined
    ? '，不设备选'
    : '，不可用时启用备选 ' + providerDisplayFor(route.backup)
  return '首选 ' + providerDisplayFor(route.primary) + backup
}

function buildPromptText(settings) {
  const lines = [
    '## 子代理委派',
    '当请求符合下列任务类型时，如果对应路由已启用，请先调用 delegate 工具让子代理参与，不要自己先完成整个任务。',
    '按任务类型选择子代理（task_type 使用括号前的任务 ID 或查看 delegation_router_get）：',
  ]
  let any = false
  for (const type of sortedTaskTypes(settings)) {
    const route = settings.routes?.[type.id]
    if (route === undefined || route.enabled === false) continue
    const hint = [type.description, type.promptHint].filter((part) => typeof part === 'string' && part.trim() !== '').join('；')
    lines.push('- ' + type.label + ' [' + type.id + ']' + (hint === '' ? '' : '（' + hint + '）：') + routeSummary(route))
    any = true
  }
  if (!any) return ''
  lines.push('先读必要上下文，再把目标、约束、验收标准写进 task；同一任务只派一次。')
  lines.push('若首选子代理在执行中途失败，可用同一 task_type 再次调用 delegate 并传 provider=该路由的备选提供方 key 重试；这属于同一次委派重试，不算重复派发，不要绕过 delegate 直接调用底层子代理工具。')
  lines.push('调用 delegate 后结束本轮并等待完成通知。简单明确的单点修改、补测试、改文档、格式化和小问答由主模型直接处理，无需委派；但涉及下一步规划、路线或优先级建议的请求属于规划类，不要当作简单小问答跳过。')
  return lines.join('\n')
}

function buildToolDescription() {
  return [
    '把任务委派给子代理并按当前任务类型路由启动：默认先试首选，启动失败时自动启用备选；若首选在执行中途失败，可用同一 task_type 再次调用并传 provider=该路由的备选提供方 key 重试。',
    'task_type 必须是当前已启用的任务类型 ID；可参考系统提示中的「子代理委派」列表，或调用 delegation_router_get 查看当前任务类型与路由。',
    '当请求属于方案设计、代码/设计评审、疑难排查、第二意见、摘要/提取/样板或其它已定义任务类型时优先调用；简单明确的单点修改、补测试、改文档和小问答由主模型直接完成。',
    '调用前先读必要上下文；task 必须是自包含的完整说明（目标、背景/关键文件、约束、验收标准和期望输出）。',
    '调用后结束本轮并等待完成通知；同一任务不要重复启动（首选中途失败后的备选重试除外）。',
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
    const blocks = typeof message.content === 'string'
      ? [{ type: 'text', text: message.content }]
      : (Array.isArray(message.content) ? message.content : [])
    const text = blocks
      .filter((block) => block?.type === 'text' && typeof block.text === 'string')
      .map((block) => block.text)
      .join('\n')
      .trim()
    if (text === '' || text.startsWith('/')) continue
    texts.push(text)
  }
  return texts.join('\n').slice(0, 20000)
}

function matchReminderTypes(text, settings) {
  const matched = []
  for (const type of sortedTaskTypes(settings)) {
    const route = settings.routes?.[type.id]
    if (route === undefined || route.enabled === false) continue
    const pattern = REMINDER_PATTERNS[type.id]
    if ((pattern !== undefined && pattern.test(text)) || (Array.isArray(type.keywords) && type.keywords.some((keyword) => keywordMatches(keyword, text)))) {
      matched.push(type.id)
    }
  }
  return matched
}

function buildReminderText(settings, matchedTypes) {
  const typeById = new Map(sortedTaskTypes(settings).map((type) => [type.id, type]))
  const labels = [...new Set(matchedTypes.map((type) => typeById.get(type)?.label || type))]
  const mapping = [...new Set(matchedTypes.map((type) => {
    const route = settings.routes[type]
    if (route === undefined) return ''
    const primary = providerDisplayFor(route.primary)
    const backup = route.backup === 'none' || route.backup === route.primary ? '' : '（备选 ' + providerDisplayFor(route.backup) + '）'
    return (typeById.get(type)?.label || type) + ' → ' + primary + backup
  }).filter((line) => line !== ''))]
  return [
    '<system-reminder>',
    '本轮请求看起来涉及可委派的子代理工作：' + labels.join('、') + '。',
    '如果确实适合委派，请先调用 delegate 工具再开始本任务（' + mapping.join('；') + '）；同一任务只派一次，调用后结束本轮等待结果。',
    '如果只是简单问答或明确的单点修改，可以忽略本提醒直接完成。',
    '</system-reminder>',
  ].join('\n')
}

function createReminderMessage(settings, matchedTypes) {
  const typeById = new Map(sortedTaskTypes(settings).map((type) => [type.id, type]))
  const labels = [...new Set(matchedTypes.map((type) => typeById.get(type)?.label || type))]
  return createUserMessage({
    content: [{ type: 'text', text: buildReminderText(settings, matchedTypes) }],
    source: {
      kind: 'delegation-reminder',
      form: 'notice',
      summary: '委派提醒：' + labels.join(' / '),
    },
  })
}

function isRootSessionAgent(ctx, agent) {
  try {
    if (typeof ctx.subagents?.namesOf !== 'function') return true
    const names = ctx.subagents.namesOf(agent)
    return names === undefined || names.parent === undefined
  } catch {
    return false
  }
}

function toRecordView(entry, tasksById) {
  const rawProvider = typeof entry.provider === 'string' ? entry.provider : 'unknown'
  const providerKey = PROVIDER_KEYS.includes(rawProvider) ? rawProvider : rawProvider
  const task = typeof entry.taskId === 'string' ? tasksById.get(entry.taskId) : undefined
  const type = entry.taskType || task?.type || 'command'
  const failed = typeof entry.stopReason === 'string' && entry.stopReason !== '' && entry.stopReason !== 'completed'
  const status = failed ? 'failed' : entry.fallbackUsed ? 'fallback' : 'success'
  return {
    id: entry.id,
    task: entry.taskId || null,
    at: entry.at,
    title: entry.title || task?.title || '命令委派',
    type,
    typeLabel: entry.taskTypeLabel || task?.typeLabel || '',
    provider: providerKey,
    providerLabel: providerDisplayFor(providerKey),
    chain: entry.fallbackUsed ? '首选不可用 · 已启用备选' : (type === 'command' ? '命令委派' : '首选'),
    child: entry.name,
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
    attemptNumber: entry.attemptNumber,
    fallbackUsed: Boolean(entry.fallbackUsed),
  }
}

function providerQuotaFromUsage(key, entries) {
  const latest = entries.find((entry) => entry.provider === key && typeof entry.limit === 'string' && /(?:5h|7d):\d/u.test(entry.limit))
  if (latest === undefined) return undefined
  const windows = parseLimitWindows(latest.limit)
  if (windows.length === 0) return undefined
  const planMatch = latest.limit.match(/^([a-zA-Z]+)/u)
  return quotaViewFromWindows(windows, {
    source: 'usage', sourceLabel: '提供方上报', updatedAt: latest.at,
    ...(key === 'codex' && planMatch ? { plan: planDisplay(planMatch[1]) } : {}),
  })
}

function buildProviderViews({ config, ctx, entries, records }) {
  const now = Date.now()
  const views = []
  for (const spec of SPECS) {
    const key = spec.command
    const providerName = config[spec.providerField]
    const provider = ctx.subagents.getProvider(providerName)
    const registered = provider !== undefined
    let modelLabel
    if (key === 'codex') modelLabel = provider === undefined ? '由 Codex 配置决定' : (modelHint(spec, provider) || '由 Codex 配置决定')
    else if (key === 'antigravity') modelLabel = provider === undefined ? '由 CLI 当前选择' : (modelHint(spec, provider) || '由 CLI 当前选择')
    else if (key === 'pi') modelLabel = (typeof provider?.config?.model === 'string' && provider.config.model.trim() !== '') ? provider.config.model.trim() : '由 Pi 自身配置决定'
    else modelLabel = '由 zcode 自身选择'
    const sub = registered
      ? (key === 'pi' ? 'CLI' : key === 'zcode' ? '已安装' : '订阅 · 高级')
      : '未注册'
    let quota
    if (key === 'pi') {
      quota = unreportedQuota('未上报', '由 Pi 自身配置决定')
    } else if (key === 'zcode') {
      quota = providerQuotaFromUsage(key, entries) || unreportedQuota('未上报', '由 zcode 账号管理')
    } else {
      quota = providerQuotaFromUsage(key, entries) || unreportedQuota('未上报', '尚未收到该提供方的额度上报')
    }
    const recent = records.filter((r) => r.provider === key && typeof r.at === 'number' && r.at >= now - 7 * 24 * 60 * 60 * 1000)
    const tokens = recent.reduce((sum, r) => sum + (typeof r.total === 'number' ? r.total : 0), 0)
    const durations = recent.map((r) => r.duration).filter((d) => typeof d === 'number' && d > 0)
    const avgDuration = durations.length > 0 ? durations.reduce((a, b) => a + b, 0) / durations.length : undefined
    const account = key === 'codex'
      ? (quota.plan || '—')
      : key === 'antigravity' ? 'Google 账号（由 agy 管理）' : key === 'pi' ? '由 Pi 自身配置决定' : 'zcode 账号'
    views.push({
      key,
      name: providerDisplayFor(key),
      sub,
      registered,
      providerName,
      model: modelLabel,
      available: registered,
      account,
      quota,
      usage7: { count: recent.length, tokens, avgDuration },
      note: quota.note || '',
    })
  }
  return { providers: views }
}

/**
 * Execute one explicit delegation command.
 *
 * @param {any} ctx - plugin context carrying `subagents`.
 * @param {{ codexProvider: string, antigravityProvider: string }} config - resolved settings.
 * @param {typeof SPECS[number]} spec - command metadata.
 * @param {any} invocation - DSH command invocation.
 * @param {AbortSignal} signal - plugin-lifetime signal passed to the activation.
 * @returns {Promise<{ kind: 'success' | 'error', text: string }>} command result shown by the UI.
 */
async function executeDelegation(ctx, config, spec, invocation, signal, store) {
  const task = invocation.rawInput.trim()
  if (task.length === 0) return { kind: 'error', text: usageText(spec) }
  if (invocation.signal.aborted) return { kind: 'error', text: '命令已取消。' }

  const providerName = config[spec.providerField]
  const provider = ctx.subagents.getProvider(providerName)
  if (provider === undefined) {
    return {
      kind: 'error',
      text: `无法执行 /${spec.command}：没有注册名为 "${providerName}" 的子代理提供方。请确认对应的子代理插件已安装并启用。`,
    }
  }
  const model = modelHint(spec, provider)

  try {
    const started = await ctx.subagents.startActivation({
      provider: providerName,
      label: taskLabel(task),
      name: childName(spec.namePrefix),
      prompt: [{ type: 'text', text: task }],
      parent: invocation.agent,
      signal,
      delivery: 'parent',
    })
    // The manager owns result settlement for parent-delivered activations.
    // Attach a catch only so a capture failure cannot surface as unhandled.
    void Promise.resolve(started.result).catch((error) => {
      ctx.logger?.warn?.(`dsh-subagent-router: ${spec.display} result capture failed: ${error instanceof Error ? error.message : String(error)}`)
    })

    if (store !== undefined) {
      try {
        const commandTask = store.createTask({
          title: taskLabel(task),
          type: 'command',
          sessionId: sessionIdOf(invocation.agent),
          prompt: task,
        })
        store.addAttempt(commandTask.id, {
          provider: spec.command,
          slot: 'command',
          childName: started.name,
          model,
        })
      } catch (error) {
        ctx.logger?.warn?.(`dsh-subagent-router: could not record command task: ${error instanceof Error ? error.message : String(error)}`)
      }
    }

    // A command executed from the hero (blank new conversation) produces no
    // prompt and no turn; the UI would stay on the hero until the subagent
    // notice eventually starts turn 1 - after a long wait, or never visible
    // if the user opened another session. Kick off one short turn now: it
    // makes the session non-blank/listed immediately and leaves a visible
    // record, while the actual task still runs only in the child.
    if (isBlankAgent(ctx, invocation.agent) && typeof invocation.agent.followup === 'function') {
      try {
        invocation.agent.followup(blankSessionKickoff(spec, task, started.name, model))
      } catch (error) {
        ctx.logger?.warn?.(`dsh-subagent-router: could not start the blank-session turn: ${error instanceof Error ? error.message : String(error)}`)
      }
    }

    return {
      kind: 'success',
      text: `已启动 ${spec.display} 子代理「${started.name}」${model === undefined ? '' : `（模型：${model}）`}。完成后结果会回到当前会话。`,
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return { kind: 'error', text: `启动 ${spec.display} 子代理失败：${message}` }
  }
}

/** Read a bounded JSON request body. */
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

/**
 * Mount the merged slash-command + delegation-router plugin.
 *
 * @param {any} ctx - plugin context.
 * @param {Record<string, unknown> | undefined} rawConfig - profile configuration.
 */
export function apply(ctx, rawConfig) {
  const config = resolveConfig(rawConfig ?? {})

  // Children started from a command outlive the command invocation. Cancel
  // them only when this plugin itself is disposed.
  const lifetime = new AbortController()
  ctx.effect(() => () => {
    lifetime.abort(new Error('dsh-subagent-router disposed'))
  }, 'dsh-subagent-router lifetime')

  const store = createRouterStore({
    file: resolveStateFile(config),
    onError: (error) => ctx.logger?.warn?.('dsh-subagent-router: router state unavailable: ' + error.message),
  })

  let disposePromptSection
  function refreshPromptSection() {
    if (typeof disposePromptSection === 'function') {
      try { disposePromptSection() } catch {}
      disposePromptSection = undefined
    }
    if (ctx.systemPrompt === undefined || typeof ctx.systemPrompt.section !== 'function') return
    const settings = store.getSettings()
    if (settings.triggers.systemPrompt !== true) return
    const text = buildPromptText(settings)
    if (text === '') return
    try {
      disposePromptSection = ctx.systemPrompt.section({
        name: 'delegation-router',
        order: 300,
        text,
        interpolate: false,
      })
    } catch (error) {
      ctx.logger?.warn?.('dsh-subagent-router: could not register prompt section: ' + (error instanceof Error ? error.message : String(error)))
    }
  }
  refreshPromptSection()
  if (ctx.systemPrompt !== undefined && typeof ctx.systemPrompt.section === 'function') {
    ctx.effect(() => () => {
      if (typeof disposePromptSection === 'function') {
        disposePromptSection()
        disposePromptSection = undefined
      }
    }, 'dsh-subagent-router: prompt section')
  }

  // Lightweight per-step reminder: when a direct human request looks like a
  // good delegation candidate, append a collapsed notice to the entering
  // batch. This never starts a subagent by itself; the main model decides.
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
      const present = decision.messages.filter((message) => message?.source?.kind === 'user'
        && payload.messages.some((claimed) => claimed?.id === message.id))
      if (present.length === 0) return decision
      const text = directUserText(present)
      if (text === '') return decision
      const matched = matchReminderTypes(text, settings)
      if (matched.length === 0) return decision
      const reminder = createReminderMessage(settings, matched)
      const presentIds = new Set(present.map((message) => message.id))
      const lastClaimed = decision.messages.findLastIndex((message) => presentIds.has(message.id))
      const messages = [...decision.messages]
      messages.splice(lastClaimed + 1, 0, reminder)
      return { ...decision, messages }
    } catch (error) {
      ctx.logger?.warn?.('dsh-subagent-router: reminder injection failed: ' + (error instanceof Error ? error.message : String(error)))
      return decision
    }
  })

  for (const spec of SPECS) {
    ctx.commands.register({
      name: spec.command,
      description: '显式把任务交给 ' + spec.display + ' 子代理执行',
      input: { hint: '任务描述（纯文本）' },
      handler: (invocation) => executeDelegation(ctx, config, spec, invocation, lifetime.signal, store),
    })
  }

  const ledger = createUsageLedger({
    file: resolveUsageLedgerFile(config),
    onError: (error) => ctx.logger?.warn?.('dsh-subagent-router: usage ledger unavailable: ' + error.message),
  })
  // Every subagent completion notice (command-, tool- or delegate-initiated)
  // is a durable user message. Deriving the ledger from that log keeps one
  // source independent of which action started the child.
  ctx.on('session/event', (session, event) => {
    const meta = store.observeSettlement(session, event)
    const record = parseSettlementRecord(session, event)
    if (record === undefined) return
    if (meta !== undefined) {
      record.taskId = meta.taskId
      record.title = meta.title
      record.taskType = meta.taskType
      if (meta.taskTypeLabel !== undefined) record.taskTypeLabel = meta.taskTypeLabel
      record.attemptId = meta.attemptId
      record.attemptNumber = meta.attemptNumber
      record.fallbackUsed = meta.fallbackUsed
      store.attachAttemptUsage(meta.taskId, meta.attemptId, record)
    }
    ledger.add(record)
  })

  function taskTypeView(type) {
    return {
      id: type.id,
      label: type.label,
      description: type.description || '',
      promptHint: type.promptHint || '',
      keywords: Array.isArray(type.keywords) ? [...type.keywords] : [],
      groupId: type.groupId,
      order: type.order,
      builtin: BUILTIN_TASK_TYPE_IDS.includes(type.id),
    }
  }

  function providerDirectory() {
    return SPECS.map((spec) => {
      const providerName = config[spec.providerField]
      const registered = ctx.subagents.getProvider(providerName) !== undefined
      return { key: spec.command, name: spec.display, providerName, registered, available: registered }
    })
  }

  function routerPermissions() {
    const mode = config.agentRouterManagement
    return {
      mode,
      canRead: mode !== 'off',
      canUpdate: mode === 'routes' || mode === 'manage',
      canManageTaskTypes: mode === 'manage',
      canDeleteTaskTypes: mode === 'manage' && config.agentRouterAllowDelete === true,
      canManageTriggers: mode === 'manage',
    }
  }

  function isRootAgentStrict(agent) {
    if (agent === undefined) return false
    if (typeof ctx.subagents?.namesOf !== 'function') return false
    try {
      const names = ctx.subagents.namesOf(agent)
      return names !== undefined && names !== null && names.parent === undefined
    } catch {
      return false
    }
  }

  function asToolError(error) {
    if (error instanceof RouterError) return new Error(error.code + ': ' + error.message)
    return error instanceof Error ? error : new Error(String(error))
  }

  const OPERATION_MODE = Object.freeze({
    set_route: 'routes',
    set_enabled: 'routes',
    set_triggers: 'manage',
    create_task_type: 'manage',
    update_task_type: 'manage',
    delete_task_type: 'manage',
    reset_task_type: 'manage',
  })
  const MODE_RANK = Object.freeze({ off: 0, read: 1, routes: 2, manage: 3 })

  function assertOperationAllowed(op) {
    const required = OPERATION_MODE[op?.op]
    if (required === undefined) throw new RouterError('UNKNOWN_OPERATION', '未知操作：' + String(op?.op))
    if (MODE_RANK[config.agentRouterManagement] < MODE_RANK[required]) {
      throw new RouterError('FORBIDDEN', '当前 agentRouterManagement=' + config.agentRouterManagement + '，不允许 ' + required + ' 级操作：' + String(op?.op))
    }
    if (op?.op === 'delete_task_type' && config.agentRouterAllowDelete !== true) {
      throw new RouterError('FORBIDDEN', '当前配置不允许删除任务类型（agentRouterAllowDelete=false）')
    }
  }

  if (ctx.tools !== undefined && typeof ctx.tools.register === 'function') {
    const delegateTool = defineTool({
      name: 'delegate',
      host: 'independent',
      description: buildToolDescription(),
      parameters: {
        task_type: {
          type: 'string',
          required: true,
          description: '任务类型 ID（当前已定义的任务类型见系统提示「子代理委派」列表或 delegation_router_get）',
        },
        task: {
          type: 'string',
          required: true,
          description: '完整自包含的任务说明：目标、背景/关键文件、约束、验收标准和期望输出',
        },
        provider: {
          type: 'string',
          description: '可选：本次委派指定提供方 key（codex/antigravity/pi/zcode）；仅允许当前任务路由的首选或备选，用于首选运行中途失败后的备选重试',
        },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            name: { type: 'string', required: true },
            provider: { type: 'string', required: true },
            fallback: { type: 'boolean', required: true },
          },
        },
        render: (_args, value) => [{
          type: 'text',
          text: '已启动 ' + providerDisplayFor(value.provider) + ' 子代理 ' + value.name
            + (value.fallback ? '（首选不可用，已启用备选）' : '')
            + '。完成后结果会通过完成通知回到本会话；请结束本轮等待通知，不要重复启动。',
        }],
      },
      async execute(args, exec) {
        if (exec.agent === undefined) throw new Error('delegate 需要主 Agent 会话上下文')
        const taskType = args.task_type
        const taskText = typeof args.task === 'string' ? args.task.trim() : ''
        if (taskText === '') throw new Error('task 不能为空')

        const settings = store.getSettings()
        const typeDef = settings.taskTypes.find((type) => type.id === taskType)
        if (typeDef === undefined) {
          throw new Error('未知的 task_type：' + String(taskType) + '；当前可用：' + settings.taskTypes.map((type) => type.id).join('、'))
        }
        const route = settings.routes[taskType]
        if (route === undefined || route.enabled === false) {
          throw new Error('任务类型 ' + taskType + ' 的路由已停用；请自行完成或先在设置中启用')
        }
        const routeKeys = [route.primary]
        if (route.backup !== 'none' && route.backup !== route.primary) routeKeys.push(route.backup)
        const requestedProvider = typeof args.provider === 'string' && args.provider.trim() !== ''
          ? args.provider.trim().toLowerCase()
          : undefined
        if (requestedProvider !== undefined && !routeKeys.includes(requestedProvider)) {
          throw new Error('provider 必须是当前任务路由的提供方 key（' + routeKeys.join('、') + '）：' + String(args.provider))
        }
        const title = taskLabel(taskText)
        const task = store.createTask({
          title,
          type: taskType,
          typeLabel: typeDef.label,
          sessionId: sessionIdOf(exec.agent),
          prompt: taskText,
        })
        const candidates = requestedProvider === undefined
          ? routeKeys.map((key) => ({ slot: key === route.primary ? 'primary' : 'backup', key }))
          : [{ slot: requestedProvider === route.primary ? 'primary' : 'backup', key: requestedProvider }]

        let lastError
        for (const candidate of candidates) {
          if (exec.signal?.aborted) { lastError = new Error('委派已取消'); break }
          const providerName = providerNameForKey(candidate.key, config)
          const provider = ctx.subagents.getProvider(providerName)
          const spec = SPECS.find((entry) => entry.command === candidate.key)
          const model = provider === undefined || spec === undefined ? undefined : modelHint(spec, provider)
          const name = childName(candidate.key)
          const attempt = store.addAttempt(task.id, {
            provider: candidate.key,
            slot: candidate.slot,
            childName: name,
            model,
          })
          if (attempt === undefined) break
          if (provider === undefined) {
            const message = '子代理提供方 "' + providerName + '" 未注册'
            store.finishAttempt(task.id, attempt.id, 'failed', message)
            lastError = new Error(message)
            continue
          }
          try {
            exec.signal?.throwIfAborted?.()
            const started = await ctx.subagents.startActivation({
              provider: providerName,
              label: title,
              name,
              prompt: [{ type: 'text', text: taskText }],
              parent: exec.agent,
              signal: exec.signal,
              delivery: 'parent',
            })
            store.bindAttempt(task.id, attempt.id, { childName: started.name })
            void Promise.resolve(started.result).catch((error) => {
              ctx.logger?.warn?.('dsh-subagent-router: delegate result capture failed: ' + (error instanceof Error ? error.message : String(error)))
            })
            return { name: started.name, provider: candidate.key, fallback: candidate.slot === 'backup' }
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error)
            store.finishAttempt(task.id, attempt.id, 'failed', message)
            lastError = error instanceof Error ? error : new Error(message)
            if (exec.signal?.aborted) break
          }
        }
        store.finishTask(task.id, 'failed', lastError ? lastError.message : '没有可用的子代理提供方')
        throw new Error('无法启动子代理：' + (lastError ? lastError.message : '没有可用的子代理提供方'))
      },
    })
    ctx.effect(() => ctx.tools.register(delegateTool), 'dsh-subagent-router: delegate tool')

    if (config.agentRouterManagement !== 'off') {
      const routerGetTool = defineTool({
        name: 'delegation_router_get',
        host: 'independent',
        description: '查看当前委派路由配置：任务类型、首选/备选、启用状态、触发开关、提供方注册状态与当前 revision。只读。仅主 Agent 可调用，修改前先调用本工具获取 expected_revision。',
        parameters: {
          task_type: { type: 'string', description: '可选：只返回指定任务类型 ID' },
          include_disabled: { type: 'boolean', description: '是否包含已停用的任务类型，默认 false' },
          include_providers: { type: 'boolean', description: '是否包含提供方注册状态，默认 false' },
        },
        output: {
          schema: {
            type: 'object',
            additionalProperties: true,
            properties: {
              revision: { type: 'number', required: true },
              taskTypes: { type: 'array', required: true, items: { type: 'json' } },
              routes: { type: 'object', required: true, additionalProperties: true },
              triggers: { type: 'object', required: true, additionalProperties: true },
              permissions: { type: 'object', required: true, additionalProperties: true },
            },
          },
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
            } else if (!includeDisabled) {
              types = types.filter((type) => settings.routes[type.id]?.enabled !== false)
            }
            const routes = {}
            for (const type of types) routes[type.id] = { ...settings.routes[type.id] }
            const result = {
              revision: store.getRevision(),
              taskTypes: types.map(taskTypeView),
              routes,
              triggers: { ...settings.triggers },
              permissions: routerPermissions(),
              store: store.getStateInfo(),
            }
            if (args.include_providers === true) result.providers = providerDirectory()
            return result
          } catch (error) {
            throw asToolError(error)
          }
        },
      })
      ctx.effect(() => ctx.tools.register(routerGetTool), 'dsh-subagent-router: router get tool')

      if (config.agentRouterManagement === 'routes' || config.agentRouterManagement === 'manage') {
        const routerUpdateTool = defineTool({
          name: 'delegation_router_update',
          host: 'independent',
          description: [
            '修改委派路由配置。仅主 Agent 可调用。',
            '先调用 delegation_router_get 读取当前 revision，再提交 expected_revision 与 operations；任何一项校验失败则整批不生效。',
            '支持 op：set_route（task_type, primary?, backup?, enabled?）、set_enabled（task_type, enabled）、set_triggers（systemPrompt?, reminder?）、create_task_type（id, label, description?, promptHint?, keywords?, primary, backup?, enabled?, groupId?, order?）、update_task_type（id, patch）、delete_task_type（id）、reset_task_type（id）。',
            '可用 dry_run=true 只预览变更不写入。',
          ].join('\n'),
          parameters: {
            expected_revision: { type: 'number', required: true, description: 'delegation_router_get 返回的当前 revision' },
            operations: { type: 'array', required: true, items: { type: 'json' }, description: '操作列表，每项为带 op 字段的对象' },
            dry_run: { type: 'boolean', description: '只校验并返回变更，不写入配置' },
            reason: { type: 'string', description: '可选：本次修改原因（写入日志）' },
          },
          output: {
            schema: {
              type: 'object',
              additionalProperties: true,
              properties: {
                ok: { type: 'boolean', required: true },
                applied: { type: 'boolean', required: true },
                revision: { type: 'number', required: true },
                changes: { type: 'array', required: true, items: { type: 'string' } },
                warnings: { type: 'array', items: { type: 'string' } },
              },
            },
            render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }],
          },
          async execute(args, exec) {
            try {
              if (!isRootAgentStrict(exec.agent)) throw new RouterError('FORBIDDEN', 'delegation_router_update 仅主 Agent 可调用')
              if (config.agentRouterManagement === 'off' || config.agentRouterManagement === 'read') {
                throw new RouterError('FORBIDDEN', '当前 agentRouterManagement=' + config.agentRouterManagement + '，主 Agent 不能修改路由')
              }
              const ops = Array.isArray(args.operations) ? args.operations : []
              if (ops.length === 0) throw new RouterError('VALIDATION_ERROR', 'operations 不能为空')
              for (const op of ops) assertOperationAllowed(op)
              const dryRun = args.dry_run === true
              const result = store.applyOperations(ops, { expectedRevision: args.expected_revision, dryRun })
              if (result.applied) {
                refreshPromptSection()
                const reason = typeof args.reason === 'string' && args.reason.trim() !== '' ? args.reason.trim().slice(0, 200) : ''
                ctx.logger?.info?.('dsh-subagent-router: router updated revision=' + result.revision + (reason === '' ? '' : ' reason=' + reason))
              }
              return { ok: true, applied: result.applied, revision: result.revision, changes: result.changes, warnings: [] }
            } catch (error) {
              throw asToolError(error)
            }
          },
        })
        ctx.effect(() => ctx.tools.register(routerUpdateTool), 'dsh-subagent-router: router update tool')
      }
    }
  }

  async function buildRouterState() {
    const settings = store.getSettings()
    const entries = ledger.snapshot()
    const tasks = store.snapshotTasks()
    const tasksById = new Map(tasks.map((task) => [task.id, task]))
    const records = entries.map((entry) => toRecordView(entry, tasksById))
    const providerData = buildProviderViews({ config, ctx, entries, records })
    return {
      version: 2,
      generatedAt: Date.now(),
      revision: store.getRevision(),
      settings,
      tasks,
      records,
      providers: providerData.providers,
      promptPreview: buildPromptText(settings),
      routeGroups: buildRouteGroups(settings),
      taskTypes: Object.fromEntries(settings.taskTypes.map((type) => [type.id, type.label])),
      taskTypeList: sortedTaskTypes(settings).map(taskTypeView),
      permissions: routerPermissions(),
      store: store.getStateInfo(),
    }
  }

  const usageSnapshot = () => ({
    version: 1,
    generatedAt: Date.now(),
    providers: SPECS.map((spec) => {
      const providerName = config[spec.providerField]
      const provider = ctx.subagents.getProvider(providerName)
      const model = provider === undefined ? undefined : modelHint(spec, provider)
      return {
        command: spec.command,
        display: spec.display,
        provider: providerName,
        available: provider !== undefined,
        ...model === undefined ? {} : { model },
      }
    }),
    entries: ledger.snapshot(),
  })

  // The Settings page fetches these from the same origin. A non-Web profile
  // (e.g. headless) has no webServer and simply keeps recording the ledger.
  // Use ctx.inject (not a one-shot ctx.get): on DSH 0.4 this plugin can apply
  // before the Web Server service is available, and the routes must follow
  // that service's lifetime rather than silently missing at startup.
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
        disposers.push(webCtx.webServer.register({
          kind: 'exact',
          path: USAGE_API_PATH,
          auth: 'required',
          handler: (req, res, peer) => {
            if (peer?.principal?.kind !== 'owner') { sendJson(res, 403, { error: 'owner access required' }); return }
            if (req.method !== 'GET') { sendJson(res, 405, { error: 'method not allowed' }, { allow: 'GET' }); return }
            sendJson(res, 200, usageSnapshot())
          },
        }))
        disposers.push(webCtx.webServer.register({
          kind: 'exact',
          path: ROUTER_STATE_API_PATH,
          auth: 'required',
          handler: async (req, res, peer) => {
            if (peer?.principal?.kind !== 'owner') { sendJson(res, 403, { error: 'owner access required' }); return }
            if (req.method !== 'GET') { sendJson(res, 405, { error: 'method not allowed' }, { allow: 'GET' }); return }
            try {
              sendJson(res, 200, await buildRouterState())
            } catch (error) {
              ctx.logger?.warn?.('dsh-subagent-router: state snapshot failed: ' + (error instanceof Error ? error.message : String(error)))
              sendJson(res, 500, { ok: false, error: '无法读取委派状态' })
            }
          },
        }))
        disposers.push(webCtx.webServer.register({
          kind: 'exact',
          path: ROUTER_SETTINGS_API_PATH,
          auth: 'required',
          handler: async (req, res, peer) => {
            if (peer?.principal?.kind !== 'owner') { sendJson(res, 403, { error: 'owner access required' }); return }
            if (req.method !== 'POST') { sendJson(res, 405, { error: 'method not allowed' }, { allow: 'POST' }); return }
            try {
              const body = await readJsonBody(req)
              if (body === null || typeof body !== 'object' || Array.isArray(body)) throw new RouterError('VALIDATION_ERROR', '请求体必须是对象')
              store.updateSettings({
                routes: body.routes,
                triggers: body.triggers,
                operations: body.operations,
                revision: body.revision,
              })
              refreshPromptSection()
              const settings = store.getSettings()
              sendJson(res, 200, {
                ok: true,
                revision: store.getRevision(),
                settings,
                promptPreview: buildPromptText(settings),
                routeGroups: buildRouteGroups(settings),
                taskTypes: Object.fromEntries(settings.taskTypes.map((type) => [type.id, type.label])),
                taskTypeList: sortedTaskTypes(settings).map(taskTypeView),
                store: store.getStateInfo(),
              })
            } catch (error) {
              const code = error instanceof RouterError ? error.code : 'VALIDATION_ERROR'
              const status = code === 'REVISION_CONFLICT' ? 409
                : code === 'FORBIDDEN' ? 403
                  : (code === 'PERSIST_FAILED' || code === 'STATE_UNAVAILABLE' || code === 'UNSUPPORTED_STATE_VERSION') ? 500 : 400
              sendJson(res, status, { ok: false, code, error: error instanceof Error ? error.message : String(error) })
            }
          },
        }))
        disposers.push(webCtx.webServer.register({
          kind: 'exact',
          path: ROUTER_PREVIEW_API_PATH,
          auth: 'required',
          handler: async (req, res, peer) => {
            if (peer?.principal?.kind !== 'owner') { sendJson(res, 403, { error: 'owner access required' }); return }
            if (req.method !== 'POST') { sendJson(res, 405, { error: 'method not allowed' }, { allow: 'POST' }); return }
            try {
              const body = await readJsonBody(req)
              if (body === null || typeof body !== 'object' || Array.isArray(body)) throw new RouterError('VALIDATION_ERROR', '请求体必须是对象')
              const settings = store.updateSettings({
                routes: body.routes,
                triggers: body.triggers,
                operations: body.operations,
              }, { dryRun: true })
              sendJson(res, 200, { ok: true, promptPreview: buildPromptText(settings), settings })
            } catch (error) {
              const code = error instanceof RouterError ? error.code : 'VALIDATION_ERROR'
              sendJson(res, 400, { ok: false, code, error: error instanceof Error ? error.message : String(error) })
            }
          },
        }))
        return () => {
          for (const dispose of disposers) {
            try { if (typeof dispose === 'function') dispose() } catch { /* auxiliary */ }
          }
        }
      }, 'dsh-subagent-router: settings API')
    })
  }

  console.log('[dsh-subagent-router] plugin ready (commands: /' + SPECS.map(spec => spec.command).join(', /') + '; delegate router)')
}

export { SPECS, buildRouteGroups }
