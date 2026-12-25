#!/usr/bin/env node
/**
 * Runtime validation of this repo's plugins against an installed DSH CLI.
 *
 * For every plugin under plugins/ (or a filtered subset):
 *   1. verify the plugin's engines.dsh accepts the target DSH version
 *   2. npm pack the plugin into a throwaway directory
 *   3. install that tarball into a throwaway DSH_HOME with
 *      `dsh plugin --profile web add <tarball>`
 *   4. verify the bundle is listed in the profile and its layer appears in
 *      `dsh --profile web --dump-config`
 *   5. boot the web profile on a random port and require it to stay alive for
 *      `--boot-seconds` (process did not crash while loading/applying the plugin)
 *   6. clean up the throwaway DSH_HOME/tarball
 *
 * Usage:
 *   node scripts/dsh-upgrade/validate.mjs --version <target> [--dsh <path>]
 *     [--root <repo>] [--profile web] [--boot-seconds 12]
 *     [--only plugin-a,plugin-b] [--keep] [--json]
 */
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import http from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import semver from 'semver'
import { REPO_ROOT, discoverPlugins, exec, isMain, parseCliArgs, resolveExecutable, tail } from './lib.mjs'

function readProfileBundles(home, profile) {
  try {
    const manifest = JSON.parse(readFileSync(path.join(home, 'profiles', profile, 'package.json'), 'utf8'))
    return Array.isArray(manifest?.dsh?.profile?.bundles) ? manifest.dsh.profile.bundles : null
  } catch {
    return null
  }
}

function httpProbe(port, tries = 8, delayMs = 500) {
  return new Promise((resolve) => {
    let attempt = 0
    const step = () => {
      if (attempt >= tries) return resolve(null)
      attempt += 1
      const req = http.get({ host: '127.0.0.1', port, path: '/', timeout: 1500 }, (res) => {
        res.resume()
        resolve(res.statusCode ?? 0)
      })
      req.on('timeout', () => {
        req.destroy()
        setTimeout(step, delayMs)
      })
      req.on('error', () => setTimeout(step, delayMs))
    }
    step()
  })
}

function waitForExit(child, ms) {
  return new Promise((resolve) => {
    let settled = false
    const done = (value) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(value)
    }
    const timer = setTimeout(() => done({ timedOut: true }), ms)
    child.once('exit', (code, signal) => done({ timedOut: false, code, signal }))
    child.once('error', (error) => done({ timedOut: false, code: null, signal: null, error }))
  })
}

async function stopChild(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return
  child.kill('SIGTERM')
  const info = await waitForExit(child, 5000)
  if (info.timedOut && child.exitCode === null && child.signalCode === null) {
    try {
      child.kill('SIGKILL')
    } catch {
      /* already gone */
    }
    await waitForExit(child, 2000)
  }
}

/**
 * Validate one plugin. Returns a structured result; never throws for a failed
 * check (unexpected exceptions are converted into a failed check by caller).
 */
