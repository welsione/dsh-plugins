/**
 * Persistent router state (schema v3), profile-scoped data handling, legacy
 * migration, optimistic settings revision, and crash-safe task coordination.
 *
 * @module dsh-subagent-router/router-store
 */

import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { withFileLockSync } from './file-lock.js'

export const ROUTER_STATE_VERSION = 3
export const TASK_ID_PATTERN = /^[a-z][a-z0-9_]{0,47}$/u
export const AGENT_ID_PATTERN = /^[a-z][a-z0-9-]{0,31}$/u
export const MAX_TASK_TYPES = 64
export const LEGACY_PROVIDER_KEYS = Object.freeze(['codex', 'antigravity', 'zcode', 'pi'])
const LEGACY_DEFAULT_ROUTES = Object.freeze({
  plan: Object.freeze({ primary: 'codex', backup: 'antigravity' }),
  review: Object.freeze({ primary: 'codex', backup: 'antigravity' }),
  hard_debug: Object.freeze({ primary: 'codex', backup: 'antigravity' }),
  second_opinion: Object.freeze({ primary: 'antigravity', backup: 'codex' }),
  summarize: Object.freeze({ primary: 'pi', backup: 'none' }),
  extract: Object.freeze({ primary: 'pi', backup: 'none' }),
  boilerplate: Object.freeze({ primary: 'pi', backup: 'none' }),
})
export const DEFAULT_GROUPS = Object.freeze([
  Object.freeze({ id: 'engineering', label: '研发与规划', order: 10 }),
  Object.freeze({ id: 'content', label: '内容处理', order: 20 }),
  Object.freeze({ id: 'general', label: '通用任务', order: 30 }),
])
export const BUILTIN_TASK_TYPES = Object.freeze([
  Object.freeze({ id: 'plan', label: '规划与架构', description: '方案设计、架构选型、复杂需求拆解、下一步规划、路线与优先级建议', promptHint: '当用户询问下一步做什么、接下来怎么安排、路线规划或优先级建议时，属于 plan 任务，必须优先委派，不要当作简单问答直接回答', keywords: Object.freeze(['下一步', '接下来', '优先级', '路线', '安排建议', 'next step', 'prioritize']), groupId: 'engineering', order: 10 }),
  Object.freeze({ id: 'review', label: '代码评审', description: '代码/设计评审、风险检查', promptHint: '', keywords: Object.freeze([]), groupId: 'engineering', order: 20 }),
  Object.freeze({ id: 'hard_debug', label: '疑难排查', description: '根因不明的问题定位、跨模块排查', promptHint: '', keywords: Object.freeze([]), groupId: 'engineering', order: 30 }),
  Object.freeze({ id: 'second_opinion', label: '第二意见', description: '交叉验证、独立第二意见', promptHint: '', keywords: Object.freeze([]), groupId: 'engineering', order: 40 }),
  Object.freeze({ id: 'summarize', label: '摘要', description: '日志摘要、要点总结', promptHint: '', keywords: Object.freeze([]), groupId: 'content', order: 50 }),
  Object.freeze({ id: 'extract', label: '提取', description: '从日志或文本中提取信息', promptHint: '', keywords: Object.freeze([]), groupId: 'content', order: 60 }),
  Object.freeze({ id: 'boilerplate', label: '样板代码', description: '样板代码与脚手架', promptHint: '', keywords: Object.freeze([]), groupId: 'content', order: 70 }),
])
export const BUILTIN_TASK_TYPE_IDS = Object.freeze(BUILTIN_TASK_TYPES.map((type) => type.id))
export const TASK_TYPES = Object.freeze([...BUILTIN_TASK_TYPE_IDS])
export const TASK_TYPE_LABELS = Object.freeze(Object.fromEntries(BUILTIN_TASK_TYPES.map((type) => [type.id, type.label])))

const MAX_PROMPT_CHARS = 2000
const MAX_LABEL_CHARS = 40
const MAX_DESCRIPTION_CHARS = 300
const MAX_PROMPT_HINT_CHARS = 500
const MAX_KEYWORDS = 20
const MAX_KEYWORD_CHARS = 64
const MAX_AGENT_NAME_CHARS = 80
const MAX_PROVIDER_NAME_CHARS = 128
const RESERVED_TASK_IDS = new Set(['command', 'none', '__proto__', 'constructor', 'prototype'])
const RESERVED_AGENT_IDS = new Set(['lead', 'none', 'all', '__proto__', 'constructor', 'prototype'])
const TASK_STATUSES = new Set(['running', 'done', 'failed', 'interrupted'])
const ATTEMPT_STATUSES = new Set(['starting', 'running', 'success', 'failed', 'interrupted', 'unknown'])
const AGENT_ORIGINS = new Set(['legacy', 'manual'])

export class RouterError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'RouterError'
    this.code = code
  }
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function clone(value) {
  return JSON.parse(JSON.stringify(value))
}

function messageOf(error) {
  return error instanceof Error ? error.message : String(error)
}

function isBuiltinTaskType(id) {
  return BUILTIN_TASK_TYPE_IDS.includes(id)
}

function builtinTaskType(id) {
  return BUILTIN_TASK_TYPES.find((type) => type.id === id)
}

function normalizeGroups(raw) {
  const groups = []
  const seen = new Set()
  if (Array.isArray(raw)) {
    for (const entry of raw) {
      if (!isRecord(entry) || typeof entry.id !== 'string') continue
      const id = entry.id.trim()
      if (!TASK_ID_PATTERN.test(id) || seen.has(id)) continue
      seen.add(id)
      groups.push({
        id,
        label: (typeof entry.label === 'string' && entry.label.trim() !== '' ? entry.label.trim() : id).slice(0, 40),
        order: typeof entry.order === 'number' && Number.isFinite(entry.order) ? entry.order : groups.length * 10,
      })
    }
  }
  for (const group of DEFAULT_GROUPS) {
    if (!seen.has(group.id)) {
      seen.add(group.id)
      groups.push({ ...group })
    }
  }
  groups.sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))
  return groups
}

function normalizeKeywords(raw) {
  if (!Array.isArray(raw)) return []
  const out = []
  for (const item of raw) {
    if (typeof item !== 'string') continue
    const keyword = item.trim().slice(0, MAX_KEYWORD_CHARS)
    if (keyword === '' || out.includes(keyword)) continue
    out.push(keyword)
    if (out.length >= MAX_KEYWORDS) break
  }
  return out
}

function upgradeLegacyPlanPreset(entry, builtin) {
  if (builtin?.id !== 'plan' || !isRecord(entry)) return entry
  const description = typeof entry.description === 'string' ? entry.description.trim() : ''
  const promptHint = typeof entry.promptHint === 'string' ? entry.promptHint.trim() : ''
  const keywords = normalizeKeywords(entry.keywords)
  if (description !== '方案设计、架构选型、复杂需求拆解' || promptHint !== '' || keywords.length > 0) return entry
  return { ...entry, description: builtin.description, promptHint: builtin.promptHint, keywords: [...builtin.keywords] }
}

function normalizeTaskType(raw, fallback, groupIds) {
  const builtin = fallback !== undefined
  const rawId = isRecord(raw) && typeof raw.id === 'string' ? raw.id.trim() : undefined
  const id = rawId !== undefined && (builtin || TASK_ID_PATTERN.test(rawId)) ? rawId : fallback?.id
  if (typeof id !== 'string' || (!builtin && !TASK_ID_PATTERN.test(id))) return undefined
  if (!builtin && (RESERVED_TASK_IDS.has(id) || isBuiltinTaskType(id))) return undefined
  const labelSource = isRecord(raw) && typeof raw.label === 'string' && raw.label.trim() !== ''
    ? raw.label.trim() : (fallback?.label || id)
  const descriptionSource = isRecord(raw) && typeof raw.description === 'string'
    ? raw.description.trim() : (fallback?.description || '')
  const promptHintSource = isRecord(raw) && typeof raw.promptHint === 'string'
    ? raw.promptHint.trim() : (fallback?.promptHint || '')
  const groupSource = isRecord(raw) && typeof raw.groupId === 'string' ? raw.groupId : (fallback?.groupId || 'general')
  const orderSource = isRecord(raw) && typeof raw.order === 'number' && Number.isFinite(raw.order)
    ? raw.order : (fallback?.order ?? 100)
  return {
    id,
    label: labelSource.slice(0, MAX_LABEL_CHARS),
    description: descriptionSource.slice(0, MAX_DESCRIPTION_CHARS),
    promptHint: promptHintSource.slice(0, MAX_PROMPT_HINT_CHARS),
    keywords: normalizeKeywords(isRecord(raw) ? raw.keywords : fallback?.keywords),
    groupId: groupIds.has(groupSource) ? groupSource : 'general',
    order: orderSource,
  }
}

export function validateProviderName(value) {
  if (typeof value !== 'string' || value === '') throw new RouterError('VALIDATION_ERROR', 'Provider 标识不能为空')
  if (value.trim() !== value) throw new RouterError('VALIDATION_ERROR', 'Provider 标识不能包含首尾空白')
  if (value.length > MAX_PROVIDER_NAME_CHARS || /[\u0000-\u001f\u007f]/u.test(value)) throw new RouterError('VALIDATION_ERROR', 'Provider 标识无效或过长')
  return value
}

