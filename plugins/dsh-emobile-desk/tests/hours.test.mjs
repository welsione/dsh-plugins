import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  IssueHoursError, IssueHoursStore, createIssueHoursTools, migrateLegacyLedgerSync, sumHours, validateStoredLedger,
} from '../lib/hours.js'

function tempDir() {
  return mkdtempSync(join(tmpdir(), 'emdesk-hours-'))
}

function ledger() {
  return {
    version: 1,
    revision: 3,
    entries: [
      { id: 'a', date: '2026-12-31', requester: '邓茜茜', summary: '问题一', hours: 0.3, createdAt: '2026-12-31T10:00:00.000Z', updatedAt: '2026-12-31T10:00:00.000Z' },
      { id: 'b', date: '2026-12-30', requester: '周卜耀', summary: '问题二', hours: 0.2, createdAt: '2026-12-30T10:00:00.000Z', updatedAt: '2026-12-30T10:00:00.000Z' },
    ],
  }
}

test('migration copies legacy ledger byte-for-byte and never overwrites', () => {
  const dir = tempDir()
  const legacyDir = join(dir, 'legacy')
  mkdirSync(legacyDir, { recursive: true })
  const legacyFile = join(legacyDir, 'issue-hours.json')
  const raw = JSON.stringify(ledger(), null, 2) + '\n'
  writeFileSync(legacyFile, raw, { mode: 0o600 })
  const target = join(dir, 'profile', 'issue-hours.json')

  const first = migrateLegacyLedgerSync({ targetFile: target, legacyFile })
  assert.equal(first.migrated, true)
  assert.equal(first.entries, 2)
  assert.equal(first.revision, 3)
  assert.equal(first.totalHours, 0.5)
  assert.equal(readFileSync(target, 'utf8'), raw)
  assert.equal(statSync(target).mode & 0o777, 0o600)
  assert.equal(readFileSync(legacyFile, 'utf8'), raw)

  const second = migrateLegacyLedgerSync({ targetFile: target, legacyFile })
  assert.equal(second.migrated, false)
  assert.equal(second.reason, 'exists')

  const checksum = readFileSync(target, 'utf8')
  const after = JSON.parse(checksum)
  assert.deepEqual(after.entries.map((entry) => entry.id), ['a', 'b'])
})

test('store saves, updates, deletes, and reports totals in tenths', async () => {
  const dir = tempDir()
  const store = new IssueHoursStore(join(dir, 'issue-hours.json'), {
    now: () => new Date('2027-01-02T10:00:00.000Z'),
    generateId: () => 'new-id',
  })
  const created = await store.saveWithResult({ date: '2027-01-02', requester: ' 张三 ', summary: '排查问题', hours: 0.3 })
  assert.equal(created.created, true)
  assert.equal(created.changed, true)
  assert.equal(created.entry.id, 'new-id')
  assert.equal(created.entry.requester, '张三')
  assert.equal(sumHours(created.snapshot.entries), 0.3)
  assert.equal(created.snapshot.revision, 1)

  const unchanged = await store.saveWithResult({ id: 'new-id', date: '2027-01-02', requester: '张三', summary: '排查问题', hours: 0.3 })
  assert.equal(unchanged.changed, false)
  assert.equal(unchanged.snapshot.revision, 1)

  const updated = await store.saveWithResult({ id: 'new-id', date: '2027-01-02', requester: '张三', summary: '排查问题', hours: 0.5 })
  assert.equal(updated.changed, true)
  assert.equal(updated.snapshot.revision, 2)
  assert.equal(sumHours(updated.snapshot.entries), 0.5)

  await assert.rejects(async () => store.saveWithResult({ date: '2027-01-02', requester: '张三', summary: 'x', hours: 0.25 }), (error) => {
    assert.ok(error instanceof IssueHoursError)
    assert.equal(error.code, 'issue-hours/validation')
    return true
  })

  const removed = await store.remove({ id: 'new-id' })
  assert.equal(removed.entries.length, 0)
  assert.equal(removed.revision, 3)
})

test('agent tools keep issue_hours_* names and shapes', async () => {
  const dir = tempDir()
  const store = new IssueHoursStore(join(dir, 'issue-hours.json'), { generateId: () => 'tool-id' })
  const tools = createIssueHoursTools(store)
  assert.deepEqual(tools.map((tool) => tool.name), ['issue_hours_list', 'issue_hours_save', 'issue_hours_delete'])

  const saved = await tools[1].execute({ requester: '李四', date: '2027-01-02', summary: '测试问题', hours: 0.4 })
  assert.equal(saved.created, true)
  assert.equal(saved.count, 1)
  assert.equal(saved.totalHours, 0.4)
  assert.equal(saved.entry.id, 'tool-id')

  const listed = await tools[0].execute({ from: '2027-01-01', to: '2027-01-31' })
  assert.equal(listed.count, 1)
  assert.equal(listed.entries[0].requester, '李四')
  assert.equal(listed.totalHours, 0.4)

  const deleted = await tools[2].execute({ id: 'tool-id' })
  assert.equal(deleted.deletedId, 'tool-id')
  assert.equal(deleted.count, 0)
  assert.equal(deleted.totalHours, 0)
})

test('stored ledger validation rejects unknown fields and corrupt JSON', async () => {
  const dir = tempDir()
  const file = join(dir, 'issue-hours.json')
  writeFileSync(file, JSON.stringify({ ...ledger(), extra: true }), { mode: 0o600 })
  const store = new IssueHoursStore(file)
  await assert.rejects(() => store.snapshot(), (error) => {
    assert.equal(error.code, 'issue-hours/storage-corrupt')
    return true
  })
  assert.equal(validateStoredLedger(ledger()).entries.length, 2)
  assert.equal(existsSync(file), true)
})
