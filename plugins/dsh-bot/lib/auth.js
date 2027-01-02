/**
 * Local control-plane authentication for the dsh-bot HTTP and WebSocket host.
 *
 * The loopback server can chat, delete bots, and approve safety gates, so
 * every mutating or state-reading request needs a bearer token. Browser
 * pages from other origins are rejected even if they guess the port.
 * Same-origin `/ui` and `/orb` pages may bootstrap the token; native
 * clients (CLI, Mac orb) may bootstrap from loopback when they send no
 * Origin, then present the token on later requests.
 *
 * @module dsh-bot/auth
 */

import { randomBytes, timingSafeEqual } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export const TOKEN_FILE = 'local-auth.token'
export const TOKEN_HEADER = 'x-dsh-bot-token'

/**
 * @param {string} dataDir
 * @returns {string}
 */
export function loadOrCreateToken(dataDir) {
  mkdirSync(dataDir, { recursive: true, mode: 0o700 })
  const file = join(dataDir, TOKEN_FILE)
  if (existsSync(file)) {
    const existing = readFileSync(file, 'utf8').trim()
    if (existing.length >= 32) return existing
  }
  const token = randomBytes(32).toString('hex')
  writeFileSync(file, token + '\n', { mode: 0o600 })
  try { chmodSync(file, 0o600) } catch { /* best effort on platforms without chmod */ }
  return token
}

function safeEqual(left, right) {
  const a = Buffer.from(String(left))
  const b = Buffer.from(String(right))
  if (a.length !== b.length) return false
  return timingSafeEqual(a, b)
}

/**
 * @param {string | undefined} hostHeader
 * @returns {boolean}
 */
export function isLoopbackHost(hostHeader) {
  if (typeof hostHeader !== 'string' || hostHeader.trim() === '') return false
  const host = hostHeader.trim().toLowerCase()
  const name = host.startsWith('[') ? host.slice(1, host.indexOf(']')) : host.split(':')[0]
  return name === '127.0.0.1' || name === 'localhost' || name === '::1'
}

/**
 * @param {string | undefined} origin
 * @param {string | undefined} hostHeader
 * @returns {boolean}
 */
export function isAllowedOrigin(origin, hostHeader) {
  if (origin === undefined || origin === null || origin === '') return true
  if (origin === 'null') return false
  let parsed
  try { parsed = new URL(origin) } catch { return false }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false
  if (!isLoopbackHost(parsed.host) && !isLoopbackHost(parsed.hostname)) return false
  if (typeof hostHeader === 'string' && hostHeader !== '' && parsed.host !== hostHeader && parsed.hostname !== hostHeader.split(':')[0]) {
    // Same loopback host with a different port is still a different origin.
    return parsed.host === hostHeader
  }
  return true
}

/**
 * @param {import('node:http').IncomingMessage} req
 * @returns {string | undefined}
 */
export function tokenFromRequest(req) {
  const header = req.headers.authorization
  if (typeof header === 'string' && header.toLowerCase().startsWith('bearer ')) {
    return header.slice(7).trim()
  }
  const custom = req.headers[TOKEN_HEADER]
  if (typeof custom === 'string' && custom.trim() !== '') return custom.trim()
  try {
    const url = new URL(req.url || '/', 'http://127.0.0.1')
    const query = url.searchParams.get('token')
    if (query !== null && query.trim() !== '') return query.trim()
  } catch { /* ignore */ }
  return undefined
}

/**
 * @param {import('node:http').IncomingMessage} req
 * @param {string} token
 * @param {{ requireToken?: boolean }} [options]
 * @returns {{ ok: true } | { ok: false, status: number, code: string, message: string }}
 */
export function authorizeRequest(req, token, options = {}) {
  const host = req.headers.host
  if (!isLoopbackHost(host)) {
    return { ok: false, status: 403, code: 'HOST_FORBIDDEN', message: 'dsh-bot local host accepts loopback requests only' }
  }
  const origin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined
  if (!isAllowedOrigin(origin, host)) {
    return { ok: false, status: 403, code: 'ORIGIN_FORBIDDEN', message: 'cross-origin dsh-bot requests are rejected' }
  }
  if (options.requireToken === false) return { ok: true }
  const presented = tokenFromRequest(req)
  if (presented === undefined || !safeEqual(presented, token)) {
    return { ok: false, status: 401, code: 'UNAUTHORIZED', message: 'dsh-bot local token required' }
  }
  return { ok: true }
}

/**
 * CORS headers that echo an already-validated loopback Origin. Never `*`.
 * @param {import('node:http').IncomingMessage} req
 * @returns {Record<string, string>}
 */
export function corsHeaders(req) {
  const origin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined
  if (origin === undefined || origin === '' || !isAllowedOrigin(origin, req.headers.host)) return {}
  return {
    'access-control-allow-origin': origin,
    'access-control-allow-headers': 'authorization, content-type, x-dsh-bot-token',
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    vary: 'Origin',
  }
}