function validateAgentFields(agent, seenIds, seenProviderNames) {
  if (!isRecord(agent)) throw new RouterError('VALIDATION_ERROR', 'Agent 实例必须是对象')
  if (typeof agent.id !== 'string' || !AGENT_ID_PATTERN.test(agent.id) || RESERVED_AGENT_IDS.has(agent.id)) {
    throw new RouterError('VALIDATION_ERROR', '无效的 Agent ID：' + String(agent.id))
  }
  if (seenIds.has(agent.id)) throw new RouterError('DUPLICATE_AGENT_ID', 'Agent ID 重复：' + agent.id)
  if (typeof agent.displayName !== 'string' || agent.displayName.trim() === '' || agent.displayName.trim().length > MAX_AGENT_NAME_CHARS || /[\u0000-\u001f\u007f]/u.test(agent.displayName)) {
    throw new RouterError('VALIDATION_ERROR', 'Agent 显示名称无效：' + String(agent.id))
  }
  validateProviderName(agent.providerName)
  if (seenProviderNames.has(agent.providerName)) throw new RouterError('DUPLICATE_BINDING', 'Provider 标识已被绑定：' + agent.providerName)
  if (typeof agent.enabled !== 'boolean') throw new RouterError('VALIDATION_ERROR', 'Agent enabled 必须是布尔值')
  if (typeof agent.allowMainAgentRouting !== 'boolean') throw new RouterError('VALIDATION_ERROR', 'Agent allowMainAgentRouting 必须是布尔值')
  if (!AGENT_ORIGINS.has(agent.origin)) throw new RouterError('VALIDATION_ERROR', '无效的 Agent 来源：' + String(agent.origin))
  if (!Number.isInteger(agent.bindingEpoch) || agent.bindingEpoch < 1) throw new RouterError('VALIDATION_ERROR', 'Agent bindingEpoch 必须是正整数')
  seenIds.add(agent.id)
  seenProviderNames.add(agent.providerName)
}

function assertTaskTypeFields(type, { requireValidId }) {
  if (!isRecord(type)) throw new RouterError('VALIDATION_ERROR', '任务类型必须是对象')
  if (typeof type.id !== 'string') throw new RouterError('VALIDATION_ERROR', '任务类型 id 必须是字符串')
  if (requireValidId && !TASK_ID_PATTERN.test(type.id)) throw new RouterError('VALIDATION_ERROR', '任务类型 id 需满足 ^[a-z][a-z0-9_]{0,47}$：' + type.id)
  if (!isBuiltinTaskType(type.id) && RESERVED_TASK_IDS.has(type.id)) throw new RouterError('VALIDATION_ERROR', '保留的任务类型 id：' + type.id)
  if (typeof type.label !== 'string' || type.label.trim() === '' || type.label.trim().length > MAX_LABEL_CHARS) throw new RouterError('VALIDATION_ERROR', '任务类型名称必须是 1～' + MAX_LABEL_CHARS + ' 个字符')
  if (typeof type.description !== 'string' || type.description.length > MAX_DESCRIPTION_CHARS) throw new RouterError('VALIDATION_ERROR', '任务类型描述过长或无效：' + type.id)
  if (typeof type.promptHint !== 'string' || type.promptHint.length > MAX_PROMPT_HINT_CHARS) throw new RouterError('VALIDATION_ERROR', '任务类型委派提示过长或无效：' + type.id)
  if (!Array.isArray(type.keywords) || type.keywords.length > MAX_KEYWORDS
    || type.keywords.some((keyword) => typeof keyword !== 'string' || keyword.length === 0 || keyword.length > MAX_KEYWORD_CHARS)) {
    throw new RouterError('VALIDATION_ERROR', '触发词必须是字符串数组（每项 1～' + MAX_KEYWORD_CHARS + ' 字符，最多 ' + MAX_KEYWORDS + ' 个）')
  }
  if (typeof type.order !== 'number' || !Number.isFinite(type.order)) throw new RouterError('VALIDATION_ERROR', '任务类型排序必须是有限数字：' + type.id)
}

function assertRouteStruct(route) {
  if (!isRecord(route)) throw new RouterError('VALIDATION_ERROR', '路由必须是对象')
  if (route.primary !== null && typeof route.primary !== 'string') throw new RouterError('VALIDATION_ERROR', '路由 primary 必须是 Agent ID 或 null')
  if (route.primary === '') throw new RouterError('VALIDATION_ERROR', '路由 primary 不能为空字符串')
  if (route.backup !== 'none' && (typeof route.backup !== 'string' || route.backup === '')) throw new RouterError('VALIDATION_ERROR', '路由 backup 必须是 Agent ID 或 none')
  if (route.backup !== 'none' && route.backup === route.primary) throw new RouterError('DUPLICATE_AGENT', '首选与备选不能是同一个子智能体：' + String(route.primary))
  if (typeof route.enabled !== 'boolean') throw new RouterError('VALIDATION_ERROR', '路由 enabled 必须是布尔值')
  if (route.enabled === true && route.primary === null) throw new RouterError('VALIDATION_ERROR', '启用的路由必须有首选子智能体')
}

/** Strict structural validation for a v3 settings snapshot. Dangling agent refs are preserved by design. */
export function validateSettings(settings) {
  if (!isRecord(settings)) throw new RouterError('VALIDATION_ERROR', 'settings 必须是对象')
  if (!Array.isArray(settings.agents)) throw new RouterError('VALIDATION_ERROR', 'settings.agents 必须是数组')
  if (!Array.isArray(settings.taskTypes)) throw new RouterError('VALIDATION_ERROR', 'taskTypes 必须是数组')
  if (!Array.isArray(settings.groups)) throw new RouterError('VALIDATION_ERROR', 'groups 必须是数组')
  if (!isRecord(settings.routes) || !isRecord(settings.triggers)) throw new RouterError('VALIDATION_ERROR', 'routes/triggers 必须是对象')
  const seenIds = new Set()
  const seenProviderNames = new Set()
  for (const agent of settings.agents) validateAgentFields(agent, seenIds, seenProviderNames)
  if (settings.taskTypes.length > MAX_TASK_TYPES) throw new RouterError('VALIDATION_ERROR', '任务类型数量超过上限 ' + MAX_TASK_TYPES)
  const ids = new Set()
  for (const type of settings.taskTypes) {
    assertTaskTypeFields(type, { requireValidId: true })
    if (ids.has(type.id)) throw new RouterError('DUPLICATE_TASK_TYPE', '任务类型 id 重复：' + type.id)
    ids.add(type.id)
  }
  for (const builtin of BUILTIN_TASK_TYPES) {
    if (!ids.has(builtin.id)) throw new RouterError('VALIDATION_ERROR', '缺少内置任务类型：' + builtin.id)
  }
  const groupIds = new Set(settings.groups.map((group) => (isRecord(group) ? group.id : undefined)))
  for (const type of settings.taskTypes) {
    if (!groupIds.has(type.groupId)) throw new RouterError('VALIDATION_ERROR', '未知的任务分组：' + String(type.groupId))
    const route = settings.routes[type.id]
    if (route === undefined) throw new RouterError('UNKNOWN_TASK_TYPE', '缺少任务类型路由：' + type.id)
    assertRouteStruct(route)
  }
  for (const key of Object.keys(settings.routes)) {
    if (!ids.has(key)) throw new RouterError('UNKNOWN_TASK_TYPE', '路由引用了未知任务类型：' + key)
  }
  if (typeof settings.triggers.systemPrompt !== 'boolean' || typeof settings.triggers.reminder !== 'boolean') throw new RouterError('VALIDATION_ERROR', 'triggers 必须是布尔开关')
  return settings
}

function requireTaskType(settings, id) {
  if (typeof id !== 'string' || id === '') throw new RouterError('UNKNOWN_TASK_TYPE', '缺少任务类型 id')
  const type = settings.taskTypes.find((entry) => entry.id === id)
  if (type === undefined) throw new RouterError('UNKNOWN_TASK_TYPE', '未知任务类型：' + id)
  return type
}

function requireAgent(settings, id, code = 'UNKNOWN_AGENT') {
  if (typeof id !== 'string' || id === '') throw new RouterError(code, '缺少 Agent ID')
  const agent = settings.agents.find((entry) => entry.id === id)
  if (agent === undefined) throw new RouterError(code, '子智能体不存在：' + id)
  return agent
}

function routeSummary(route) {
  const primary = route.primary === null ? '未配置' : route.primary
  return '首选 ' + primary + '，备选 ' + (route.backup === 'none' ? '不设置' : route.backup) + '，' + (route.enabled ? '启用' : '停用')
}

function validateRouteTargets(route, agentsById, { checkPrimary = true, checkBackup = true } = {}) {
  if (checkPrimary && route.primary !== null) {
    if (!agentsById.has(route.primary)) throw new RouterError('UNKNOWN_AGENT', '首选子智能体不存在：' + route.primary)
    if (route.enabled === true && agentsById.get(route.primary).enabled === false) {
      // A disabled target is structurally allowed for Owner configuration; runtime preflight skips it.
    }
  }
  if (checkBackup && route.backup !== 'none' && !agentsById.has(route.backup)) {
    throw new RouterError('UNKNOWN_AGENT', '备选子智能体不存在：' + route.backup)
  }
}

function normalizeAgentsRaw(raw) {
  if (!Array.isArray(raw)) throw new RouterError('STATE_INVALID', 'settings.agents 必须是数组')
  const agents = raw.map((agent) => {
    if (!isRecord(agent)) throw new RouterError('STATE_INVALID', 'Agent 实例必须是对象')
    return {
      id: agent.id,
      displayName: agent.displayName,
      providerName: agent.providerName,
      enabled: agent.enabled,
      origin: agent.origin,
      allowMainAgentRouting: agent.allowMainAgentRouting,
      bindingEpoch: agent.bindingEpoch,
    }
  })
  return agents
}

/** Fresh agentless settings: no provider is chosen or implied. */
export function defaultSettings() {
  const taskTypes = BUILTIN_TASK_TYPES.map((type) => ({ ...type, keywords: [...type.keywords] }))
  const routes = {}
  for (const type of taskTypes) routes[type.id] = { primary: null, backup: 'none', enabled: false }
  return {
    agents: [],
    taskTypes,
    groups: DEFAULT_GROUPS.map((group) => ({ ...group })),
    routes,
    triggers: { systemPrompt: true, reminder: true },
  }
}

function legacyDefaultRouteFor(id) {
  const def = LEGACY_DEFAULT_ROUTES[id]
  if (def !== undefined) return { primary: def.primary, backup: def.backup, enabled: true }
  return { primary: LEGACY_PROVIDER_KEYS[0], backup: 'none', enabled: true }
}

