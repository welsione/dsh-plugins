/**
 * Profile-scoped durable ledger for subagent usage reported in completion
 * notices. Writes are serialized across processes and always re-read the file.
 * Provider identity never comes from child names.
 *
 * @module dsh-subagent-router/usage-ledger
 */

import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { withFileLockSync } from './file-lock.js'

/** HTTP route read by the Settings page. */
export const USAGE_API_PATH = '/api/subagent-usage'

/** Resolve a profile-scoped ledger path, explicit config path, or non-profile shared default. */
export function resolveUsageLedgerFile(config = {}, profileDir = undefined, env = process.env, homeDir = homedir()) {
  const configured = typeof config.usageLedgerFile === 'string' ? config.usageLedgerFile.trim() : ''
  if (configured !== '') return configured
  if (typeof profileDir === 'string' && profileDir.trim() !== '') return join(profileDir.trim(), 'subagent-usage.json')
  const dshHome = typeof env.DSH_HOME === 'string' && env.DSH_HOME.trim() !== '' ? env.DSH_HOME.trim() : join(homeDir, '.dsh')
  return join(dshHome, 'subagent-usage.json')
}

function numeric(text) {
  if (typeof text !== 'string' || !/^\d+(?:\.\d+)?$/u.test(text)) return undefined
  const value = Number(text)
  return Number.isFinite(value) ? value : undefined
}

/** Parse the compact `Usage:` diagnostic safe for the Settings page. */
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
    && reasoning === undefined && thinking === undefined && cached === undefined && durationSeconds === undefined) return undefined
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

/** Derive one base ledger record from a committed subagent settlement notice. */
export function parseSettlementRecord(session, event) {
  if (event?.type !== 'user/message') return undefined
  const data = event.data
  if (data?.source?.kind !== 'subagent-settled') return undefined
  const content = Array.isArray(data.content) ? data.content : []
  let usageLine
  for (const block of content) {
    if (block?.type === 'text' && typeof block.text === 'string') {
      const line = block.text.split(/\r?\n/u).find(part => part.trim().startsWith('Usage: '))
      if (line !== undefined) { usageLine = line; break }
    }
  }
  const parsed = parseUsageLine(usageLine)
  if (parsed === undefined) return undefined
  const summary = typeof data.source.summary === 'string' ? data.source.summary : ''
  const name = /^Background subagent ([^\s]+) finished/u.exec(summary)?.[1]
  const sender = typeof data.source.senderSessionId === 'string' ? data.source.senderSessionId : undefined
  return {
    id: `${session.id}:${sender ?? name ?? event.seq ?? event.time ?? 'unknown'}`,
    at: typeof event.time === 'number' ? event.time : Date.now(),
    sessionId: session.id,
    ...name === undefined ? {} : { name },
    ...sender === undefined ? {} : { childSessionId: sender },
    ...typeof data.source.stopReason === 'string' ? { stopReason: data.source.stopReason } : {},
    ...parsed,
  }
}

/**
 * Profile-scoped JSON-file ledger. `add` takes the lock, re-reads the latest
 * entries, deduplicates, merges, and atomically writes. No silent truncation.
 * @param {{ file: string, onError?: (error: Error) => void, readOnly?: boolean, lockTimeoutMs?: number, lockStaleMs?: number }} options
 */
export function createUsageLedger(options) {
  const lockFile = options.file + '.lock'
  let warned = false
  let cache = []
  let loaded = false

  function warn(error) {
    if (warned) return
    warned = true
    try { options.onError?.(error instanceof Error ? error : new Error(String(error))) } catch { /* sink is auxiliary */ }
  }

  function readEntries() {
    try {
      const parsed = JSON.parse(readFileSync(options.file, 'utf8'))
      if (Array.isArray(parsed?.entries)) {
        return parsed.entries.filter(entry => typeof entry === 'object' && entry !== null)
      }
      throw new Error('usage ledger entries 缺失')
    } catch (error) {
      if (error?.code !== 'ENOENT') warn(error)
      return []
    }
  }

  function persist(entries) {
    const temporary = `${options.file}.${process.pid}.${randomUUID().slice(0, 8)}.tmp`
    try {
      mkdirSync(dirname(options.file), { recursive: true, mode: 0o700 })
      writeFileSync(temporary, `${JSON.stringify({ version: 1, entries }, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
      renameSync(temporary, options.file)
      chmodSync(options.file, 0o600)
    } catch (error) {
      try { rmSync(temporary, { force: true }) } catch { /* best effort */ }
      throw error
    }
  }

  function initialLoad() {
    if (loaded) return
    loaded = true
    cache = readEntries()
  }

  initialLoad()

  return {
    add(record) {
      if (options.readOnly === true) return false
      if (typeof record?.id !== 'string') return false
      try {
        return withFileLockSync(lockFile, () => {
          const entries = readEntries()
          if (entries.some(entry => entry?.id === record.id)) {
            cache = entries
            return false
          }
          const next = [record, ...entries]
          persist(next)
          cache = next
          return true
        }, { timeoutMs: options.lockTimeoutMs, staleMs: options.lockStaleMs })
      } catch (error) {
        warn(error)
        return false
      }
    },
    snapshot() {
      if (existsSync(options.file)) {
        const fresh = readEntries()
        cache = fresh
      }
      return cache.slice()
    },
  }
}
