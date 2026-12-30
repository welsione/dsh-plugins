/**
 * Discover a host Codex CLI before falling back to the bundled package-local
 * payload. Mirrors the other CLI subagent resolvers: explicit command,
 * DSH_CODEX_COMMAND override, PATH, then common install locations.
 *
 * @module @deepseek-ai/dsh-subagent-codex/resolve
 */

import { spawnSync } from 'node:child_process'
import { accessSync, constants, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { posix, win32 } from 'node:path'

/** Environment override checked after the explicit provider command setting. */
export const CODEX_ENV_OVERRIDE = 'DSH_CODEX_COMMAND'

/** Minimum host Codex CLI version accepted for automatic host execution. */
export const MIN_HOST_CODEX_VERSION = '0.180.0'

export type CodexCommandSource = 'configured' | 'env' | 'path' | 'search'

export interface ResolvedCodexExecutable {
  ok: true
  command: string
  source: CodexCommandSource
}

export interface CodexResolveFailure {
  ok: false
  error: string
}

export type CodexExecutableResult = ResolvedCodexExecutable | CodexResolveFailure

export interface VersionProbeSuccess {
  ok: true
  version: string
}

export interface VersionProbeFailure {
  ok: false
  error: string
}

export type VersionProbeResult = VersionProbeSuccess | VersionProbeFailure

/** Selected Codex executable source for one provider run. */
export interface CodexLaunch {
  readonly kind: 'host' | 'bundled'
  readonly command: string
  readonly version: string
  readonly source: CodexCommandSource | 'bundled'
}

export interface BundledCodex {
  readonly command: string
  readonly version: string
}

export interface ResolveCodexLaunchOptions extends ResolveCodexExecutableOptions {
  readonly allowBundledFallback?: boolean
  readonly versionProbe?: (command: string) => VersionProbeResult
  readonly minHostVersion?: string
  readonly bundled: BundledCodex
}

export type CodexLaunchResult =
  | { ok: true; launch: CodexLaunch }
  | { ok: false; error: string }

export interface ResolveCodexExecutableOptions {
  command?: string
  env?: NodeJS.ProcessEnv
  home?: string
  platform?: NodeJS.Platform
  probe?: (path: string, platform: NodeJS.Platform) => boolean
}

export interface ProbeCodexVersionOptions {
  env?: NodeJS.ProcessEnv
  platform?: NodeJS.Platform
  timeoutMs?: number
  spawnSyncImpl?: typeof spawnSync
}

function platformPath(platform: NodeJS.Platform) {
  return platform === 'win32' ? win32 : posix
}

/** File names the Codex CLI may use on this platform. */
export function executableNames(platform: NodeJS.Platform = process.platform): string[] {
  return platform === 'win32' ? ['codex.exe', 'codex.cmd', 'codex.bat', 'codex'] : ['codex']
}

/** Directories searched after PATH, in stable order without duplicates. */
export function searchDirectories(options: {
  env?: NodeJS.ProcessEnv
  home?: string
  platform?: NodeJS.Platform
} = {}): string[] {
  const env = options.env ?? process.env
  const home = options.home ?? homedir()
  const platform = options.platform ?? process.platform
  const pathApi = platformPath(platform)
  const delimiter = platform === 'win32' ? ';' : ':'
  const dirs: string[] = []
  for (const entry of String(env.PATH ?? env.Path ?? '').split(delimiter)) {
    if (entry !== '') dirs.push(entry)
  }
  if (platform === 'win32') {
    if (typeof env.APPDATA === 'string' && env.APPDATA !== '') dirs.push(pathApi.join(env.APPDATA, 'npm'))
    if (typeof env.LOCALAPPDATA === 'string' && env.LOCALAPPDATA !== '') dirs.push(pathApi.join(env.LOCALAPPDATA, 'Programs'))
    dirs.push(
      pathApi.join(home, '.local', 'bin'),
      pathApi.join(home, 'bin'),
      pathApi.join(home, 'AppData', 'Roaming', 'npm'),
      pathApi.join(home, 'AppData', 'Local', 'Programs'),
    )
  } else {
    dirs.push(
      pathApi.join(home, '.local', 'bin'),
      pathApi.join(home, 'bin'),
      pathApi.join(home, '.npm-global', 'bin'),
      '/opt/homebrew/bin',
      '/usr/local/bin',
      '/opt/local/bin',
    )
  }
  return [...new Set(dirs)]
}

function defaultProbe(path: string, platform: NodeJS.Platform): boolean {
  try {
    if (!statSync(path).isFile()) return false
    if (platform !== 'win32') accessSync(path, constants.X_OK)
    return true
  } catch {
    return false
  }
}

/** Whether a path names an executable file. */
export function isExecutableFile(
  path: string,
  options: { platform?: NodeJS.Platform; probe?: (path: string, platform: NodeJS.Platform) => boolean } = {},
): boolean {
  const platform = options.platform ?? process.platform
  const probe = options.probe ?? defaultProbe
  try {
    return probe(path, platform) === true
  } catch {
    return false
  }
}

function expandHome(value: string, home: string, pathApi: typeof posix | typeof win32): string {
  if (value === '~') return home
  if (value.startsWith('~/') || value.startsWith('~\\')) return pathApi.join(home, value.slice(2))
  return value
}

/** Resolve the host Codex executable without probing its version. */
export function resolveCodexExecutable(options: ResolveCodexExecutableOptions = {}): CodexExecutableResult {
  const env = options.env ?? process.env
  const home = options.home ?? homedir()
  const platform = options.platform ?? process.platform
  const pathApi = platformPath(platform)
  const probe = options.probe
  const names = executableNames(platform)
  const configured = typeof options.command === 'string' ? options.command.trim() : ''
  const envCommand = typeof env[CODEX_ENV_OVERRIDE] === 'string' ? env[CODEX_ENV_OVERRIDE].trim() : ''
  const explicit = configured !== '' ? configured : envCommand
  const explicitSource: CodexCommandSource = configured !== '' ? 'configured' : 'env'

  if (explicit !== '') {
    const expanded = expandHome(explicit, home, pathApi)
    if (pathApi.isAbsolute(expanded) || expanded.includes('/') || expanded.includes('\\')) {
      if (isExecutableFile(expanded, { platform, probe })) return { ok: true, command: expanded, source: explicitSource }
      const from = explicitSource === 'configured' ? 'configured command' : CODEX_ENV_OVERRIDE
      return { ok: false, error: `${from} is not an executable file: ${expanded}. Fix it or clear it to auto-detect Codex.` }
    }
    const lookupNames = names.includes(explicit) ? names : [explicit]
    for (const dir of searchDirectories({ env, home, platform })) {
      for (const name of lookupNames) {
        const candidate = pathApi.join(dir, name)
        if (isExecutableFile(candidate, { platform, probe })) return { ok: true, command: candidate, source: explicitSource }
      }
    }
    const from = explicitSource === 'configured' ? 'configured command' : CODEX_ENV_OVERRIDE
    return { ok: false, error: `${from} "${explicit}" was not found in PATH or the usual install locations.` }
  }

  const pathValue = String(env.PATH ?? env.Path ?? '')
  const pathDirs = new Set(pathValue.split(platform === 'win32' ? ';' : ':').filter(entry => entry !== ''))
  for (const dir of searchDirectories({ env, home, platform })) {
    for (const name of names) {
      const candidate = pathApi.join(dir, name)
      if (isExecutableFile(candidate, { platform, probe })) {
        return { ok: true, command: candidate, source: pathDirs.has(dir) ? 'path' : 'search' }
      }
    }
  }
  return {
    ok: false,
    error: 'Codex CLI (codex) was not found. Install it (for example with "npm install -g @openai/codex"), verify with "codex --version", or set the provider\'s "command" option; the bundled Codex payload is used when available.',
  }
}

/** Parse the first semantic version triple from Codex version output. */
export function parseCodexVersion(output: unknown): string | undefined {
  if (typeof output !== 'string') return undefined
  const match = /(?:^|[^0-9A-Za-z])v?(\d+)\.(\d+)\.(\d+)(?:[-+][0-9A-Za-z.-]+)?/u.exec(output)
  if (match === null) return undefined
  return `${Number(match[1])}.${Number(match[2])}.${Number(match[3])}`
}

/** Compare numeric semantic version triples; invalid versions are never sufficient. */
export function versionAtLeast(version: string, minimum: string): boolean {
  const parse = (value: string): number[] | undefined => {
    const match = /^(\d+)\.(\d+)\.(\d+)/u.exec(value.trim())
    return match === null ? undefined : [Number(match[1]), Number(match[2]), Number(match[3])]
  }
  const actual = parse(version)
  const required = parse(minimum)
  if (actual === undefined || required === undefined) return false
  for (let index = 0; index < 3; index += 1) {
    if (actual[index]! > required[index]!) return true
    if (actual[index]! < required[index]!) return false
  }
  return true
}

/** Run `<command> --version` with a short timeout and parse the version triple. */
export function probeCodexVersion(command: string, options: ProbeCodexVersionOptions = {}): VersionProbeResult {
  const env = options.env ?? process.env
  const platform = options.platform ?? process.platform
  const timeoutMs = options.timeoutMs ?? 3000
  const spawnSyncImpl = options.spawnSyncImpl ?? spawnSync
  const isShim = platform === 'win32' && /\.(?:cmd|bat)$/iu.test(command)
  try {
    const result = spawnSyncImpl(command, ['--version'], {
      encoding: 'utf8',
      env,
      timeout: timeoutMs,
      windowsHide: true,
      ...(isShim ? { shell: true } : {}),
    })
    if (result?.error !== undefined && result.error !== null) {
      return { ok: false, error: 'could not execute --version: ' + result.error.message }
    }
    const output = `${result.stdout ?? ''}\n${result.stderr ?? ''}`
    if (result.status !== 0) {
      return { ok: false, error: `--version exited with status ${String(result.status ?? result.signal ?? 'unknown')}` }
    }
    const version = parseCodexVersion(output)
    if (version === undefined) return { ok: false, error: 'could not parse version from --version output' }
    return { ok: true, version }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}

/** Pick a usable host Codex CLI first, then fall back to the supplied bundled payload when allowed. */
export function selectCodexLaunch(options: ResolveCodexLaunchOptions): CodexLaunchResult {
  const env = options.env ?? process.env
  const platform = options.platform ?? process.platform
  const allowBundledFallback = options.allowBundledFallback !== false
  const bundledLaunch: CodexLaunch = {
    kind: 'bundled',
    command: options.bundled.command,
    version: options.bundled.version,
    source: 'bundled',
  }
  const explicit = (typeof options.command === 'string' && options.command.trim() !== '')
    || (typeof env[CODEX_ENV_OVERRIDE] === 'string' && env[CODEX_ENV_OVERRIDE].trim() !== '')
  const resolved = resolveCodexExecutable({
    command: options.command,
    env,
    ...options.home === undefined ? {} : { home: options.home },
    platform,
    ...options.probe === undefined ? {} : { probe: options.probe },
  })
  if (!resolved.ok) {
    if (explicit || !allowBundledFallback) {
      return {
        ok: false,
        error: resolved.error + (allowBundledFallback ? '' : ' Bundled fallback is disabled.'),
      }
    }
    return { ok: true, launch: bundledLaunch }
  }
  const versionProbe = options.versionProbe ?? ((command: string) => probeCodexVersion(command, { env, platform }))
  const probed = versionProbe(resolved.command)
  const minVersion = options.minHostVersion ?? MIN_HOST_CODEX_VERSION
  if (!probed.ok || !versionAtLeast(probed.version, minVersion)) {
    const reason = probed.ok ? `found ${probed.version}, require >= ${minVersion}` : probed.error
    if (resolved.source === 'configured' || resolved.source === 'env' || !allowBundledFallback) {
      return {
        ok: false,
        error: `Codex CLI at ${resolved.command} is not usable (${reason}). Upgrade Codex or clear the command setting.`,
      }
    }
    return { ok: true, launch: bundledLaunch }
  }
  return {
    ok: true,
    launch: {
      kind: 'host',
      command: resolved.command,
      version: probed.version,
      source: resolved.source,
    },
  }
}
