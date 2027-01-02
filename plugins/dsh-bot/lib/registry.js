/**
 * Persistent Bot registry: one global root Bot plus one or more workspace
 * Bots per workspace directory. Writes are atomic and lock-protected.
 *
 * @module dsh-bot/registry
 */

import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { atomicWriteFileSync } from './atomic-write.js'
import { BotError } from './errors.js'
import { withFileLockSync } from './file-lock.js'
import {
  isRecord,
  normalizeAbsolutePath,
  normalizeAliases,
  normalizeBoolean,
  normalizeBotId,
  normalizeCapabilities,
  normalizeName,
  normalizePersona,
  normalizeSessionId,
  normalizeSystemPrompt,
  normalizeTier,
} from './validate.js'

export const REGISTRY_VERSION = 1
export const ROOT_BOT_ID = 'root'

const DEFAULT_ROOT_CAPABILITIES = Object.freeze({
  allowedPlugins: Object.freeze([]),
  allowedTools: Object.freeze([]),
  confirmTools: Object.freeze(['bash', 'write', 'edit', 'delete']),
  confirmPatterns: Object.freeze(['rm -rf', 'drop table', 'format disk']),
  canDispatch: true,
})

const DEFAULT_WORKSPACE_CAPABILITIES = Object.freeze({
  allowedPlugins: Object.freeze([]),
  allowedTools: Object.freeze([]),
  confirmTools: Object.freeze(['bash', 'write', 'edit', 'delete']),
  confirmPatterns: Object.freeze(['rm -rf', 'drop table', 'format disk']),
  canDispatch: false,
})

function nowIso() {
  return new Date().toISOString()
}

function clone(value) {
  return JSON.parse(JSON.stringify(value))
}

function emptyRegistry() {
  return { version: REGISTRY_VERSION, bots: [] }
}

function addressingKeys(bot) {
  return [bot.id, bot.name, ...bot.aliases].map((item) => item.toLowerCase())
}

/**
 * @param {object} options
 * @param {string} options.dataDir
 * @param {string} options.rootWorkspace
 */
