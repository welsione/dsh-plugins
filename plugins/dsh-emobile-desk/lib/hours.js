/**
 * e-mobile issue time log (工时记录) merged into dsh-emobile-desk.
 *
 * Ledger JSON is kept in its own v1 file under the DSH profile directory.
 * Migration copies the legacy plugin-data ledger byte-for-byte, untouched.
 */
import { randomUUID } from 'node:crypto'
import * as fsSync from 'node:fs'
import { promises as fsp } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const MAX_SUMMARY_LENGTH = 1000
export const MAX_REQUESTER_LENGTH = 100
export const MAX_HOURS = 9999.9
const MAX_HOURS_TENTHS = 99999
const LEDGER_VERSION = 1
const ENTRY_KEYS = ['id', 'date', 'requester', 'summary', 'hours', 'createdAt', 'updatedAt']
const SAVE_KEYS = ['id', 'date', 'requester', 'summary', 'hours']
const LEGACY_PLUGIN_DATA_ID = 'view-f623e63d-f58c-4b6c-bfbb-04394971626d'

export class IssueHoursError extends Error {
  constructor(code, message, details = {}) {
    super(message)
    this.name = 'IssueHoursError'
    this.code = code
    this.details = details
  }
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isIsoDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  if (value.slice(0, 4) === '0000') return false
  const date = new Date(value + 'T00:00:00.000Z')
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
}

function validateHoursNumber(value) {
  if (value === undefined || value === null || value === '') return { ok: false, reason: 'required' }
  if (typeof value !== 'number' || !Number.isFinite(value)) return { ok: false, reason: 'invalid' }
  if (value <= 0 || value > MAX_HOURS) return { ok: false, reason: 'out-of-range' }
  const tenths = Math.round(value * 10)
  if (Math.abs(value * 10 - tenths) > 1e-6) return { ok: false, reason: 'too-precise' }
  if (tenths < 1 || tenths > MAX_HOURS_TENTHS) return { ok: false, reason: 'out-of-range' }
  return { ok: true, value: tenths / 10 }
}

export function sumHours(entries) {
  let tenths = 0
  for (const entry of entries) {
    if (entry && typeof entry.hours === 'number' && Number.isFinite(entry.hours)) {
      tenths += Math.round(entry.hours * 10)
    }
  }
  return tenths / 10
}

function validationError(field, reason) {
  return new IssueHoursError('issue-hours/validation', 'Invalid ' + field + ' (' + reason + ').', { field, reason })
}
function badRequest(message) {
  return new IssueHoursError('issue-hours/bad-request', message)
}
function corruptLedger(message = 'The local data file is malformed.') {
  return new IssueHoursError('issue-hours/storage-corrupt', message)
}

export function defaultLegacyLedgerPath(env = process.env) {
  const configured = typeof env.DSH_HOME === 'string' ? env.DSH_HOME.trim() : ''
  const home = configured !== '' ? configured : path.join(os.homedir(), '.dsh')
  return path.join(path.resolve(home), 'plugin-data', LEGACY_PLUGIN_DATA_ID, 'issue-hours.json')
}

export function sortEntries(entries) {
  return entries.slice().sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? 1 : -1
    if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? 1 : -1
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
  })
}

function toSnapshot(ledger) {
  return {
    revision: ledger.revision,
    entries: sortEntries(ledger.entries).map((entry) => ({ ...entry })),
  }
}

