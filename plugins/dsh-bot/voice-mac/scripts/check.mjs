#!/usr/bin/env node
/**
 * Doctor command for the Mac Studio local voice stack.
 * Required: Node. Mac hardware tools are warnings unless --strict-mac.
 */

import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { arch, platform } from 'node:os'

const strictMac = process.argv.includes('--strict-mac')
const rows = []

function has(command, args = ['--version']) {
  const result = spawnSync(command, args, { encoding: 'utf8' })
  return result.error === undefined && result.status === 0
}

function add(name, ok, detail, required = false) {
  rows.push({ name, ok, detail, required })
}

const nodeOk = Number(process.versions.node.split('.')[0]) >= 22
add('node', nodeOk, process.version, true)
add('platform', true, platform() + '/' + arch(), false)
add('apple-silicon', platform() === 'darwin' && arch() === 'arm64', platform() + '/' + arch(), strictMac)
add('python3', has('python3', ['--version']), 'python3', strictMac)
add('swift', has('swift', ['--version']), 'swift', false)
add('mlx_lm', has('mlx_lm', ['--help']) || has('python3', ['-c', 'import mlx_lm']), 'mlx-lm / local OpenAI-compatible server', false)
add('sherpa-onnx', has('sherpa-onnx-online', ['--help']) || has('sherpa-onnx', ['--help']), 'Sherpa-ONNX streaming binary', false)
add('livekit', Boolean(process.env.LIVEKIT_URL), process.env.LIVEKIT_URL ? 'LIVEKIT_URL set' : 'optional local LiveKit', false)
add('say', platform() === 'darwin' && has('say', ['-v', '?']), 'macOS say fallback', false)
add('sox', has('rec', ['--version']) || has('sox', ['--version']), 'sox/rec for PCM capture fallback', false)
add('silero-model', existsSync(process.env.SILERO_VAD_MODEL || ''), process.env.SILERO_VAD_MODEL || 'SILERO_VAD_MODEL unset; energy VAD fallback', false)

let failed = false
for (const row of rows) {
  const mark = row.ok ? 'ok' : (row.required ? 'MISSING' : 'warn')
  if (!row.ok && row.required) failed = true
  process.stdout.write(mark.padEnd(8) + row.name.padEnd(16) + row.detail + '\n')
}

if (failed) {
  process.stderr.write('voice doctor found missing required dependencies\n')
  process.exit(1)
}
process.stdout.write('voice doctor: required checks passed\n')