export function createBotRegistry(options) {
  const dataDir = options.dataDir
  const rootWorkspace = options.rootWorkspace
  const registryFile = join(dataDir, 'registry.json')
  const lockFile = join(dataDir, 'registry.lock')
  const botsDir = join(dataDir, 'bots')

  mkdirSync(dataDir, { recursive: true, mode: 0o700 })
  mkdirSync(botsDir, { recursive: true, mode: 0o700 })

  function botDir(id) {
    return join(botsDir, id)
  }

  function botFile(id) {
    return join(botDir(id), 'bot.json')
  }

  function memoryDirFor(id) {
    return join(botDir(id), 'memory')
  }

  function readRegistryUnlocked() {
    if (!existsSync(registryFile)) return emptyRegistry()
    let parsed
    try {
      parsed = JSON.parse(readFileSync(registryFile, 'utf8'))
    } catch {
      throw new BotError('REGISTRY_CORRUPT', 'registry.json is not valid JSON')
    }
    if (!isRecord(parsed) || parsed.version !== REGISTRY_VERSION || !Array.isArray(parsed.bots)) {
      throw new BotError('REGISTRY_CORRUPT', 'registry.json has an unsupported shape')
    }
    return parsed
  }

  function writeRegistryUnlocked(registry) {
    atomicWriteFileSync(registryFile, JSON.stringify(registry, null, 2) + '\n')
  }

  function readBotUnlocked(id) {
    const file = botFile(id)
    if (!existsSync(file)) throw new BotError('BOT_NOT_FOUND', 'bot not found: ' + id)
    let parsed
    try {
      parsed = JSON.parse(readFileSync(file, 'utf8'))
    } catch {
      throw new BotError('BOT_CORRUPT', 'bot metadata is not valid JSON: ' + id)
    }
    return hydrateBot(parsed)
  }

  function writeBotUnlocked(bot) {
    mkdirSync(bot.memoryDir, { recursive: true, mode: 0o700 })
    atomicWriteFileSync(botFile(bot.id), JSON.stringify(bot, null, 2) + '\n')
  }

  function hydrateBot(raw) {
    if (!isRecord(raw)) throw new BotError('BOT_CORRUPT', 'bot metadata must be an object')
    const id = normalizeBotId(raw.id)
    const tier = normalizeTier(raw.tier)
    const workspace = normalizeAbsolutePath(raw.workspace, 'workspace')
    return {
      id,
      name: normalizeName(raw.name),
      aliases: normalizeAliases(raw.aliases),
      tier,
      workspace,
      workspaceId: typeof raw.workspaceId === 'string' && raw.workspaceId.trim() !== '' ? raw.workspaceId.trim() : null,
      systemPrompt: normalizeSystemPrompt(raw.systemPrompt),
      sessionId: normalizeSessionId(raw.sessionId),
      memoryDir: typeof raw.memoryDir === 'string' && raw.memoryDir.trim() !== ''
        ? normalizeAbsolutePath(raw.memoryDir, 'memoryDir')
        : memoryDirFor(id),
      syncSummaryToRoot: normalizeBoolean(raw.syncSummaryToRoot, 'syncSummaryToRoot', tier === 'workspace'),
      capabilities: normalizeCapabilities(raw.capabilities ?? (tier === 'root' ? DEFAULT_ROOT_CAPABILITIES : DEFAULT_WORKSPACE_CAPABILITIES)),
      persona: normalizePersona(raw.persona),
      enabled: normalizeBoolean(raw.enabled, 'enabled', true),
      createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : nowIso(),
      updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : nowIso(),
    }
  }

  function assertUniqueAddressing(bots, candidate, exceptId) {
    const keys = new Set(addressingKeys(candidate))
    for (const bot of bots) {
      if (bot.id === exceptId) continue
      for (const key of addressingKeys(bot)) {
        if (keys.has(key)) {
          throw new BotError('ADDRESS_CONFLICT', 'id/name/alias already used by bot ' + bot.id + ': ' + key)
        }
      }
    }
  }

  function loadAllUnlocked() {
    const registry = readRegistryUnlocked()
    const bots = []
    for (const id of registry.bots) {
      if (typeof id !== 'string') throw new BotError('REGISTRY_CORRUPT', 'registry bot ids must be strings')
      bots.push(readBotUnlocked(id))
    }
    return bots
  }

  function persistIndexUnlocked(bots) {
    writeRegistryUnlocked({ version: REGISTRY_VERSION, bots: bots.map((bot) => bot.id) })
  }

  function withLock(fn) {
    return withFileLockSync(lockFile, fn)
  }

  function ensureRootUnlocked() {
    const bots = existsSync(registryFile) ? loadAllUnlocked() : []
    const existing = bots.find((bot) => bot.tier === 'root')
    if (existing !== undefined) return existing
    mkdirSync(rootWorkspace, { recursive: true, mode: 0o700 })
    const created = hydrateBot({
      id: ROOT_BOT_ID,
      name: 'Root',
      aliases: ['root', '总机', 'switchboard'],
      tier: 'root',
      workspace: rootWorkspace,
      systemPrompt: 'You are the Root Bot switchboard for DeepSeek Harness. Route work, dispatch workspace Bots, and keep the user oriented.',
      sessionId: null,
      memoryDir: memoryDirFor(ROOT_BOT_ID),
      syncSummaryToRoot: false,
      capabilities: DEFAULT_ROOT_CAPABILITIES,
      persona: { themeColor: '#4D6BFE', voiceId: 'root', avatarId: 'orb-root' },
      enabled: true,
    })
    writeBotUnlocked(created)
    persistIndexUnlocked([...bots.filter((bot) => bot.id !== created.id), created])
    return created
  }

  return {
    dataDir,
    registryFile,
    rootWorkspace,

    ensureRoot() {
      return withLock(() => clone(ensureRootUnlocked()))
    },

    list(filter = {}) {
      return withLock(() => {
        const bots = loadAllUnlocked()
        return bots
          .filter((bot) => filter.tier === undefined || bot.tier === filter.tier)
          .filter((bot) => filter.workspace === undefined || bot.workspace === normalizeAbsolutePath(filter.workspace, 'workspace'))
          .filter((bot) => filter.enabled === undefined || bot.enabled === filter.enabled)
          .map((bot) => clone(bot))
      })
    },

    get(id) {
      const botId = normalizeBotId(id)
      return withLock(() => clone(readBotUnlocked(botId)))
    },

    findByAddress(query) {
      const needle = String(query ?? '').trim().toLowerCase()
      if (needle === '') return undefined
      return withLock(() => {
        const match = loadAllUnlocked().find((bot) => addressingKeys(bot).includes(needle))
        return match === undefined ? undefined : clone(match)
      })
    },

    getRoot() {
      return withLock(() => {
        const root = loadAllUnlocked().find((bot) => bot.tier === 'root')
        if (root === undefined) throw new BotError('ROOT_MISSING', 'root bot has not been created')
        return clone(root)
      })
    },

    create(input) {
      if (!isRecord(input)) throw new BotError('INVALID_ARGUMENT', 'create payload must be an object')
      return withLock(() => {
        ensureRootUnlocked()
        const bots = loadAllUnlocked()
        const tier = input.tier === undefined ? 'workspace' : normalizeTier(input.tier)
        if (tier === 'root') {
          if (bots.some((bot) => bot.tier === 'root')) {
            throw new BotError('ROOT_EXISTS', 'exactly one root bot is allowed')
          }
        }
        const id = input.id === undefined ? normalizeBotId(String(input.name ?? '').trim().toLowerCase().replace(/[^a-z0-9-]+/gu, '-').replace(/^-+|-+$/gu, '') || 'bot') : normalizeBotId(input.id)
        if (bots.some((bot) => bot.id === id)) throw new BotError('BOT_EXISTS', 'bot already exists: ' + id)
        const workspace = tier === 'root'
          ? rootWorkspace
          : normalizeAbsolutePath(input.workspace, 'workspace')
        mkdirSync(workspace, { recursive: true, mode: 0o700 })
        const bot = hydrateBot({
          id,
          name: input.name ?? id,
          aliases: input.aliases,
          tier,
          workspace,
          workspaceId: input.workspaceId ?? null,
          systemPrompt: input.systemPrompt,
          sessionId: input.sessionId ?? null,
          memoryDir: memoryDirFor(id),
          syncSummaryToRoot: input.syncSummaryToRoot,
          capabilities: input.capabilities ?? (tier === 'root' ? DEFAULT_ROOT_CAPABILITIES : DEFAULT_WORKSPACE_CAPABILITIES),
          persona: input.persona,
          enabled: input.enabled,
        })
        if (tier === 'root') bot.capabilities.canDispatch = true
        assertUniqueAddressing(bots, bot)
        writeBotUnlocked(bot)
        persistIndexUnlocked([...bots, bot])
        return clone(bot)
      })
    },

    update(id, patch) {
      const botId = normalizeBotId(id)
      if (!isRecord(patch)) throw new BotError('INVALID_ARGUMENT', 'update payload must be an object')
      return withLock(() => {
        const bots = loadAllUnlocked()
        const current = bots.find((bot) => bot.id === botId)
        if (current === undefined) throw new BotError('BOT_NOT_FOUND', 'bot not found: ' + botId)
        if (patch.tier !== undefined && normalizeTier(patch.tier) !== current.tier) {
          throw new BotError('TIER_IMMUTABLE', 'bot tier cannot be changed')
        }
        if (current.tier === 'root' && patch.workspace !== undefined && normalizeAbsolutePath(patch.workspace, 'workspace') !== current.workspace) {
          throw new BotError('ROOT_WORKSPACE_IMMUTABLE', 'root bot workspace cannot be changed')
        }
        const next = hydrateBot({
          ...current,
          ...patch,
          id: current.id,
          tier: current.tier,
          memoryDir: current.memoryDir,
          workspace: current.tier === 'root' ? current.workspace : (patch.workspace ?? current.workspace),
          updatedAt: nowIso(),
        })
        if (next.tier === 'workspace') mkdirSync(next.workspace, { recursive: true, mode: 0o700 })
        assertUniqueAddressing(bots, next, current.id)
        writeBotUnlocked(next)
        persistIndexUnlocked(bots.map((bot) => (bot.id === current.id ? next : bot)))
        return clone(next)
      })
    },

    setEnabled(id, enabled) {
      return this.update(id, { enabled: normalizeBoolean(enabled, 'enabled', true) })
    },

    setSessionId(id, sessionId) {
      return this.update(id, { sessionId })
    },

    setWorkspaceId(id, workspaceId) {
      const botId = normalizeBotId(id)
      return withLock(() => {
        const bots = loadAllUnlocked()
        const current = bots.find((bot) => bot.id === botId)
        if (current === undefined) throw new BotError('BOT_NOT_FOUND', 'bot not found: ' + botId)
        const next = { ...current, workspaceId: workspaceId === null ? null : String(workspaceId), updatedAt: nowIso() }
        writeBotUnlocked(next)
        persistIndexUnlocked(bots.map((bot) => (bot.id === current.id ? next : bot)))
        return clone(next)
      })
    },

    delete(id) {
      const botId = normalizeBotId(id)
      return withLock(() => {
        const bots = loadAllUnlocked()
        const current = bots.find((bot) => bot.id === botId)
        if (current === undefined) throw new BotError('BOT_NOT_FOUND', 'bot not found: ' + botId)
        if (current.tier === 'root') throw new BotError('ROOT_DELETE_FORBIDDEN', 'the root bot cannot be deleted')
        persistIndexUnlocked(bots.filter((bot) => bot.id !== botId))
        rmSync(botDir(botId), { recursive: true, force: true })
        return clone(current)
      })
    },
  }
}
