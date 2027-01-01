/**
 * Small synchronous advisory file lock used by the router state and usage
 * ledger. It relies on exclusive create and stale-lock recovery rather than
 * an external dependency. The lock file is owner-only.
 *
 * @module dsh-subagent-router/file-lock
 */

import { closeSync, mkdirSync, openSync, readFileSync, rmSync, statSync, writeSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { dirname } from 'node:path'

const SLEEP_CELL = new Int32Array(new SharedArrayBuffer(4))

function sleepSync(ms) {
  Atomics.wait(SLEEP_CELL, 0, 0, ms)
}

function pidAlive(pid) {
  if (typeof pid !== 'number' || !Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error?.code === 'EPERM'
  }
}

function readLock(lockFile) {
  try {
    const raw = readFileSync(lockFile, 'utf8')
    return { raw, info: JSON.parse(raw) }
  } catch {
    return undefined
  }
}

/**
 * Run `fn` while holding an exclusive lock at `lockFile`.
 *
 * @template T
 * @param {string} lockFile - absolute lock file path.
 * @param {() => T} fn - synchronous critical section.
 * @param {{ timeoutMs?: number, staleMs?: number, pollMs?: number }} [options]
 * @returns {T}
 */
export function withFileLockSync(lockFile, fn, options = {}) {
  const timeoutMs = options.timeoutMs ?? 5000
  const staleMs = options.staleMs ?? 30000
  const pollMs = options.pollMs ?? 15
  mkdirSync(dirname(lockFile), { recursive: true, mode: 0o700 })
  const token = process.pid + '-' + Date.now() + '-' + randomUUID()
  const startedAt = Date.now()
  let acquired = false
  while (!acquired) {
    try {
      const fd = openSync(lockFile, 'wx', 0o600)
      try {
        writeSync(fd, JSON.stringify({ pid: process.pid, token, startedAt: Date.now() }))
      } finally {
        closeSync(fd)
      }
      acquired = true
      break
    } catch (error) {
      if (error?.code !== 'EEXIST') throw error
      const current = readLock(lockFile)
      try {
        const age = Date.now() - statSync(lockFile).mtimeMs
        const ownerPid = current?.info?.pid
        if (age > staleMs && !pidAlive(ownerPid)) {
          const again = readLock(lockFile)
          if (again?.raw === current?.raw) rmSync(lockFile, { force: true })
          continue
        }
      } catch { /* another process released or replaced the lock */ }
      if (Date.now() - startedAt >= timeoutMs) {
        const timeout = new Error('等待文件锁超时：' + lockFile)
        timeout.code = 'LOCK_TIMEOUT'
        throw timeout
      }
      sleepSync(pollMs)
    }
  }
  try {
    return fn()
  } finally {
    const current = readLock(lockFile)
    if (current?.info?.token === token) {
      try { rmSync(lockFile, { force: true }) } catch { /* best effort */ }
    }
  }
}
