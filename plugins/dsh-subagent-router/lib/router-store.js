/**
 * Persistent router state for dsh-subagent-router (schema v2).
 *
 * Settings contain user-defined task types, display groups, per-task routes and
 * trigger switches. Tasks are a bounded derived journal for the settings page.
 * Settings writes are validated, revisioned and persisted atomically before the
 * in-memory snapshot changes; unreadable or future-version files are never
 * overwritten automatically.
 */

import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

export const ROUTER_STATE_VERSION = 2
export const TASK_ID_PATTERN = /^[a-z][a-z0-9_]{0,47}$/u
export const MAX_TASK_TYPES = 64
export const PROVIDER_KEYS = Object.freeze(['codex', 'antigravity', 'pi', 'zcode'])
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
export const DEFAULT_ROUTES = Object.freeze({
  plan: Object.freeze({ primary: 'codex', backup: 'antigravity' }),
  review: Object.freeze({ primary: 'codex', backup: 'antigravity' }),
  hard_debug: Object.freeze({ primary: 'codex', backup: 'antigravity' }),
  second_opinion: Object.freeze({ primary: 'antigravity', backup: 'codex' }),
  summarize: Object.freeze({ primary: 'pi', backup: 'none' }),
  extract: Object.freeze({ primary: 'pi', backup: 'none' }),
  boilerplate: Object.freeze({ primary: 'pi', backup: 'none' }),
})

const MAX_TASKS = 200
const MAX_PROMPT_CHARS = 2000
const MAX_LABEL_CHARS = 40
const MAX_DESCRIPTION_CHARS = 300
const MAX_PROMPT_HINT_CHARS = 500
const MAX_KEYWORDS = 20
const MAX_KEYWORD_CHARS = 64
const RESERVED_TASK_IDS = new Set(['command', 'none', '__proto__', 'constructor', 'prototype'])

/** Typed error surfaced by API routes and management tools. */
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
    ? raw.label.trim()
    : (fallback?.label || id)
  const descriptionSource = isRecord(raw) && typeof raw.description === 'string'
    ? raw.description.trim()
    : (fallback?.description || '')
  const promptHintSource = isRecord(raw) && typeof raw.promptHint === 'string'
    ? raw.promptHint.trim()
    : (fallback?.promptHint || '')
  const groupSource = isRecord(raw) && typeof raw.groupId === 'string' ? raw.groupId : (fallback?.groupId || 'general')
  const orderSource = isRecord(raw) && typeof raw.order === 'number' && Number.isFinite(raw.order)
    ? raw.order
    : (fallback?.order ?? 100)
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

function defaultRouteFor(id, providerKeys) {
  const builtin = DEFAULT_ROUTES[id]
  if (builtin !== undefined) {
    const primary = providerKeys.includes(builtin.primary) ? builtin.primary : (providerKeys[0] || 'codex')
    let backup = builtin.backup === 'none' || !providerKeys.includes(builtin.backup) ? 'none' : builtin.backup
    if (backup === primary) backup = 'none'
    return { primary, backup, enabled: true }
  }
  return { primary: providerKeys[0] || 'codex', backup: 'none', enabled: true }
}

function normalizeRoute(rawRoute, fallback, providerKeys) {
  const route = isRecord(rawRoute) ? rawRoute : {}
  const primary = typeof route.primary === 'string' && providerKeys.includes(route.primary)
    ? route.primary
    : fallback.primary
  let backup = typeof route.backup === 'string' && (route.backup === 'none' || providerKeys.includes(route.backup))
    ? route.backup
    : fallback.backup
  if (backup === primary) backup = 'none'
  return {
    primary,
    backup,
    enabled: typeof route.enabled === 'boolean' ? route.enabled : true,
  }
}

/** Build fresh default router settings. */
export function defaultSettings() {
  const taskTypes = BUILTIN_TASK_TYPES.map((type) => ({ ...type, keywords: [...type.keywords] }))
  const routes = {}
  for (const type of taskTypes) routes[type.id] = { ...DEFAULT_ROUTES[type.id], enabled: true }
  return {
    taskTypes,
    groups: DEFAULT_GROUPS.map((group) => ({ ...group })),
    routes,
    triggers: { systemPrompt: true, reminder: true },
  }
}