function normalizeLegacyRoute(rawRoute, fallback) {
  const route = isRecord(rawRoute) ? rawRoute : {}
  const primary = typeof route.primary === 'string' && route.primary.trim() !== '' ? route.primary : fallback.primary
  let backup = route.backup === 'none' || (typeof route.backup === 'string' && route.backup.trim() !== '') ? route.backup : fallback.backup
  if (backup === primary) backup = 'none'
  return {
    primary,
    backup,
    enabled: typeof route.enabled === 'boolean' ? route.enabled : true,
  }
}

function normalizeLegacySettings(rawSettings) {
  const groups = normalizeGroups(isRecord(rawSettings) ? rawSettings.groups : undefined)
  const groupIds = new Set(groups.map((group) => group.id))
  const rawTaskTypes = isRecord(rawSettings) && Array.isArray(rawSettings.taskTypes) ? rawSettings.taskTypes : undefined
  const taskTypes = []
  const seen = new Set()
  if (rawTaskTypes !== undefined) {
    for (const entry of rawTaskTypes) {
      if (!isRecord(entry)) continue
      const id = typeof entry.id === 'string' ? entry.id.trim() : ''
      if (id === '') continue
      const builtin = builtinTaskType(id)
      if (!builtin && (RESERVED_TASK_IDS.has(id) || !TASK_ID_PATTERN.test(id))) continue
      if (seen.has(id)) continue
      const normalized = normalizeTaskType(upgradeLegacyPlanPreset(entry, builtin), builtin, groupIds)
      if (normalized === undefined) continue
      seen.add(id)
      taskTypes.push(normalized)
    }
  }
  for (const builtin of BUILTIN_TASK_TYPES) {
    if (!seen.has(builtin.id)) {
      seen.add(builtin.id)
      taskTypes.push(normalizeTaskType(builtin, builtin, groupIds))
    }
  }
  taskTypes.sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))
  if (taskTypes.length > MAX_TASK_TYPES) {
    const kept = taskTypes.slice(0, MAX_TASK_TYPES)
    const keptIds = new Set(kept.map((type) => type.id))
    for (const builtin of BUILTIN_TASK_TYPES) {
      if (!keptIds.has(builtin.id)) {
        kept.push(normalizeTaskType(builtin, builtin, groupIds))
        keptIds.add(builtin.id)
      }
    }
    taskTypes.length = 0
    taskTypes.push(...kept.sort((a, b) => a.order - b.order || a.id.localeCompare(b.id)))
  }
  const rawRoutes = isRecord(rawSettings) && isRecord(rawSettings.routes) ? rawSettings.routes : {}
  const routes = {}
  for (const type of taskTypes) {
    routes[type.id] = normalizeLegacyRoute(rawRoutes[type.id], legacyDefaultRouteFor(type.id))
  }
  const triggersIn = isRecord(rawSettings) && isRecord(rawSettings.triggers) ? rawSettings.triggers : {}
  const triggers = {
    systemPrompt: typeof triggersIn.systemPrompt === 'boolean' ? triggersIn.systemPrompt : true,
    reminder: typeof triggersIn.reminder === 'boolean' ? triggersIn.reminder : true,
  }
  return { taskTypes, groups, routes, triggers }
}

function migrateLegacyTasks(rawTasks, agents) {
  if (!Array.isArray(rawTasks)) return []
  const agentsById = new Map(agents.map((agent) => [agent.id, agent]))
  const tasks = []
  for (const raw of rawTasks) {
    if (!isRecord(raw) || typeof raw.id !== 'string' || typeof raw.title !== 'string') continue
    const attempts = Array.isArray(raw.attempts)
      ? raw.attempts.filter((a) => isRecord(a) && typeof a.id === 'string').map((a) => {
          const rawProvider = typeof a.provider === 'string' ? a.provider : (typeof raw.provider === 'string' ? raw.provider : 'codex')
          const agentId = agentsById.has(rawProvider) ? rawProvider : undefined
          const childSessionId = typeof a.childSessionId === 'string' ? a.childSessionId : undefined
          return {
            id: a.id,
            at: typeof a.at === 'number' ? a.at : Date.now(),
            provider: rawProvider,
            legacyProvider: rawProvider,
            ...(agentId === undefined ? {} : { agentId }),
            ...(agentId === undefined ? {} : { agentDisplayName: agentsById.get(agentId).displayName }),
            bindingEpoch: 1,
            slot: a.slot === 'backup' || a.slot === 'command' ? a.slot : 'primary',
            childName: typeof a.childName === 'string' ? a.childName : '',
            ...(childSessionId === undefined ? {} : { childSessionId, childId: childSessionId }),
            status: a.status === 'success' || a.status === 'failed' ? a.status : 'running',
            error: typeof a.error === 'string' ? a.error : undefined,
            stopReason: typeof a.stopReason === 'string' ? a.stopReason : undefined,
            model: typeof a.model === 'string' ? a.model : undefined,
            total: typeof a.total === 'number' ? a.total : undefined,
            input: typeof a.input === 'number' ? a.input : undefined,
            cached: typeof a.cached === 'number' ? a.cached : undefined,
            output: typeof a.output === 'number' ? a.output : undefined,
            reasoning: typeof a.reasoning === 'number' ? a.reasoning : undefined,
            contextWindow: typeof a.contextWindow === 'number' ? a.contextWindow : undefined,
            durationSeconds: typeof a.durationSeconds === 'number' ? a.durationSeconds : undefined,
            limit: typeof a.limit === 'string' ? a.limit : undefined,
            updatedAt: typeof a.updatedAt === 'number' ? a.updatedAt : undefined,
          }
        })
      : []
    const rawProvider = typeof raw.provider === 'string' ? raw.provider : 'codex'
    const agentId = agentsById.has(rawProvider) ? rawProvider : undefined
    tasks.push({
      id: raw.id,
      title: raw.title.slice(0, 120),
      type: typeof raw.type === 'string' && raw.type !== '' ? raw.type.slice(0, 64) : 'plan',
      typeLabel: typeof raw.typeLabel === 'string' ? raw.typeLabel.slice(0, 80) : undefined,
      status: raw.status === 'done' || raw.status === 'failed' || raw.status === 'interrupted' ? raw.status : 'running',
      provider: rawProvider,
      legacyProvider: rawProvider,
      ...(agentId === undefined ? {} : { agentId }),
      sessionId: typeof raw.sessionId === 'string' ? raw.sessionId : undefined,
      prompt: typeof raw.prompt === 'string' ? raw.prompt : undefined,
      error: typeof raw.error === 'string' ? raw.error : undefined,
      createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : Date.now(),
      updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : Date.now(),
      attempts,
    })
  }
  return tasks
}

function migrateLegacyState(parsed, version, options) {
  const rawSettings = isRecord(parsed.settings) ? parsed.settings : {}
  const base = normalizeLegacySettings(rawSettings)
  const legacyProviders = isRecord(options.legacyProviders) ? options.legacyProviders : {}
  const providerFor = (key) => {
    const configured = typeof legacyProviders[key] === 'string' ? legacyProviders[key].trim() : ''
    return configured === '' ? key : configured
  }
  const referenced = new Set()
  for (const route of Object.values(base.routes)) {
    if (LEGACY_PROVIDER_KEYS.includes(route.primary)) referenced.add(route.primary)
    if (route.backup !== 'none' && LEGACY_PROVIDER_KEYS.includes(route.backup)) referenced.add(route.backup)
  }
  const agents = []
  const seenProviders = new Map()
  for (const key of LEGACY_PROVIDER_KEYS) {
    const providerName = providerFor(key)
    let registered = false
    try { registered = options.providerRegistered?.(providerName) === true } catch { registered = false }
    if (!referenced.has(key) && !registered) continue
    const agent = { id: key, displayName: key === 'pi' ? 'Pi' : key === 'zcode' ? 'ZCode' : key === 'antigravity' ? 'Antigravity' : 'Codex', providerName, enabled: true, origin: 'legacy', allowMainAgentRouting: true, bindingEpoch: 1 }
    agents.push(agent)
    if (seenProviders.has(providerName)) {
      seenProviders.get(providerName).push(key)
    } else {
      seenProviders.set(providerName, [key])
    }
  }
  const conflicts = []
  for (const [providerName, keys] of seenProviders) {
    if (keys.length > 1) conflicts.push({ providerName, keys })
  }
  const revision = typeof parsed.revision === 'number' && Number.isFinite(parsed.revision) && parsed.revision >= 0
    ? Math.floor(parsed.revision) : 0
  return {
    version: ROUTER_STATE_VERSION,
    revision,
    settings: { agents, taskTypes: base.taskTypes, groups: base.groups, routes: base.routes, triggers: base.triggers },
    tasks: migrateLegacyTasks(parsed.tasks, agents),
    retiredAgentIds: [],
    migrated: true,
    sourceVersion: version,
    conflicts,
  }
}

function resolveLegacyConflicts(candidate, conflicts, choices) {
  const settings = clone(candidate.settings)
  const agents = new Map(settings.agents.map((agent) => [agent.id, agent]))
  for (const conflict of conflicts) {
    const set = new Set(conflict.keys)
    const mapped = new Set()
    for (const key of conflict.keys) {
      const target = isRecord(choices) && typeof choices[key] === 'string' ? choices[key] : key
      if (!set.has(target)) throw new RouterError('VALIDATION_ERROR', '冲突映射必须指向同一冲突组内的旧 Agent ID：' + key)
      mapped.add(target)
    }
    if (mapped.size !== 1) throw new RouterError('MIGRATION_CONFLICT', '冲突组必须指定唯一规范 Agent：' + conflict.providerName)
    const canonical = [...mapped][0]
    for (const key of conflict.keys) {
      if (key === canonical) continue
      agents.delete(key)
      for (const route of Object.values(settings.routes)) {
        if (route.primary === key) route.primary = canonical
        if (route.backup === key) route.backup = canonical
      }
    }
  }
  settings.agents = settings.agents.filter((agent) => agents.has(agent.id))
  validateSettings(settings)
  return { ...candidate, settings }
}

