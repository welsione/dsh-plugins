/**
 * Crash-safe file replacement: write a sibling temp file, fsync, then rename.
 *
 * @module dsh-bot/atomic-write
 */

import { chmodSync, closeSync, fsyncSync, mkdirSync, openSync, renameSync, rmSync, writeSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { dirname } from 'node:path'

/**
 * @param {string} file
 * @param {string} contents
 * @param {{ mode?: number }} [options]
 */
export function atomicWriteFileSync(file, contents, options = {}) {
  const mode = options.mode ?? 0o600
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  const temp = file + '.' + process.pid + '.' + randomUUID() + '.tmp'
  const fd = openSync(temp, 'w', mode)
  try {
    writeSync(fd, contents)
    fsyncSync(fd)
  } finally {
    closeSync(fd)
  }
  try {
    chmodSync(temp, mode)
    renameSync(temp, file)
  } catch (error) {
    try { rmSync(temp, { force: true }) } catch { /* best effort */ }
    throw error
  }
}