/**
 * Normalize arbitrary persisted/user input into valid routing settings.
 * Unknown task types and providers are dropped at load time. Built-in task
 * types are always restored; custom task types from v2 are preserved.
 * @param {unknown} raw - candidate settings.
 * @param {readonly string[]} [providerKeys] - configured provider keys.
 * @returns {ReturnType<typeof defaultSettings>}
 */
export function normalizeSettings(raw, providerKeys = PROVIDER_KEYS) {
  const groups = normalizeGroups(isRecord(raw) ? raw.groups : undefined)
  const groupIds = new Set(groups.map((group) => group.id))
  const rawTaskTypes = isRecord(raw) && Array.isArray(raw.taskTypes) ? raw.taskTypes : undefined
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
  const rawRoutes = isRecord(raw) && isRecord(raw.routes) ? raw.routes : {}
  const routes = {}
  for (const type of taskTypes) {
    routes[type.id] = normalizeRoute(rawRoutes[type.id], defaultRouteFor(type.id, providerKeys), providerKeys)
  }
  const triggersIn = isRecord(raw) && isRecord(raw.triggers) ? raw.triggers : {}
  const triggers = {
    systemPrompt: typeof triggersIn.systemPrompt === 'boolean' ? triggersIn.systemPrompt : true,
    reminder: typeof triggersIn.reminder === 'boolean' ? triggersIn.reminder : true,
  }
  return { taskTypes, groups, routes, triggers }
}

function assertTaskTypeFields(type, { requireValidId }) {
  if (!isRecord(type)) throw new RouterError('VALIDATION_ERROR', '任务类型必须是对象')
  if (typeof type.id !== 'string') throw new RouterError('VALIDATION_ERROR', '任务类型 id 必须是字符串')
  if (requireValidId && !TASK_ID_PATTERN.test(type.id)) {
    throw new RouterError('VALIDATION_ERROR', '任务类型 id 需满足 ^[a-z][a-z0-9_]{0,47}$：' + type.id)
  }
  if (!isBuiltinTaskType(type.id) && RESERVED_TASK_IDS.has(type.id)) {
    throw new RouterError('VALIDATION_ERROR', '保留的任务类型 id：' + type.id)
  }
  if (typeof type.label !== 'string' || type.label.trim() === '' || type.label.trim().length > MAX_LABEL_CHARS) {
    throw new RouterError('VALIDATION_ERROR', '任务类型名称必须是 1～' + MAX_LABEL_CHARS + ' 个字符')
  }
  if (typeof type.description !== 'string' || type.description.length > MAX_DESCRIPTION_CHARS) {
    throw new RouterError('VALIDATION_ERROR', '任务类型描述过长或无效：' + type.id)
  }
  if (typeof type.promptHint !== 'string' || type.promptHint.length > MAX_PROMPT_HINT_CHARS) {
    throw new RouterError('VALIDATION_ERROR', '任务类型委派提示过长或无效：' + type.id)
  }
  if (!Array.isArray(type.keywords) || type.keywords.length > MAX_KEYWORDS
    || type.keywords.some((keyword) => typeof keyword !== 'string' || keyword.length === 0 || keyword.length > MAX_KEYWORD_CHARS)) {
    throw new RouterError('VALIDATION_ERROR', '触发词必须是字符串数组（每项 1～' + MAX_KEYWORD_CHARS + ' 字符，最多 ' + MAX_KEYWORDS + ' 个）')
  }
  if (typeof type.order !== 'number' || !Number.isFinite(type.order)) {
    throw new RouterError('VALIDATION_ERROR', '任务类型排序必须是有限数字：' + type.id)
  }
}

function assertRouteValid(route, providerKeys) {
  if (!isRecord(route)) throw new RouterError('VALIDATION_ERROR', '路由必须是对象')
  if (typeof route.primary !== 'string' || !providerKeys.includes(route.primary)) {
    throw new RouterError('INVALID_PROVIDER', '首选提供方不可用或不存在：' + String(route.primary))
  }
  if (route.backup !== 'none' && (typeof route.backup !== 'string' || !providerKeys.includes(route.backup))) {
    throw new RouterError('INVALID_PROVIDER', '备选提供方不可用或不存在：' + String(route.backup))
  }
  if (route.backup === route.primary) {
    throw new RouterError('DUPLICATE_PROVIDER', '首选与备选不能是同一个提供方：' + route.primary)
  }
  if (typeof route.enabled !== 'boolean') throw new RouterError('VALIDATION_ERROR', '路由 enabled 必须是布尔值')
}

