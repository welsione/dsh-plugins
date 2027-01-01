import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createBotRegistry } from '../lib/registry.js'
import { cleanup, tempDir } from './helpers.mjs'

test('registry creates exactly one root bot and persists it atomically', () => {
  const dir = tempDir()
  try {
    const registry = createBotRegistry({ dataDir: dir, rootWorkspace: join(dir, 'root-ws') })
    const root = registry.ensureRoot()
    assert.equal(root.id, 'root')
    assert.equal(root.tier, 'root')
    assert.equal(registry.ensureRoot().id, 'root')
    assert.equal(registry.list({ tier: 'root' }).length, 1)
    const raw = JSON.parse(readFileSync(join(dir, 'registry.json'), 'utf8'))
    assert.equal(raw.version, 1)
    assert.deepEqual(raw.bots, ['root'])
    assert.equal(existsSync(join(dir, 'bots', 'root', 'bot.json')), true)
    assert.equal(existsSync(root.memoryDir), true)
  } finally {
    cleanup(dir)
  }
})

test('workspace bots are isolated per directory and support CRUD lifecycle', () => {
  const dir = tempDir()
  try {
    const registry = createBotRegistry({ dataDir: dir, rootWorkspace: join(dir, 'root-ws') })
    registry.ensureRoot()
    const alpha = join(dir, 'ws-alpha')
    const beta = join(dir, 'ws-beta')
    const a1 = registry.create({ id: 'alpha-one', name: 'Alpha One', aliases: ['a1', '阿尔法'], workspace: alpha, persona: { themeColor: '#112233' } })
    const a2 = registry.create({ id: 'alpha-two', name: 'Alpha Two', aliases: ['a2'], workspace: alpha })
    const b1 = registry.create({ id: 'beta-one', name: 'Beta One', workspace: beta, syncSummaryToRoot: false })
    assert.equal(registry.list({ workspace: alpha }).length, 2)
    assert.equal(registry.list({ workspace: beta }).length, 1)
    assert.equal(a1.memoryDir === a2.memoryDir, false)
    assert.equal(a1.persona.themeColor, '#112233')
    assert.equal(registry.findByAddress('阿尔法').id, 'alpha-one')
    const updated = registry.update('alpha-one', { name: 'Alpha Prime', aliases: ['prime'] })
    assert.equal(updated.name, 'Alpha Prime')
    registry.setEnabled('beta-one', false)
    assert.equal(registry.get('beta-one').enabled, false)
    registry.setSessionId('alpha-two', 'dshbot-alpha-two-1')
    assert.equal(registry.get('alpha-two').sessionId, 'dshbot-alpha-two-1')
    registry.delete('beta-one')
    assert.equal(registry.list({ workspace: beta }).length, 0)
    assert.throws(() => registry.delete('root'), /cannot be deleted/)
    assert.throws(() => registry.create({ id: 'root', name: 'Other', tier: 'root', workspace: join(dir, 'x') }), /exactly one root/)
    assert.throws(() => registry.create({ id: 'alpha-one', name: 'Dup', workspace: alpha }), /already exists/)
    assert.throws(() => registry.create({ id: 'clash', name: 'Clash', aliases: ['prime'], workspace: alpha }), /already used/)
    assert.equal(b1.syncSummaryToRoot, false)
  } finally {
    cleanup(dir)
  }
})

test('registry reload restores persisted bots and session ids', () => {
  const dir = tempDir()
  try {
    const first = createBotRegistry({ dataDir: dir, rootWorkspace: join(dir, 'root-ws') })
    first.ensureRoot()
    first.create({ id: 'notes', name: 'Notes', workspace: join(dir, 'notes'), aliases: ['n'] })
    first.setSessionId('notes', 'dshbot-notes-restore')
    const second = createBotRegistry({ dataDir: dir, rootWorkspace: join(dir, 'root-ws') })
    assert.equal(second.get('notes').sessionId, 'dshbot-notes-restore')
    assert.equal(second.findByAddress('n').id, 'notes')
    assert.equal(second.getRoot().tier, 'root')
  } finally {
    cleanup(dir)
  }
})
