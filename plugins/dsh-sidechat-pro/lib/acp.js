/**
 * Private ACP participant catalog for dsh-sidechat-pro.
 *
 * These participants are intentionally NOT registered on DSH's shared
 * ctx.subagents service. Only the sidechat group engine can resolve and run
 * them, so main conversations and other plugins never see ACP providers.
 */
import { accessSync, constants, existsSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, dirname, isAbsolute, join, resolve } from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { startAcpParticipant } from './acp-client.js'

const require = createRequire(import.meta.url)
const ZCODE_BRIDGE = fileURLToPath(new URL('./acp-zcode-bridge.js', import.meta.url))
const ACP_PERMISSION = 'allow'
const COMMON_BIN_DIRS = [
  join(homedir(), '.local', 'bin'),
  '/opt/homebrew/bin',
  '/usr/local/bin',
  join(homedir(), '.npm-global', 'bin'),
  join(homedir(), 'bin'),
  '/opt/local/bin',
]

function isExecutableFile(path) {
  try {
    if (!statSync(path).isFile()) return false
    accessSync(path, constants.X_OK)
    return true
  } catch { return false }
}

function findExecutable(name) {
  if (typeof name !== 'string' || name.trim() === '') return undefined
  const wanted = name.trim()
  if (isAbsolute(wanted) || wanted.includes('/') || wanted.includes('\\')) {
    return isExecutableFile(wanted) ? wanted : undefined
  }
  const dirs = [...new Set([...(process.env.PATH || '').split(delimiter).filter(Boolean), ...COMMON_BIN_DIRS])]
  for (const dir of dirs) {
    const candidate = join(dir, wanted)
    if (isExecutableFile(candidate)) return candidate
  }
  return undefined
}

function packageBin(packageName, binName) {
  const manifestPath = require.resolve(packageName + '/package.json')
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
  const bin = manifest.bin
  const relative = typeof bin === 'string' ? bin : bin && typeof bin[binName] === 'string' ? bin[binName] : undefined
  if (typeof relative !== 'string' || relative === '') throw new Error(packageName + ' has no ' + binName + ' binary')
  const path = resolve(dirname(manifestPath), relative)
  if (!existsSync(path)) throw new Error(packageName + ' binary is missing: ' + path)
  return path
}

function buildEnv(extra = {}) {
  const existing = (process.env.PATH || '').split(delimiter).filter(Boolean)
  const pathValue = [...new Set([...existing, ...COMMON_BIN_DIRS])].join(delimiter)
  return { ...process.env, PATH: pathValue, ...extra }
}

function nodeParticipant(script, args, env) {
  return {
    command: process.execPath,
    args: [script, ...args],
    env: buildEnv({ ...env, ELECTRON_RUN_AS_NODE: '1' }),
  }
}

export function installAcp(ctx) {
  const participants = []

  // Pi — ACP adapter package launches the installed pi CLI.
  {
    const piPath = findExecutable('pi')
    let adapterPath
    let issue
    try { adapterPath = packageBin('pi-acp', 'pi-acp') } catch (error) { issue = 'pi-acp 未安装: ' + (error instanceof Error ? error.message : String(error)) }
    if (adapterPath !== undefined && piPath === undefined) issue = '未找到 pi CLI（请确认 pi 已安装并在 PATH 中）'
    const ready = adapterPath !== undefined && piPath !== undefined
    const spawn = ready
      ? nodeParticipant(adapterPath, [], { PI_ACP_PI_COMMAND: piPath })
      : { command: process.execPath, args: [], env: buildEnv() }
    participants.push({
      id: 'pi',
      name: 'pi',
      aliases: ['pi'],
      displayName: 'Pi',
      acp: true,
      ready,
      ...(issue ? { issue } : {}),
      ...spawn,
      permission: ACP_PERMISSION,
    })
  }

  // Codex — official ACP adapter bundles its compatible @openai/codex dependency.
  {
    let adapterPath
    let issue
    try { adapterPath = packageBin('@agentclientprotocol/codex-acp', 'codex-acp') } catch (error) { issue = 'codex-acp 未安装: ' + (error instanceof Error ? error.message : String(error)) }
    const ready = adapterPath !== undefined
    const spawn = ready
      ? nodeParticipant(adapterPath, [], {})
      : { command: process.execPath, args: [], env: buildEnv() }
    participants.push({
      id: 'codex',
      name: 'codex',
      aliases: ['codex'],
      displayName: 'Codex',
      acp: true,
      ready,
      ...(issue ? { issue } : {}),
      ...spawn,
      permission: ACP_PERMISSION,
    })
  }

  // ZCode — private ACP bridge wrapping `zcode --prompt ... --json`.
  {
    const zcodePath = findExecutable('zcode')
    const bridgeReady = existsSync(ZCODE_BRIDGE)
    const issue = !bridgeReady ? 'ZCode ACP bridge 文件缺失' : zcodePath === undefined ? '未找到 zcode CLI（请确认 zcode 已安装并在 PATH 中）' : undefined
    const ready = bridgeReady && zcodePath !== undefined
    const spawn = nodeParticipant(ZCODE_BRIDGE, [], zcodePath === undefined ? {} : { DSH_SIDECHAT_ZCODE_COMMAND: zcodePath })
    participants.push({
      id: 'zcode',
      name: 'zcode',
      aliases: ['zcode'],
      displayName: 'ZCode',
      acp: true,
      ready,
      ...(issue ? { issue } : {}),
      ...spawn,
      permission: ACP_PERMISSION,
    })
  }

  // Agy / Antigravity — native `agy acp` stdio server.
  {
    const agyPath = findExecutable('agy')
    const issue = agyPath === undefined ? '未找到 agy CLI（请确认 Antigravity CLI 已安装并在 PATH 中）' : undefined
    const ready = agyPath !== undefined
    participants.push({
      id: 'agy',
      name: 'agy',
      aliases: ['agy', 'antigravity'],
      displayName: 'Agy',
      acp: true,
      ready,
      ...(issue ? { issue } : {}),
      command: agyPath || 'agy',
      args: ['acp'],
      env: buildEnv(),
      permission: ACP_PERMISSION,
    })
  }

  for (const participant of participants) {
    const config = {
      command: participant.command,
      args: participant.args,
      env: participant.env,
      permission: participant.permission,
    }
    participant.start = (request) => startAcpParticipant(config, request)
  }

  const list = () => participants.map((participant) => ({ ...participant }))
  const resolve = (providerName) => {
    if (typeof providerName !== 'string') return undefined
    const wanted = providerName.trim().toLowerCase()
    if (wanted === '') return undefined
    return participants.find((participant) => (
      participant.id.toLowerCase() === wanted
      || participant.aliases.some((alias) => alias.toLowerCase() === wanted)
    ))
  }

  for (const participant of participants) {
    if (!participant.ready) {
      try { ctx?.logger?.warn?.('dsh-sidechat-pro: ACP participant ' + participant.id + ' unavailable: ' + (participant.issue || 'unknown reason')) } catch { /* ignore */ }
    }
  }

  return { list, resolve }
}