/** Strictly validate a settings snapshot; throws {@link RouterError} on failure. */
export function validateSettings(settings, providerKeys = PROVIDER_KEYS) {
  if (!isRecord(settings)) throw new RouterError('VALIDATION_ERROR', 'settings 必须是对象')
  if (!Array.isArray(settings.taskTypes)) throw new RouterError('VALIDATION_ERROR', 'taskTypes 必须是数组')
  if (!Array.isArray(settings.groups)) throw new RouterError('VALIDATION_ERROR', 'groups 必须是数组')
  if (!isRecord(settings.routes) || !isRecord(settings.triggers)) throw new RouterError('VALIDATION_ERROR', 'routes/triggers 必须是对象')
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
    assertRouteValid(route, providerKeys)
  }
  for (const key of Object.keys(settings.routes)) {
    if (!ids.has(key)) throw new RouterError('UNKNOWN_TASK_TYPE', '路由引用了未知任务类型：' + key)
  }
  if (typeof settings.triggers.systemPrompt !== 'boolean' || typeof settings.triggers.reminder !== 'boolean') {
    throw new RouterError('VALIDATION_ERROR', 'triggers 必须是布尔开关')
  }
  return settings
}

function requireTaskType(settings, id) {
  if (typeof id !== 'string' || id === '') throw new RouterError('UNKNOWN_TASK_TYPE', '缺少任务类型 id')
  const type = settings.taskTypes.find((entry) => entry.id === id)
  if (type === undefined) throw new RouterError('UNKNOWN_TASK_TYPE', '未知任务类型：' + id)
  return type
}

function routeSummary(route) {
  return '首选 ' + route.primary + '，备选 ' + (route.backup === 'none' ? '不设置' : route.backup) + '，' + (route.enabled ? '启用' : '停用')
}

/**
 * Apply management operations to a settings snapshot.
 * Returns a new settings snapshot and human-readable change lines.
 * @param {ReturnType<typeof defaultSettings>} settings - current settings.
 * @param {unknown[]} operations - RouterOperation list.
 * @param {readonly string[]} [providerKeys] - configured provider keys.
 */
