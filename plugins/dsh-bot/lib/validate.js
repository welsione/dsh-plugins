/**
 * Strict validation and normalization for bot records, protocol messages,
 * and configuration values.
 *
 * @module dsh-bot/validate
 */

import { isAbsolute, resolve } from 'node:path'
import { BotError } from './errors.js'

export const BOT_ID_PATTERN = /^[a-z][a-z0-9-]{0,47}$/u
export const ALIAS_PATTERN = /^[\p{L}\p{N}][\p{L}\p{N}._ -]{0,47}$/u
export const HEX_COLOR_PATTERN = /^#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})$/u
export const TIERS = Object.freeze(['root', 'workspace'])
export const ORB_STATES = Object.freeze([
  'idle',
  'listening',
  'thinking',
  'working',
  'speaking',
  'confirming',
  'interrupted',
  'ai_interrupting',
])
export const TASK_STATUSES = Object.freeze(['queued', 'running', 'confirming', 'completed', 'failed', 'cancelled'])
export const CONFIRM_DECISIONS = Object.freeze(['approve', 'reject'])

const RESERVED_IDS = new Set(['none', 'all', '__proto__', 'constructor', 'prototype'])
const MAX_NAME = 80
const MAX_PROMPT = 16000
const MAX_ALIASES = 16
const MAX_CAPABILITY_ITEMS = 64
const MAX_CAPABILITY_CHARS = 80

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
export function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/**
 * @param {unknown} value
 * @param {string} label
 * @returns {string}
 */
export function requireString(value, label) {
  if (typeof value !== 'string') throw new BotError('INVALID_ARGUMENT', label + ' must be a string')
  return value
}

/**
 * @param {unknown} value
 * @param {string} label
 * @returns {string}
 */
export function requireNonEmptyString(value, label) {
  const text = requireString(value, label).trim()
  if (text === '') throw new BotError('INVALID_ARGUMENT', label + ' must not be empty')
  return text
}

/**
 * @param {unknown} value
 * @returns {string}
 */
export function normalizeBotId(value) {
  const id = requireNonEmptyString(value, 'id').toLowerCase()
  if (!BOT_ID_PATTERN.test(id) || RESERVED_IDS.has(id)) {
    throw new BotError('INVALID_BOT_ID', 'bot id must match ' + BOT_ID_PATTERN + ': ' + id)
  }
  return id
}

/**
 * @param {unknown} value
 * @returns {'root' | 'workspace'}
 */
export function normalizeTier(value) {
  const tier = requireNonEmptyString(value, 'tier')
  if (tier !== 'root' && tier !== 'workspace') {
    throw new BotError('INVALID_TIER', 'tier must be "root" or "workspace"')
  }
  return tier
}

/**
 * @param {unknown} value
 * @returns {string}
 */
export function normalizeName(value) {
  const name = requireNonEmptyString(value, 'name')
  if (name.length > MAX_NAME) throw new BotError('INVALID_NAME', 'name exceeds ' + MAX_NAME + ' characters')
  return name
}

/**
 * @param {unknown} value
 * @returns {string[]}
 */
export function normalizeAliases(value) {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value)) throw new BotError('INVALID_ALIASES', 'aliases must be an array of strings')
  const out = []
  const seen = new Set()
  for (const item of value) {
    if (typeof item !== 'string') throw new BotError('INVALID_ALIASES', 'each alias must be a string')
    const alias = item.trim()
    if (alias === '') continue
    if (alias.length > 48 || !ALIAS_PATTERN.test(alias)) {
      throw new BotError('INVALID_ALIASES', 'alias is invalid: ' + alias)
    }
    const key = alias.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(alias)
    if (out.length > MAX_ALIASES) throw new BotError('INVALID_ALIASES', 'at most ' + MAX_ALIASES + ' aliases are allowed')
  }
  return out
}

/**
 * @param {unknown} value
 * @param {string} label
 * @returns {string}
 */
export function normalizeAbsolutePath(value, label) {
  const raw = requireNonEmptyString(value, label)
  if (!isAbsolute(raw)) throw new BotError('INVALID_PATH', label + ' must be an absolute path: ' + raw)
  return resolve(raw)
}

/**
 * @param {unknown} value
 * @returns {string}
 */
export function normalizeSystemPrompt(value) {
  if (value === undefined || value === null) return ''
  const text = requireString(value, 'systemPrompt')
  if (text.length > MAX_PROMPT) throw new BotError('INVALID_PROMPT', 'systemPrompt exceeds ' + MAX_PROMPT + ' characters')
  return text
}

/**
 * @param {unknown} value
 * @returns {string | null}
 */
export function normalizeSessionId(value) {
  if (value === undefined || value === null || value === '') return null
  const id = requireNonEmptyString(value, 'sessionId')
  if (id.length > 128) throw new BotError('INVALID_SESSION', 'sessionId is too long')
  return id
}