function validateSavePayload(payload) {
  if (!isRecord(payload)) throw badRequest('Save payload must be an object.')
  for (const key of Object.keys(payload)) {
    if (!SAVE_KEYS.includes(key)) throw badRequest('Unexpected field "' + key + '".')
  }
  let id
  if (payload.id !== undefined) {
    if (typeof payload.id !== 'string' || payload.id.trim() === '' || payload.id.length > 128) {
      throw badRequest('Record id must be a non-empty string.')
    }
    id = payload.id
  }
  const date = typeof payload.date === 'string' ? payload.date.trim() : ''
  if (date === '') throw validationError('date', 'required')
  if (!isIsoDate(date)) throw validationError('date', 'invalid')
  const requester = typeof payload.requester === 'string' ? payload.requester.replace(/\s+/g, ' ').trim() : ''
  if (requester === '') throw validationError('requester', 'required')
  if (requester.length > MAX_REQUESTER_LENGTH) throw validationError('requester', 'too-long')
  const summary = typeof payload.summary === 'string' ? payload.summary.replace(/\r\n?/g, '\n').trim() : ''
  if (summary === '') throw validationError('summary', 'required')
  if (summary.length > MAX_SUMMARY_LENGTH) throw validationError('summary', 'too-long')
  const hours = validateHoursNumber(payload.hours)
  if (!hours.ok) throw validationError('hours', hours.reason)
  return { id, date, requester, summary, hours: hours.value }
}

function validateDeletePayload(payload) {
  if (!isRecord(payload)) throw badRequest('Delete payload must be an object.')
  for (const key of Object.keys(payload)) {
    if (key !== 'id') throw badRequest('Unexpected field "' + key + '".')
  }
  if (typeof payload.id !== 'string' || payload.id.trim() === '' || payload.id.length > 128) {
    throw badRequest('Record id must be a non-empty string.')
  }
  return { id: payload.id }
}

function validateStoredEntry(entry, seen) {
  if (!isRecord(entry)) throw corruptLedger()
  for (const key of Object.keys(entry)) {
    if (!ENTRY_KEYS.includes(key)) throw corruptLedger()
  }
  if (typeof entry.id !== 'string' || entry.id === '' || entry.id.length > 128 || seen.has(entry.id)) throw corruptLedger()
  if (!isIsoDate(entry.date)) throw corruptLedger()
  if (entry.requester !== undefined && typeof entry.requester !== 'string') throw corruptLedger()
  const requester = typeof entry.requester === 'string' ? entry.requester.replace(/\s+/g, ' ').trim() : ''
  if (requester.length > MAX_REQUESTER_LENGTH) throw corruptLedger()
  if (typeof entry.summary !== 'string' || entry.summary.trim() === '' || entry.summary.length > MAX_SUMMARY_LENGTH) throw corruptLedger()
  const hours = validateHoursNumber(entry.hours)
  if (!hours.ok) throw corruptLedger()
  if (typeof entry.createdAt !== 'string' || Number.isNaN(Date.parse(entry.createdAt))) throw corruptLedger()
  if (typeof entry.updatedAt !== 'string' || Number.isNaN(Date.parse(entry.updatedAt))) throw corruptLedger()
  seen.add(entry.id)
  return { id: entry.id, date: entry.date, requester, summary: entry.summary, hours: hours.value, createdAt: entry.createdAt, updatedAt: entry.updatedAt }
}

export function validateStoredLedger(value) {
  if (!isRecord(value) || value.version !== LEDGER_VERSION) throw corruptLedger()
  for (const key of Object.keys(value)) {
    if (!['version', 'revision', 'entries'].includes(key)) throw corruptLedger()
  }
  if (!Number.isInteger(value.revision) || value.revision < 0) throw corruptLedger()
  if (!Array.isArray(value.entries)) throw corruptLedger()
  const seen = new Set()
  return { version: LEDGER_VERSION, revision: value.revision, entries: value.entries.map((entry) => validateStoredEntry(entry, seen)) }
}

/**
 * One-time copy of the legacy standalone plugin ledger into the desk profile.
 * Never overwrites an existing target and never deletes the legacy file.
 */
