import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { apply } from '../lib/index.js'

export function makeProvider(name, options = {}) {
  const { model, ...rest } = options
  const provider = {
    name,
    inheritsParentContext: false,
    capabilities: { agentOptions: true, agentPreset: true, depthLimit: true },
    start: async () => { throw new Error('provider start is not called by these tests') },
    ...(model === undefined ? {} : { config: { model } }),
    ...rest,
  }
  if (options.continuable === true) {
    provider.continuable = true
    delete provider.start
  }
  return provider
}

export function createRouterContext(options = {}) {
  const commands = []
  const starts = []
  const routes = []
  const sections = []
  const tools = []
  const listeners = new Map()
  const warnings = []
  const disposers = []
  const infos = []
  const providers = new Map()
  const inputProviders = options.providers ?? ['codex', 'antigravity', 'zcode', 'pi']
  for (const entry of inputProviders) {
    if (typeof entry === 'string') providers.set(entry, makeProvider(entry, options.providerInfo?.[entry] ?? {}))
    else providers.set(entry.name, entry)
  }
  let childSeq = 0
  let ctx
  const subagents = {
    getProvider(name) {
      if (typeof options.getProvider === 'function') return options.getProvider(name, providers)
      return providers.get(name)
    },
    namesOf(agent) {
      if (agent === undefined || agent === null) throw new Error('missing agent')
      if (agent.parent !== undefined) return { self: 'child', parent: String(agent.parent) }
      return { self: 'lead' }
    },
    async startActivation(spec) {
      if (typeof options.startActivation === 'function') return options.startActivation(spec, ctx)
      starts.push(spec)
      const childId = spec.childId ?? 'child-' + (++childSeq)
      return { childId, name: spec.name, result: Promise.resolve({ stopReason: 'completed', output: [] }), dispose: async () => {} }
    },
  }
  ctx = {
    logger: { warn: (message) => warnings.push(String(message)), info: (...args) => infos.push(args), debug: () => {} },
    commands: { register(definition) { commands.push(definition); return () => {} } },
    subagents,
    tools: { register(definition) { tools.push(definition); return () => {} } },
    systemPrompt: {
      section(definition) {
        const entry = { definition, disposed: 0 }
        sections.push(entry)
        return () => { entry.disposed += 1 }
      },
    },
    effect(fn) {
      const dispose = fn()
      if (typeof dispose === 'function') disposers.push(dispose)
      return () => {}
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
    emit(event, ...args) {
      for (const listener of listeners.get(event) ?? []) {
        const result = listener(...args)
        if (result && typeof result.catch === 'function') result.catch(() => {})
      }
    },
    get(service) {
      if (service === 'profileContext') return options.profileContext
      if (service === 'agents') return options.agentsApi
      if (service === 'webServer') return undefined
      return undefined
    },
    inject(deps, callback) {
      if (!deps.includes('webServer')) return
      const webCtx = {
        webServer: {
          register(route) { routes.push(route); return () => {} },
        },
        effect(fn) { const dispose = fn(); if (typeof dispose === 'function') disposers.push(dispose); return () => {} },
      }
      callback(webCtx)
    },
  }
  return { ctx, commands, starts, routes, sections, tools, listeners, warnings, disposers, providers, infos, emit: (...args) => ctx.emit(...args) }
}

export function mountRouter(context, options = {}) {
  const dir = options.dir ?? mkdtempSync(join(tmpdir(), 'dsh-router-'))
  const stateFile = options.stateFile ?? join(dir, 'state.json')
  const usageLedgerFile = options.usageLedgerFile ?? join(dir, 'usage.json')
  const logs = []
  const original = console.log
  console.log = (...args) => logs.push(args.join(' '))
  try {
    apply(context.ctx, { stateFile, usageLedgerFile, ...(options.config ?? {}) })
  } finally {
    console.log = original
  }
  return { dir, stateFile, usageLedgerFile, logs }
}

export function cleanup(dir) {
  rmSync(dir, { recursive: true, force: true })
}

export function responseObject() {
  return {
    statusCode: 0, headers: {}, body: undefined,
    setHeader(key, value) { this.headers[key.toLowerCase()] = value },
    end(value) { this.body = value },
  }
}

export async function callRoute(routes, path, options = {}) {
  const route = routes.find((item) => item.path === path)
  if (route === undefined) throw new Error('route not registered: ' + path)
  const method = options.method ?? 'GET'
  const headers = { host: 'router.test', ...(options.headers ?? {}) }
  const url = options.url ?? path
  const req = method === 'GET'
    ? { method, headers, url }
    : Object.assign(Readable.from([options.body === undefined ? '' : JSON.stringify(options.body)]), { method, headers, url })
  const res = responseObject()
  await route.handler(req, res, options.peer ?? { principal: { kind: 'owner' } })
  let body = res.body
  if (typeof body === 'string') { try { body = JSON.parse(body) } catch { /* keep text */ } }
  return { status: res.statusCode, body, headers: res.headers, route }
}

export async function stateRequest(context, path = '/api/delegation-router/state') {
  const res = await callRoute(context.routes, path)
  if (res.status !== 200) throw new Error('state failed ' + res.status + ': ' + JSON.stringify(res.body))
  return res.body
}

export async function csrfFor(context) {
  return (await stateRequest(context)).csrfToken
}

export async function writeRoute(context, path, body, options = {}) {
  const token = await csrfFor(context)
  return callRoute(context.routes, path, { method: 'POST', body, headers: { [options.csrfHeader ?? 'x-dsh-router-csrf']: token, ...(options.headers ?? {}) }, peer: options.peer })
}

export async function bindAgent(context, input) {
  const token = await csrfFor(context)
  const revision = (await stateRequest(context)).revision
  const res = await callRoute(context.routes, '/api/delegation-router/agents/update', {
    method: 'POST',
    body: { expectedRevision: revision, operation: { type: 'bind', ...input } },
    headers: { 'x-dsh-router-csrf': token },
  })
  return res
}

export function toolByName(context, name) {
  return context.tools.find((tool) => tool.name === name)
}

export function rootAgent(sessionId = 'parent-session') {
  return { id: 'lead-agent', session: { id: sessionId } }
}

export function execFor(agent = rootAgent()) {
  return { agent, signal: new AbortController().signal }
}

export function settlementEvent(line, name, stopReason = 'completed', senderSessionId = 'child-session', time = Date.now()) {
  const content = [
    { type: 'text', text: 'Background subagent ' + name + ' finished. It cannot receive follow-up messages.' },
    { type: 'text', text: 'Its closing message:' },
    { type: 'text', text: 'done' },
  ]
  if (line) content.push({ type: 'text', text: line })
  return {
    type: 'user/message', time, seq: 10,
    data: {
      content,
      source: { kind: 'subagent-settled', form: 'notice', summary: 'Background subagent ' + name + ' finished. It cannot receive follow-up messages.', stopReason, senderSessionId },
      role: 'user', id: 'notice-1',
    },
  }
}

export const CODEX_LINE = 'Usage: model=gpt-test; tokens total=100 input=80 cached=20 output=20 reasoning=0; context_window=1000; limit=plus 5h:20% 7d:10%; duration=1.20s'
