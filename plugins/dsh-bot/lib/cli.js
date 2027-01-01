#!/usr/bin/env node
/**
 * Standalone text CLI for dsh-bot. The orb is not required.
 *
 *   node lib/cli.js serve
 *   node lib/cli.js chat
 *   node lib/cli.js send "hello"
 */

import { createInterface } from 'node:readline'
import { resolveConfig } from './config.js'
import { createBotHost } from './host.js'

function parseArgs(argv) {
  const args = { _: [] }
  for (let i = 0; i < argv.length; i += 1) {
    const item = argv[i]
    if (item === '--data-dir') args.dataDir = argv[++i]
    else if (item === '--root-workspace') args.rootWorkspace = argv[++i]
    else if (item === '--host') args.wsHost = argv[++i]
    else if (item === '--port') args.wsPort = Number(argv[++i])
    else if (item === '--idle-ms') args.idleFallbackMs = Number(argv[++i])
    else args._.push(item)
  }
  return args
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  const command = args._[0] ?? 'serve'
  const config = resolveConfig({
    dataDir: args.dataDir ?? '',
    rootWorkspace: args.rootWorkspace ?? '',
    wsHost: args.wsHost ?? '127.0.0.1',
    wsPort: args.wsPort ?? 17890,
    idleFallbackMs: args.idleFallbackMs ?? 300000,
    autoStartWs: command !== 'send',
    createRootOnStart: true,
  })
  const host = await createBotHost({ config, startWs: command !== 'send' && command !== 'once' })

  if (command === 'serve') {
    process.stdout.write('dsh-bot listening on ws://' + host.config.wsHost + ':' + host.config.wsPort + '\n')
    process.stdout.write('Text clients can connect directly. Orb is optional.\n')
    process.stdout.write('Model replies require the plugin running inside DSH. This standalone server will refuse chat turns instead of echoing input.\n')
    const shutdown = async () => {
      await host.close()
      process.exit(0)
    }
    process.on('SIGINT', shutdown)
    process.on('SIGTERM', shutdown)
    return
  }

  if (command === 'send' || command === 'once') {
    const text = args._.slice(1).join(' ').trim()
    if (text === '') {
      process.stderr.write('usage: dsh-bot send <text>\n')
      process.exitCode = 1
      await host.close()
      return
    }
    try {
      const result = await host.runtime.handleUserText(text, { source: 'cli' })
      process.stdout.write((result.text ?? JSON.stringify(result, null, 2)) + '\n')
    } catch (error) {
      process.stderr.write((error instanceof Error ? error.message : String(error)) + '\n')
      process.exitCode = 1
    }
    await host.close()
    return
  }

  if (command === 'chat') {
    process.stdout.write('dsh-bot text chat. Type /bot help. Ctrl+D to exit.\n')
    const rl = createInterface({ input: process.stdin, output: process.stdout })
    rl.setPrompt(host.runtime.switchboard.activeBot().id + '> ')
    rl.prompt()
    rl.on('line', async (line) => {
      const text = line.trim()
      if (text === '') {
        rl.prompt()
        return
      }
      try {
        const result = await host.runtime.handleUserText(text, { source: 'cli' })
        if (result.pendingConfirmation) {
          process.stdout.write('CONFIRM ' + result.pendingConfirmation.id + ': ' + result.pendingConfirmation.action.text + '\n')
          process.stdout.write('Reply /bot approve or /bot reject\n')
        } else if (result.text) {
          process.stdout.write(result.text + '\n')
        } else {
          process.stdout.write(JSON.stringify(result, null, 2) + '\n')
        }
      } catch (error) {
        process.stdout.write('error: ' + (error instanceof Error ? error.message : String(error)) + '\n')
      }
      rl.setPrompt(host.runtime.switchboard.activeBot().id + '> ')
      rl.prompt()
    })
    rl.on('close', async () => {
      await host.close()
    })
    return
  }

  process.stderr.write('usage: dsh-bot <serve|chat|send>\n')
  process.exitCode = 1
  await host.close()
}

main().catch((error) => {
  process.stderr.write(String(error instanceof Error ? error.stack ?? error.message : error) + '\n')
  process.exit(1)
})