export function migrateLegacyLedgerSync({ targetFile, legacyFile = defaultLegacyLedgerPath(), logger = null } = {}) {
  if (typeof targetFile !== 'string' || targetFile.trim() === '') return { migrated: false, reason: 'no-target' }
  if (fsSync.existsSync(targetFile)) return { migrated: false, reason: 'exists', target: targetFile }
  if (!legacyFile || !fsSync.existsSync(legacyFile)) return { migrated: false, reason: 'no-legacy' }
  let ledger
  try {
    ledger = validateStoredLedger(JSON.parse(fsSync.readFileSync(legacyFile, 'utf8')))
  } catch (error) {
    throw new IssueHoursError('issue-hours/storage-corrupt', '旧工时记录文件校验失败：' + String(error && error.message ? error.message : error))
  }
  const raw = fsSync.readFileSync(legacyFile, 'utf8')
  const dir = path.dirname(targetFile)
  fsSync.mkdirSync(dir, { recursive: true, mode: 0o700 })
  const tmp = targetFile + '.migrate-' + process.pid + '-' + randomUUID().slice(0, 8)
  fsSync.writeFileSync(tmp, raw, { encoding: 'utf8', mode: 0o600 })
  try { fsSync.chmodSync(tmp, 0o600) } catch { /* best-effort */ }
  fsSync.renameSync(tmp, targetFile)
  const summary = {
    migrated: true,
    from: legacyFile,
    to: targetFile,
    entries: ledger.entries.length,
    revision: ledger.revision,
    totalHours: sumHours(ledger.entries),
  }
  try { logger?.info?.('[dsh-emobile-desk] 工时记录已迁移: ' + JSON.stringify(summary)) } catch { /* logger optional */ }
  return summary
}

export class IssueHoursStore {
  constructor(filePath, options = {}) {
    if (typeof filePath !== 'string' || filePath.trim() === '') throw new TypeError('IssueHoursStore requires a non-empty file path.')
    this.filePath = filePath
    this.now = typeof options.now === 'function' ? options.now : () => new Date()
    this.generateId = typeof options.generateId === 'function' ? options.generateId : () => randomUUID()
    this._tail = Promise.resolve()
  }

  _enqueue(task) {
    const result = this._tail.then(task, task)
    this._tail = result.then(() => undefined, () => undefined)
    return result
  }

  flush() { return this._tail }

  _nowIso() {
    const value = this.now()
    const date = value instanceof Date ? value : new Date(value)
    if (Number.isNaN(date.getTime())) throw new Error('now() returned an invalid date.')
    return date.toISOString()
  }

  async _readLedger() {
    let raw
    try {
      raw = await fsp.readFile(this.filePath, 'utf8')
    } catch (error) {
      if (error && error.code === 'ENOENT') return { version: LEDGER_VERSION, revision: 0, entries: [] }
      throw new IssueHoursError('issue-hours/storage-read', 'The local data file could not be read.')
    }
    let parsed
    try {
      parsed = JSON.parse(raw)
    } catch {
      throw corruptLedger('The local data file is not valid JSON.')
    }
    return validateStoredLedger(parsed)
  }

  async _writeLedger(ledger) {
    const directory = path.dirname(this.filePath)
    const temporary = path.join(directory, '.issue-hours-' + process.pid + '-' + randomUUID() + '.tmp')
    try {
      await fsp.mkdir(directory, { recursive: true, mode: 0o700 })
      const handle = await fsp.open(temporary, 'wx', 0o600)
      try {
        await handle.writeFile(JSON.stringify(ledger, null, 2) + '\n', 'utf8')
        await handle.sync()
      } finally {
        await handle.close()
      }
      await fsp.rename(temporary, this.filePath)
    } catch {
      try { await fsp.rm(temporary, { force: true }) } catch { /* best-effort cleanup */ }
      throw new IssueHoursError('issue-hours/storage-write', 'The local data file could not be written.')
    }
  }

  snapshot() {
    return this._enqueue(async () => toSnapshot(await this._readLedger()))
  }