async function validatePlugin(plugin, { dshBin, targetVersion, root, profile, bootSeconds, keep }) {
  const tempRoot = mkdtempSync(path.join(tmpdir(), 'dsh-upgrade-validate-'))
  const home = path.join(tempRoot, 'home')
  const stage = path.join(tempRoot, 'pack')
  mkdirSync(home, { recursive: true })
  mkdirSync(stage, { recursive: true })
  const checks = []
  const add = (name, ok, detail, evidence) => checks.push({ name, ok: Boolean(ok), detail, ...(evidence ? { evidence: tail(evidence, 30, 6000) } : {}) })
  const env = {
    ...process.env,
    DSH_HOME: home,
    npm_config_cache: path.join(tempRoot, 'npm-cache'),
    npm_config_loglevel: 'error',
  }
  let child = null
  try {
    const range = plugin.manifest?.engines?.dsh
    const rangeOk = typeof range === 'string' && semver.validRange(range) !== null && semver.satisfies(targetVersion, range)
    add('engines.dsh', rangeOk, `engines.dsh ${JSON.stringify(range ?? null)} ${rangeOk ? 'accepts' : 'does NOT accept'} DSH ${targetVersion}`)
    if (!rangeOk) return { plugin: plugin.name, dir: path.relative(root, plugin.dir), ok: false, checks }

    // 1. Pack the plugin like a real publish/install would.
    const pack = exec('npm', ['pack', '--pack-destination', stage, '--json'], { cwd: plugin.dir, env, timeout: 120000 })
    const tgzList = readdirSync(stage).filter((name) => name.endsWith('.tgz')).sort()
    if (!pack.ok || tgzList.length === 0) {
      add('pack', false, `npm pack failed: ${tail(pack.stderr || pack.stdout, 20, 4000)}`)
      return { plugin: plugin.name, dir: path.relative(root, plugin.dir), ok: false, checks }
    }
    const tgz = path.join(stage, tgzList[tgzList.length - 1])
    add('pack', true, `npm pack -> ${tgzList[tgzList.length - 1]}`)

    // 2. Install into a fresh DSH_HOME via the shipped profile (base + web app).
    const install = exec(dshBin, ['plugin', '--profile', profile, 'add', tgz], { cwd: root, env, timeout: 300000 })
    add('install', install.ok, `dsh plugin --profile ${profile} add <tarball>`, install.stderr || install.stdout)
    if (!install.ok) return { plugin: plugin.name, dir: path.relative(root, plugin.dir), ok: false, checks }

    const bundles = readProfileBundles(home, profile)
    const registered = Array.isArray(bundles) && bundles.includes(plugin.name)
    add('bundle_registered', registered, registered
      ? `dsh.profile.bundles includes ${plugin.name} (${bundles.length} bundles)`
      : `dsh.profile.bundles does not include ${plugin.name}: ${JSON.stringify(bundles)}`)
    if (!registered) return { plugin: plugin.name, dir: path.relative(root, plugin.dir), ok: false, checks }

    // 3. The bundle layer must be composed into the profile — not merely listed.
    const dump = exec(dshBin, ['--profile', profile, '--dump-config'], { cwd: root, env, timeout: 120000 })
    const layerOk = dump.ok && dump.stdout.includes(plugin.name)
    add('config_layer', layerOk, layerOk
      ? `--dump-config contains the ${plugin.name} layer`
      : `--dump-config does not contain ${plugin.name}`, dump.stderr || (dump.ok ? '' : dump.stdout))
    if (!layerOk) return { plugin: plugin.name, dir: path.relative(root, plugin.dir), ok: false, checks }

    // 4. Boot smoke: the process must stay alive while loading/applying plugins.
    const port = 20000 + Math.floor(Math.random() * 39000)
    let stdout = ''
    let stderr = ''
    child = spawn(dshBin, ['--profile', profile, '--port', String(port), '--no-open'], {
      cwd: root,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    child.stdout.on('data', (data) => {
      if (stdout.length < 262144) stdout += data.toString('utf8')
    })
    child.stderr.on('data', (data) => {
      if (stderr.length < 262144) stderr += data.toString('utf8')
    })
    const exitInfo = await waitForExit(child, bootSeconds * 1000)
    if (!exitInfo.timedOut) {
      add('boot_smoke', false, `web profile exited before ${bootSeconds}s (code=${exitInfo.code} signal=${exitInfo.signal ?? '?'})`, stderr || stdout)
    } else {
      const httpStatus = await httpProbe(port)
      add('boot_smoke', true, `web profile stayed alive for ${bootSeconds}s${httpStatus != null ? ` (HTTP ${httpStatus}@${port})` : ''}`, stderr && !httpStatus ? stderr : '')
    }
    await stopChild(child)
    child = null

    const ok = checks.every((check) => check.ok)
    return { plugin: plugin.name, dir: path.relative(root, plugin.dir), ok, checks }
  } finally {
    await stopChild(child)
    if (!keep) rmSync(tempRoot, { recursive: true, force: true })
    else checks.push({ name: 'cleanup.kept', ok: true, detail: `kept ${tempRoot}` })
  }
}

/** Validate all selected plugins; returns a JSON-serializable report. */
export async function validate({ targetVersion, dshBin = 'dsh', root = REPO_ROOT, profile = 'web', bootSeconds = 12, only = [], keep = false } = {}) {
  const report = { ok: false, targetVersion, profile, dsh: {}, results: [] }
  const resolved = resolveExecutable(dshBin)
  if (!resolved) {
    report.error = `dsh executable not found: ${dshBin}`
    return report
  }
  report.dsh.bin = resolved
  const version = exec(resolved, ['--version'], { timeout: 30000 })
  report.dsh.version = version.stdout.trim().split(/\r?\n/)[0] ?? ''
  if (!version.ok) {
    report.error = `dsh --version failed: ${tail(version.stderr || version.stdout, 10, 2000)}`
    return report
  }
  if (targetVersion && report.dsh.version !== targetVersion) {
    report.error = `dsh --version is ${JSON.stringify(report.dsh.version)}, expected ${JSON.stringify(targetVersion)}`
    return report
  }
  report.targetVersion = targetVersion || report.dsh.version
  let plugins = discoverPlugins(root)
  if (only.length > 0) plugins = plugins.filter((plugin) => only.includes(plugin.name))
  if (plugins.length === 0) {
    report.error = 'no matching plugins found under plugins/'
    return report
  }
  for (const plugin of plugins) {
    try {
      report.results.push(await validatePlugin(plugin, {
        dshBin: resolved,
        targetVersion: report.targetVersion,
        root,
        profile,
        bootSeconds,
        keep,
      }))
    } catch (error) {
      report.results.push({ plugin: plugin.name, ok: false, checks: [{ name: 'internal', ok: false, detail: error instanceof Error ? error.stack || error.message : String(error) }] })
    }
  }
  report.ok = report.results.every((result) => result.ok)
  return report
}

function printReport(report) {
  if (report.error) {
    console.error(`[dsh-upgrade] validate: ${report.error}`)
  } else {
    console.log(`[dsh-upgrade] validate: DSH ${report.dsh.version} (${report.dsh.bin}), profile ${report.profile}`)
  }
  for (const result of report.results) {
    console.log(`  ${result.ok ? 'PASS' : 'FAIL'} ${result.plugin}`)
    for (const check of result.checks) {
      const marker = check.ok ? 'ok  ' : 'FAIL'
      console.log(`    [${marker}] ${check.name}: ${check.detail}`)
      if (!check.ok && check.evidence) {
        for (const line of String(check.evidence).split(/\r?\n/)) console.log(`           ${line}`)
      }
    }
  }
}

async function main() {
  const options = parseCliArgs(process.argv.slice(2), {
    version: '',
    dsh: 'dsh',
    root: REPO_ROOT,
    profile: 'web',
    bootSeconds: '12',
    only: { type: 'list', default: [] },
    keep: { type: 'boolean', default: false },
    json: { type: 'boolean', default: false },
  })
  const bootSeconds = Number(options.bootSeconds)
  if (!Number.isFinite(bootSeconds) || bootSeconds <= 0) throw new Error(`invalid --boot-seconds: ${options.bootSeconds}`)
  const report = await validate({
    targetVersion: options.version || undefined,
    dshBin: options.dsh,
    root: path.resolve(options.root),
    profile: options.profile,
    bootSeconds,
    only: options.only,
    keep: options.keep,
  })
  if (options.json) process.stdout.write(`${JSON.stringify(report, null, 2)}\n`)
  else printReport(report)
  if (!report.ok) process.exitCode = 1
}

if (isMain(import.meta.url)) {
  main().catch((error) => {
    console.error(`[dsh-upgrade] validate failed: ${error instanceof Error ? error.stack || error.message : String(error)}`)
    process.exitCode = 1
  })
}
