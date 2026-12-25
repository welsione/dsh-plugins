import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import {
  parseCliArgs,
  resolveChannelVersions,
  selectPendingVersions,
  tail,
  writeState,
} from './lib.mjs'
import { engineRangeForTarget, prepareVersion, rangeAccepts } from './prepare.mjs'

const PACKUMENT = {
  'dist-tags': { latest: '0.3.0-rc.4', next: '0.3.0-rc.5', alpha: '0.4.0-alpha.1' },
  versions: {
    '0.3.0-rc.4': {},
    '0.3.0-rc.5': {},
    '0.4.0-alpha.1': {},
  },
}

test('engineRangeForTarget uses the next 0.x minor as the upper bound', () => {
  assert.equal(engineRangeForTarget('0.4.0-alpha.1'), '>=0.4.0-alpha.1 <0.5.0-0')
  assert.equal(engineRangeForTarget('0.3.0-rc.5'), '>=0.3.0-rc.5 <0.4.0-0')
  assert.equal(engineRangeForTarget('0.3.0'), '>=0.3.0 <0.4.0-0')
  assert.equal(engineRangeForTarget('1.2.3'), '>=1.2.3 <2.0.0-0')
  assert.throws(() => engineRangeForTarget('not-a-version'))
})

test('rangeAccepts treats prerelease bounds explicitly', () => {
  assert.equal(rangeAccepts('>=0.3.0-rc.4 <0.4.0-0', '0.3.0-rc.5'), true)
  assert.equal(rangeAccepts('>=0.3.0-rc.4 <0.4.0-0', '0.4.0-alpha.1'), false)
  assert.equal(rangeAccepts('>=0.4.0-alpha.1 <0.5.0-0', '0.4.0-alpha.1'), true)
  assert.equal(rangeAccepts('>=0.4.0-alpha.1 <0.5.0-0', '0.5.0-alpha.1'), false)
  assert.equal(rangeAccepts(undefined, '0.4.0-alpha.1'), false)
  assert.equal(rangeAccepts('not a range', '0.4.0-alpha.1'), false)
})

test('resolveChannelVersions maps only configured and present dist-tags', () => {
  const channels = resolveChannelVersions({ channels: ['latest', 'next', 'alpha', 'beta'] }, PACKUMENT)
  assert.deepEqual(channels, { latest: '0.3.0-rc.4', next: '0.3.0-rc.5', alpha: '0.4.0-alpha.1' })
})

test('selectPendingVersions collects unseen channel versions in ascending order', () => {
  const state = { channels: ['latest', 'next', 'alpha'], processed: ['0.3.0-rc.4'] }
  assert.deepEqual(selectPendingVersions(state, PACKUMENT), ['0.3.0-rc.5', '0.4.0-alpha.1'])
  assert.deepEqual(selectPendingVersions(state, PACKUMENT, { skip: ['0.3.0-rc.5'] }), ['0.4.0-alpha.1'])
  assert.deepEqual(selectPendingVersions({ ...state, processed: ['0.3.0-rc.4', '0.3.0-rc.5', '0.4.0-alpha.1'] }, PACKUMENT), [])
})

test('selectPendingVersions deduplicates versions shared by channels', () => {
  const state = { channels: ['latest', 'next', 'alpha'], processed: [] }
  const packument = {
    'dist-tags': { latest: '0.3.0-rc.5', next: '0.3.0-rc.5', alpha: '0.4.0-alpha.1' },
    versions: { '0.3.0-rc.5': {}, '0.4.0-alpha.1': {} },
  }
  assert.deepEqual(selectPendingVersions(state, packument), ['0.3.0-rc.5', '0.4.0-alpha.1'])
})

test('an explicit target bypasses processed and skip, but must be published', () => {
  const state = { channels: ['latest'], processed: ['0.4.0-alpha.1'] }
  assert.deepEqual(selectPendingVersions(state, PACKUMENT, { target: '0.4.0-alpha.1', skip: ['0.4.0-alpha.1'] }), ['0.4.0-alpha.1'])
  assert.throws(() => selectPendingVersions(state, PACKUMENT, { target: '9.9.9' }), /not published/)
})