  saveWithResult(payload) {
    const input = validateSavePayload(payload)
    return this._enqueue(async () => {
      const ledger = await this._readLedger()
      const timestamp = this._nowIso()
      let entries
      let entry
      let created = false
      if (input.id === undefined) {
        const id = this.generateId()
        if (typeof id !== 'string' || id.trim() === '') throw new Error('generateId returned an invalid id.')
        entry = { id, date: input.date, requester: input.requester, summary: input.summary, hours: input.hours, createdAt: timestamp, updatedAt: timestamp }
        entries = [...ledger.entries, entry]
        created = true
      } else {
        const index = ledger.entries.findIndex((candidate) => candidate.id === input.id)
        if (index < 0) throw new IssueHoursError('issue-hours/not-found', 'The record was not found.', { id: input.id })
        const previous = ledger.entries[index]
        if (previous.date === input.date && previous.requester === input.requester && previous.summary === input.summary && previous.hours === input.hours) {
          return { snapshot: toSnapshot(ledger), entry: { ...previous }, created: false, changed: false }
        }
        entries = ledger.entries.slice()
        entry = { ...previous, date: input.date, requester: input.requester, summary: input.summary, hours: input.hours, updatedAt: timestamp }
        entries[index] = entry
      }
      const nextLedger = { version: LEDGER_VERSION, revision: ledger.revision + 1, entries }
      await this._writeLedger(nextLedger)
      return { snapshot: toSnapshot(nextLedger), entry: { ...entry }, created, changed: true }
    })
  }

  async save(payload) {
    const result = await this.saveWithResult(payload)
    return result.snapshot
  }

  remove(payload) {
    const { id } = validateDeletePayload(payload)
    return this._enqueue(async () => {
      const ledger = await this._readLedger()
      if (!ledger.entries.some((entry) => entry.id === id)) {
        throw new IssueHoursError('issue-hours/not-found', 'The record was not found.', { id })
      }
      const entries = ledger.entries.filter((entry) => entry.id !== id)
      const nextLedger = { version: LEDGER_VERSION, revision: ledger.revision + 1, entries }
      await this._writeLedger(nextLedger)
      return toSnapshot(nextLedger)
    })
  }
}

const ENTRY_OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    id: { type: 'string' },
    date: { type: 'string' },
    requester: { type: 'string' },
    summary: { type: 'string' },
    hours: { type: 'number' },
    createdAt: { type: 'string' },
    updatedAt: { type: 'string' },
  },
  required: ['id', 'date', 'requester', 'summary', 'hours', 'createdAt', 'updatedAt'],
}

function requireArgs(args) {
  if (!isRecord(args)) throw badRequest('Tool arguments must be an object.')
  return args
}

function renderEntries(_args, value) {
  const lines = ['共 ' + value.count + ' 条，合计 ' + value.totalHours + ' 工时（1 工时 = 8 小时）']
  for (const entry of value.entries) {
    lines.push('- id=' + entry.id + ' | ' + entry.date + ' | ' + (entry.requester || '—') + ' | ' + entry.hours + ' 工时 | ' + entry.summary)
  }
  return [{ type: 'text', text: lines.join('\n') }]
}

