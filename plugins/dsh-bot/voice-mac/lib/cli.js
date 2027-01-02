#!/usr/bin/env node
/**
 * CLI for the local full-duplex voice engine.
 *
 *   node lib/cli.js check
 *   node lib/cli.js setup
 *   node lib/cli.js run
 */

import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { writeFileSync } from 'node:fs'
import { resolveVoiceConfig } from './config.js'
import { createVoiceEngine } from './engine.js'
import { discoverModels } from './models/discover.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

function parseArgs(argv) {
  const args = { _: [] }
  for (let i = 0; i < argv.length; i += 1) {
    const item = argv[i]
    if (item === '--data-dir') args.dataDir = argv[++i]
    else if (item === '--port') args.dshBotPort = Number(argv[++i])
    else if (item === '--audio') args.audioBackend = argv[++i]
    else if (item === '--fast-brain') args.fastBrainEndpoint = argv[++i]
    else if (item === '--profile') args.fastBrainProfile = argv[++i]
    else if (item === '--asr') args.asrAdapter = argv[++i]
    else if (item === '--tts') args.ttsAdapter = argv[++i]
    else if (item === '--write-config') args.writeConfig = argv[++i] ?? 'voice-config.json'
    else if (item === '--strict-mac') args.strictMac = true
    else args._.push(item)
  }
  return args
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  const command = args._[0] ?? 'check'

  if (command === 'models' || command === 'doctor' || command === 'check') {
    if (command === 'models' || command === 'doctor') {
      const discovered = await discoverModels()
      process.stdout.write(JSON.stringify({
        llm: discovered.llm,
        asr: discovered.asr,
        tts: discovered.tts,
        suggested: discovered.config,
      }, null, 2) + '\n')
      if (args.writeConfig) writeFileSync(args.writeConfig, JSON.stringify(discovered.config, null, 2) + '\n')
      if (command === 'models') return
    }
    const result = spawnSync(process.execPath, [join(ROOT, 'scripts', 'check.mjs'), ...(args.strictMac ? ['--strict-mac'] : [])], {
      stdio: 'inherit',
    })
    process.exitCode = result.status ?? 1
    return
  }

  if (command === 'setup') {
    const result = spawnSync('bash', [join(ROOT, 'scripts', 'setup.sh')], { stdio: 'inherit' })
    process.exitCode = result.status ?? 1
    return
  }

  if (command === 'run') {
    const config = resolveVoiceConfig({
      dataDir: args.dataDir,
      dshBotPort: args.dshBotPort,
      audioBackend: args.audioBackend ?? 'auto',
      fastBrainEndpoint: args.fastBrainEndpoint,
      fastBrainProfile: args.fastBrainProfile,
      asrAdapter: args.asrAdapter,
      ttsAdapter: args.ttsAdapter,
    })
    const engine = createVoiceEngine(config)
    await engine.start()
    process.stdout.write('dsh-bot voice engine listening (full duplex). Ctrl+C to stop.\n')
    process.stdout.write('audio=' + engine.audio.kind + ' state=' + engine.machine.state + '\n')
    const shutdown = async () => {
      await engine.stop()
      process.exit(0)
    }
    process.on('SIGINT', shutdown)
    process.on('SIGTERM', shutdown)
    return
  }

  process.stderr.write('usage: dsh-bot-voice <check|doctor|models|setup|run>\n')
  process.exitCode = 1
}

main().catch((error) => {
  process.stderr.write(String(error instanceof Error ? error.stack ?? error.message : error) + '\n')
  process.exit(1)
})
