/**
 * Shared helpers for the DSH upgrade automation under `scripts/dsh-upgrade`.
 *
 * The automation watches @deepseek-ai/dsh on npm across the configured
 * dist-tag channels, upgrades this monorepo's plugins, validates them against
 * the target DSH release in an isolated DSH_HOME, and lets the orchestrator
 * open and merge a PR (or file an issue on failure).
 */
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
export const STATE_PATH = path.join(REPO_ROOT, 'scripts', 'dsh-upgrade', 'state.json')
export const DSH_PACKAGE = '@deepseek-ai/dsh'
export const DEFAULT_REGISTRY = 'https://registry.npmjs.org'
export const ISSUE_PREFIX = '[dsh-upgrade]'

/** Human-readable progress line. */
export function log(message) {
  console.log(`[dsh-upgrade] ${message}`)
}

/** True when `metaUrl` is the module invoked directly as the process entry point. */
export function isMain(metaUrl) {
  return Boolean(process.argv[1]) && pathToFileURL(process.argv[1]).href === metaUrl
}

/** Run a command synchronously and return a normalized result. */
export function exec(command, args, options = {}) {
  const { maxBuffer = 64 * 1024 * 1024, ...rest } = options
  const result = spawnSync(command, args, { encoding: 'utf8', maxBuffer, ...rest })
  if (result.error) {
    return {
      ok: false,
      status: typeof result.status === 'number' ? result.status : -1,
      signal: result.signal ?? null,
      stdout: result.stdout ?? '',
      stderr: `${result.stderr ?? ''}${result.error.message}\n`,
      error: result.error,
    }
  }
  return {
    ok: result.status === 0,
    status: result.status,
    signal: result.signal,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
    error: null,
  }
}

/** Resolve a bare executable name through PATH (or verify an explicit path). */
export function resolveExecutable(bin) {
  if (bin.includes('/') || bin.includes('\\')) return existsSync(bin) ? bin : null
  const result = exec(process.platform === 'win32' ? 'where' : 'which', [bin], { timeout: 15000 })
  if (!result.ok) return null
  const first = result.stdout.split(/\r?\n/).map((line) => line.trim()).find(Boolean)
  return first || null
}

/** Last `maxLines`/`maxChars` of a stream, for diagnostics and issue bodies. */
export function tail(text, maxLines = 40, maxChars = 8000) {
  const trimmed = String(text ?? '').trimEnd()
  if (!trimmed) return ''
  const joined = trimmed.split(/\r?\n/).slice(-maxLines).join('\n')
  return joined.length > maxChars ? joined.slice(-maxChars) : joined
}

/** Read `scripts/dsh-upgrade/state.json`; fail loudly on a malformed state. */
export function readState(statePath = STATE_PATH) {
  const state = JSON.parse(readFileSync(statePath, 'utf8'))
  if (!state || typeof state !== 'object') throw new Error(`invalid upgrade state: ${statePath}`)
  if (!Array.isArray(state.channels) || state.channels.length === 0) throw new Error('upgrade state needs a non-empty "channels" array')
  if (!Array.isArray(state.processed)) throw new Error('upgrade state needs a "processed" array')
  if (typeof state.agentDshVersion !== 'string' || state.agentDshVersion === '') {
    throw new Error('upgrade state needs an "agentDshVersion" string')
  }
  return state
}

/** Persist the upgrade state with stable formatting. */
export function writeState(state, statePath = STATE_PATH) {
  const ordered = {
    schemaVersion: state.schemaVersion ?? 1,
    channels: [...state.channels],
    processed: [...new Set(state.processed)].sort(compareVersions),
    agentDshVersion: state.agentDshVersion,
  }
  writeFileSync(statePath, `${JSON.stringify(ordered, null, 2)}\n`)
}

/** Compare two DSH versions using semver ordering (loaded lazily to keep helpers tiny). */
export function compareVersions(a, b) {
  // DSH versions follow semver; this local comparator only handles the shapes
  // observed in dist-tags and avoids importing semver in every small helper.
  const [aMain, aPre = ''] = String(a).split('-', 2)
  const [bMain, bPre = ''] = String(b).split('-', 2)
  const aNums = aMain.split('.').map(Number)
  const bNums = bMain.split('.').map(Number)
  for (let i = 0; i < 3; i += 1) {
    const diff = (aNums[i] ?? 0) - (bNums[i] ?? 0)
    if (diff !== 0) return diff
  }
  if (aPre === bPre) return 0
  if (aPre === '') return 1
  if (bPre === '') return -1
  const aParts = aPre.split('.')
  const bParts = bPre.split('.')
  for (let i = 0; i < Math.max(aParts.length, bParts.length); i += 1) {
    const ap = aParts[i]
    const bp = bParts[i]
    if (ap === undefined) return -1
    if (bp === undefined) return 1
    const an = /^\d+$/.test(ap)
    const bn = /^\d+$/.test(bp)
    if (an && bn) {
      const diff = Number(ap) - Number(bp)
      if (diff !== 0) return diff
    } else if (an !== bn) {
      return an ? -1 : 1
    } else if (ap !== bp) {
      return ap < bp ? -1 : 1
    }
  }
  return 0
}

