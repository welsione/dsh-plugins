import test from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
    INSTALL_HINT,
    executableNames,
    isExecutableFile,
    resolvePiCommand,
    searchDirectories,
} from '../lib/resolve.js'

/** Create a temp root used as a fake home or PATH directory. */
function temporaryRoot(label) {
    return mkdtempSync(join(tmpdir(), `dsh-pi-resolve-${label}-`))
}

/** Create an executable stub named `name` inside `dir`. */
function executableStub(dir, name) {
    mkdirSync(dir, { recursive: true })
    const path = join(dir, name)
    writeFileSync(path, '#!/bin/sh\nexit 0\n')
    chmodSync(path, 0o755)
    return path
}

test('platform-specific executable names', () => {
    assert.deepEqual(executableNames('darwin'), ['pi'])
    assert.deepEqual(executableNames('linux'), ['pi'])
    assert.deepEqual(executableNames('win32'), ['pi.exe', 'pi.cmd', 'pi.bat', 'pi'])
})

test('searchDirectories is PATH first, then ~/.local/bin, deduplicated', () => {
    const home = '/Users/example'
    const dirs = searchDirectories({ env: { PATH: '/usr/bin:/bin:/usr/bin' }, home })
    assert.equal(dirs[0], '/usr/bin')
    assert.equal(dirs.includes(join(home, '.local', 'bin')), true)
    assert.equal(new Set(dirs).size, dirs.length)
})

test('an absolute configured command is used verbatim', () => {
    const dir = temporaryRoot('absolute')
    const stub = executableStub(dir, 'pi')
    const resolved = resolvePiCommand({ command: stub, env: {}, home: dir, platform: 'darwin' })
    assert.deepEqual(resolved, { ok: true, command: stub, source: 'configured' })
})

test('a missing configured command fails with an actionable error', () => {
    const dir = temporaryRoot('missing')
    const resolved = resolvePiCommand({ command: join(dir, 'nope', 'pi'), env: {}, home: dir, platform: 'darwin' })
    assert.equal(resolved.ok, false)
    assert.match(resolved.error, /configured command is not an executable file/)
})

test('~ is expanded in a configured command', () => {
    const home = temporaryRoot('tilde')
    const stub = executableStub(join(home, '.local', 'bin'), 'pi')
    const resolved = resolvePiCommand({ command: '~/.local/bin/pi', env: {}, home, platform: 'darwin' })
    assert.equal(resolved.ok, true)
    assert.equal(resolved.command, stub)
})

test('PATH lookup finds the CLI', () => {
    const dir = temporaryRoot('path')
    const bin = join(dir, 'bin')
    const stub = executableStub(bin, 'pi')
    const resolved = resolvePiCommand({ env: { PATH: `${bin}:/usr/bin` }, home: join(dir, 'home'), platform: 'darwin' })
    assert.deepEqual(resolved, { ok: true, command: stub, source: 'path' })
})

test('the fallback search finds ~/.local/bin when the host PATH does not include it', () => {
    const home = temporaryRoot('fallback')
    const stub = executableStub(join(home, '.local', 'bin'), 'pi')
    const resolved = resolvePiCommand({ env: { PATH: '/usr/bin:/bin' }, home, platform: 'darwin' })
    assert.deepEqual(resolved, { ok: true, command: stub, source: 'search' })
})

test('a bare configured name is resolved through the search space', () => {
    const dir = temporaryRoot('bare')
    const bin = join(dir, 'bin')
    const stub = executableStub(bin, 'pi')
    const resolved = resolvePiCommand({ command: 'pi', env: { PATH: bin }, home: join(dir, 'home'), platform: 'darwin' })
    assert.deepEqual(resolved, { ok: true, command: stub, source: 'configured' })
})

test('a configured custom basename is looked up verbatim', () => {
    const dir = temporaryRoot('custom-name')
    const bin = join(dir, 'bin')
    const stub = executableStub(bin, 'pi-nightly')
    const resolved = resolvePiCommand({ command: 'pi-nightly', env: { PATH: bin }, home: join(dir, 'home'), platform: 'darwin' })
    assert.deepEqual(resolved, { ok: true, command: stub, source: 'configured' })
})

test('not finding the CLI produces the official install hint', () => {
    const dir = temporaryRoot('nothing')
    // Use a probe that reports no executable so the real /usr/local/bin/pi does not satisfy the search.
    const resolved = resolvePiCommand({ env: { PATH: '/usr/bin:/bin' }, home: dir, platform: 'darwin', probe: () => false })
    assert.equal(resolved.ok, false)
    assert.match(resolved.error, /pi CLI \(pi\) was not found/)
    assert.equal(INSTALL_HINT, 'https://pi.dev')
    assert.equal(resolved.error.includes(INSTALL_HINT), true)
})

test('windows candidate names are honoured', () => {
    const dir = temporaryRoot('win')
    const bin = join(dir, 'bin')
    const stub = executableStub(bin, 'pi.exe')
    const resolved = resolvePiCommand({ env: { PATH: bin }, home: join(dir, 'home'), platform: 'win32' })
    assert.equal(resolved.ok, true)
    assert.equal(resolved.command, stub)
})

test('isExecutableFile rejects directories, missing and non-executable files', () => {
    const dir = temporaryRoot('probe')
    assert.equal(isExecutableFile(dir, { platform: 'darwin' }), false)
    assert.equal(isExecutableFile(join(dir, 'nope'), { platform: 'darwin' }), false)
    const plain = join(dir, 'pi')
    writeFileSync(plain, 'not executable')
    chmodSync(plain, 0o644)
    assert.equal(isExecutableFile(plain, { platform: 'darwin' }), false)
    const stub = executableStub(dir, 'pi')
    assert.equal(isExecutableFile(stub, { platform: 'darwin' }), true)
})