function assertOptionalString(value, label) {
  if (value !== undefined && typeof value !== 'string') throw new RouterError('STATE_INVALID', label + ' 必须是字符串')
}
function assertOptionalNumber(value, label) {
  if (value !== undefined && (typeof value !== 'number' || !Number.isFinite(value))) throw new RouterError('STATE_INVALID', label + ' 必须是有限数字')
}

function validateTasks(tasks) {
  if (!Array.isArray(tasks)) throw new RouterError('STATE_INVALID', 'tasks 必须是数组')
  for (const task of tasks) {
    if (!isRecord(task) || typeof task.id !== 'string' || typeof task.title !== 'string' || !TASK_STATUSES.has(task.status)) {
      throw new RouterError('STATE_INVALID', '任务结构无效')
    }
    if (!Array.isArray(task.attempts)) throw new RouterError('STATE_INVALID', '任务 attempts 必须是数组')
    assertOptionalString(task.type, 'task.type'); assertOptionalNumber(task.createdAt, 'task.createdAt'); assertOptionalNumber(task.updatedAt, 'task.updatedAt')
    assertOptionalString(task.error, 'task.error'); assertOptionalString(task.agentId, 'task.agentId'); assertOptionalString(task.providerName, 'task.providerName'); assertOptionalString(task.provider, 'task.provider'); assertOptionalString(task.legacyProvider, 'task.legacyProvider')
    for (const attempt of task.attempts) {
      if (!isRecord(attempt) || typeof attempt.id !== 'string' || !ATTEMPT_STATUSES.has(attempt.status)) throw new RouterError('STATE_INVALID', '任务尝试结构无效')
      assertOptionalString(attempt.agentId, 'attempt.agentId'); assertOptionalString(attempt.providerName, 'attempt.providerName'); assertOptionalString(attempt.provider, 'attempt.provider'); assertOptionalString(attempt.legacyProvider, 'attempt.legacyProvider'); assertOptionalString(attempt.slot, 'attempt.slot'); assertOptionalString(attempt.childName, 'attempt.childName'); assertOptionalString(attempt.childId, 'attempt.childId'); assertOptionalString(attempt.childSessionId, 'attempt.childSessionId'); assertOptionalString(attempt.runId, 'attempt.runId'); assertOptionalString(attempt.error, 'attempt.error'); assertOptionalString(attempt.stopReason, 'attempt.stopReason'); assertOptionalString(attempt.model, 'attempt.model'); assertOptionalString(attempt.limit, 'attempt.limit')
      assertOptionalString(attempt.agentDisplayName, 'attempt.agentDisplayName')
      assertOptionalNumber(attempt.at, 'attempt.at'); assertOptionalNumber(attempt.updatedAt, 'attempt.updatedAt'); assertOptionalNumber(attempt.bindingEpoch, 'attempt.bindingEpoch'); assertOptionalNumber(attempt.total, 'attempt.total'); assertOptionalNumber(attempt.input, 'attempt.input'); assertOptionalNumber(attempt.cached, 'attempt.cached'); assertOptionalNumber(attempt.output, 'attempt.output'); assertOptionalNumber(attempt.reasoning, 'attempt.reasoning'); assertOptionalNumber(attempt.contextWindow, 'attempt.contextWindow'); assertOptionalNumber(attempt.durationSeconds, 'attempt.durationSeconds')
    }
  }
  return tasks
}

function parseDiskState(text, options, sourceFile) {
  let parsed
  try { parsed = JSON.parse(text) } catch { throw new RouterError('STATE_CORRUPT', '路由状态文件不是有效 JSON') }
  if (!isRecord(parsed)) throw new RouterError('STATE_CORRUPT', '路由状态文件格式无效')
  const version = typeof parsed.version === 'number' ? parsed.version : 1
  if (version > ROUTER_STATE_VERSION) throw new RouterError('UNSUPPORTED_STATE_VERSION', '路由状态文件版本 ' + version + ' 高于支持的版本 ' + ROUTER_STATE_VERSION + '；请升级插件后再修改')
  if (version < ROUTER_STATE_VERSION) {
    return migrateLegacyState(parsed, version, options)
  }
  if (!isRecord(parsed.settings)) throw new RouterError('STATE_INVALID', 'settings 必须是对象')
  const settings = {
    agents: normalizeAgentsRaw(parsed.settings.agents),
    taskTypes: Array.isArray(parsed.settings.taskTypes) ? parsed.settings.taskTypes : (() => { throw new RouterError('STATE_INVALID', 'taskTypes 必须是数组') })(),
    groups: Array.isArray(parsed.settings.groups) ? parsed.settings.groups : (() => { throw new RouterError('STATE_INVALID', 'groups 必须是数组') })(),
    routes: isRecord(parsed.settings.routes) ? parsed.settings.routes : (() => { throw new RouterError('STATE_INVALID', 'routes 必须是对象') })(),
    triggers: isRecord(parsed.settings.triggers) ? parsed.settings.triggers : (() => { throw new RouterError('STATE_INVALID', 'triggers 必须是对象') })(),
  }
  validateSettings(settings)
  const tasks = validateTasks(Array.isArray(parsed.tasks) ? parsed.tasks : [])
  const revision = typeof parsed.revision === 'number' && Number.isFinite(parsed.revision) && parsed.revision >= 0 ? Math.floor(parsed.revision) : (() => { throw new RouterError('STATE_INVALID', 'revision 无效') })()
  const retiredAgentIds = parsed.retiredAgentIds === undefined ? [] : parsed.retiredAgentIds
  if (!Array.isArray(retiredAgentIds) || retiredAgentIds.some((id) => typeof id !== 'string' || !AGENT_ID_PATTERN.test(id))) throw new RouterError('STATE_INVALID', 'retiredAgentIds 无效')
  if (new Set(retiredAgentIds).size !== retiredAgentIds.length) throw new RouterError('STATE_INVALID', 'retiredAgentIds 重复')
  const active = new Set(settings.agents.map((agent) => agent.id))
  if (retiredAgentIds.some((id) => active.has(id))) throw new RouterError('STATE_INVALID', 'Active Agent 不能同时是已退役 ID')
  return { version: ROUTER_STATE_VERSION, revision, settings, tasks, retiredAgentIds: [...retiredAgentIds], migrated: false, conflicts: [] }
}

/** Resolve default profile-scoped state path. */
export function resolveStateFile(config = {}, profileDir = undefined, env = process.env, homeDir = homedir()) {
  const configured = typeof config.stateFile === 'string' ? config.stateFile.trim() : ''
  if (configured !== '') return configured
  if (typeof profileDir === 'string' && profileDir.trim() !== '') return join(profileDir.trim(), 'delegation-router-state.json')
  const dshHome = typeof env.DSH_HOME === 'string' && env.DSH_HOME.trim() !== '' ? env.DSH_HOME.trim() : join(homeDir, '.dsh')
  return join(dshHome, 'delegation-router-state.json')
}

function emptyState(revision = 0) {
  return { version: ROUTER_STATE_VERSION, revision, settings: defaultSettings(), tasks: [], retiredAgentIds: [] }
}

function stateFromParsed(parsed) {
  return { version: ROUTER_STATE_VERSION, revision: parsed.revision, settings: parsed.settings, tasks: parsed.tasks, retiredAgentIds: parsed.retiredAgentIds }
}

