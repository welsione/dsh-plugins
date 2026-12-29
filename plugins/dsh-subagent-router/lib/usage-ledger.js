/**
 * Durable, local ledger for subagent usage reported in completion notices.
 *
 * The Session log remains the source of truth: this module derives one record
 * from each `subagent-settled` user message that carries a `Usage:` line and
 * keeps a bounded copy for the Settings page. Reads and writes are local-only.
 */

import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

/** HTTP route read by the Settings page. */
export const USAGE_API_PATH = '/api/subagent-usage'

/** Newest records retained in the ledger file. */
export const MAX_USAGE_RECORDS = 200

/** Default ledger path: `$DSH_HOME/subagent-usage.json`, falling back to `~/.dsh`. */
export function resolveUsageLedgerFile(config = {}, env = process.env, homeDir = homedir()) {
  const configured = typeof config.usageLedgerFile === 'string' ? config.usageLedgerFile.trim() : ''
  if (configured !== '') return configured
  const dshHome = typeof env.DSH_HOME === 'string' && env.DSH_HOME.trim() !== ''
    ? env.DSH_HOME.trim()
    : join(homeDir, '.dsh')
  return join(dshHome, 'subagent-usage.json')
}

/** Read a non-negative finite number from a decimal string. */
function numeric(text) {
  if (typeof text !== 'string' || !/^\d+(?:\.\d+)?$/u.test(text)) return undefined
  const value = Number(text)
  return Number.isFinite(value) ? value : undefined
}

/**
 * Parse the compact `Usage:` diagnostic emitted by the Codex fork and
 * Antigravity provider into labels and numbers safe for the Settings page.
 *
 * @param {unknown} line - full line starting with `Usage:`.
 * @returns {Record<string, number | string | undefined> | undefined} parsed fields.
 */
export function parseUsageLine(line) {
  if (typeof line !== 'string') return undefined
  const firstLine = line.split(/\r?\n/u)[0].trim()
  if (!firstLine.startsWith('Usage: ')) return undefined
  const cleaned = firstLine.replace(/\s+—\s+keep this Usage line[\s\S]*$/u, '').trim()
  const body = cleaned.slice('Usage: '.length).replace(
    /(?:^|; )tokens ([^;]+)/gu,
    (_match, fields) => `; ${fields.trim().split(/\s+/u).join('; ')}`,
  )

  const read = (key) => body.match(new RegExp(`(?:^|; )${key}=([^;]+)`, 'u'))?.[1]?.trim()
  const number = (key) => numeric(read(key))
  const model = read('model')
  const total = number('total')
  const input = number('input')
  const cached = number('cached') ?? number('cache_read')
  const output = number('output')
  const reasoning = number('reasoning')
  const thinking = number('thinking')
  const contextWindow = number('context_window')
  const durationSeconds = numeric(read('duration')?.replace(/s$/u, ''))
  const limit = read('limit')

  if (model === undefined && total === undefined && input === undefined && output === undefined
    && reasoning === undefined && thinking === undefined && cached === undefined && durationSeconds === undefined) {
    return undefined
  }
  return {
    ...model === undefined ? {} : { model },
    ...total === undefined ? {} : { total },
    ...input === undefined ? {} : { input },
    ...cached === undefined ? {} : { cached },
    ...output === undefined ? {} : { output },
    ...reasoning === undefined ? {} : { reasoning },
    ...thinking === undefined ? {} : { thinking },
    ...contextWindow === undefined ? {} : { contextWindow },
    ...limit === undefined ? {} : { limit },
    ...durationSeconds === undefined ? {} : { durationSeconds },
  }
}

/**
 * Derive one ledger record from a committed `subagent-settled` user message.
 * Returns undefined for all other events or notices without a `Usage:` line.
 *
 * @param {{ id: string }} session - parent session receiving the notice.
 * @param {{ type: string, time?: number, data?: any }} event - committed session event.
 * @returns {Record<string, unknown> | undefined} parsed record.
 */
export function parseSettlementRecord(session, event) {
  if (event?.type !== 'user/message') return undefined
  const data = event.data
  if (data?.source?.kind !== 'subagent-settled') return undefined
  const content = Array.isArray(data.content) ? data.content : []
  let usageLine
  for (const block of content) {
    if (block?.type === 'text' && typeof block.text === 'string') {
      const line = block.text.split(/\r?\n/u).find(part => part.trim().startsWith('Usage: '))
      if (line !== undefined) {
        usageLine = line
        break
      }
    }
  }
  const parsed = parseUsageLine(usageLine)
  if (parsed === undefined) return undefined

  const summary = typeof data.source.summary === 'string' ? data.source.summary : ''
  const name = /^Background subagent ([^\s]+) finished/u.exec(summary)?.[1]
  const provider = name === undefined ? 'subagent' : name.replace(/-[0-9a-f]{8}$/iu, '')
  const sender = typeof data.source.senderSessionId === 'string' ? data.source.senderSessionId : undefined
  return {
    id: `${session.id}:${sender ?? name ?? event.time ?? 'unknown'}`,
    at: typeof event.time === 'number' ? event.time : Date.now(),
    sessionId: session.id,
    name,
    provider,
    ...sender === undefined ? {} : { childSessionId: sender },
    ...typeof data.source.stopReason === 'string' ? { stopReason: data.source.stopReason } : {},
    ...parsed,
  }
}

/**
 * Bounded JSON-file ledger. In-memory state stays authoritative if the file is
 * unreadable or unwritable; errors go through `onError` without failing events.
 *
 * @param {{ file: string, limit?: number, onError?: (error: Error) => void }} options - storage settings.
 * @returns {{ add(record: Record<string, unknown>): boolean, snapshot(): Record<string, unknown>[] }}
 */
export function createUsageLedger(options) {
  const limit = options.limit ?? MAX_USAGE_RECORDS
  let warned = false
  let entries = load()

  function warn(error) {
    if (warned) return
    warned = true
    try { options.onError?.(error instanceof Error ? error : new Error(String(error))) } catch { /* sink is auxiliary */ }
  }

  function load() {
    try {
      const parsed = JSON.parse(readFileSync(options.file, 'utf8'))
      if (Array.isArray(parsed?.entries)) {
        return parsed.entries.filter(entry => typeof entry === 'object' && entry !== null).slice(0, limit)
      }
    } catch (error) {
      if (error?.code !== 'ENOENT') warn(error)
    }
    return []
  }

  function persist() {
    try {
      // Session/child identifiers and usage history are owner-only data.
      mkdirSync(dirname(options.file), { recursive: true, mode: 0o700 })
      const temporary = `${options.file}.${process.pid}.${randomUUID().slice(0, 8)}.tmp`
      writeFileSync(temporary, `${JSON.stringify({ version: 1, entries }, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
      renameSync(temporary, options.file)
    } catch (error) {
      warn(error)
    }
  }

  return {
    add(record) {
      if (typeof record?.id !== 'string') return false
      if (entries.some(entry => entry?.id === record.id)) return false
      entries = [record, ...entries].slice(0, limit)
      persist()
      return true
    },
    snapshot() {
      return entries.slice()
    },
  }
}
