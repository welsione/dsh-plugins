import { mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createBotRegistry } from '../lib/registry.js'
import { createBotRuntime } from '../lib/runtime.js'
import { resolveConfig } from '../lib/config.js'

export function tempDir(prefix = 'dsh-bot-') {
  return mkdtempSync(join(tmpdir(), prefix))
}

export function cleanup(dir) {
  rmSync(dir, { recursive: true, force: true })
}

export function makeConfig(dir, extra = {}) {
  const rootWorkspace = extra.rootWorkspace ?? join(dir, 'workspaces', 'root')
  mkdirSync(rootWorkspace, { recursive: true })
  return resolveConfig({
    dataDir: dir,
    rootWorkspace,
    wsHost: '127.0.0.1',
    wsPort: 0,
    idleFallbackMs: extra.idleFallbackMs ?? 300000,
    autoStartWs: false,
    createRootOnStart: true,
    ...extra,
  })
}

export function makeRuntime(dir, extra = {}) {
  const config = makeConfig(dir, extra)
  const registry = createBotRegistry({ dataDir: config.dataDir, rootWorkspace: config.rootWorkspace })
  registry.ensureRoot()
  const runtime = createBotRuntime({
    registry,
    config,
    ctx: extra.ctx,
    generateReply: extra.generateReply,
    now: extra.now,
  })
  return { config, registry, runtime }
}

export function createMockDsh(options = {}) {
  const workspaces = []
  const sessions = new Map()
  const created = []

  function workspaceView(record) {
    return {
      id: record.id,
      path: record.path,
      title: record.title,
      defaultEnvironmentId: record.id + '-env',
      get sessionIds() { return [...record.sessionIds] },
      accounts(sessionId) { return record.sessionIds.includes(sessionId) },
      async attachSession(sessionId) {
        const session = sessions.get(sessionId)
        if (session === undefined) throw new Error('unknown session ' + sessionId)
        for (const other of workspaces) {
          if (other.id !== record.id && other.sessionIds.includes(sessionId)) {
            throw new Error('already owned')
          }
        }
        if (!record.sessionIds.includes(sessionId)) record.sessionIds.unshift(sessionId)
      },
    }
  }

  const workspaceRegistry = {
    environments: {
      mainDirectory(id) {
        const found = workspaces.find((item) => item.id + '-env' === id)
        if (found === undefined) throw new Error('unknown environment')
        return found.path
      },
    },
    list() {
      return workspaces.map(workspaceView)
    },
    get(id) {
      const found = workspaces.find((item) => item.id === id)
      return found === undefined ? undefined : workspaceView(found)
    },
    async resolveByPath(path) {
      const found = workspaces.find((item) => item.path === path)
      return found === undefined ? undefined : workspaceView(found)
    },
    resolveBySession(sessionId) {
      const found = workspaces.find((item) => item.sessionIds.includes(sessionId))
      return found === undefined ? undefined : workspaceView(found)
    },
    async create(path, title) {
      const existing = workspaces.find((item) => item.path === path)
      if (existing !== undefined) return workspaceView(existing)
      const record = {
        id: 'ws-' + (workspaces.length + 1),
        path,
        title: title ?? path,
        sessionIds: [],
      }
      workspaces.push(record)
      return workspaceView(record)
    },
  }

  const agents = {
    async create({ sessionId, meta }) {
      if (options.omitCwd === true) {
        sessions.set(sessionId, { id: sessionId, header: { id: sessionId, ...meta, cwd: undefined } })
      } else {
        sessions.set(sessionId, { id: sessionId, header: { id: sessionId, cwd: meta.cwd, origin: meta.origin, parentSession: meta.parentSession } })
      }
      created.push({ sessionId, meta })
      return {
        agent: { id: sessionId, session: sessions.get(sessionId), followup() {} },
        session: sessions.get(sessionId),
        async dispose() { sessions.delete(sessionId) },
      }
    },
    get(sessionId) {
      const session = sessions.get(sessionId)
      return session === undefined ? undefined : { id: sessionId, session, followup() {} }
    },
    async resume({ sessionId }) {
      const session = sessions.get(sessionId)
      if (session === undefined) throw new Error('missing session')
      return { agent: { id: sessionId, session, followup() {} }, session }
    },
  }

  const ctx = {
    agents,
    sessions: {
      get(id) { return sessions.get(id) },
      async flush() {},
    },
    sessionPersistence: {
      async stat(id) {
        const session = sessions.get(id)
        if (session === undefined) throw new Error('not stored')
        return { header: session.header }
      },
    },
    workspaceRegistry: options.omitRegistry === true ? undefined : workspaceRegistry,
    get(name) {
      if (name === 'workspaceRegistry') return this.workspaceRegistry
      if (name === 'agents') return agents
      if (name === 'sessions') return this.sessions
      if (name === 'sessionPersistence') return this.sessionPersistence
      if (name === 'profileContext') return options.profileContext
      return undefined
    },
  }

  return { ctx, workspaces, sessions, created, workspaceRegistry }
}

export async function waitFor(predicate, timeoutMs = 2000) {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    const value = await predicate()
    if (value) return value
    await new Promise((resolve) => setTimeout(resolve, 15))
  }
  throw new Error('timeout waiting for condition')
}
