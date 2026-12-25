#!/usr/bin/env node
/**
 * Deterministic pre-agent compatibility step.
 *
 * For every plugin under plugins/:
 *   - load its compatibility entries from `compat.json` (or seed them from the
 *     range(s) its manifest already declares when the plugin is new);
 *   - if the new target DSH version is not covered by any recorded range,
 *     append the range for the target's DSH line — existing lines are kept;
 *   - write `engines.dsh` as the union of all recorded ranges, never replacing
 *     the older supported lines with only the newest one;
 *   - return the per-plugin DSH version matrix the workflow must validate
 *     (lowest + newest representative of every supported line, plus target).
 *
 * The compatibility registry is only persisted by the orchestrator after all
 * matrix checks pass; this script only updates plugin manifests on disk.
 *
 * Usage:
 *   node scripts/dsh-upgrade/prepare.mjs --version <target> [--root <repo>] [--json]
 */
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import semver from 'semver'
import { REPO_ROOT, discoverPlugins, fetchPackument, isMain, parseCliArgs } from './lib.mjs'
import {
  candidateVersionsForEntries,
  engineRangeForTarget,
  rangeAccepts,
  readCompat,
  seedEntriesFromRange,
} from './compat.mjs'

export { engineRangeForTarget, rangeAccepts } from './compat.mjs'

/**
 * Apply deterministic manifest changes for `targetVersion` using the given
 * compatibility registry. Returns the changes, the planned registry (entries
 * seeded / target line added per plugin) and the validation matrix.
 */
export function prepareVersion({ targetVersion, repoRoot = REPO_ROOT, compat = readCompat(), packument = { versions: {} } } = {}) {
  if (!semver.valid(targetVersion)) throw new Error(`invalid target version: ${targetVersion}`)
  const plugins = discoverPlugins(repoRoot)
  const nextCompat = {
    schemaVersion: 1,
    plugins: Object.fromEntries(Object.entries(compat.plugins ?? {}).map(([name, config]) => [
      name,
      { entries: (config.entries ?? []).map((entry) => ({ range: entry.range, verified: [...entry.verified] })) },
    ])),
  }
  const changes = []
  const candidates = {}
  for (const plugin of plugins) {
    const manifest = JSON.parse(readFileSync(plugin.manifestPath, 'utf8'))
    const currentRange = manifest.engines?.dsh
    const recorded = nextCompat.plugins[plugin.name]?.entries
    const entries = recorded && recorded.length > 0
      ? recorded
      : seedEntriesFromRange(currentRange, packument)
    if (!entries.some((entry) => rangeAccepts(entry.range, targetVersion))) {
      entries.push({ range: engineRangeForTarget(targetVersion), verified: [] })
    }
    const nextRange = entries.map((entry) => entry.range).join(' || ')
    if (currentRange !== nextRange) {
      manifest.engines = { ...(manifest.engines ?? {}), dsh: nextRange }
      writeFileSync(plugin.manifestPath, `${JSON.stringify(manifest, null, 2)}\n`)
      changes.push({ plugin: plugin.name, path: path.relative(repoRoot, plugin.manifestPath), from: currentRange ?? null, to: nextRange })
    }
    nextCompat.plugins[plugin.name] = { entries }
    candidates[plugin.name] = candidateVersionsForEntries(entries, targetVersion)
  }
  return {
    targetVersion,
    plugins: plugins.map((plugin) => plugin.name),
    changes,
    candidates,
    compat: nextCompat,
  }
}

async function main() {
  const options = parseCliArgs(process.argv.slice(2), {
    version: '',
    root: REPO_ROOT,
    json: { type: 'boolean', default: false },
  })
  if (!options.version) throw new Error('missing required --version <target>')
  const compat = readCompat()
  const packument = await fetchPackument()
  const result = prepareVersion({
    targetVersion: options.version,
    repoRoot: path.resolve(options.root),
    compat,
    packument,
  })
  if (options.json) {
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`)
    return
  }
  if (result.changes.length === 0) {
    console.log(`[dsh-upgrade] plugins already accept DSH ${result.targetVersion}; no manifest changes`)
  } else {
    for (const change of result.changes) {
      console.log(`[dsh-upgrade] ${change.plugin}: engines.dsh ${change.from ?? '(none)'} -> ${change.to}`)
    }
  }
  for (const [plugin, versions] of Object.entries(result.candidates)) {
    console.log(`[dsh-upgrade] matrix ${plugin}: ${versions.join(', ')}`)
  }
}

if (isMain(import.meta.url)) {
  main().catch((error) => {
    console.error(`[dsh-upgrade] prepare failed: ${error instanceof Error ? error.message : String(error)}`)
    process.exitCode = 1
  })
}