export function applyOperations(settings, operations, providerKeys = PROVIDER_KEYS) {
  if (!Array.isArray(operations) || operations.length === 0) {
    throw new RouterError('VALIDATION_ERROR', 'operations 必须是非空数组')
  }
  const next = clone(settings)
  const changes = []
  for (const rawOp of operations) {
    if (!isRecord(rawOp) || typeof rawOp.op !== 'string') {
      throw new RouterError('VALIDATION_ERROR', '每个 operation 必须是带 op 字段的对象')
    }
    const op = rawOp.op
    if (op === 'set_route') {
      const type = requireTaskType(next, rawOp.task_type)
      const before = next.routes[type.id] || defaultRouteFor(type.id, providerKeys)
      const primary = rawOp.primary === undefined ? before.primary : rawOp.primary
      if (typeof primary !== 'string' || !providerKeys.includes(primary)) {
        throw new RouterError('INVALID_PROVIDER', '首选提供方不可用或不存在：' + String(primary))
      }
      let backup = rawOp.backup === undefined ? before.backup : rawOp.backup
      if (backup !== 'none' && (typeof backup !== 'string' || !providerKeys.includes(backup))) {
        throw new RouterError('INVALID_PROVIDER', '备选提供方不可用或不存在：' + String(backup))
      }
      if (backup === primary) backup = 'none'
      const enabled = rawOp.enabled === undefined ? before.enabled : rawOp.enabled
      if (typeof enabled !== 'boolean') throw new RouterError('VALIDATION_ERROR', 'enabled 必须是布尔值')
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
      const before = next.routes[type.id] || defaultRouteFor(type.id, providerKeys)
      if (before.enabled !== rawOp.enabled) {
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
      if (!changed && rawOp.systemPrompt === undefined && rawOp.reminder === undefined) {
        throw new RouterError('VALIDATION_ERROR', 'set_triggers 至少需要 systemPrompt 或 reminder')
      }
      continue
    }
    if (op === 'create_task_type') {
      const id = typeof rawOp.id === 'string' ? rawOp.id.trim() : ''
      if (!TASK_ID_PATTERN.test(id)) {
        throw new RouterError('VALIDATION_ERROR', '任务类型 id 需满足 ^[a-z][a-z0-9_]{0,47}$：' + id)
      }
      if (RESERVED_TASK_IDS.has(id) || isBuiltinTaskType(id)) {
        throw new RouterError('VALIDATION_ERROR', '保留的任务类型 id：' + id)
      }
      if (next.taskTypes.some((type) => type.id === id)) {
        throw new RouterError('DUPLICATE_TASK_TYPE', '任务类型已存在：' + id)
      }
      if (next.taskTypes.length >= MAX_TASK_TYPES) {
        throw new RouterError('VALIDATION_ERROR', '任务类型数量已达上限 ' + MAX_TASK_TYPES)
      }
      if (typeof rawOp.label !== 'string' || rawOp.label.trim() === '') {
        throw new RouterError('VALIDATION_ERROR', '任务类型名称不能为空')
      }
      const primary = rawOp.primary
      if (typeof primary !== 'string' || !providerKeys.includes(primary)) {
        throw new RouterError('INVALID_PROVIDER', '首选提供方不可用或不存在：' + String(primary))
      }
      const backupRaw = rawOp.backup === undefined ? 'none' : rawOp.backup
      let backup = backupRaw
      if (backup !== 'none' && (typeof backup !== 'string' || !providerKeys.includes(backup))) {
        throw new RouterError('INVALID_PROVIDER', '备选提供方不可用或不存在：' + String(backup))
      }
      if (backup === primary) backup = 'none'
      const enabled = rawOp.enabled === undefined ? true : rawOp.enabled
      if (typeof enabled !== 'boolean') throw new RouterError('VALIDATION_ERROR', 'enabled 必须是布尔值')
      const groupId = typeof rawOp.groupId === 'string' && next.groups.some((group) => group.id === rawOp.groupId)
        ? rawOp.groupId
        : 'general'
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
      next.routes[id] = { primary, backup, enabled }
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
        if (typeof patch.groupId !== 'string' || !next.groups.some((group) => group.id === patch.groupId)) {
          throw new RouterError('VALIDATION_ERROR', '未知的任务分组：' + String(patch.groupId))
        }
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
      if (isBuiltinTaskType(id)) {
        throw new RouterError('BUILTIN_TASK_TYPE_IMMUTABLE', '内置任务类型不能删除，只能停用：' + id)
      }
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
      next.routes[id] = { ...normalizeRoute(DEFAULT_ROUTES[id], defaultRouteFor(id, providerKeys), providerKeys) }
      changes.push('恢复内置任务类型默认值 ' + restored.label + '（' + id + '）')
      continue
    }
    throw new RouterError('UNKNOWN_OPERATION', '未知操作：' + op)
  }
  next.taskTypes.sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))
  validateSettings(next, providerKeys)
  return { settings: next, changes }
}

/** Resolve the router state file: configured path or $DSH_HOME/delegation-router-state.json. */
export function resolveStateFile(config = {}, env = process.env, homeDir = homedir()) {
  const configured = typeof config.stateFile === 'string' ? config.stateFile.trim() : ''
  if (configured !== '') return configured
  const dshHome = typeof env.DSH_HOME === 'string' && env.DSH_HOME.trim() !== ''
    ? env.DSH_HOME.trim()
    : join(homeDir, '.dsh')
  return join(dshHome, 'delegation-router-state.json')
}

function emptyState() {
  return { version: ROUTER_STATE_VERSION, revision: 0, settings: defaultSettings(), tasks: [] }
}