/** Build a routing settings operation result; exposed for tools and tests. */
export function applyOperations(settings, operations) {
  if (!Array.isArray(operations) || operations.length === 0) throw new RouterError('VALIDATION_ERROR', 'operations 必须是非空数组')
  const next = clone(settings)
  const agentsById = new Map(next.agents.map((agent) => [agent.id, agent]))
  const changes = []
  for (const rawOp of operations) {
    if (!isRecord(rawOp) || typeof rawOp.op !== 'string') throw new RouterError('VALIDATION_ERROR', '每个 operation 必须是带 op 字段的对象')
    const op = rawOp.op
    if (op === 'set_route') {
      const type = requireTaskType(next, rawOp.task_type)
      const before = next.routes[type.id]
      const primary = rawOp.primary === undefined ? before.primary : (rawOp.primary === '' ? null : rawOp.primary)
      if (primary !== null && typeof primary !== 'string') throw new RouterError('VALIDATION_ERROR', '首选必须是 Agent ID 或 null')
      const primaryChanged = primary !== before.primary
      let backup = rawOp.backup === undefined ? before.backup : rawOp.backup
      if (backup !== 'none' && (typeof backup !== 'string' || backup === '')) throw new RouterError('VALIDATION_ERROR', '备选必须是 Agent ID 或 none')
      if (backup !== 'none' && backup === primary) backup = 'none'
      const backupChanged = backup !== before.backup
      const enabled = rawOp.enabled === undefined ? before.enabled : rawOp.enabled
      if (typeof enabled !== 'boolean') throw new RouterError('VALIDATION_ERROR', 'enabled 必须是布尔值')
      if (enabled === true && primary === null) throw new RouterError('VALIDATION_ERROR', '启用的路由必须有首选子智能体')
      if (primaryChanged) validateRouteTargets({ primary, backup: 'none', enabled }, agentsById, { checkPrimary: true, checkBackup: false })
      if (backupChanged) validateRouteTargets({ primary, backup, enabled }, agentsById, { checkPrimary: false, checkBackup: true })
      if (enabled === true && !primaryChanged && !before.enabled) validateRouteTargets({ primary, backup, enabled }, agentsById, { checkPrimary: true, checkBackup: false })
      const route = { primary, backup, enabled }
      if (JSON.stringify(route) !== JSON.stringify(before)) {
        next.routes[type.id] = route
        changes.push(type.label + '（' + type.id + '）：' + routeSummary(route))
      }
      continue
    }
    if (op === 'set_enabled') {
      const type = requireTaskType(next, rawOp.task_type)
      if (typeof rawOp.enabled !== 'boolean') throw new RouterError('VALIDATION_ERROR', 'enabled 必须是布尔值')
      const before = next.routes[type.id]
      if (before.enabled !== rawOp.enabled) {
        if (rawOp.enabled === true) {
          if (before.primary === null) throw new RouterError('VALIDATION_ERROR', '未配置首选的路线不能启用')
          validateRouteTargets(before, agentsById, { checkPrimary: true, checkBackup: false })
        }
        next.routes[type.id] = { ...before, enabled: rawOp.enabled }
        changes.push(type.label + '（' + type.id + '）：' + (rawOp.enabled ? '启用' : '停用'))
      }
      continue
    }
    if (op === 'set_triggers') {
      let changed = false
      for (const key of ['systemPrompt', 'reminder']) {
        if (rawOp[key] === undefined) continue
        if (typeof rawOp[key] !== 'boolean') throw new RouterError('VALIDATION_ERROR', key + ' 必须是布尔值')
        if (next.triggers[key] !== rawOp[key]) {
          next.triggers[key] = rawOp[key]
          changes.push((key === 'systemPrompt' ? '系统提示规则' : '委派提醒') + '：' + (rawOp[key] ? '开启' : '关闭'))
          changed = true
        }
      }
      if (!changed && rawOp.systemPrompt === undefined && rawOp.reminder === undefined) throw new RouterError('VALIDATION_ERROR', 'set_triggers 至少需要 systemPrompt 或 reminder')
      continue
    }
    if (op === 'create_task_type') {
      const id = typeof rawOp.id === 'string' ? rawOp.id.trim() : ''
      if (!TASK_ID_PATTERN.test(id)) throw new RouterError('VALIDATION_ERROR', '任务类型 id 需满足 ^[a-z][a-z0-9_]{0,47}$：' + id)
      if (RESERVED_TASK_IDS.has(id) || isBuiltinTaskType(id)) throw new RouterError('VALIDATION_ERROR', '保留的任务类型 id：' + id)
      if (next.taskTypes.some((type) => type.id === id)) throw new RouterError('DUPLICATE_TASK_TYPE', '任务类型已存在：' + id)
      if (next.taskTypes.length >= MAX_TASK_TYPES) throw new RouterError('VALIDATION_ERROR', '任务类型数量已达上限 ' + MAX_TASK_TYPES)
      if (typeof rawOp.label !== 'string' || rawOp.label.trim() === '') throw new RouterError('VALIDATION_ERROR', '任务类型名称不能为空')
      const primary = rawOp.primary === '' || rawOp.primary === undefined ? null : rawOp.primary
      if (primary !== null && typeof primary !== 'string') throw new RouterError('VALIDATION_ERROR', '首选必须是 Agent ID 或 null')
      const backup = rawOp.backup === undefined ? 'none' : rawOp.backup
      if (backup !== 'none' && (typeof backup !== 'string' || backup === '')) throw new RouterError('VALIDATION_ERROR', '备选必须是 Agent ID 或 none')
      const enabled = rawOp.enabled === undefined ? primary !== null : rawOp.enabled
      if (typeof enabled !== 'boolean') throw new RouterError('VALIDATION_ERROR', 'enabled 必须是布尔值')
      if (enabled && primary === null) throw new RouterError('VALIDATION_ERROR', '启用的路由必须有首选子智能体')
      if (primary !== null) validateRouteTargets({ primary, backup, enabled }, agentsById, { checkPrimary: true, checkBackup: backup !== 'none' })
      else if (backup !== 'none') validateRouteTargets({ primary, backup, enabled }, agentsById, { checkPrimary: false, checkBackup: true })
      const groupId = typeof rawOp.groupId === 'string' && next.groups.some((group) => group.id === rawOp.groupId) ? rawOp.groupId : 'general'
      const maxOrder = next.taskTypes.reduce((max, type) => Math.max(max, type.order), 0)
      const type = {
        id,
        label: rawOp.label.trim().slice(0, MAX_LABEL_CHARS),
        description: typeof rawOp.description === 'string' ? rawOp.description.trim().slice(0, MAX_DESCRIPTION_CHARS) : '',
        promptHint: typeof rawOp.promptHint === 'string' ? rawOp.promptHint.trim().slice(0, MAX_PROMPT_HINT_CHARS) : '',
        keywords: normalizeKeywords(rawOp.keywords),
        groupId,
        order: typeof rawOp.order === 'number' && Number.isFinite(rawOp.order) ? rawOp.order : maxOrder + 10,
      }
      assertTaskTypeFields(type, { requireValidId: true })
      next.taskTypes.push(type)
      next.routes[id] = { primary, backup: backup === primary ? 'none' : backup, enabled }
      changes.push('新增任务类型 ' + type.label + '（' + id + '）：' + routeSummary(next.routes[id]))
      continue
    }
    if (op === 'update_task_type') {
      const type = requireTaskType(next, rawOp.id ?? rawOp.task_type)
      const patch = isRecord(rawOp.patch) ? rawOp.patch : {}
      const updated = { ...type }
      if (patch.label !== undefined) {
        if (typeof patch.label !== 'string' || patch.label.trim() === '') throw new RouterError('VALIDATION_ERROR', '任务类型名称不能为空')
        updated.label = patch.label.trim().slice(0, MAX_LABEL_CHARS)
      }
      if (patch.description !== undefined) {
        if (typeof patch.description !== 'string') throw new RouterError('VALIDATION_ERROR', 'description 必须是字符串')
        updated.description = patch.description.trim().slice(0, MAX_DESCRIPTION_CHARS)
      }
      if (patch.promptHint !== undefined) {
        if (typeof patch.promptHint !== 'string') throw new RouterError('VALIDATION_ERROR', 'promptHint 必须是字符串')
        updated.promptHint = patch.promptHint.trim().slice(0, MAX_PROMPT_HINT_CHARS)
      }
      if (patch.keywords !== undefined) updated.keywords = normalizeKeywords(patch.keywords)
      if (patch.groupId !== undefined) {
        if (typeof patch.groupId !== 'string' || !next.groups.some((group) => group.id === patch.groupId)) throw new RouterError('VALIDATION_ERROR', '未知的任务分组：' + String(patch.groupId))
        updated.groupId = patch.groupId
      }
      if (patch.order !== undefined) {
        if (typeof patch.order !== 'number' || !Number.isFinite(patch.order)) throw new RouterError('VALIDATION_ERROR', 'order 必须是有限数字')
        updated.order = patch.order
      }
      assertTaskTypeFields(updated, { requireValidId: true })
      const index = next.taskTypes.findIndex((entry) => entry.id === type.id)
      next.taskTypes[index] = updated
      changes.push('更新任务类型 ' + updated.label + '（' + updated.id + '）')
      continue
    }
    if (op === 'delete_task_type') {
      const id = rawOp.id ?? rawOp.task_type
      const type = requireTaskType(next, id)
      if (isBuiltinTaskType(id)) throw new RouterError('BUILTIN_TASK_TYPE_IMMUTABLE', '内置任务类型不能删除，只能停用：' + id)
      next.taskTypes = next.taskTypes.filter((entry) => entry.id !== id)
      delete next.routes[id]
      changes.push('删除任务类型 ' + type.label + '（' + id + '）')
      continue
    }
    if (op === 'reset_task_type') {
      const id = rawOp.id ?? rawOp.task_type
      const builtin = builtinTaskType(id)
      if (builtin === undefined) throw new RouterError('TASK_TYPE_NOT_BUILTIN', '只有内置任务类型支持恢复默认：' + String(id))
      const index = next.taskTypes.findIndex((entry) => entry.id === id)
      const restored = normalizeTaskType(builtin, builtin, new Set(next.groups.map((group) => group.id)))
      next.taskTypes[index] = restored
      next.routes[id] = { primary: null, backup: 'none', enabled: false }
      changes.push('恢复内置任务类型默认值 ' + restored.label + '（' + id + '）')
      continue
    }
    throw new RouterError('UNKNOWN_OPERATION', '未知操作：' + op)
  }
  next.taskTypes.sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))
  validateSettings(next)
  return { settings: next, changes }
}

function applyRouteInput(settings, typeId, patch) {
  const type = requireTaskType(settings, typeId)
  if (!isRecord(patch)) throw new RouterError('VALIDATION_ERROR', '路由修改必须是对象：' + typeId)
  const before = settings.routes[typeId]
  const primary = patch.primary === undefined ? before.primary : (patch.primary === '' ? null : patch.primary)
  const primaryChanged = primary !== before.primary
  if (primary !== null && typeof primary !== 'string') throw new RouterError('VALIDATION_ERROR', '首选必须是 Agent ID 或 null')
  let backup = patch.backup === undefined ? before.backup : patch.backup
  if (backup !== 'none' && (typeof backup !== 'string' || backup === '')) throw new RouterError('VALIDATION_ERROR', '备选必须是 Agent ID 或 none')
  const backupChanged = backup !== before.backup
  const enabled = patch.enabled === undefined ? before.enabled : patch.enabled
  if (typeof enabled !== 'boolean') throw new RouterError('VALIDATION_ERROR', 'enabled 必须是布尔值')
  if (backup !== 'none' && backup === primary) backup = 'none'
  if (enabled && primary === null) throw new RouterError('VALIDATION_ERROR', '启用的路由必须有首选子智能体')
  const agentsById = new Map(settings.agents.map((agent) => [agent.id, agent]))
  if (primaryChanged) validateRouteTargets({ primary, backup, enabled }, agentsById, { checkPrimary: true, checkBackup: false })
  if (backupChanged) validateRouteTargets({ primary, backup, enabled }, agentsById, { checkPrimary: false, checkBackup: true })
  if (enabled && !before.enabled) validateRouteTargets({ primary, backup, enabled }, agentsById, { checkPrimary: true, checkBackup: false })
  const route = { primary, backup, enabled }
  if (JSON.stringify(route) === JSON.stringify(before)) return { changed: false }
  settings.routes[typeId] = route
  return { changed: true, change: type.label + '（' + typeId + '）：' + routeSummary(route) }
}