test('prepareVersion opens engines.dsh only where the target is not accepted', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'dsh-upgrade-prepare-'))
  try {
    const makePlugin = (name, pkg) => {
      const dir = path.join(root, 'plugins', name)
      mkdirSync(dir, { recursive: true })
      writeFileSync(path.join(dir, 'package.json'), `${JSON.stringify(pkg, null, 2)}\n`)
    }
    makePlugin('plugin-a', {
      name: 'plugin-a',
      version: '1.0.0',
      engines: { node: '>=22', dsh: '>=0.3.0-rc.4 <0.4.0-0' },
      dsh: { bundle: { patch: './cordis.patch.yml' } },
    })
    makePlugin('plugin-b', {
      name: 'plugin-b',
      engines: { dsh: '>=0.4.0-alpha.1 <0.5.0-0' },
      dsh: { bundle: { patch: './cordis.patch.yml' } },
    })
    makePlugin('plugin-c', {
      name: 'plugin-c',
      dsh: { bundle: { patch: './cordis.patch.yml' } },
    })
    mkdirSync(path.join(root, 'plugins', 'not-a-plugin'), { recursive: true })
    writeFileSync(path.join(root, 'plugins', 'not-a-plugin', 'package.json'), '{"name":"not-a-plugin"}\n')

    const result = prepareVersion({ targetVersion: '0.4.0-alpha.1', repoRoot: root })
    assert.deepEqual(result.plugins, ['plugin-a', 'plugin-b', 'plugin-c'])
    assert.deepEqual(result.changes.map((change) => change.plugin), ['plugin-a', 'plugin-c'])

    const a = JSON.parse(readFileSync(path.join(root, 'plugins', 'plugin-a', 'package.json'), 'utf8'))
    assert.equal(a.engines.dsh, '>=0.4.0-alpha.1 <0.5.0-0')
    assert.equal(a.engines.node, '>=22')
    assert.equal(a.version, '1.0.0')
    const b = JSON.parse(readFileSync(path.join(root, 'plugins', 'plugin-b', 'package.json'), 'utf8'))
    assert.equal(b.engines.dsh, '>=0.4.0-alpha.1 <0.5.0-0')
    const c = JSON.parse(readFileSync(path.join(root, 'plugins', 'plugin-c', 'package.json'), 'utf8'))
    assert.equal(c.engines.dsh, '>=0.4.0-alpha.1 <0.5.0-0')

    const again = prepareVersion({ targetVersion: '0.4.0-alpha.1', repoRoot: root })
    assert.deepEqual(again.changes, [])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('writeState sorts processed versions, deduplicates and keeps only canonical fields', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'dsh-upgrade-state-'))
  try {
    const statePath = path.join(dir, 'state.json')
    writeState({
      schemaVersion: 1,
      channels: ['latest', 'next', 'alpha'],
      processed: ['0.4.0-alpha.1', '0.3.0-rc.5', '0.3.0-rc.5', '0.3.0-rc.4'],
      agentDshVersion: '0.3.0-rc.5',
      junk: 'dropped',
    }, statePath)
    const parsed = JSON.parse(readFileSync(statePath, 'utf8'))
    assert.deepEqual(parsed, {
      schemaVersion: 1,
      channels: ['latest', 'next', 'alpha'],
      processed: ['0.3.0-rc.4', '0.3.0-rc.5', '0.4.0-alpha.1'],
      agentDshVersion: '0.3.0-rc.5',
    })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('tail keeps the last lines and bounded characters', () => {
  assert.equal(tail('a\nb\nc\n', 2), 'b\nc')
  assert.equal(tail('abcdef', 10, 3), 'def')
  assert.equal(tail('', 10), '')
})

test('parseCliArgs handles kebab-case flags, lists and booleans', () => {
  const options = parseCliArgs(['--dry-run', '--target', '0.4.0-alpha.1', '--skip', 'a,b', '--skip=c', '--github-output'], {
    dryRun: { type: 'boolean', default: false },
    target: '',
    skip: { type: 'list', default: [] },
    githubOutput: { type: 'boolean', default: false },
  })
  assert.equal(options.dryRun, true)
  assert.equal(options.target, '0.4.0-alpha.1')
  assert.deepEqual(options.skip, ['a', 'b', 'c'])
  assert.equal(options.githubOutput, true)
})
