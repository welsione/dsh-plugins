import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import {
  collectOpenCodeGoKeys,
  looksLikeKeyFailure,
  parseCliArgs,
  redactSecrets,
  resolveChannelVersions,
  selectPendingVersions,
  tail,
  writeState,
} from './lib.mjs'
import { engineRangeForTarget, prepareVersion, rangeAccepts } from './prepare.mjs'
import {
  COMPAT_PATH,
  candidateVersionsForEntries,
  finalizeCompat,
  readCompat,
  seedEntriesFromRange,
  splitRanges,
} from './compat.mjs'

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

    const result = prepareVersion({
      targetVersion: '0.4.0-alpha.1',
      repoRoot: root,
      compat: { schemaVersion: 1, plugins: {} },
      packument: PACKUMENT,
    })
    assert.deepEqual(result.plugins, ['plugin-a', 'plugin-b', 'plugin-c'])
    assert.deepEqual(result.changes.map((change) => change.plugin), ['plugin-a', 'plugin-c'])
    assert.deepEqual(result.candidates, {
      'plugin-a': ['0.3.0-rc.4', '0.3.0-rc.5', '0.4.0-alpha.1'],
      'plugin-b': ['0.4.0-alpha.1'],
      'plugin-c': ['0.4.0-alpha.1'],
    })

    const a = JSON.parse(readFileSync(path.join(root, 'plugins', 'plugin-a', 'package.json'), 'utf8'))
    assert.equal(a.engines.dsh, '>=0.3.0-rc.4 <0.4.0-0 || >=0.4.0-alpha.1 <0.5.0-0')
    assert.equal(a.engines.node, '>=22')
    assert.equal(a.version, '1.0.0')
    const b = JSON.parse(readFileSync(path.join(root, 'plugins', 'plugin-b', 'package.json'), 'utf8'))
    assert.equal(b.engines.dsh, '>=0.4.0-alpha.1 <0.5.0-0')
    const c = JSON.parse(readFileSync(path.join(root, 'plugins', 'plugin-c', 'package.json'), 'utf8'))
    assert.equal(c.engines.dsh, '>=0.4.0-alpha.1 <0.5.0-0')

    const finalized = finalizeCompat(result.compat, '0.4.0-alpha.1', result.plugins)
    assert.deepEqual(finalized.plugins['plugin-a'].entries, [
      { range: '>=0.3.0-rc.4 <0.4.0-0', verified: ['0.3.0-rc.4', '0.3.0-rc.5'] },
      { range: '>=0.4.0-alpha.1 <0.5.0-0', verified: ['0.4.0-alpha.1'] },
    ])
    assert.deepEqual(finalized.plugins['plugin-b'].entries, [
      { range: '>=0.4.0-alpha.1 <0.5.0-0', verified: ['0.4.0-alpha.1'] },
    ])

    const again = prepareVersion({
      targetVersion: '0.4.0-alpha.1',
      repoRoot: root,
      compat: finalized,
      packument: PACKUMENT,
    })
    assert.deepEqual(again.changes, [])
    assert.ok(again.candidates['plugin-a'].includes('0.3.0-rc.5'))
    assert.ok(again.candidates['plugin-a'].includes('0.4.0-alpha.1'))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('splitRanges keeps every OR clause', () => {
  assert.deepEqual(
    splitRanges('>=0.3.0-rc.5 <0.4.0-0 || >=0.4.0-alpha.1 <0.5.0-0'),
    ['>=0.3.0-rc.5 <0.4.0-0', '>=0.4.0-alpha.1 <0.5.0-0'],
  )
  assert.deepEqual(splitRanges(''), [])
  assert.deepEqual(splitRanges(undefined), [])
})

test('seedEntriesFromRange records the lowest and highest published version per clause', () => {
  const entries = seedEntriesFromRange(
    '>=0.3.0-rc.4 <0.4.0-0 || >=0.4.0-alpha.1 <0.5.0-0',
    PACKUMENT,
  )
  assert.deepEqual(entries, [
    { range: '>=0.3.0-rc.4 <0.4.0-0', verified: ['0.3.0-rc.4', '0.3.0-rc.5'] },
    { range: '>=0.4.0-alpha.1 <0.5.0-0', verified: ['0.4.0-alpha.1'] },
  ])
})

test('candidateVersionsForEntries validates each recorded line plus the target', () => {
  const entries = [
    { range: '>=0.3.0-rc.5 <0.4.0-0', verified: ['0.3.0-rc.5'] },
    { range: '>=0.4.0-alpha.1 <0.5.0-0', verified: ['0.4.0-alpha.1'] },
  ]
  assert.deepEqual(candidateVersionsForEntries(entries, '0.4.0-alpha.1'), ['0.3.0-rc.5', '0.4.0-alpha.1'])
  assert.deepEqual(candidateVersionsForEntries(entries, '0.4.0-alpha.2'), ['0.3.0-rc.5', '0.4.0-alpha.1', '0.4.0-alpha.2'])
  assert.deepEqual(
    candidateVersionsForEntries([{ range: '>=0.4.0-alpha.1 <0.5.0-0', verified: ['0.4.0-alpha.1', '0.4.0-alpha.2'] }], '0.4.0-alpha.3'),
    ['0.4.0-alpha.1', '0.4.0-alpha.2', '0.4.0-alpha.3'],
  )
})

