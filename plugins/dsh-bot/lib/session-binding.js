/**
 * DSH session grouping for Bot sessions.
 *
 * DSH sidebar grouping is authoritative Workspace membership (`sessionIds`),
 * not the Session `cwd` alone. A Session created with only `cwd` is never
 * attached and lands in 「未分组会话」 permanently. Every Bot session —
 * root, workspace, restored, and delegated task — must:
 *
 * 1. resolve or create the owning DSH Workspace for an exact directory,
 * 2. create/restore the Session with that Workspace's main directory as `cwd`,
 * 3. call `workspace.attachSession(sessionId)`,
 * 4. verify `resolveBySession(sessionId)` accounts the Session.
 *
 * Sessions that cannot be grouped are refused; they are never left ungrouped.
 *
 * @module dsh-bot/session-binding
 */

import { mkdirSync, realpathSync, statSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { BotError, messageOf } from './errors.js'
import { serviceOf } from './cordis-services.js'
import { resolveAgentOptions } from './model-options.js'

/** Live Agent handles owned by this process, keyed by Session id. */
const liveHandles = new Map()

function rememberHandle(sessionId, handle) {
  if (handle !== undefined && handle !== null) liveHandles.set(sessionId, handle)
  return handle
}

function forgetHandle(sessionId) {
  liveHandles.delete(sessionId)
}

/**
 * Return the in-memory agent handle when the Session is already open.
 * Resume must not run while that write handle is still active.
 * @param {any} agents
 * @param {string} sessionId
 */
export function liveSessionHandle(agents, sessionId) {
  const agent = typeof agents?.get === 'function' ? agents.get(sessionId) : undefined
  if (agent === undefined || agent === null) {
    liveHandles.delete(sessionId)
    return undefined
  }
  const cached = liveHandles.get(sessionId)
  if (cached?.agent === agent && typeof cached.agent.followup === 'function') return cached
  if (typeof agent.followup === 'function') {
    const handle = { agent, session: agent.session }
    liveHandles.set(sessionId, handle)
    return handle
  }
  return undefined
}

function startOptions(ctx) {
  const agentOptions = resolveAgentOptions(ctx)
  return agentOptions === undefined ? {} : { agentOptions }
}

/** Sidebar group key used by DSH for Sessions outside every Workspace. */
export const UNGROUPED_KEY = ''

export const BOT_SESSION_PREFIX = 'dshbot-'
export const BOT_TASK_SESSION_PREFIX = 'dshbot-task-'

/**
 * Mirror of DSH `owningGroupKey`: membership is Workspace `sessionIds`.
 * @param {readonly { id?: string, workspaceId?: string, sessionIds: readonly string[] }[]} workspaces
 * @param {string} sessionId
 * @returns {string}
 */
export function owningGroupKey(workspaces, sessionId) {
  const owner = workspaces.find((workspace) => Array.isArray(workspace.sessionIds) && workspace.sessionIds.includes(sessionId))
  if (owner === undefined) return UNGROUPED_KEY
  return String(owner.workspaceId ?? owner.id ?? UNGROUPED_KEY)
}

/**
 * @param {readonly { sessionIds: readonly string[] }[]} workspaces
 * @param {string} sessionId
 * @returns {boolean}
 */
export function isUngroupedSession(workspaces, sessionId) {
  return owningGroupKey(workspaces, sessionId) === UNGROUPED_KEY
}

/**
 * @param {string} path
 * @returns {string}
 */
export function canonicalDirectory(path) {
  mkdirSync(path, { recursive: true, mode: 0o700 })
  const canonical = realpathSync(path)
  if (!statSync(canonical).isDirectory()) {
    throw new BotError('INVALID_WORKSPACE', 'workspace path is not a directory: ' + path)
  }
  return canonical
}

function workspacePathOf(workspace, registry) {
  try {
    if (workspace?.defaultEnvironmentId !== undefined && typeof registry?.environments?.mainDirectory === 'function') {
      return registry.environments.mainDirectory(workspace.defaultEnvironmentId)
    }
  } catch { /* fall through */ }
  if (typeof workspace?.path === 'string' && workspace.path !== '') return workspace.path
  return undefined
}

function listWorkspaces(registry) {
  if (typeof registry.list === 'function') return [...registry.list()]
  return []
}

/**
 * @param {any} registry
 * @param {string} sessionId
 * @returns {any | undefined}
 */
export function resolveOwningWorkspace(registry, sessionId) {
  if (registry === undefined || registry === null) return undefined
  if (typeof registry.resolveBySession === 'function') {
    const found = registry.resolveBySession(sessionId)
    if (found !== undefined) return found
  }
  return listWorkspaces(registry).find((workspace) => {
    if (typeof workspace.accounts === 'function') return workspace.accounts(sessionId)
    return Array.isArray(workspace.sessionIds) && workspace.sessionIds.includes(sessionId)
  })
}

/**
 * Ensure a DSH Workspace exists for the exact Bot directory.
 * @param {any} registry
 * @param {string} directory
 * @param {string} [title]
 */
export async function ensureWorkspace(registry, directory, title) {
  if (registry === undefined || registry === null) {
    throw new BotError('WORKSPACE_REGISTRY_MISSING', 'DSH workspaceRegistry is required to group Bot sessions')
  }
  const canonical = canonicalDirectory(directory)
  let workspace
  if (typeof registry.resolveByPath === 'function') {
    workspace = await registry.resolveByPath(canonical)
  }
  if (workspace === undefined && typeof registry.create === 'function') {
    workspace = await registry.create(canonical, title)
  }
  if (workspace === undefined) {
    throw new BotError('WORKSPACE_RESOLVE_FAILED', 'could not resolve or create a DSH workspace for ' + canonical)
  }
  return { workspace, canonical, path: workspacePathOf(workspace, registry) ?? canonical }
}

async function flushSession(sessions, handle) {
  const session = handle?.agent?.session ?? handle?.session
  if (sessions !== undefined && typeof sessions.flush === 'function' && session !== undefined) {
    await sessions.flush(session)
  }
}

async function attachAndVerify(registry, workspace, sessionId) {
  if (typeof workspace.attachSession !== 'function') {
    throw new BotError('WORKSPACE_ATTACH_UNSUPPORTED', 'workspace.attachSession is required to group Bot sessions')
  }
  await workspace.attachSession(sessionId)
  const owner = resolveOwningWorkspace(registry, sessionId)
  const accounted = owner !== undefined && (
    owner.id === workspace.id
    || owner.workspaceId === workspace.id
    || (Array.isArray(workspace.sessionIds) && workspace.sessionIds.includes(sessionId))
    || (typeof workspace.accounts === 'function' && workspace.accounts(sessionId))
  )
  if (!accounted) {
    throw new BotError('SESSION_UNGROUPED', 'session ' + sessionId + ' was not attached to workspace ' + workspace.id, {
      sessionId,
      workspaceId: workspace.id,
    })
  }
  if (isUngroupedSession(listWorkspaces(registry).length > 0 ? listWorkspaces(registry) : [workspace], sessionId)
    && !(Array.isArray(workspace.sessionIds) && workspace.sessionIds.includes(sessionId))
    && !(typeof workspace.accounts === 'function' && workspace.accounts(sessionId))) {
    throw new BotError('SESSION_UNGROUPED', 'session ' + sessionId + ' would appear in 未分组会话')
  }
  return owner ?? workspace
}

/**
 * Create or restore a DSH Session that is guaranteed to belong to a Workspace.
 *
 * @param {object} options
 * @param {any} options.ctx
 * @param {object} options.bot
 * @param {string} [options.sessionId]
 * @param {'bot' | 'task'} [options.kind]
 * @param {string} [options.parentSessionId]
 * @param {string} [options.title]
 */
export async function activateBoundSession(options) {
  const ctx = options.ctx
  const bot = options.bot
  const kind = options.kind ?? 'bot'
  const registry = serviceOf(ctx, 'workspaceRegistry')
  const agents = serviceOf(ctx, 'agents')
  const sessions = serviceOf(ctx, 'sessions')
  const persistence = serviceOf(ctx, 'sessionPersistence')

  if (registry === undefined || registry === null) {
    throw new BotError('WORKSPACE_REGISTRY_MISSING', 'refusing to create a Bot session without workspaceRegistry; ungrouped sessions are forbidden')
  }
  if (agents === undefined || typeof agents.create !== 'function') {
    throw new BotError('AGENTS_MISSING', 'DSH agents.create is required to activate a Bot session')
  }

  const title = options.title ?? (bot.tier === 'root' ? 'DSH Bot Root' : bot.name)
  const ensured = await ensureWorkspace(registry, bot.workspace, title)
  const cwd = ensured.path
  const requestedId = options.sessionId ?? (kind === 'bot' ? bot.sessionId : undefined) ?? undefined

  if (typeof requestedId === 'string' && requestedId !== '') {
    const restored = await restoreExistingSession({
      ctx, agents, sessions, persistence, registry, workspace: ensured.workspace, sessionId: requestedId, cwd, bot, kind, parentSessionId: options.parentSessionId,
    })
    if (restored !== undefined) return restored
  }

  const sessionId = kind === 'task'
    ? BOT_TASK_SESSION_PREFIX + randomUUID()
    : BOT_SESSION_PREFIX + bot.id + '-' + randomUUID()

  const meta = {
    cwd,
    ...(kind === 'task'
      ? { origin: 'subagent', parentSession: options.parentSessionId ?? bot.sessionId ?? undefined }
      : {}),
  }
  if (kind === 'task' && (meta.parentSession === undefined || meta.parentSession === null || meta.parentSession === '')) {
    throw new BotError('TASK_PARENT_REQUIRED', 'delegated task sessions require a parent Bot session so they cannot become ungrouped top-level sessions')
  }

  let handle
  try {
    handle = rememberHandle(sessionId, await agents.create({ sessionId, meta, ...startOptions(ctx) }))
  } catch (error) {
    throw new BotError('SESSION_CREATE_FAILED', 'failed to create Bot session: ' + messageOf(error))
  }

  try {
    await flushSession(sessions, handle)
    await attachAndVerify(registry, ensured.workspace, sessionId)
  } catch (error) {
    forgetHandle(sessionId)
    try { await handle?.dispose?.() } catch { /* rollback best effort */ }
    throw error instanceof BotError ? error : new BotError('SESSION_BIND_FAILED', messageOf(error))
  }

  return {
    sessionId,
    workspaceId: String(ensured.workspace.id),
    cwd,
    created: true,
    handle,
    kind,
    origin: meta.origin ?? null,
    parentSession: meta.parentSession ?? null,
  }
}

async function restoreExistingSession(options) {
  const { agents, sessions, persistence, registry, workspace, sessionId, cwd } = options
  let header
  try {
    const live = sessions && typeof sessions.get === 'function' ? sessions.get(sessionId) : undefined
    header = live?.header
  } catch { /* not live */ }
  if (header === undefined && persistence && typeof persistence.stat === 'function') {
    try {
      const snapshot = await persistence.stat(sessionId)
      header = snapshot?.header
    } catch { /* missing */ }
  }
  if (header === undefined && !(agents && typeof agents.get === 'function' && agents.get(sessionId))) {
    return undefined
  }
  if (header !== undefined && typeof header.cwd === 'string' && header.cwd !== '' && header.cwd !== cwd) {
    throw new BotError('SESSION_CWD_MISMATCH', 'stored session cwd does not match the Bot workspace', {
      sessionId,
      sessionCwd: header.cwd,
      workspaceCwd: cwd,
    })
  }

  let handle = liveSessionHandle(agents, sessionId)
  if (handle === undefined && typeof agents.resume === 'function') {
    handle = rememberHandle(sessionId, await agents.resume({ resumeSessionId: sessionId, ...startOptions(options.ctx) }))
  } else if (handle === undefined && typeof agents.create === 'function') {
    handle = rememberHandle(sessionId, await agents.create({
      sessionId,
      meta: {
        cwd,
        ...(options.kind === 'task'
          ? { origin: 'subagent', parentSession: options.parentSessionId ?? options.bot.sessionId }
          : {}),
      },
      ...startOptions(options.ctx),
    }))
  }

  await flushSession(sessions, handle)
  await attachAndVerify(registry, workspace, sessionId)
  return {
    sessionId,
    workspaceId: String(workspace.id),
    cwd,
    created: false,
    handle,
    kind: options.kind,
    origin: header?.origin ?? null,
    parentSession: header?.parentSession ?? null,
  }
}

/**
 * Public, JSON-safe session summary. Live agent handles and Cordis proxies
 * must never leave the host integration boundary.
 * @param {object | null | undefined} session
 */
export function publicSessionSummary(session) {
  if (session === undefined || session === null) return null
  return {
    sessionId: session.sessionId ?? null,
    workspaceId: session.workspaceId ?? null,
    cwd: session.cwd ?? null,
    created: session.created === true,
    kind: session.kind ?? 'bot',
    origin: session.origin ?? null,
    parentSession: session.parentSession ?? null,
  }
}

/**
 * Inspect grouping for tests and diagnostics.
 * @param {any} registry
 * @param {string} sessionId
 */
export function describeSessionGrouping(registry, sessionId) {
  const workspaces = listWorkspaces(registry)
  const owner = resolveOwningWorkspace(registry, sessionId)
  const groupKey = owner === undefined ? UNGROUPED_KEY : String(owner.id ?? owner.workspaceId ?? UNGROUPED_KEY)
  return {
    sessionId,
    grouped: groupKey !== UNGROUPED_KEY,
    ungrouped: groupKey === UNGROUPED_KEY,
    groupKey,
    workspaceId: owner === undefined ? null : String(owner.id ?? owner.workspaceId),
    workspacePath: owner === undefined ? null : workspacePathOf(owner, registry) ?? owner.path ?? null,
    listedIn: workspaces.filter((workspace) => Array.isArray(workspace.sessionIds) && workspace.sessionIds.includes(sessionId)).map((workspace) => String(workspace.id)),
  }
}
