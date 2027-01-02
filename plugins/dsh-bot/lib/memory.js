/**
 * Isolated per-bot memory and the root summary store.
 *
 * @module dsh-bot/memory
 */

import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { atomicWriteFileSync } from './atomic-write.js'

function ensureDir(dir) {
  mkdirSync(dir, { recursive: true, mode: 0o700 })
}

/**
 * @param {string} memoryDir
 */
export function createMemoryStore(memoryDir) {
  ensureDir(memoryDir)
  const notesFile = join(memoryDir, 'notes.jsonl')
  const summaryFile = join(memoryDir, 'summaries.jsonl')

  return {
    memoryDir,
    notesFile,
    summaryFile,

    appendNote(note) {
      const record = { at: new Date().toISOString(), ...note }
      appendFileSync(notesFile, JSON.stringify(record) + '\n')
      return record
    },

    appendSummary(summary) {
      const record = { at: new Date().toISOString(), ...summary }
      appendFileSync(summaryFile, JSON.stringify(record) + '\n')
      return record
    },

    readJsonl(file) {
      if (!existsSync(file)) return []
      return readFileSync(file, 'utf8')
        .split('\n')
        .filter((line) => line.trim() !== '')
        .map((line) => JSON.parse(line))
    },

    listNotes() {
      return this.readJsonl(notesFile)
    },

    listSummaries() {
      return this.readJsonl(summaryFile)
    },

    writeSnapshot(name, value) {
      atomicWriteFileSync(join(memoryDir, name), JSON.stringify(value, null, 2) + '\n')
    },
  }
}

/**
 * Concise summary text written into the root store.
 * @param {object} input
 */
export function buildSummaryRecord(input) {
  const text = String(input.text ?? '').trim()
  const clipped = text.length > 600 ? text.slice(0, 597) + '...' : text
  return {
    kind: input.kind ?? 'session',
    botId: input.botId,
    botName: input.botName,
    taskId: input.taskId ?? null,
    sessionId: input.sessionId ?? null,
    status: input.status ?? 'completed',
    summary: clipped === '' ? '(no summary text)' : clipped,
  }
}
