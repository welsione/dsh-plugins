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
  const mock = extra.ctx === undefined && extra.standalone !== true ? createMockDsh(extra.mock ?? {}) : undefined
  const runtime = createBotRuntime({
    registry,
    config,
    ctx: extra.ctx ?? mock?.ctx,
    now: extra.now,
    turnTimeoutMs: extra.turnTimeoutMs,
  })
  return { config, registry, runtime, mock }
}

function textOf(message) {
  const content = message?.content
  if (!Array.isArray(content)) return ''
  return content.filter((block) => block?.type === 'text').map((block) => block.text).join('')
}

export function createMockDsh(options = {}) {
  const workspaces = []
  const sessions = new Map()
  const agentsById = new Map()
  const created = []
  const resumed = []
  const listeners = new Map()

  function emit(event, ...args) {
    for (const listener of listeners.get(event) ?? []) listener(...args)
  }

  function attachSessionShape(session) {
    session.events = session.events ?? []
    session.seq = session.seq ?? 0
    session.snapshotEvents = (fromSeq = 0) => session.events.filter((event) => event.seq >= fromSeq)
    session.readEvents = async (fromSeq = 0) => session.snapshotEvents(fromSeq)
    session.deriveMessages = () => session.events
      .filter((event) => event.type === 'user/message' || event.type === 'assistant/message')
      .map((event) => event.type === 'user/message' ? event.data : event.data.message)
    return session
  }

  function append(session, type, data) {
    const event = { seq: session.seq, type, data }
    session.events.push(event)
    session.seq += 1
    emit('session/event', session, event)
    return event
  }

  function createAgent(sessionId) {
    const session = sessions.get(sessionId)
    let idleWaiters = []
    let current = Promise.resolve()
    let abortCurrent
    const agent = {
      id: sessionId,
      session,
      status: 'idle',
      inject() {},
      cancel() {
        abortCurrent?.()
      },
      whenIdle() {
        if (agent.status === 'idle') return Promise.resolve()
        return new Promise((resolve) => idleWaiters.push(resolve))
      },
      followup(message) {
        agent.status = 'running'
        current = current.then(async () => {
          const userText = textOf(message)
          const controller = { aborted: false }
          abortCurrent = () => { controller.aborted = true }
          append(session, 'turn/start', { turn: session.seq })
          append(session, 'user/message', message)
          if (typeof options.holdTurn === 'function') {
            await options.holdTurn({ sessionId, text: userText, signal: controller })
          } else if (typeof options.turnDelayMs === 'number' && options.turnDelayMs > 0) {
            await new Promise((resolve, reject) => {
              const timer = setTimeout(resolve, options.turnDelayMs)
              const started = Date.now()
              const poll = setInterval(() => {
                if (controller.aborted) {
                  clearTimeout(timer)
                  clearInterval(poll)
                  reject(Object.assign(new Error('aborted'), { code: 'ABORTED' }))
                } else if (Date.now() - started > options.turnDelayMs) {
                  clearInterval(poll)
                }
              }, 10)
            })
          }
          if (controller.aborted) {
            append(session, 'turn/end', { turn: 1, reason: { kind: 'aborted' } })
            return
          }
          if (options.failTurn === true) {
            append(session, 'turn/end', { turn: 1, reason: { kind: 'error', error: { message: 'mock model failed' } } })
            return
          }
          const reply = typeof options.modelReply === 'function'
            ? await options.modelReply(userText, { sessionId, botSession: session })
            : 'DSH model reply: ' + userText
          const chunks = String(reply).match(/.{1,12}/gu) ?? [String(reply)]
          append(session, 'assistant/message', {
            turn: 1,
            step: 1,
            message: { role: 'assistant', content: [{ type: 'text', text: String(reply) }], source: { kind: 'model', provider: 'mock', model: 'mock' } },
            stream: [{ type: 'text-chunks', time0: Date.now(), index: 0, dt: chunks.map(() => 0), texts: chunks }],
          })
          append(session, 'turn/end', { turn: 1, reason: { kind: 'completed' } })
        }).catch((error) => {
          if (error?.code === 'ABORTED') {
            append(session, 'turn/end', { turn: 1, reason: { kind: 'aborted' } })
            return
          }
          append(session, 'turn/end', { turn: 1, reason: { kind: 'error', error: { message: String(error?.message ?? error) } } })
        }).finally(() => {
          agent.status = 'idle'
          abortCurrent = undefined
          const waiters = idleWaiters
          idleWaiters = []
          for (const resolve of waiters) resolve()
        })
      },
    }
    agentsById.set(sessionId, agent)
    return agent
  }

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

  function strictHandle(handle) {
    return new Proxy(handle, {
      get(target, prop, receiver) {
        if (prop === 'toJSON') throw new Error('cannot get property "toJSON" without inject')
        return Reflect.get(target, prop, receiver)
      },
    })
  }

  const agents = {
    async create({ sessionId, meta, agentOptions }) {
      if (options.omitCwd === true) {
        sessions.set(sessionId, attachSessionShape({ id: sessionId, header: { id: sessionId, ...meta, cwd: undefined } }))
      } else {
        sessions.set(sessionId, attachSessionShape({ id: sessionId, header: { id: sessionId, cwd: meta.cwd, origin: meta.origin, parentSession: meta.parentSession } }))
      }
      created.push({ sessionId, meta, agentOptions })
      const agent = createAgent(sessionId)
      return strictHandle({
        agent,
        session: sessions.get(sessionId),
        async dispose() { sessions.delete(sessionId); agentsById.delete(sessionId) },
      })
    },
    get(sessionId) {
      return agentsById.get(sessionId)
    },
    async resume(options) {
      const sessionId = options?.resumeSessionId
      if (typeof sessionId !== 'string' || sessionId === '') {
        throw new Error('agents.resume requires resumeSessionId')
      }
      if (agentsById.has(sessionId)) {
        throw new Error('session "' + sessionId + '" is already owned by an active write handle')
      }
      resumed.push({ sessionId, agentOptions: options.agentOptions })
      const session = sessions.get(sessionId)
      if (session === undefined) throw new Error('missing session')
      const agent = createAgent(sessionId)
      return strictHandle({ agent, session })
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
    agentDefaultModel: {
      currentSelection() {
        return options.defaultModel ?? { provider: 'deepseek', model: 'deepseek-chat' }
      },
    },
    get(name) {
      if (name === 'workspaceRegistry') return this.workspaceRegistry
      if (name === 'agents') return agents
      if (name === 'sessions') return this.sessions
      if (name === 'sessionPersistence') return this.sessionPersistence
      if (name === 'profileContext') return options.profileContext
      if (name === 'agentDefaultModel') return this.agentDefaultModel
      return undefined
    },
    on(event, listener) {
      const list = listeners.get(event) ?? []
      list.push(listener)
      listeners.set(event, list)
      return () => {
        const current = listeners.get(event) ?? []
        const index = current.indexOf(listener)
        if (index >= 0) current.splice(index, 1)
      }
    },
  }

  function closeLiveAgents() {
    agentsById.clear()
  }

  return { ctx, workspaces, sessions, created, resumed, workspaceRegistry, closeLiveAgents }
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
