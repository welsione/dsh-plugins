#!/usr/bin/env node
/**
 * Deterministic, pre-agent upgrade step.
 *
 * For every plugin under plugins/, make its `engines.dsh` range accept the
 * target DSH version. When the current range already accepts the target
 * nothing changes; otherwise the range becomes `>=<target> <<next minor>.0-0`
 * (or the next major for >=1.0.0), matching the repo's convention that a DSH
 * 0.x minor line is a compatibility boundary.
 *
 * Usage:
 *   node scripts/dsh-upgrade/prepare.mjs --version <target> [--root <repo>] [--json]
 */
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import semver from 'semver'
import { REPO_ROOT, discoverPlugins, isMain, parseCliArgs } from './lib.mjs'

/**
 * Compute the engines.dsh range used when a plugin must be opened up to a
 * target release. DSH is pre-1.0: each 0.x minor is treated as its own
 * compatibility line, so the upper bound excludes the next minor (e.g.
 * target 0.4.0-alpha.1 -> ">=0.4.0-alpha.1 <0.5.0-0").
 */
export function engineRangeForTarget(targetVersion) {
  const parsed = semver.parse(targetVersion)
  if (!parsed) throw new Error(`not a valid semver version: ${targetVersion}`)
  const upper = parsed.major === 0 ? `0.${parsed.minor + 1}.0-0` : `${parsed.major + 1}.0.0-0`
  return `>=${targetVersion} <${upper}`
}

/** Whether an engines.dsh range accepts the target version. */
export function rangeAccepts(range, targetVersion) {
  if (typeof range !== 'string' || semver.validRange(range) === null) return false
  return semver.satisfies(targetVersion, range)
}

/**
 * Apply deterministic manifest changes for `targetVersion`.
 * Returns the list of changes made and the plugins discovered.
 */
export function prepareVersion({ targetVersion, repoRoot = REPO_ROOT } = {}) {
  if (!semver.valid(targetVersion)) throw new Error(`invalid target version: ${targetVersion}`)
  const plugins = discoverPlugins(repoRoot)
  const changes = []
  for (const plugin of plugins) {
    const manifest = JSON.parse(readFileSync(plugin.manifestPath, 'utf8'))
    const current = manifest.engines?.dsh
    if (rangeAccepts(current, targetVersion)) continue
    const next = engineRangeForTarget(targetVersion)
    manifest.engines = { ...(manifest.engines ?? {}), dsh: next }
    writeFileSync(plugin.manifestPath, `${JSON.stringify(manifest, null, 2)}\n`)
    changes.push({ plugin: plugin.name, path: path.relative(repoRoot, plugin.manifestPath), from: current ?? null, to: next })
  }
  return { targetVersion, plugins: plugins.map((plugin) => plugin.name), changes }
}

async function main() {
  const options = parseCliArgs(process.argv.slice(2), {
    version: '',
    root: REPO_ROOT,
    json: { type: 'boolean', default: false },
  })
  if (!options.version) throw new Error('missing required --version <target>')
  const result = prepareVersion({ targetVersion: options.version, repoRoot: path.resolve(options.root) })
  if (options.json) {
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`)
    return
  }
  if (result.changes.length === 0) {
    console.log(`[dsh-upgrade] plugins already accept DSH ${result.targetVersion}; no manifest changes`)
    return
  }
  for (const change of result.changes) {
    console.log(`[dsh-upgrade] ${change.plugin}: engines.dsh ${change.from ?? '(none)'} -> ${change.to}`)
  }
}

if (isMain(import.meta.url)) {
  main().catch((error) => {
    console.error(`[dsh-upgrade] prepare failed: ${error instanceof Error ? error.message : String(error)}`)
    process.exitCode = 1
  })
}
