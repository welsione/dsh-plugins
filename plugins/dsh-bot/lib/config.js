/**
 * Plugin configuration for dsh-bot.
 *
 * @module dsh-bot/config
 */

import { homedir } from 'node:os'
import { join } from 'node:path'
import z from '@deepseek-ai/schemastery'
import { normalizeHost, normalizeIdleMs, normalizePort } from './validate.js'

export const Config = z.object({
  dataDir: z.string().default(''),
  rootWorkspace: z.string().default(''),
  wsHost: z.string().default('127.0.0.1'),
  wsPort: z.number().default(17890),
  idleFallbackMs: z.number().default(300000),
  autoStartWs: z.boolean().default(true),
  createRootOnStart: z.boolean().default(true),
})

/**
 * @param {unknown} raw
 * @param {{ profileDir?: string, env?: NodeJS.ProcessEnv }} [options]
 */
export function resolveConfig(raw = {}, options = {}) {
  const input = raw === null || raw === undefined ? {} : raw
  const config = Config(input)
  const profileDir = typeof options.profileDir === 'string' && options.profileDir.trim() !== ''
    ? options.profileDir.trim()
    : undefined
  const env = options.env ?? process.env
  const dshHome = typeof env.DSH_HOME === 'string' && env.DSH_HOME.trim() !== ''
    ? env.DSH_HOME.trim()
    : join(homedir(), '.dsh')
  const dataDir = String(config.dataDir || '').trim()
    || (profileDir === undefined ? join(dshHome, 'dsh-bot') : join(profileDir, 'dsh-bot'))
  const rootWorkspace = String(config.rootWorkspace || '').trim() || join(dataDir, 'workspaces', 'root')
  return {
    dataDir,
    rootWorkspace,
    wsHost: normalizeHost(config.wsHost),
    wsPort: normalizePort(config.wsPort),
    idleFallbackMs: normalizeIdleMs(config.idleFallbackMs),
    autoStartWs: config.autoStartWs !== false,
    createRootOnStart: config.createRootOnStart !== false,
  }
}
