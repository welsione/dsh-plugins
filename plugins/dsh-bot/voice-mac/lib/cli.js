#!/usr/bin/env node
/**
 * CLI for the local full-duplex voice engine.
 *
 *   node lib/cli.js check
 *   node lib/cli.js setup
 *   node lib/cli.js run
 */

import { spawnSync } from 'node:child_process'
import { createWriteStream, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadSavedVoiceConfig, resolveVoiceConfig, resolveVoiceDataDir } from './config.js'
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
    else if (item === '--allow-mock') args.allowMock = true
    else args._.push(item)
  }
  return args
}

export async function resolveRunConfig(args = {}, env = process.env) {
  const dataDir = resolveVoiceDataDir({ dataDir: args.dataDir, env })
  const saved = loadSavedVoiceConfig(dataDir) ?? {}
  const production = args.allowMock !== true
  const savedAsr = String(saved.asrAdapter || '')
  const needsDiscover = Object.keys(saved).length === 0 || savedAsr === '' || savedAsr === 'mock' || savedAsr === 'auto'
  const discovered = needsDiscover
    ? await discoverModels({ modelDirs: env.VOICE_MODELS_DIR ? [env.VOICE_MODELS_DIR, '/Volumes/Data/models'] : undefined })
    : undefined
  const suggested = discovered?.config ?? {}
  const audioBackend = args.audioBackend
    ?? saved.audioBackend
    ?? (process.platform === 'darwin' ? 'macos' : (production ? 'macos' : 'mock'))
  const config = resolveVoiceConfig({
    ...saved,
    ...suggested,
    dataDir,
    dshBotDataDir: dataDir,
    dshBotPort: args.dshBotPort ?? saved.dshBotPort,
    audioBackend,
    fastBrainEndpoint: args.fastBrainEndpoint ?? saved.fastBrainEndpoint,
    fastBrainProfile: args.fastBrainProfile ?? saved.fastBrainProfile ?? suggested.fastBrainProfile,
    fastBrainModel: saved.fastBrainModel ?? suggested.fastBrainModel,
    asrAdapter: args.asrAdapter
      ?? ((saved.asrAdapter && saved.asrAdapter !== 'mock' && saved.asrAdapter !== 'auto') ? saved.asrAdapter : (suggested.asrAdapter || saved.asrAdapter)),
    ttsAdapter: args.ttsAdapter ?? saved.ttsAdapter ?? suggested.ttsAdapter,
    sherpaParaformerDir: saved.sherpaParaformerDir ?? suggested.sherpaParaformerDir,
    sherpaSensevoiceDir: saved.sherpaSensevoiceDir ?? suggested.sherpaSensevoiceDir,
    whisperModel: saved.whisperModel ?? suggested.whisperModel,
    env,
  })
  if (production && config.fastBrainProfile === 'mock' && !args.fastBrainProfile && !saved.fastBrainProfile) {
    throw new Error('voice-mac run refused mock fast brain; save a real profile in voice-config.json or pass --profile')
  }
  if (production && config.audioBackend === 'mock' && process.platform === 'darwin') {
    throw new Error('voice-mac run refused mock audio on macOS; build native/macos-audio or pass --audio mock --allow-mock')
  }
  if (production && (config.asrAdapter === 'mock' || config.asrAdapter === 'auto')) {
    const detail = discovered?.runtime?.sherpaRuntime?.detail
      || 'no local ASR runtime/model is available'
    throw new Error('voice-mac run refused mock ASR; ' + detail + '. Pass --asr mock --allow-mock only for tests')
  }
  return { config, dataDir, saved, discovered }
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
        modelDirs: discovered.modelDirs,
        suggested: discovered.config,
        runtime: discovered.runtime,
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
    const { config, dataDir, saved } = await resolveRunConfig(args)
    if (Object.keys(saved ?? {}).length === 0) {
      // First run: persist the discovered local stack so the settings page
      // shows the real engine selection instead of host defaults.
      writeFileSync(join(dataDir, 'voice-config.json'), JSON.stringify({
        fastBrainProfile: config.fastBrainProfile,
        asrAdapter: config.asrAdapter,
        ttsAdapter: config.ttsAdapter,
        keepAlive: config.keepAlive,
        vadThreshold: config.vadThreshold,
        bargeInMinSpeechMs: config.bargeInMinSpeechMs,
        wakeWords: config.wakeWords,
        requireWakeWord: config.requireWakeWord,
        interruptSensitivity: config.interruptSensitivity,
        interruptUrgent: config.interruptUrgent,
        interruptSafety: config.interruptSafety,
        interruptBackchannel: config.interruptBackchannel,
        safetyLevel: 'standard',
        botOverrides: config.botOverrides,
        voiceMap: config.voiceMap,
      }, null, 2) + '\n')
    }
    const engine = createVoiceEngine(config)
    const eventLog = process.env.DSH_VOICE_EVENT_LOG
      ? createWriteStream(process.env.DSH_VOICE_EVENT_LOG, { flags: 'a' })
      : undefined
    engine.onEvent((event) => {
      if (event.type === 'error') {
        process.stderr.write('[voice error] ' + String(event.message ?? 'unknown') + '\n')
      }
      if (eventLog !== undefined && event.type !== 'slow_event') {
        try { eventLog.write(JSON.stringify({ at: Date.now(), ...event }) + '\n') } catch { /* log is best effort */ }
      }
    })
    await engine.start()
    process.stdout.write('dsh-bot voice engine listening (full duplex). Ctrl+C to stop.\n')
    process.stdout.write('audio=' + engine.audio.kind + ' profile=' + config.fastBrainProfile + ' asr=' + config.asrAdapter + ' tts=' + config.ttsAdapter + '\n')
    const shutdown = async () => {
      await engine.stop()
      process.exit(0)
    }
    process.on('SIGINT', shutdown)
    process.on('SIGTERM', shutdown)
    return
  }

  if (command === 'print-config') {
    const resolved = await resolveRunConfig({ ...args, allowMock: true })
    process.stdout.write(JSON.stringify(resolved.config, null, 2) + '\n')
    return
  }

  process.stderr.write('usage: dsh-bot-voice <check|doctor|models|setup|run|print-config>\n')
  process.exitCode = 1
}

const invoked = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]
if (invoked) {
  main().catch((error) => {
    process.stderr.write(String(error instanceof Error ? error.stack ?? error.message : error) + '\n')
    process.exit(1)
  })
}