/**
 * Create the JSON-file router store.
 * @param {{ file: string, legacyFile?: string, legacyProviders?: Record<string,string>, providerRegistered?: (name: string) => boolean, onError?: (error: Error) => void, readOnlyReason?: string }} options
 */
export function createRouterStore(options) {
  let state = emptyState()
  let health = { state: 'fresh', error: undefined, migrated: false }
  let legacySourceInfo = undefined
  let pendingMigration = undefined
  let warned = false
  const lockFile = options.file + '.lock'

  function warn(error) {
    if (warned) return
    warned = true
    try { options.onError?.(error instanceof Error ? error : new Error(String(error))) } catch { /* auxiliary */ }
  }

  function isHealthy() {
    return health.state === 'fresh' || health.state === 'loaded' || health.state === 'migrated'
  }

  function readDesiredState() {
    const text = readFileSync(options.file, 'utf8')
    return parseDiskState(text, options, options.file)
  }

  function applyLoaded(next) {
    if (next.conflicts && next.conflicts.length > 0) {
      pendingMigration = next
      state = emptyState(next.revision)
      health = {
        state: 'migration_conflict',
        error: '检测到旧 Provider 配置冲突，需要 Owner 选择规范映射后才能写入 v3',
        migrated: true,
        sourceVersion: next.sourceVersion,
        conflicts: clone(next.conflicts),
      }
      return
    }
    pendingMigration = undefined
    state = stateFromParsed(next)
    health = {
      state: next.migrated ? 'migrated' : 'loaded',
      error: undefined,
      migrated: next.migrated === true,
      ...(next.migrated ? { sourceVersion: next.sourceVersion } : {}),
    }
  }

  function load() {
    if (options.readOnlyReason !== undefined) {
      state = emptyState()
      health = { state: 'unscoped', error: options.readOnlyReason, migrated: false }
      return
    }
    try {
      applyLoaded(readDesiredState())
    } catch (error) {
      if (error?.code === 'ENOENT') {
        state = emptyState()
        health = { state: 'fresh', error: undefined, migrated: false }
        legacySourceInfo = inspectLegacySource()
        return
      }
      const code = error instanceof RouterError ? error.code : 'STATE_CORRUPT'
      health = {
        state: code === 'UNSUPPORTED_STATE_VERSION' ? 'unsupported' : 'corrupt',
        error: messageOf(error),
        migrated: false,
      }
      state = emptyState()
      warn(error)
    }
  }

  function inspectLegacySource() {
    if (typeof options.legacyFile !== 'string' || options.legacyFile === '' || options.legacyFile === options.file) return undefined
    try {
      if (!existsSync(options.legacyFile)) return undefined
      const parsed = JSON.parse(readFileSync(options.legacyFile, 'utf8'))
      if (!isRecord(parsed)) return { available: false, error: '旧共享状态文件格式无效' }
      const version = typeof parsed.version === 'number' ? parsed.version : 1
      if (version >= ROUTER_STATE_VERSION) return { available: false, error: '旧共享状态文件已是 v' + version }
      return { available: true, version }
    } catch (error) {
      return { available: false, error: messageOf(error) }
    }
  }

  function refreshFromDisk() {
    if (options.readOnlyReason !== undefined) return
    if (!isHealthy()) return
    try {
      const next = readDesiredState()
      const previousMigrated = health.migrated === true
      applyLoaded(next)
      if (previousMigrated && next.migrated === false && health.state === 'loaded') health.migrated = false
    } catch (error) {
      if (error?.code === 'ENOENT') return
      const code = error instanceof RouterError ? error.code : 'STATE_CORRUPT'
      health = {
        state: code === 'UNSUPPORTED_STATE_VERSION' ? 'unsupported' : 'corrupt',
        error: messageOf(error),
        migrated: false,
      }
      warn(error)
    }
  }

  function ensureWritable() {
    if (isHealthy()) return
    if (health.state === 'migration_conflict') throw new RouterError('MIGRATION_CONFLICT', health.error || '需要解决迁移冲突')
    if (health.state === 'unsupported') throw new RouterError('UNSUPPORTED_STATE_VERSION', '路由状态文件版本过高，已停止写入：' + (health.error || ''))
    if (health.state === 'unscoped') throw new RouterError('STATE_UNAVAILABLE', '无法确定 profile 归属，已停止写入：' + (health.error || ''))
    throw new RouterError('STATE_UNAVAILABLE', '路由状态文件不可用，已停止写入：' + (health.error || '未知错误'))
  }

  function backupFileFor(sourceFile, sourceVersion) {
    const base = options.file + '.v' + sourceVersion + '.bak'
    if (!existsSync(base)) return base
    let same = false
    try { same = statSync(base).size === statSync(sourceFile).size && readFileSync(base).equals(readFileSync(sourceFile)) } catch { same = false }
    if (same) return base
    return options.file + '.v' + sourceVersion + '.' + Date.now() + '.' + randomUUID().slice(0, 8) + '.bak'
  }

  function ensureMigrationBackup(sourceFile, sourceVersion) {
    try {
      if (!existsSync(sourceFile)) return
      const backup = backupFileFor(sourceFile, sourceVersion)
      if (existsSync(backup)) {
        if (statSync(backup).size !== statSync(sourceFile).size || !readFileSync(backup).equals(readFileSync(sourceFile))) throw new Error('已有备份与源文件不一致')
      } else {
        copyFileSync(sourceFile, backup)
        chmodSync(backup, 0o600)
      }
      if (!readFileSync(backup).equals(readFileSync(sourceFile))) throw new Error('备份校验失败')
      chmodSync(backup, 0o600)
    } catch (error) {
      throw new RouterError('PERSIST_FAILED', '无法创建迁移备份：' + messageOf(error))
    }
  }

  function persistState(nextState, migration) {
    if (migration?.migrated === true) {
      ensureMigrationBackup(migration.sourceFile, migration.sourceVersion)
    }
    const temporary = options.file + '.' + process.pid + '.' + randomUUID().slice(0, 8) + '.tmp'
    try {
      mkdirSync(dirname(options.file), { recursive: true, mode: 0o700 })
      writeFileSync(temporary, JSON.stringify({
        version: ROUTER_STATE_VERSION,
        revision: nextState.revision,
        settings: nextState.settings,
        tasks: nextState.tasks,
        retiredAgentIds: nextState.retiredAgentIds || [],
      }, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 })
      renameSync(temporary, options.file)
      chmodSync(options.file, 0o600)
    } catch (error) {
      try { rmSync(temporary, { force: true }) } catch { /* best effort */ }
      if (error instanceof RouterError) throw error
      throw new RouterError('PERSIST_FAILED', '无法保存路由状态：' + messageOf(error))
    }
  }

  function migrationMeta() {
    if (health.migrated !== true) return undefined
    const sourceFile = pendingMigration?.sourceFile || (legacySourceInfo?.importing ? options.legacyFile : options.file)
    return { migrated: true, sourceFile, sourceVersion: health.sourceVersion ?? 1 }
  }

  function commitSettings(transform, opts = {}) {
    const dryRun = opts.dryRun === true
    const expectedRevision = opts.expectedRevision
    function execute(locked) {
      if (!dryRun || locked) refreshFromDisk()
      ensureWritable()
      if (expectedRevision !== undefined) {
        if (typeof expectedRevision !== 'number' || !Number.isFinite(expectedRevision)) throw new RouterError('VALIDATION_ERROR', 'expected_revision 必须是数字')
        if (expectedRevision !== state.revision) throw new RouterError('REVISION_CONFLICT', '路由配置版本冲突：期望 revision ' + expectedRevision + '，当前为 ' + state.revision + '；请重新读取后再试')
      } else if (!dryRun) {
        throw new RouterError('EXPECTED_REVISION_REQUIRED', '修改设置必须提供 expected_revision')
      }
      const before = clone(state.settings)
      const result = transform(clone(state.settings))
      const candidate = result.settings
      validateSettings(candidate)
      if (JSON.stringify(candidate) === JSON.stringify(before)) return { settings: clone(state.settings), revision: state.revision, changes: [], applied: false }
      if (dryRun) return { settings: clone(candidate), revision: state.revision, changes: result.changes || [], applied: false }
      const nextRevision = state.revision + 1
      const retire = Array.isArray(result.retireAgentIds) ? result.retireAgentIds : []
      const retiredAgentIds = [...new Set([...state.retiredAgentIds, ...retire])]
      if (retiredAgentIds.some((agentId) => candidate.agents.some((agent) => agent.id === agentId))) throw new RouterError('VALIDATION_ERROR', 'Active Agent 不能同时是已退役 ID')
      const nextState = { ...state, revision: nextRevision, settings: candidate, retiredAgentIds }
      persistState(nextState, migrationMeta())
      state = nextState
      health = { state: 'loaded', error: undefined, migrated: false }
      return { settings: clone(candidate), revision: nextRevision, changes: result.changes || [], applied: true }
    }
    if (dryRun) return execute(false)
    return withFileLockSync(lockFile, () => execute(true), { timeoutMs: options.lockTimeoutMs, staleMs: options.lockStaleMs })
  }

  function createTask(input = {}) {
    return withFileLockSync(lockFile, () => {
      refreshFromDisk()
      ensureWritable()
      const next = clone(state)
      const now = Date.now()
      const task = {
        id: 'T-' + randomUUID().slice(0, 8),
        title: String(input.title || '委派任务').slice(0, 120),
        type: typeof input.type === 'string' && input.type !== '' ? input.type.slice(0, 64) : 'plan',
        ...(typeof input.typeLabel === 'string' && input.typeLabel !== '' ? { typeLabel: input.typeLabel.slice(0, 80) } : {}),
        status: 'running',
        ...(typeof input.sessionId === 'string' ? { sessionId: input.sessionId } : {}),
        ...(typeof input.prompt === 'string' ? { prompt: input.prompt.slice(0, MAX_PROMPT_CHARS) } : {}),
        createdAt: now,
        updatedAt: now,
        attempts: [],
      }
      next.tasks.unshift(task)
      validateTasks(next.tasks)
      persistState(next, migrationMeta())
      state = next
      health = { state: 'loaded', error: undefined, migrated: false }
      return clone(task)
    }, { timeoutMs: options.lockTimeoutMs, staleMs: options.lockStaleMs })
  }

  function withTaskWrite(fn) {
    return withFileLockSync(lockFile, () => {
      refreshFromDisk()
      ensureWritable()
      const next = clone(state)
      const result = fn(next)
      validateTasks(next.tasks)
      persistState(next, migrationMeta())
      state = next
      health = { state: 'loaded', error: undefined, migrated: false }
      return result
    }, { timeoutMs: options.lockTimeoutMs, staleMs: options.lockStaleMs })
  }

  function findAttempt(task, attemptId) {
    return task?.attempts.find((attempt) => attempt.id === attemptId)
  }

  function addAttempt(taskId, input = {}) {
    return withTaskWrite((next) => {
      const task = next.tasks.find((entry) => entry.id === taskId)
      if (!task) return undefined
      const attempt = {
        id: 'A-' + randomUUID().slice(0, 8),
        at: Date.now(),
        provider: typeof input.providerName === 'string' ? input.providerName : (typeof input.provider === 'string' ? input.provider : ''),
        ...(typeof input.providerName === 'string' ? { providerName: input.providerName } : {}),
        ...(typeof input.agentId === 'string' ? { agentId: input.agentId } : {}),
        ...(typeof input.agentDisplayName === 'string' && input.agentDisplayName !== '' ? { agentDisplayName: input.agentDisplayName } : {}),
        bindingEpoch: typeof input.bindingEpoch === 'number' ? input.bindingEpoch : 1,
        slot: input.slot === 'backup' || input.slot === 'command' ? input.slot : 'primary',
        childName: typeof input.childName === 'string' ? input.childName : '',
        ...(typeof input.status === 'string' && ATTEMPT_STATUSES.has(input.status) ? { status: input.status } : { status: 'starting' }),
        ...(typeof input.model === 'string' && input.model !== '' ? { model: input.model } : {}),
        updatedAt: Date.now(),
      }
      task.attempts.push(attempt)
      if (typeof input.agentId === 'string') task.provider = input.agentId
      if (typeof input.providerName === 'string') task.providerName = input.providerName
      task.updatedAt = attempt.at
      return clone(attempt)
    })
  }

  function bindAttempt(taskId, attemptId, patch = {}) {
    return withTaskWrite((next) => {
      const task = next.tasks.find((entry) => entry.id === taskId)
      const attempt = findAttempt(task, attemptId)
      if (!attempt) return
      if (typeof patch.childName === 'string' && patch.childName !== '') attempt.childName = patch.childName
      if (typeof patch.childId === 'string' && patch.childId !== '') attempt.childId = patch.childId
      if (typeof patch.childSessionId === 'string' && patch.childSessionId !== '') attempt.childSessionId = patch.childSessionId
      if (typeof patch.runId === 'string' && patch.runId !== '') attempt.runId = patch.runId
      if (typeof patch.model === 'string' && patch.model !== '') attempt.model = patch.model
      if (typeof patch.status === 'string' && ATTEMPT_STATUSES.has(patch.status)) attempt.status = patch.status
      attempt.updatedAt = Date.now()
    })
  }

  function attachAttemptUsage(taskId, attemptId, usage) {
    return withTaskWrite((next) => {
      const task = next.tasks.find((entry) => entry.id === taskId)
      const attempt = findAttempt(task, attemptId)
      if (attempt === undefined || usage === null || typeof usage !== 'object') return
      if (typeof usage.model === 'string' && usage.model !== '') attempt.model = usage.model
      for (const key of ['total', 'input', 'cached', 'output', 'reasoning', 'thinking', 'contextWindow', 'durationSeconds']) {
        if (typeof usage[key] === 'number' && Number.isFinite(usage[key])) attempt[key] = usage[key]
      }
      if (typeof usage.limit === 'string' && usage.limit !== '') attempt.limit = usage.limit
      if (typeof usage.runId === 'string' && usage.runId !== '' && attempt.runId === undefined) attempt.runId = usage.runId
      attempt.updatedAt = Date.now()
    })
  }

  function finishAttempt(taskId, attemptId, status, error) {
    return withTaskWrite((next) => {
      const task = next.tasks.find((entry) => entry.id === taskId)
      const attempt = findAttempt(task, attemptId)
      if (!attempt) return
      if (ATTEMPT_STATUSES.has(status)) attempt.status = status
      if (error !== undefined) attempt.error = String(error).slice(0, 500)
      attempt.updatedAt = Date.now()
      task.updatedAt = attempt.updatedAt
      if (task.status === 'running') task.status = status === 'success' ? 'done' : status === 'failed' ? 'failed' : 'interrupted'
    })
  }

  function finishTask(taskId, status, error) {
    return withTaskWrite((next) => {
      const task = next.tasks.find((entry) => entry.id === taskId)
      if (!task) return
      if (TASK_STATUSES.has(status)) task.status = status
      if (error !== undefined) task.error = String(error).slice(0, 500)
      task.updatedAt = Date.now()
    })
  }

  function observeSettlement(session, event) {
    if (event?.type !== 'user/message') return undefined
    const source = event.data?.source
    if (source?.kind !== 'subagent-settled') return undefined
    const senderSessionId = typeof source.senderSessionId === 'string' ? source.senderSessionId : undefined
    if (senderSessionId === undefined) return undefined
    const stopReason = typeof source.stopReason === 'string' ? source.stopReason : undefined
    const failed = stopReason !== 'completed' && stopReason !== undefined
    let meta
    withTaskWrite((next) => {
      let matched
      for (const task of next.tasks) {
        if (task.sessionId !== undefined && session?.id !== undefined && task.sessionId !== session.id) continue
        const attempt = task.attempts.find((candidate) => candidate.childSessionId === senderSessionId || candidate.childId === senderSessionId)
        if (attempt !== undefined) { matched = { task, attempt }; break }
      }
      if (matched === undefined) return undefined
      const { task, attempt } = matched
      const alreadyFinal = attempt.status === 'success' || attempt.status === 'failed' || attempt.status === 'interrupted'
      if (!alreadyFinal) {
        attempt.status = failed ? 'failed' : 'success'
        if (stopReason !== undefined) attempt.stopReason = stopReason
        attempt.childSessionId = senderSessionId
        if (attempt.childId === undefined) attempt.childId = senderSessionId
        if (failed) {
          const detail = '子代理未正常完成' + (stopReason === undefined ? '' : '：' + stopReason)
          attempt.error = detail
          task.error = detail
        }
        attempt.updatedAt = Date.now()
        task.status = failed ? 'failed' : 'done'
        task.updatedAt = attempt.updatedAt
      }
      meta = {
        taskId: task.id,
        title: task.title,
        taskType: task.type,
        ...(task.typeLabel !== undefined ? { taskTypeLabel: task.typeLabel } : {}),
        attemptId: attempt.id,
        attemptNumber: task.attempts.indexOf(attempt) + 1,
        fallbackUsed: attempt.slot === 'backup',
        agentId: attempt.agentId,
        providerName: attempt.providerName,
        agentDisplayName: attempt.agentDisplayName,
        bindingEpoch: attempt.bindingEpoch,
        childName: attempt.childName,
        childId: attempt.childId,
        runId: attempt.runId,
        status: attempt.status,
        stopReason,
      }
      return meta
    })
    return meta
  }

  function generateAgentId(activeIds, retiredIds) {
    for (let i = 0; i < 100; i++) {
      const id = 'agent-' + randomUUID().replace(/-/gu, '').slice(0, 8)
      if (!activeIds.has(id) && !retiredIds.has(id)) return id
    }
    throw new RouterError('AGENT_ID_EXHAUSTED', '无法生成唯一 Agent ID')
  }

  function bindAgent(input, opts = {}) {
    if (!isRecord(input)) throw new RouterError('VALIDATION_ERROR', '绑定请求必须是对象')
    const displayName = typeof input.displayName === 'string' && input.displayName.trim() !== '' ? input.displayName.trim() : validateProviderName(input.providerName)
    if (displayName.length > MAX_AGENT_NAME_CHARS || /[\u0000-\u001f\u007f]/u.test(displayName)) throw new RouterError('VALIDATION_ERROR', '显示名称无效或过长')
    const providerName = validateProviderName(input.providerName)
    const origin = input.origin === 'legacy' ? 'legacy' : 'manual'
    const enabled = input.enabled === undefined ? true : input.enabled
    if (typeof enabled !== 'boolean') throw new RouterError('VALIDATION_ERROR', 'enabled 必须是布尔值')
    const allowMainAgentRouting = input.allowMainAgentRouting === true
    let created
    const result = commitSettings((candidate) => {
      if (candidate.agents.some((agent) => agent.providerName === providerName)) throw new RouterError('DUPLICATE_BINDING', 'Provider 标识已被绑定：' + providerName)
      const id = generateAgentId(new Set(candidate.agents.map((agent) => agent.id)), new Set(state.retiredAgentIds))
      created = { id, displayName, providerName, enabled, origin, allowMainAgentRouting, bindingEpoch: 1 }
      candidate.agents.push(created)
      return { settings: candidate, changes: ['接入子智能体 ' + displayName + '（' + providerName + '）'] }
    }, { expectedRevision: opts.expectedRevision })
    return { ...result, agent: created && clone(created) }
  }

  function updateAgent(id, patch, opts = {}) {
    if (!isRecord(patch)) throw new RouterError('VALIDATION_ERROR', '更新请求必须是对象')
    const allowedKeys = new Set(['displayName', 'enabled', 'allowMainAgentRouting'])
    for (const key of Object.keys(patch)) if (!allowedKeys.has(key)) throw new RouterError('VALIDATION_ERROR', '不支持修改字段：' + key)
    if (Object.keys(patch).length === 0) throw new RouterError('VALIDATION_ERROR', '没有可更新的字段')
    return commitSettings((candidate) => {
      const agent = requireAgent(candidate, id)
      const changes = []
      if (patch.displayName !== undefined) {
        if (typeof patch.displayName !== 'string' || patch.displayName.trim() === '' || patch.displayName.trim().length > MAX_AGENT_NAME_CHARS || /[\u0000-\u001f\u007f]/u.test(patch.displayName)) throw new RouterError('VALIDATION_ERROR', '显示名称无效或过长')
        if (agent.displayName !== patch.displayName.trim()) { agent.displayName = patch.displayName.trim(); changes.push('重命名 ' + id + ' 为 ' + agent.displayName) }
      }
      if (patch.enabled !== undefined) {
        if (typeof patch.enabled !== 'boolean') throw new RouterError('VALIDATION_ERROR', 'enabled 必须是布尔值')
        if (agent.enabled !== patch.enabled) { agent.enabled = patch.enabled; changes.push('子智能体 ' + id + '：' + (patch.enabled ? '启用' : '停用')) }
      }
      if (patch.allowMainAgentRouting !== undefined) {
        if (typeof patch.allowMainAgentRouting !== 'boolean') throw new RouterError('VALIDATION_ERROR', 'allowMainAgentRouting 必须是布尔值')
        if (agent.allowMainAgentRouting !== patch.allowMainAgentRouting) { agent.allowMainAgentRouting = patch.allowMainAgentRouting; changes.push('子智能体 ' + id + ' 主 Agent 路由授权：' + (patch.allowMainAgentRouting ? '允许' : '禁止')) }
      }
      return { settings: candidate, changes }
    }, { expectedRevision: opts.expectedRevision })
  }

  function removeAgent(id, opts = {}) {
    return commitSettings((candidate) => {
      const agent = requireAgent(candidate, id)
      const used = []
      for (const [typeId, route] of Object.entries(candidate.routes)) {
        if (route.primary === id || route.backup === id) used.push(typeId)
      }
      if (used.length > 0) throw new RouterError('AGENT_IN_USE', '子智能体仍被路由引用：' + used.join('、') + '；请先在路由页移除引用')
      candidate.agents = candidate.agents.filter((entry) => entry.id !== id)
      return { settings: candidate, changes: ['移除子智能体 ' + agent.displayName + '（' + id + '）'], retireAgentIds: [id] }
    }, { expectedRevision: opts.expectedRevision })
  }

  function importLegacy() {
    if (typeof options.legacyFile !== 'string' || options.legacyFile === '') throw new RouterError('LEGACY_IMPORT_UNAVAILABLE', '没有可导入的旧共享状态')
    return withFileLockSync(lockFile, () => {
      if (existsSync(options.file)) throw new RouterError('LEGACY_IMPORT_UNAVAILABLE', '当前 profile 已存在状态文件')
      const parsed = parseDiskState(readFileSync(options.legacyFile, 'utf8'), options, options.legacyFile)
      if (parsed.conflicts && parsed.conflicts.length > 0) {
        pendingMigration = { ...parsed, sourceFile: options.legacyFile }
        state = emptyState(parsed.revision)
        health = { state: 'migration_conflict', error: '检测到旧 Provider 配置冲突，需要 Owner 选择规范映射后才能写入 v3', migrated: true, sourceVersion: parsed.sourceVersion, conflicts: clone(parsed.conflicts) }
        legacySourceInfo = { available: false, imported: true, error: '需要解决迁移冲突' }
        throw new RouterError('MIGRATION_CONFLICT', '检测到旧 Provider 配置冲突，需要 Owner 选择规范映射')
      }
      const nextState = stateFromParsed(parsed)
      persistState(nextState, { migrated: true, sourceFile: options.legacyFile, sourceVersion: parsed.sourceVersion })
      state = nextState
      health = { state: 'loaded', error: undefined, migrated: false }
      legacySourceInfo = undefined
      return { imported: true, revision: nextState.revision, state: storeInfo() }
    }, { timeoutMs: options.lockTimeoutMs, staleMs: options.lockStaleMs })
  }

  function resolveMigrationConflicts(choices, opts = {}) {
    return withFileLockSync(lockFile, () => {
      let parsed
      if (pendingMigration?.sourceFile !== undefined && !existsSync(options.file)) {
        parsed = parseDiskState(readFileSync(pendingMigration.sourceFile, 'utf8'), options, pendingMigration.sourceFile)
      } else {
        parsed = readDesiredState()
      }
      if (parsed.conflicts === undefined || parsed.conflicts.length === 0) throw new RouterError('MIGRATION_CONFLICT', '当前没有待解决的迁移冲突')
      if (opts.expectedRevision === undefined) throw new RouterError('EXPECTED_REVISION_REQUIRED', '解决迁移冲突必须提供 expected_revision')
      if (opts.expectedRevision !== parsed.revision) throw new RouterError('REVISION_CONFLICT', '迁移版本冲突：期望 revision ' + opts.expectedRevision + '，当前为 ' + parsed.revision)
      const candidate = resolveLegacyConflicts(parsed, parsed.conflicts, choices)
      const nextState = stateFromParsed(candidate)
      const sourceFile = pendingMigration?.sourceFile ?? options.file
      persistState(nextState, { migrated: true, sourceFile, sourceVersion: parsed.sourceVersion })
      state = nextState
      pendingMigration = undefined
      health = { state: 'loaded', error: undefined, migrated: false }
      legacySourceInfo = undefined
      return { settings: clone(nextState.settings), revision: nextState.revision, changes: ['已解决迁移冲突'], applied: true }
    }, { timeoutMs: options.lockTimeoutMs, staleMs: options.lockStaleMs })
  }

  function updateSettings(input, opts = {}) {
    if (!isRecord(input)) throw new RouterError('VALIDATION_ERROR', 'settings must be an object')
    if (input.routes !== undefined && !isRecord(input.routes)) throw new RouterError('VALIDATION_ERROR', 'routes must be an object')
    if (input.triggers !== undefined && !isRecord(input.triggers)) throw new RouterError('VALIDATION_ERROR', 'triggers must be an object')
    if (input.operations !== undefined && !Array.isArray(input.operations)) throw new RouterError('VALIDATION_ERROR', 'operations must be an array')
    const expectedRevision = input.revision !== undefined ? input.revision : opts.expectedRevision
    const result = commitSettings((candidate) => {
      let current = candidate
      let changes = []
      if (Array.isArray(input.operations) && input.operations.length > 0) {
        for (const op of input.operations) {
          if (op?.op === 'delete_task_type') {
            const id = op.id ?? op.task_type
            if (state.tasks.some((task) => task.type === id && task.status === 'running')) throw new RouterError('TASK_TYPE_IN_USE', '任务类型有运行中的任务，不能删除：' + String(id))
          }
        }
        const applied = applyOperations(current, input.operations)
        current = applied.settings
        changes = changes.concat(applied.changes)
      }
      if (isRecord(input.routes)) {
        for (const [type, patch] of Object.entries(input.routes)) {
          const outcome = applyRouteInput(current, type, patch)
          if (outcome.changed) changes.push(outcome.change)
        }
      }
      if (isRecord(input.triggers)) {
        for (const key of ['systemPrompt', 'reminder']) {
          if (input.triggers[key] === undefined) continue
          if (typeof input.triggers[key] !== 'boolean') throw new RouterError('VALIDATION_ERROR', key + ' 必须是布尔值')
          if (current.triggers[key] !== input.triggers[key]) {
            current.triggers[key] = input.triggers[key]
            changes.push((key === 'systemPrompt' ? '系统提示规则' : '委派提醒') + '：' + (input.triggers[key] ? '开启' : '关闭'))
          }
        }
      }
      return { settings: current, changes }
    }, { expectedRevision, dryRun: opts.dryRun === true })
    return result.settings
  }

  function storeInfo() {
    return {
      state: health.state,
      ...(health.error === undefined ? {} : { error: health.error }),
      migrated: health.migrated === true,
      ...(health.sourceVersion === undefined ? {} : { sourceVersion: health.sourceVersion }),
      ...(health.conflicts === undefined ? {} : { migrationConflicts: clone(health.conflicts) }),
      writable: isHealthy(),
      ...(legacySourceInfo === undefined ? {} : { legacyImportAvailable: legacySourceInfo.available === true, legacyImportNote: legacySourceInfo.error || (legacySourceInfo.available ? '已发现未归属旧共享状态，可经 Owner 确认导入' : undefined) }),
    }
  }

  load()

  const api = {
    file: options.file,
    getSettings() { return clone(state.settings) },
    getRevision() { return state.revision },
    getStateInfo() { return storeInfo() },
    getRetiredAgentIds() { return [...state.retiredAgentIds] },
    updateSettings,
    applyOperations(operations, opts = {}) {
      const expectedRevision = opts.expectedRevision
      return commitSettings((candidate) => {
        if (!Array.isArray(operations) || operations.length === 0) throw new RouterError('VALIDATION_ERROR', 'operations 必须是非空数组')
        for (const op of operations) {
          if (op?.op === 'delete_task_type') {
            const id = op.id ?? op.task_type
            if (state.tasks.some((task) => task.type === id && task.status === 'running')) throw new RouterError('TASK_TYPE_IN_USE', '任务类型有运行中的任务，不能删除：' + String(id))
          }
        }
        return applyOperations(candidate, operations)
      }, { expectedRevision, dryRun: opts.dryRun === true })
    },
    bindAgent,
    updateAgent,
    removeAgent,
    importLegacy,
    resolveMigrationConflicts,
    createTask,
    addAttempt,
    bindAttempt,
    attachAttemptUsage,
    finishAttempt,
    finishTask,
    observeSettlement,
    snapshotTasks() { return clone(state.tasks) },
    getTask(taskId) { return clone(state.tasks.find((task) => task.id === taskId)) },
  }
  return api
}
