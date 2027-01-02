/**
 * Slow brain: authenticated dsh-bot WebSocket bridge.
 *
 * Connects with the local-auth token and loopback Host. Forwards real tasks,
 * bot switches, barge_in, confirm_action, and voice telemetry. Surfaces
 * streaming deltas and async delegation events for the interrupt controller.
 *
 * @module dsh-bot/voice-mac/brains/slow
 */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { VoiceError } from '../errors.js'

/**
 * @param {{
 *   host?: string,
 *   port?: number,
 *   token?: string,
 *   dataDir?: string,
 *   WebSocketImpl?: typeof WebSocket,
 * }} options
 */
export function createSlowBrain(options = {}) {
  const host = options.host ?? '127.0.0.1'
  const port = options.port ?? 17890
  const WebSocketImpl = options.WebSocketImpl ?? globalThis.WebSocket
  /** @type {WebSocket | undefined} */
  let socket
  const listeners = new Set()
  const inbox = []
  let token = options.token ?? ''

  function emit(event) {
    inbox.push(event)
    for (const listener of listeners) listener(event)
  }

  async function resolveToken() {
    if (token !== '') return token
    if (options.dataDir) {
      try {
        const fromFile = readFileSync(join(options.dataDir, 'local-auth.token'), 'utf8').trim()
        if (fromFile.length >= 32) {
          token = fromFile
          return token
        }
      } catch { /* bootstrap over HTTP next */ }
    }
    const response = await fetch('http://' + host + ':' + port + '/api/dsh-bot/session')
    const payload = await response.json()
    if (!payload?.ok || typeof payload.token !== 'string') {
      throw new VoiceError('UNAUTHORIZED', 'unable to bootstrap dsh-bot local token')
    }
    token = payload.token
    return token
  }

  return {
    kind: 'slow',
    inbox,
    onEvent(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    async connect() {
      if (typeof WebSocketImpl !== 'function') {
        throw new VoiceError('WS_UNAVAILABLE', 'WebSocket is not available in this runtime')
      }
      const auth = await resolveToken()
      const url = 'ws://' + host + ':' + port + '/?token=' + encodeURIComponent(auth)
      socket = await new Promise((resolve, reject) => {
        const ws = new WebSocketImpl(url)
        ws.addEventListener('open', () => resolve(ws))
        ws.addEventListener('error', () => reject(new VoiceError('WS_CONNECT', 'dsh-bot websocket connection failed')))
        ws.addEventListener('message', (event) => {
          try {
            emit(JSON.parse(String(event.data)))
          } catch {
            emit({ type: 'error', message: 'invalid dsh-bot payload' })
          }
        })
      })
      return { host, port }
    },
    send(payload) {
      if (socket === undefined || socket.readyState !== 1) {
        throw new VoiceError('WS_DISCONNECTED', 'dsh-bot websocket is not connected')
      }
      socket.send(JSON.stringify(payload))
    },
    userInput(text, source = 'voice') {
      this.send({ type: 'user_input', text, source })
    },
    switchBot(target) {
      this.send({ type: 'switch_bot', target })
    },
    returnRoot() {
      this.send({ type: 'return_root' })
    },
    bargeIn(detail = {}) {
      this.send({ type: 'barge_in', ...detail })
    },
    confirm(id, decision) {
      this.send({ type: 'confirm_action', id, decision })
    },
    dispatch(bot, task) {
      this.send({ type: 'dispatch_task', bot, task })
    },
    telemetry(payload) {
      this.send({ type: 'voice_telemetry', ...payload })
    },
    ping() {
      this.send({ type: 'ping' })
    },
    status() {
      this.send({ type: 'status' })
    },
    close() {
      socket?.close()
      socket = undefined
    },
    connected() {
      return socket !== undefined && socket.readyState === 1
    },
  }
}
