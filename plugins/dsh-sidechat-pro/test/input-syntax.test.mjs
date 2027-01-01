import test from 'node:test'
import assert from 'node:assert/strict'
import {
  assertValidSideChatInput,
  hasCanonicalSessionReferenceSyntax,
  parseSideChatInput,
  SideChatInputError,
} from '../lib/input-syntax.js'

function spanOf(text, needle) {
  const start = text.indexOf(needle)
  assert.ok(start >= 0, 'needle exists: ' + needle)
  return { start, end: start + needle.length }
}

test('parses unquoted, quoted, directory and escaped file references', () => {
  const text = '@codex 检查 $src/a.ts 和 $README.md'
  const parsed = parseSideChatInput(text)
  assert.deepEqual(parsed.files.map(file => ({
    path: file.path,
    quoted: file.quoted,
    directory: file.directory,
  })), [
    { path: 'src/a.ts', quoted: false, directory: false },
    { path: 'README.md', quoted: false, directory: false },
  ])
  assert.deepEqual(parsed.mentions, new Set(['codex']))
  assert.equal(parsed.canonicalReferences.length, 0)
  assert.equal(parsed.diagnostics.length, 0)
  assert.equal(parsed.routingText.length, text.length)
  assert.deepEqual(
    { start: parsed.files[0].start, end: parsed.files[0].end },
    spanOf(text, '$src/a.ts'),
  )
  assert.deepEqual(
    { start: parsed.files[1].start, end: parsed.files[1].end },
    spanOf(text, '$README.md'),
  )
  assert.equal(assertValidSideChatInput(parsed), parsed)

  const text2 = '$src/components/ $"docs/a b.md" $"docs/a\\"b.md" @pi'
  const parsed2 = parseSideChatInput(text2)
  assert.deepEqual(parsed2.files.map(file => file.path), ['src/components/', 'docs/a b.md', 'docs/a"b.md'])
  assert.deepEqual(parsed2.files.map(file => file.quoted), [false, true, true])
  assert.deepEqual(parsed2.files.map(file => file.directory), [true, false, false])
  assert.deepEqual(parsed2.mentions, new Set(['pi']))
  assertValidSideChatInput(parsed2)
})

test('protects file ranges and canonical session references from mentions', () => {
  const text = '@pi 看 $"docs/@codex notes.md" @[Main @codex](dsh-session:main-1) @main'
  const parsed = parseSideChatInput(text)
  assert.deepEqual(parsed.mentions, new Set(['pi', 'main']))
  assert.equal(parsed.files.length, 1)
  assert.equal(parsed.files[0].path, 'docs/@codex notes.md')
  assert.equal(parsed.canonicalReferences.length, 1)
  assert.equal(parsed.canonicalReferences[0].sessionId, 'main-1')
  assert.equal(parsed.canonicalReferences[0].raw, '@[Main @codex](dsh-session:main-1)')
  assert.ok(parsed.routingText.includes('@pi'))
  assert.ok(!parsed.routingText.includes('@codex'))
  assert.ok(!parsed.routingText.includes('$"docs'))
  assert.throws(
    () => assertValidSideChatInput(parsed),
    error => error instanceof SideChatInputError && /@会话/.test(error.message),
  )

  const fileOnly = parseSideChatInput('$"docs/@[Main](dsh-session:main-1).md" @codex')
  assert.equal(fileOnly.files[0].path, 'docs/@[Main](dsh-session:main-1).md')
  assert.equal(fileOnly.canonicalReferences.length, 0)
  assert.deepEqual(fileOnly.mentions, new Set(['codex']))
  assertValidSideChatInput(fileOnly)

  const bare = parseSideChatInput('look dsh-session:main-1 @main')
  assert.equal(bare.canonicalReferences.length, 1)
  assert.equal(bare.canonicalReferences[0].sessionId, 'main-1')
  assert.deepEqual(bare.mentions, new Set(['main']))
  assert.throws(() => assertValidSideChatInput(bare), /@会话/)

  assert.equal(hasCanonicalSessionReferenceSyntax('@[Main](dsh-session:main-1)'), true)
  assert.equal(hasCanonicalSessionReferenceSyntax('$"docs/@[Main](dsh-session:main-1).md"'), true)
  assert.equal(hasCanonicalSessionReferenceSyntax('@main'), false)
})

test('requires valid front and back boundaries for @ mentions', () => {
  const cases = [
    ['foo@pi', []],
    ['test@codex.com', []],
    ['src/@pi', []],
    ['@pi.ts', []],
    ['请检查 @pi', ['pi']],
    ['请检查，@pi', ['pi']],
    ['(@pi)', ['pi']],
    ['@pi @codex', ['pi', 'codex']],
    ['@pi, @codex. next', ['pi', 'codex']],
  ]
  for (const [text, expected] of cases) {
    assert.deepEqual([...parseSideChatInput(text).mentions].sort(), expected.slice().sort(), text)
  }
})

test('rejects unclosed or empty file references and ignores incomplete $', () => {
  const incomplete = parseSideChatInput('price $ and $""')
  assert.deepEqual(incomplete.files, [])
  assert.deepEqual(incomplete.diagnostics.map(item => item.code), ['empty-file-reference'])
  assert.throws(() => assertValidSideChatInput(incomplete), /缺少路径/)

  const unclosed = parseSideChatInput('$"docs/@codex notes.md\n@codex next')
  assert.deepEqual(unclosed.files, [])
  assert.equal(unclosed.diagnostics[0].code, 'unclosed-file-reference')
  assert.equal(unclosed.routingText.includes('docs/@codex'), false)
  assert.deepEqual(unclosed.mentions, new Set(['codex']))
  assert.throws(() => assertValidSideChatInput(unclosed), /双引号未闭合/)

  assert.equal(parseSideChatInput('$').diagnostics.length, 0)
  assert.equal(parseSideChatInput('price $').diagnostics.length, 0)
  assert.equal(parseSideChatInput('price $').files.length, 0)
})

test('does not parse $ without a front boundary and trims sentence punctuation', () => {
  assert.deepEqual(parseSideChatInput('abc$src/a.ts').files, [])
  assert.equal(parseSideChatInput('see ($src/a.ts), please').files[0].path, 'src/a.ts')
  assert.equal(parseSideChatInput('check $src/a.ts, please').files[0].path, 'src/a.ts')
  assert.equal(parseSideChatInput('看 $src/a.ts。').files[0].path, 'src/a.ts')
  assert.equal(parseSideChatInput('$src/a.ts').files[0].directory, false)
})