export function createIssueHoursTools(store) {
  return [
    {
      name: 'issue_hours_list',
      host: 'independent',
      description: '查看「e-mobile 问题工时记录」（与 DSH 页面共用同一份本机数据），可按日期范围过滤。每条记录含 id、找我的日期 date、找我的人 requester、摘要 summary、工时 hours（1 工时 = 8 小时 = 1 个工作日，按 0.1 一位小数，加班可超过 1）。',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          from: { type: 'string', description: '可选：起始日期（含），格式 YYYY-MM-DD。' },
          to: { type: 'string', description: '可选：结束日期（含），格式 YYYY-MM-DD。' },
        },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            count: { type: 'integer' },
            totalHours: { type: 'number' },
            entries: { type: 'array', items: ENTRY_OUTPUT_SCHEMA },
          },
          required: ['count', 'totalHours', 'entries'],
        },
        render: renderEntries,
      },
      async execute(args) {
        const input = requireArgs(args)
        const from = typeof input.from === 'string' && input.from.trim() !== '' ? input.from.trim() : undefined
        const to = typeof input.to === 'string' && input.to.trim() !== '' ? input.to.trim() : undefined
        if (from !== undefined && !isIsoDate(from)) throw validationError('from', 'invalid')
        if (to !== undefined && !isIsoDate(to)) throw validationError('to', 'invalid')
        if (from !== undefined && to !== undefined && from > to) throw validationError('from', 'invalid')
        const snapshot = await store.snapshot()
        const entries = snapshot.entries.filter((entry) => (from === undefined || entry.date >= from) && (to === undefined || entry.date <= to))
        return { count: entries.length, totalHours: sumHours(entries), entries }
      },
    },
    {
      name: 'issue_hours_save',
      host: 'independent',
      description: '把一条 e-mobile 中找我的问题写入「e-mobile 问题工时记录」（与 DSH 页面同一份本机数据）。不带 id 新增，带 id 更新。每当你在 DSH 会话中处理、排查或回复用户在 e-mobile 里被问到的问题时，完成后必须自动调用本工具记录一次，不要先询问用户：requester 填找我的人名（群聊填 @你 的那个人，私聊填对方姓名，只填人名），date 填对方为这事找我的日期（Asia/Shanghai），summary 填一句话中文摘要，hours 填本次处理耗时折算的工时（1 工时 = 8 小时 = 1 个工作日，按 0.1 一位小数，加班可超过 1）。同一问题已记录过时先用 issue_hours_list 找到 id 再更新，不要重复新增。',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['requester', 'date', 'summary', 'hours'],
        properties: {
          id: { type: 'string', description: '可选：要更新的已有记录 id；不传则新增。' },
          requester: { type: 'string', description: '找我的人名：谁在 e-mobile 上找你。群聊填 @你 的那个人姓名，私聊填对方姓名；只填人名，不要写公司名或群名，最多 100 字。' },
          date: { type: 'string', description: '找我的日期，格式 YYYY-MM-DD（Asia/Shanghai），即对方第一次为这件事找我的日期。' },
          summary: { type: 'string', description: '一句话中文摘要：谁、哪个客户或系统、问了什么问题。最多 1000 字。' },
          hours: { type: 'number', description: '工时，1 工时 = 8 小时 = 1 个工作日；按 0.1 一位小数，例如 2 小时 = 0.3，一天 = 1，加班可超过 1；最少 0.1。' },
        },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            entry: ENTRY_OUTPUT_SCHEMA,
            created: { type: 'boolean' },
            changed: { type: 'boolean' },
            count: { type: 'integer' },
            totalHours: { type: 'number' },
          },
          required: ['entry', 'created', 'changed', 'count', 'totalHours'],
        },
        render(_args, value) {
          const verb = value.created ? '已新增' : value.changed ? '已更新' : '未变化'
          return [{
            type: 'text',
            text: verb + '记录：' + value.entry.date + '｜' + value.entry.requester + '｜' + value.entry.hours + ' 工时｜' + value.entry.summary
              + '（id: ' + value.entry.id + '；共 ' + value.count + ' 条，合计 ' + value.totalHours + ' 工时）',
          }]
        },
      },
      async execute(args) {
        const input = requireArgs(args)
        const rawHours = typeof input.hours === 'string' && input.hours.trim() !== '' ? Number(input.hours) : input.hours
        const payload = { requester: input.requester, date: input.date, summary: input.summary, hours: rawHours }
        if (input.id !== undefined) payload.id = input.id
        const result = await store.saveWithResult(payload)
        return {
          entry: result.entry,
          created: result.created,
          changed: result.changed,
          count: result.snapshot.entries.length,
          totalHours: sumHours(result.snapshot.entries),
        }
      },
    },
    {
      name: 'issue_hours_delete',
      host: 'independent',
      description: '删除「e-mobile 问题工时记录」中的一条记录（与 DSH 页面同一份本机数据）。仅在确认是重复记录或记错时使用。',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['id'],
        properties: { id: { type: 'string', description: '要删除的记录 id。' } },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            deletedId: { type: 'string' },
            count: { type: 'integer' },
            totalHours: { type: 'number' },
          },
          required: ['deletedId', 'count', 'totalHours'],
        },
        render(_args, value) {
          return [{ type: 'text', text: '已删除记录 ' + value.deletedId + '（剩余 ' + value.count + ' 条，合计 ' + value.totalHours + ' 工时）' }]
        },
      },
      async execute(args) {
        const input = requireArgs(args)
        const snapshot = await store.remove({ id: input.id })
        return { deletedId: input.id, count: snapshot.entries.length, totalHours: sumHours(snapshot.entries) }
      },
    },
  ]
}