/** List this monorepo's DSH plugins (directories under plugins/ with dsh.bundle). */
export function discoverPlugins(repoRoot = REPO_ROOT) {
  const pluginsDir = path.join(repoRoot, 'plugins')
  if (!existsSync(pluginsDir)) return []
  const plugins = []
  for (const entry of readdirSync(pluginsDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const dir = path.join(pluginsDir, entry.name)
    const manifestPath = path.join(dir, 'package.json')
    if (!existsSync(manifestPath)) continue
    let manifest
    try {
      manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
    } catch {
      continue
    }
    if (!manifest?.dsh?.bundle) continue
    plugins.push({ name: manifest.name, dir, manifestPath, manifest })
  }
  return plugins.sort((a, b) => a.name.localeCompare(b.name))
}

/** Fetch npm's packument for @deepseek-ai/dsh. */
export async function fetchPackument({ registry = process.env.DSH_NPM_REGISTRY || DEFAULT_REGISTRY, timeoutMs = 30000 } = {}) {
  const base = registry.replace(/\/+$/, '')
  const url = `${base}/@deepseek-ai%2fdsh`
  let response
  try {
    response = await fetch(url, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
    })
  } catch (error) {
    throw new Error(`cannot fetch ${url}: ${error instanceof Error ? error.message : String(error)}`)
  }
  if (!response.ok) throw new Error(`cannot fetch ${url}: HTTP ${response.status}`)
  return response.json()
}

/** Map each configured DSH channel to the version its npm dist-tag currently points at. */
export function resolveChannelVersions(state, packument) {
  const tags = packument?.['dist-tags'] ?? {}
  const channels = {}
  for (const channel of state.channels) {
    if (typeof tags[channel] === 'string') channels[channel] = tags[channel]
  }
  return channels
}

/**
 * Pending versions across the configured channels, ascending semver order.
 * An explicit `target` bypasses the processed/skip filters (manual retry);
 * it must still exist in the packument's published versions.
 */
export function selectPendingVersions(state, packument, { target, skip = [] } = {}) {
  const known = new Set(Object.keys(packument?.versions ?? {}))
  if (target) {
    if (!known.has(target)) throw new Error(`DSH ${target} is not published on npm (${DSH_PACKAGE})`)
    return [target]
  }
  const processed = new Set(state.processed)
  const skipped = new Set(skip)
  const pending = new Set()
  for (const version of Object.values(resolveChannelVersions(state, packument))) {
    if (!processed.has(version) && !skipped.has(version)) pending.add(version)
  }
  return [...pending].sort(compareVersions)
}

/**
 * Collect OpenCode Go API keys from the environment without logging them.
 * Accepted forms: OPENCODE_GO_API_KEY, OPENCODE_GO_API_KEY_1..N, and
 * OPENCODE_GO_API_KEYS (newline/comma/space separated).
 */
export function collectOpenCodeGoKeys(env = process.env) {
  const keys = []
  const add = (value) => {
    if (typeof value !== 'string') return
    for (const part of value.split(/[\s,]+/)) {
      const trimmed = part.trim()
      if (trimmed) keys.push(trimmed)
    }
  }
  const names = Object.keys(env)
    .filter((name) => name === 'OPENCODE_GO_API_KEY' || /^OPENCODE_GO_API_KEY_\d+$/.test(name))
    .sort((a, b) => {
      const an = Number(a.split('_').pop())
      const bn = Number(b.split('_').pop())
      if (Number.isFinite(an) && Number.isFinite(bn)) return an - bn
      return a.localeCompare(b)
    })
  for (const name of names) add(env[name])
  add(env.OPENCODE_GO_API_KEYS)
  return [...new Set(keys)]
}

/** Whether an agent failure looks like an API key / quota / rate-limit failure. */
export function looksLikeKeyFailure(text) {
  const value = String(text ?? '')
  return (
    /\b(?:HTTP|status(?:\s+code)?|code|error)\s*[:=]?\s*(401|402|403|429)\b/i.test(value) ||
    /\b(?:INVALID_REQUEST|QUOTA|UNAUTHORIZED|FORBIDDEN|PAYMENT_REQUIRED|RATE_LIMIT)\b[^\d\n]{0,4}(401|402|403|429)\b/i.test(value) ||
    /\b(401|402|403|429)\b[^\n]{0,20}(?:unauthori[sz]ed|forbidden|too many requests|payment required|limit)/i.test(value) ||
    /invalid.?api.?key|api.?key.{0,24}(invalid|expired|revoked)|unauthori[sz]ed|quota|rate.?limit|too many requests|usage limit|limit is used up|limit reached|balance is empty|insufficient/i.test(value)
  )
}

/** Replace known secret values in text before it is logged or posted to an issue. */
export function redactSecrets(text, secrets = []) {
  let output = String(text ?? '')
  for (const secret of secrets) {
    if (typeof secret === 'string' && secret.length >= 6) output = output.split(secret).join('<redacted-key>')
  }
  return output
}

/** Parse `--flag value` / `--flag=value` / boolean flags for the small CLI scripts. */
export function parseCliArgs(argv, spec) {
  const options = {}
  for (const [name, def] of Object.entries(spec)) options[name] = typeof def === 'string' ? def : def?.default
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (!arg.startsWith('--')) throw new Error(`unexpected argument: ${arg}`)
    const eq = arg.indexOf('=')
    const name = (eq >= 0 ? arg.slice(2, eq) : arg.slice(2)).replace(/-([a-z])/g, (_, c) => c.toUpperCase())
    const def = spec[name]
    if (def === undefined) throw new Error(`unknown option: --${arg.slice(2, eq >= 0 ? eq : undefined)}`)
    if (def === 'boolean' || def?.type === 'boolean') {
      options[name] = true
      continue
    }
    const value = eq >= 0 ? arg.slice(eq + 1) : argv[++i]
    if (value === undefined) throw new Error(`missing value for --${name}`)
    if (def === 'list' || def?.type === 'list') {
      options[name] = [...(options[name] ?? []), ...value.split(',').map((s) => s.trim()).filter(Boolean)]
    } else {
      options[name] = value
    }
  }
  return options
}