test('finalizeCompat keeps old lines, records the target and prunes to floor + latest', () => {
  const compat = {
    schemaVersion: 1,
    plugins: {
      plugin: {
        entries: [
          { range: '>=0.3.0-rc.5 <0.4.0-0', verified: ['0.3.0-rc.5'] },
          { range: '>=0.4.0-alpha.1 <0.5.0-0', verified: ['0.4.0-alpha.1'] },
          { range: '>=9.0.0 <10.0.0-0', verified: [] },
        ],
      },
      removed: { entries: [{ range: '>=0.4.0-alpha.1 <0.5.0-0', verified: ['0.4.0-alpha.1'] }] },
    },
  }
  const first = finalizeCompat(compat, '0.4.0-alpha.2', ['plugin'])
  assert.deepEqual(first.plugins.plugin.entries, [
    { range: '>=0.3.0-rc.5 <0.4.0-0', verified: ['0.3.0-rc.5'] },
    { range: '>=0.4.0-alpha.1 <0.5.0-0', verified: ['0.4.0-alpha.1', '0.4.0-alpha.2'] },
  ])
  const second = finalizeCompat(first, '0.4.0-alpha.3', ['plugin'])
  assert.deepEqual(second.plugins.plugin.entries[1].verified, ['0.4.0-alpha.1', '0.4.0-alpha.3'])
})

test('repository compat.json records both DSH 0.3 and 0.4 lines for antigravity', () => {
  const compat = readCompat(COMPAT_PATH)
  const entries = compat.plugins['dsh-subagent-antigravity'].entries
  assert.ok(entries.length >= 2)
  assert.ok(entries.some((entry) => rangeAccepts(entry.range, '0.3.0-rc.5')))
  assert.ok(entries.some((entry) => rangeAccepts(entry.range, '0.4.0-alpha.1')))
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

test('collectOpenCodeGoKeys reads single, numbered and grouped env vars in order', () => {
  const keys = collectOpenCodeGoKeys({
    OPENCODE_GO_API_KEY_2: 'key-two',
    OPENCODE_GO_API_KEY_1: 'key-one',
    OPENCODE_GO_API_KEY: 'key-single',
    OPENCODE_GO_API_KEYS: 'key-a,key-b\nkey-c',
    DEEPSEEK_API_KEY: 'ignored',
  })
  assert.deepEqual(keys, ['key-single', 'key-one', 'key-two', 'key-a', 'key-b', 'key-c'])
  assert.deepEqual(collectOpenCodeGoKeys({}), [])
  assert.deepEqual(collectOpenCodeGoKeys({ OPENCODE_GO_API_KEY: 'same', OPENCODE_GO_API_KEYS: 'same, other' }), ['same', 'other'])
})

test('looksLikeKeyFailure recognizes quota, balance and auth failures only', () => {
  assert.equal(looksLikeKeyFailure('dsh: INVALID_REQUEST: 402: {"message":"Your OpenCode Go limit is used up. ... balance is empty."}'), true)
  assert.equal(looksLikeKeyFailure('dsh: QUOTA: 429: OpenCode Go usage limit reached (monthly, resets in 15d)'), true)
  assert.equal(looksLikeKeyFailure('Error: rate limit exceeded'), true)
  assert.equal(looksLikeKeyFailure('401 Unauthorized: invalid api key'), true)
  assert.equal(looksLikeKeyFailure('Error: Cannot find module ./missing.js'), false)
  assert.equal(looksLikeKeyFailure('AssertionError: expected 402 to equal 403'), false)
  assert.equal(looksLikeKeyFailure(''), false)
})

test('redactSecrets removes known key values before logging', () => {
  assert.equal(redactSecrets('token sk-abc123456 rejected', ['sk-abc123456']), 'token <redacted-key> rejected')
  assert.equal(redactSecrets('short abc kept', ['abc']), 'short abc kept')
  assert.equal(redactSecrets('no secrets here', ['sk-abc123456']), 'no secrets here')
})

test('OpenCode Go patch targets the direct API, model and env key', () => {
  const patch = readFileSync(new URL('./opencode-go.patch.yml', import.meta.url), 'utf8')
  assert.match(patch, /baseURL: https:\/\/opencode\.ai\/inference\/go\/openai\/v1/)
  assert.match(patch, /apiKeyEnv: OPENCODE_GO_API_KEY/)
  assert.match(patch, /model: deepseek-v4\.1-flash/)
  assert.doesNotMatch(patch, /sk-[A-Za-z0-9]{8,}|oc_[A-Za-z0-9_-]{8,}/)
})