function sanitizeTasks(rawTasks) {
  if (!Array.isArray(rawTasks)) return []
  const tasks = []
  for (const raw of rawTasks) {
    if (!isRecord(raw) || typeof raw.id !== 'string' || typeof raw.title !== 'string') continue
    const attempts = Array.isArray(raw.attempts)
      ? raw.attempts.filter((a) => isRecord(a) && typeof a.id === 'string').map((a) => ({
          id: a.id,
          at: typeof a.at === 'number' ? a.at : Date.now(),
          provider: typeof a.provider === 'string' ? a.provider : 'codex',
          slot: a.slot === 'backup' || a.slot === 'command' ? a.slot : 'primary',
          childName: typeof a.childName === 'string' ? a.childName : '',
          childSessionId: typeof a.childSessionId === 'string' ? a.childSessionId : undefined,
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
        }))
      : []
    tasks.push({
      id: raw.id,
      title: raw.title.slice(0, 120),
      type: typeof raw.type === 'string' && raw.type !== '' ? raw.type.slice(0, 64) : 'plan',
      typeLabel: typeof raw.typeLabel === 'string' ? raw.typeLabel.slice(0, 80) : undefined,
      status: raw.status === 'done' || raw.status === 'failed' ? raw.status : 'running',
      provider: typeof raw.provider === 'string' ? raw.provider : 'codex',
      sessionId: typeof raw.sessionId === 'string' ? raw.sessionId : undefined,
      prompt: typeof raw.prompt === 'string' ? raw.prompt : undefined,
      error: typeof raw.error === 'string' ? raw.error : undefined,
      createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : Date.now(),
      updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : Date.now(),
      attempts,
    })
    if (tasks.length >= MAX_TASKS) break
  }
  return tasks
}

/**
 * Create the bounded JSON-file router store.
 * @param {{ file: string, providerKeys?: readonly string[], onError?: (error: Error) => void }} options
 */