/**
 * @param {unknown} value
 * @returns {boolean}
 */
export function normalizeBoolean(value, label, fallback) {
  if (value === undefined || value === null) return fallback
  if (typeof value !== 'boolean') throw new BotError('INVALID_ARGUMENT', label + ' must be a boolean')
  return value
}

/**
 * @param {unknown} value
 * @returns {string}
 */
export function normalizeThemeColor(value) {
  if (value === undefined || value === null || value === '') return '#4D6BFE'
  const color = requireNonEmptyString(value, 'themeColor')
  if (!HEX_COLOR_PATTERN.test(color)) throw new BotError('INVALID_PERSONA', 'themeColor must be a hex color')
  if (color.length === 4) {
    return ('#' + color[1] + color[1] + color[2] + color[2] + color[3] + color[3]).toUpperCase()
  }
  return color.toUpperCase()
}

/**
 * @param {unknown} value
 * @param {string} label
 * @param {string} fallback
 * @returns {string}
 */
export function normalizePersonaToken(value, label, fallback) {
  if (value === undefined || value === null || value === '') return fallback
  const token = requireNonEmptyString(value, label)
  if (token.length > 64) throw new BotError('INVALID_PERSONA', label + ' is too long')
  return token
}

/**
 * @param {unknown} value
 * @returns {{ themeColor: string, voiceId: string, avatarId: string }}
 */
export function normalizePersona(value) {
  const raw = value === undefined || value === null ? {} : value
  if (!isRecord(raw)) throw new BotError('INVALID_PERSONA', 'persona must be an object')
  return {
    themeColor: normalizeThemeColor(raw.themeColor),
    voiceId: normalizePersonaToken(raw.voiceId, 'voiceId', 'default'),
    avatarId: normalizePersonaToken(raw.avatarId, 'avatarId', 'orb'),
  }
}

function normalizeCapabilityList(value, label) {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value)) throw new BotError('INVALID_CAPABILITIES', label + ' must be an array')
  const out = []
  const seen = new Set()
  for (const item of value) {
    if (typeof item !== 'string') throw new BotError('INVALID_CAPABILITIES', label + ' entries must be strings')
    const entry = item.trim()
    if (entry === '') continue
    if (entry.length > MAX_CAPABILITY_CHARS) throw new BotError('INVALID_CAPABILITIES', label + ' entry is too long')
    const key = entry.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(entry)
    if (out.length > MAX_CAPABILITY_ITEMS) {
      throw new BotError('INVALID_CAPABILITIES', label + ' exceeds ' + MAX_CAPABILITY_ITEMS + ' entries')
    }
  }
  return out
}

/**
 * @param {unknown} value
 * @returns {{
 *   allowedPlugins: string[],
 *   allowedTools: string[],
 *   confirmTools: string[],
 *   confirmPatterns: string[],
 *   canDispatch: boolean
 * }}
 */
export function normalizeCapabilities(value) {
  const raw = value === undefined || value === null ? {} : value
  if (!isRecord(raw)) throw new BotError('INVALID_CAPABILITIES', 'capabilities must be an object')
  return {
    allowedPlugins: normalizeCapabilityList(raw.allowedPlugins, 'allowedPlugins'),
    allowedTools: normalizeCapabilityList(raw.allowedTools, 'allowedTools'),
    confirmTools: normalizeCapabilityList(raw.confirmTools, 'confirmTools'),
    confirmPatterns: normalizeCapabilityList(raw.confirmPatterns, 'confirmPatterns'),
    canDispatch: normalizeBoolean(raw.canDispatch, 'canDispatch', false),
  }
}

/**
 * @param {unknown} value
 * @returns {number}
 */
export function normalizePort(value, fallback = 17890) {
  if (value === undefined || value === null || value === '') return fallback
  const port = typeof value === 'number' ? value : Number(value)
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new BotError('INVALID_CONFIG', 'wsPort must be an integer between 0 and 65535')
  }
  return port
}

/**
 * @param {unknown} value
 * @returns {string}
 */
export function normalizeHost(value, fallback = '127.0.0.1') {
  if (value === undefined || value === null || value === '') return fallback
  const host = requireNonEmptyString(value, 'wsHost')
  if (host !== '127.0.0.1' && host !== '::1' && host !== 'localhost') {
    throw new BotError('INVALID_CONFIG', 'wsHost must be a loopback address')
  }
  return host
}

/**
 * @param {unknown} value
 * @param {number} fallback
 * @returns {number}
 */
export function normalizeIdleMs(value, fallback = 300000) {
  if (value === undefined || value === null || value === '') return fallback
  const ms = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(ms) || ms < 0) throw new BotError('INVALID_CONFIG', 'idleFallbackMs must be >= 0')
  return Math.floor(ms)
}
