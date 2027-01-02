/**
 * Minimal RFC 6455 WebSocket server on node:http. Loopback-only by default.
 *
 * @module dsh-bot/websocket
 */

import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { BotError, errorPayload } from './errors.js'

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'
const OP_CONT = 0x0
const OP_TEXT = 0x1
const OP_CLOSE = 0x8
const OP_PING = 0x9
const OP_PONG = 0xa

function acceptKey(key) {
  return createHash('sha1').update(key + GUID).digest('base64')
}

function encodeFrame(opcode, payload) {
  const data = Buffer.isBuffer(payload) ? payload : Buffer.from(payload)
  const length = data.length
  let header
  if (length < 126) {
    header = Buffer.alloc(2)
    header[1] = length
  } else if (length < 65536) {
    header = Buffer.alloc(4)
    header[1] = 126
    header.writeUInt16BE(length, 2)
  } else {
    header = Buffer.alloc(10)
    header[1] = 127
    header.writeUInt32BE(0, 2)
    header.writeUInt32BE(length, 6)
  }
  header[0] = 0x80 | opcode
  return Buffer.concat([header, data])
}

function decodeFrames(buffer) {
  const frames = []
  let offset = 0
  while (offset + 2 <= buffer.length) {
    const first = buffer[offset]
    const second = buffer[offset + 1]
    const opcode = first & 0x0f
    const masked = (second & 0x80) !== 0
    let length = second & 0x7f
    let header = 2
    if (length === 126) {
      if (offset + 4 > buffer.length) break
      length = buffer.readUInt16BE(offset + 2)
      header = 4
    } else if (length === 127) {
      if (offset + 10 > buffer.length) break
      const high = buffer.readUInt32BE(offset + 2)
      const low = buffer.readUInt32BE(offset + 6)
      if (high !== 0) throw new BotError('WS_FRAME_TOO_LARGE', 'WebSocket frame exceeds 32-bit length')
      length = low
      header = 10
    }
    const maskBytes = masked ? 4 : 0
    const total = header + maskBytes + length
    if (offset + total > buffer.length) break
    let payload = buffer.subarray(offset + header + maskBytes, offset + total)
    if (masked) {
      const mask = buffer.subarray(offset + header, offset + header + 4)
      const unmasked = Buffer.alloc(payload.length)
      for (let i = 0; i < payload.length; i += 1) unmasked[i] = payload[i] ^ mask[i % 4]
      payload = unmasked
    }
    frames.push({ opcode, payload, fin: (first & 0x80) !== 0 })
    offset += total
  }
  return { frames, rest: buffer.subarray(offset) }
}

/**
 * @param {object} options
 * @param {string} options.host
 * @param {number} options.port
 * @param {(client: any, message: string) => (void | Promise<void>)} options.onMessage
 * @param {(client: any) => void} [options.onConnect]
 * @param {(client: any) => void} [options.onDisconnect]
 */
export function createWebSocketServer(options) {
  const clients = new Set()
  const server = createServer((req, res) => {
    if (typeof options.onHttp === 'function') {
      Promise.resolve(options.onHttp(req, res, clients.size)).catch(() => {
        if (!res.headersSent) {
          res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' })
          res.end('internal error')
        }
      })
      return
    }
    if (req.url === '/health' || req.url === '/') {
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ ok: true, service: 'dsh-bot', clients: clients.size }))
      return
    }
    res.writeHead(426, { 'content-type': 'text/plain; charset=utf-8' })
    res.end('Upgrade Required')
  })

  server.on('upgrade', (req, socket) => {
    if (typeof options.authorizeUpgrade === 'function') {
      const decision = options.authorizeUpgrade(req)
      if (!decision?.ok) {
        const status = decision?.status ?? 401
        socket.write('HTTP/1.1 ' + status + ' Unauthorized\r\nConnection: close\r\n\r\n')
        socket.destroy()
        return
      }
    }
    const key = req.headers['sec-websocket-key']
    if (typeof key !== 'string' || key === '') {
      socket.destroy()
      return
    }
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\n'
      + 'Upgrade: websocket\r\n'
      + 'Connection: Upgrade\r\n'
      + 'Sec-WebSocket-Accept: ' + acceptKey(key) + '\r\n'
      + '\r\n',
    )
    const client = {
      socket,
      buffer: Buffer.alloc(0),
      closed: false,
      send(value) {
        if (client.closed) return
        let text
        try {
          text = typeof value === 'string' ? value : JSON.stringify(value)
        } catch (error) {
          text = JSON.stringify({ type: 'error', code: 'SERIALIZE_FAILED', message: error instanceof Error ? error.message : String(error) })
        }
        socket.write(encodeFrame(OP_TEXT, text))
      },
      close() {
        if (client.closed) return
        client.closed = true
        try { socket.write(encodeFrame(OP_CLOSE, Buffer.alloc(0))) } catch { /* ignore */ }
        socket.end()
      },
    }
    clients.add(client)
    options.onConnect?.(client)

    socket.on('data', (chunk) => {
      client.buffer = Buffer.concat([client.buffer, chunk])
      let decoded
      try {
        decoded = decodeFrames(client.buffer)
      } catch {
        client.close()
        return
      }
      client.buffer = decoded.rest
      for (const frame of decoded.frames) {
        if (frame.opcode === OP_CLOSE) {
          client.close()
          return
        }
        if (frame.opcode === OP_PING) {
          socket.write(encodeFrame(OP_PONG, frame.payload))
          continue
        }
        if (frame.opcode === OP_TEXT || frame.opcode === OP_CONT) {
          const text = frame.payload.toString('utf8')
          Promise.resolve(options.onMessage(client, text)).catch((error) => {
            client.send({ type: 'error', ...errorPayload(error) })
          })
        }
      }
    })
    const drop = () => {
      if (!clients.has(client)) return
      client.closed = true
      clients.delete(client)
      options.onDisconnect?.(client)
    }
    socket.on('close', drop)
    socket.on('error', drop)
  })

  return {
    server,
    clients,
    broadcast(value) {
      const text = typeof value === 'string' ? value : JSON.stringify(value)
      for (const client of clients) client.send(text)
    },
    listen() {
      return new Promise((resolve, reject) => {
        server.once('error', reject)
        server.listen(options.port, options.host, () => {
          server.off('error', reject)
          const address = server.address()
          resolve(typeof address === 'object' && address !== null ? address : { address: options.host, port: options.port })
        })
      })
    },
    close() {
      for (const client of [...clients]) client.close()
      return new Promise((resolve) => server.close(() => resolve()))
    },
  }
}

export { encodeFrame, decodeFrames, acceptKey }
