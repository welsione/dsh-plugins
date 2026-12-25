/**
 * Per-plugin DSH compatibility registry for the auto-upgrade automation.
 *
 * A plugin's `engines.dsh` is not invented from the newest release alone: the
 * registry records which DSH compatibility lines the bot has actually verified
 * for each plugin. Every upgrade validates every recorded line (plus the new
 * target) before `engines.dsh` is written as the union of those ranges.
 *
 * Registry shape (`compat.json`):
 *   {
 *     "schemaVersion": 1,
 *     "plugins": {
 *       "<plugin-name>": {
 *         "entries": [
 *           { "range": ">=0.3.0-rc.5 <0.4.0-0", "verified": ["0.3.0-rc.5"] },
 *           { "range": ">=0.4.0-alpha.1 <0.5.0-0", "verified": ["0.4.0-alpha.1"] }
 *         ]
 *       }
 *     }
 *   }
 *
 * `verified` keeps at most the lowest and newest verified version of a line;
 * the range itself covers the whole DSH 0.x minor line (standard SemVer
 * engine-range semantics). A range is never dropped automatically: if a
 * previously verified version fails validation, the upgrade is rejected and an
 * issue is opened. Removing a line is an explicit human edit of compat.json.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import semver from 'semver'
import { REPO_ROOT } from './lib.mjs'

export const COMPAT_PATH = path.join(REPO_ROOT, 'scripts', 'dsh-upgrade', 'compat.json')

/**
 * Compute the engines.dsh range for one new compatibility line. DSH is
 * pre-1.0: each 0.x minor is a compatibility line, so the upper bound excludes
 * the next minor (e.g. target 0.4.0-alpha.1 -> ">=0.4.0-alpha.1 <0.5.0-0").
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

/** Split a union engines range into its trimmed OR clauses. */
export function splitRanges(range) {
  return String(range ?? '')
    .split('||')
    .map((clause) => clause.trim())
    .filter(Boolean)
}

/** Read compat.json; a missing file is an empty registry (first run / new repo). */
export function readCompat(compatPath = COMPAT_PATH) {
  if (!existsSync(compatPath)) return { schemaVersion: 1, plugins: {} }
  const data = JSON.parse(readFileSync(compatPath, 'utf8'))
  if (!data || typeof data !== 'object' || typeof data.plugins !== 'object' || data.plugins === null) {
    throw new Error(`invalid compatibility registry: ${compatPath}`)
  }
  for (const [name, config] of Object.entries(data.plugins)) {
    if (!Array.isArray(config?.entries)) throw new Error(`invalid compatibility entries for plugin ${name} in ${compatPath}`)
  }
  return data
}

/** Persist compat.json with stable key order and two-space indentation. */
export function writeCompat(compat, compatPath = COMPAT_PATH) {
  const output = { schemaVersion: 1, plugins: {} }
  for (const [name, config] of Object.entries(compat.plugins ?? {})) {
    output.plugins[name] = {
      entries: (config.entries ?? []).map((entry) => ({ range: entry.range, verified: [...entry.verified] })),
    }
  }
  writeFileSync(compatPath, `${JSON.stringify(output, null, 2)}\n`)
}

/**
 * Seed registry entries for a plugin that is not in compat.json yet, using the
 * range(s) its manifest already declares and the npm-published DSH versions.
 * For each OR clause keep the lowest and highest published version as the
 * initial verified representatives (at most two per line).
 */
export function seedEntriesFromRange(range, packument = { versions: {} }) {
  const published = Object.keys(packument?.versions ?? {}).filter((version) => semver.valid(version)).sort(semver.compare)
  return splitRanges(range).map((clause) => {
    const matching = published.filter((version) => rangeAccepts(clause, version))
    const verified = matching.length === 0 ? [] : [...new Set([matching[0], matching[matching.length - 1]])]
    return { range: clause, verified }
  })
}

/**
 * DSH versions to validate for one plugin before accepting the new target:
 * the lowest and newest representative of every recorded line, plus the target
 * itself (which is always validated even if it is not recorded yet).
 */
export function candidateVersionsForEntries(entries, targetVersion) {
  const candidates = new Set()
  for (const entry of entries ?? []) {
    const verified = [...new Set((entry.verified ?? []).filter((version) => semver.valid(version)))].sort(semver.compare)
    if (verified.length > 0) {
      candidates.add(verified[0])
      candidates.add(verified[verified.length - 1])
    }
    if (semver.valid(targetVersion) && rangeAccepts(entry.range, targetVersion)) candidates.add(targetVersion)
  }
  if (semver.valid(targetVersion)) candidates.add(targetVersion)
  return [...candidates].sort(semver.compare)
}

/**
 * Produce the next registry after a successful upgrade: record the target in
 * every entry whose range accepts it, keep at most lowest + newest verified
 * version per entry, drop empty entries and plugins that no longer exist.
 */
export function finalizeCompat(compat, targetVersion, pluginNames) {
  const plugins = {}
  for (const name of pluginNames) {
    const config = compat.plugins?.[name]
    if (!config) continue
    const entries = []
    for (const entry of config.entries ?? []) {
      if (typeof entry?.range !== 'string' || !semver.validRange(entry.range)) continue
      let verified = [...new Set((entry.verified ?? []).filter((version) => semver.valid(version) && semver.satisfies(version, entry.range)))].sort(semver.compare)
      if (rangeAccepts(entry.range, targetVersion)) verified = [...new Set([...verified, targetVersion])].sort(semver.compare)
      if (verified.length > 2) verified = [verified[0], verified[verified.length - 1]]
      if (verified.length > 0) entries.push({ range: entry.range, verified })
    }
    if (entries.length > 0) plugins[name] = { entries }
  }
  return { schemaVersion: 1, plugins }
}