export function createRouterStore(options) {
  const providerKeys = options.providerKeys ?? PROVIDER_KEYS
  let state = emptyState()
  let health = { state: 'fresh', error: undefined, migrated: false }
  let warned = false

  function warn(error) {
    if (warned) return
    warned = true
    try { options.onError?.(error instanceof Error ? error : new Error(String(error))) } catch { /* auxiliary */ }
  }

  function messageOf(error) {
    return error instanceof Error ? error.message : String(error)
  }

  function isHealthy() {
    return health.state === 'fresh' || health.state === 'loaded' || health.state === 'migrated'
  }

  function parseDiskState(text) {
    const parsed = JSON.parse(text)
    if (!isRecord(parsed)) throw new RouterError('STATE_INVALID', '路由状态文件格式无效')
    const version = typeof parsed.version === 'number' ? parsed.version : 1
    if (version > ROUTER_STATE_VERSION) {
      throw new RouterError('UNSUPPORTED_STATE_VERSION', '路由状态文件版本 ' + version + ' 高于支持的版本 ' + ROUTER_STATE_VERSION + '；请升级插件后再修改')
    }
    const migrated = version < ROUTER_STATE_VERSION
    const rawSettings = isRecord(parsed.settings) ? parsed.settings : {}
    const settings = normalizeSettings(rawSettings, providerKeys)
    const tasks = sanitizeTasks(parsed.tasks)
    const revision = typeof parsed.revision === 'number' && Number.isFinite(parsed.revision) && parsed.revision >= 0
      ? Math.floor(parsed.revision)
      : 0
    return { version: ROUTER_STATE_VERSION, revision, settings, tasks, migrated }
  }

  function readDiskState() {
    return parseDiskState(readFileSync(options.file, 'utf8'))
  }

  function load() {
    try {
      const next = readDiskState()
      state = { version: ROUTER_STATE_VERSION, revision: next.revision, settings: next.settings, tasks: next.tasks }
      health = { state: next.migrated ? 'migrated' : 'loaded', error: undefined, migrated: next.migrated }
    } catch (error) {
      if (error?.code === 'ENOENT') {
        state = emptyState()
        health = { state: 'fresh', error: undefined, migrated: false }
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

  function refreshFromDisk() {
    if (!isHealthy()) return
    try {
      const next = readDiskState()
      state = { version: ROUTER_STATE_VERSION, revision: next.revision, settings: next.settings, tasks: next.tasks }
      health = {
        state: next.migrated ? 'migrated' : 'loaded',
        error: undefined,
        migrated: next.migrated || health.migrated,
      }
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
    if (health.state === 'unsupported') {
      throw new RouterError('UNSUPPORTED_STATE_VERSION', '路由状态文件版本过高，已停止写入：' + (health.error || ''))
    }
    throw new RouterError('STATE_UNAVAILABLE', '路由状态文件不可用，已停止写入：' + (health.error || '未知错误'))
  }

  function persistState(nextState) {
    if (health.migrated) {
      try {
        const backup = options.file + '.v1.bak'
        if (existsSync(options.file) && !existsSync(backup)) {
          copyFileSync(options.file, backup)
          try { chmodSync(backup, 0o600) } catch { /* best effort on platforms without POSIX modes */ }
        }
      } catch (error) {
        warn(error)
      }
    }
    const temporary = options.file + '.' + process.pid + '.' + randomUUID().slice(0, 8) + '.tmp'
    try {
      // The state contains user task titles and prompts: keep it owner-only
      // instead of relying on the process umask (DSH 0.4.0-rc.2 makes text
      // files 0644 by default, while plugins own their local persistence).
      mkdirSync(dirname(options.file), { recursive: true, mode: 0o700 })
      writeFileSync(temporary, JSON.stringify({
        version: ROUTER_STATE_VERSION,
        revision: nextState.revision,
        settings: nextState.settings,
        tasks: nextState.tasks,
      }, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 })
      renameSync(temporary, options.file)
    } catch (error) {
      try { rmSync(temporary, { force: true }) } catch { /* best effort */ }
      throw new RouterError('PERSIST_FAILED', '无法保存路由状态：' + messageOf(error))
    }
  }

  function commitSettings(transform, options2 = {}) {
    ensureWritable()
    refreshFromDisk()
    ensureWritable()
    const expectedRevision = options2.expectedRevision
    if (expectedRevision !== undefined) {
      if (typeof expectedRevision !== 'number' || !Number.isFinite(expectedRevision)) {
        throw new RouterError('VALIDATION_ERROR', 'expected_revision 必须是数字')
      }
      if (expectedRevision !== state.revision) {
        throw new RouterError('REVISION_CONFLICT', '路由配置版本冲突：期望 revision ' + expectedRevision + '，当前为 ' + state.revision + '；请重新读取后再试')
      }
    }
    const before = clone(state.settings)
    const result = transform(clone(state.settings))
    const candidate = result.settings
    validateSettings(candidate, providerKeys)
    if (JSON.stringify(candidate) === JSON.stringify(before)) {
      return { settings: clone(state.settings), revision: state.revision, changes: [], applied: false }
    }
    if (options2.dryRun === true) {
      return { settings: clone(candidate), revision: state.revision, changes: result.changes || [], applied: false }
    }
    const nextRevision = state.revision + 1
    const nextState = { version: ROUTER_STATE_VERSION, revision: nextRevision, settings: candidate, tasks: state.tasks }
    persistState(nextState)
    state = nextState
    health = { state: 'loaded', error: undefined, migrated: false }
    return { settings: clone(candidate), revision: nextRevision, changes: result.changes || [], applied: true }
  }

  function refreshForTaskWrite() {
    if (isHealthy()) refreshFromDisk()
  }

  function persistTasks() {
    if (!isHealthy()) return
    try {
      persistState(state)
      health = { state: 'loaded', error: undefined, migrated: false }
    } catch (error) {
      warn(error)
    }
  }

  function findTask(taskId) {
    return state.tasks.find((task) => task.id === taskId)
  }

  function findAttempt(task, attemptId) {
    return task?.attempts.find((attempt) => attempt.id === attemptId)
  }

  load()

  return {
    file: options.file,
    getSettings() {
      return clone(state.settings)
    },
    getRevision() {
      return state.revision
    },
    getStateInfo() {
      return {
        state: health.state,
        ...(health.error === undefined ? {} : { error: health.error }),
        migrated: health.migrated === true,
        writable: isHealthy(),
      }
    },
    /**
     * Update settings with legacy field patches and/or operations.
     * @param {Record<string, unknown>} input - { routes?, triggers?, operations?, revision? }.
     * @param {{ expectedRevision?: number, dryRun?: boolean }} [opts]
     */
    updateSettings(input, opts = {}) {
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
              if (state.tasks.some((task) => task.type === id && task.status === 'running')) {
                throw new RouterError('TASK_TYPE_IN_USE', '任务类型有运行中的任务，不能删除：' + String(id))
              }
            }
          }
          const applied = applyOperations(current, input.operations, providerKeys)
          current = applied.settings
          changes = changes.concat(applied.changes)
        }
        if (isRecord(input.routes)) {
          for (const [type, patch] of Object.entries(input.routes)) {
            const def = current.taskTypes.find((entry) => entry.id === type)
            if (def === undefined) throw new RouterError('UNKNOWN_TASK_TYPE', '未知任务类型：' + type)
            if (!isRecord(patch)) throw new RouterError('VALIDATION_ERROR', '路由补丁必须是对象：' + type)
            const before = current.routes[type] || defaultRouteFor(type, providerKeys)
            const primary = patch.primary === undefined ? before.primary : patch.primary
            if (typeof primary !== 'string' || !providerKeys.includes(primary)) {
              throw new RouterError('INVALID_PROVIDER', '首选提供方不可用或不存在：' + String(primary))
            }
            let backup = patch.backup === undefined ? before.backup : patch.backup
            if (backup !== 'none' && (typeof backup !== 'string' || !providerKeys.includes(backup))) {
              throw new RouterError('INVALID_PROVIDER', '备选提供方不可用或不存在：' + String(backup))
            }
            if (backup === primary) backup = 'none'
            const enabled = patch.enabled === undefined ? before.enabled : patch.enabled
            if (typeof enabled !== 'boolean') throw new RouterError('VALIDATION_ERROR', 'enabled 必须是布尔值')
            const route = { primary, backup, enabled }
            if (JSON.stringify(route) !== JSON.stringify(before)) {
              current.routes[type] = route
              changes.push(def.label + '（' + type + '）：' + routeSummary(route))
            }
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
    },
    /** Apply an operation list atomically; returns revision/changes metadata. */
    applyOperations(operations, opts = {}) {
      const expectedRevision = opts.expectedRevision
      return commitSettings((candidate) => {
        if (!Array.isArray(operations) || operations.length === 0) {
          throw new RouterError('VALIDATION_ERROR', 'operations 必须是非空数组')
        }
        for (const op of operations) {
          if (op?.op === 'delete_task_type') {
            const id = op.id ?? op.task_type
            if (state.tasks.some((task) => task.type === id && task.status === 'running')) {
              throw new RouterError('TASK_TYPE_IN_USE', '任务类型有运行中的任务，不能删除：' + String(id))
            }
          }
        }
        return applyOperations(candidate, operations, providerKeys)
      }, { expectedRevision, dryRun: opts.dryRun === true })
    },
    createTask({ title, type, typeLabel, sessionId, prompt }) {
      refreshForTaskWrite()
      const now = Date.now()
      const task = {
        id: 'T-' + randomUUID().slice(0, 8),
        title: String(title || '委派任务').slice(0, 120),
        type: typeof type === 'string' && type !== '' ? type.slice(0, 64) : 'plan',
        ...(typeof typeLabel === 'string' && typeLabel !== '' ? { typeLabel: typeLabel.slice(0, 80) } : {}),
        status: 'running',
        provider: 'codex',
        ...(typeof sessionId === 'string' ? { sessionId } : {}),
        ...(typeof prompt === 'string' ? { prompt: prompt.slice(0, MAX_PROMPT_CHARS) } : {}),
        createdAt: now,
        updatedAt: now,
        attempts: [],
      }
      state.tasks.unshift(task)
      if (state.tasks.length > MAX_TASKS) state.tasks.length = MAX_TASKS
      persistTasks()
      return clone(task)
    },
    addAttempt(taskId, { provider, slot, childName, model }) {
      refreshForTaskWrite()
      const task = findTask(taskId)
      if (!task) return undefined
      const attempt = {
        id: 'A-' + randomUUID().slice(0, 8),
        at: Date.now(),
        provider,
        slot: slot === 'backup' || slot === 'command' ? slot : 'primary',
        childName: typeof childName === 'string' ? childName : '',
        status: 'running',
        ...(typeof model === 'string' && model !== '' ? { model } : {}),
        updatedAt: Date.now(),
      }
      task.attempts.push(attempt)
      task.provider = provider
      task.updatedAt = attempt.at
      persistTasks()
      return clone(attempt)
    },
    bindAttempt(taskId, attemptId, patch) {
      refreshForTaskWrite()
      const task = findTask(taskId)
      const attempt = findAttempt(task, attemptId)
      if (!attempt) return
      if (typeof patch.childName === 'string' && patch.childName !== '') attempt.childName = patch.childName
      if (typeof patch.childSessionId === 'string') attempt.childSessionId = patch.childSessionId
      if (typeof patch.model === 'string' && patch.model !== '') attempt.model = patch.model
      attempt.updatedAt = Date.now()
      persistTasks()
    },
    attachAttemptUsage(taskId, attemptId, usage) {
      refreshForTaskWrite()
      const task = findTask(taskId)
      const attempt = findAttempt(task, attemptId)
      if (attempt === undefined || usage === null || typeof usage !== 'object') return
      if (typeof usage.model === 'string' && usage.model !== '') attempt.model = usage.model
      for (const key of ['total', 'input', 'cached', 'output', 'reasoning', 'thinking', 'contextWindow', 'durationSeconds']) {
        if (typeof usage[key] === 'number' && Number.isFinite(usage[key])) attempt[key] = usage[key]
      }
      if (typeof usage.limit === 'string' && usage.limit !== '') attempt.limit = usage.limit
      attempt.updatedAt = Date.now()
      persistTasks()
    },
    finishAttempt(taskId, attemptId, status, error) {
      refreshForTaskWrite()
      const task = findTask(taskId)
      const attempt = findAttempt(task, attemptId)
      if (!attempt) return
      attempt.status = status
      if (error !== undefined) attempt.error = String(error).slice(0, 500)
      attempt.updatedAt = Date.now()
      task.updatedAt = attempt.updatedAt
      persistTasks()
    },
    finishTask(taskId, status, error) {
      refreshForTaskWrite()
      const task = findTask(taskId)
      if (!task) return
      task.status = status
      if (error !== undefined) task.error = String(error).slice(0, 500)
      task.updatedAt = Date.now()
      persistTasks()
    },
    /** Update the task matched by a subagent settlement notice; returns ledger provenance. */
    observeSettlement(session, event) {
      if (event?.type !== 'user/message') return undefined
      const source = event.data?.source
      if (source?.kind !== 'subagent-settled') return undefined
      const summary = typeof source.summary === 'string' ? source.summary : ''
      const name = /^Background subagent ([^\s]+)/u.exec(summary)?.[1]
      if (name === undefined && typeof source.senderSessionId !== 'string') return undefined
      refreshForTaskWrite()
      const stopReason = typeof source.stopReason === 'string' ? source.stopReason : undefined
      const senderSessionId = typeof source.senderSessionId === 'string' ? source.senderSessionId : undefined
      const failed = stopReason !== 'completed'
      let detail
      if (failed) {
        const content = Array.isArray(event.data?.content) ? event.data.content : []
        detail = content
          .map((block) => block?.type === 'text' && typeof block.text === 'string' ? block.text.trim() : '')
          .find((text) => text !== '' && text !== summary && /failure|failed|error|cancel|abort/iu.test(text))
        if (detail === undefined) detail = '子代理未正常完成' + (stopReason === undefined ? '' : '：' + stopReason)
      }
      let matched
      for (const task of state.tasks) {
        if (task.sessionId !== undefined && session?.id !== undefined && task.sessionId !== session.id) continue
        const attempt = task.attempts.find((candidate) => (name !== undefined && candidate.childName === name)
          || (senderSessionId !== undefined && candidate.childSessionId === senderSessionId))
        if (attempt !== undefined) { matched = { task, attempt }; break }
      }
      if (matched === undefined) return undefined
      const { task, attempt } = matched
      const alreadyFinal = attempt.status === 'success' || attempt.status === 'failed'
      if (!alreadyFinal) {
        attempt.status = failed ? 'failed' : 'success'
        if (stopReason !== undefined) attempt.stopReason = stopReason
        if (senderSessionId !== undefined) attempt.childSessionId = senderSessionId
        if (failed) {
          attempt.error = detail.slice(0, 500)
          task.error = attempt.error
        } else {
          task.provider = attempt.provider
        }
        attempt.updatedAt = Date.now()
        task.status = failed ? 'failed' : 'done'
        task.updatedAt = attempt.updatedAt
        persistTasks()
      }
      return {
        taskId: task.id,
        title: task.title,
        taskType: task.type,
        ...(task.typeLabel !== undefined ? { taskTypeLabel: task.typeLabel } : {}),
        attemptId: attempt.id,
        attemptNumber: task.attempts.indexOf(attempt) + 1,
        fallbackUsed: attempt.slot === 'backup',
      }
    },
    snapshotTasks() {
      return clone(state.tasks)
    },
  }
}
