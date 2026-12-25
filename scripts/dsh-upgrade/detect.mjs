#!/usr/bin/env node
/**
 * Detect DSH releases that this repo has not processed yet.
 *
 * Reads the configured npm dist-tag channels from state.json (latest, next,
 * alpha by default), asks the npm registry what each channel currently points
 * at, and prints the versions not yet in `processed`. An explicit `--target`
 * forces one exact version (manual retry).
 *
 * Usage:
 *   node scripts/dsh-upgrade/detect.mjs [--target <version>] [--skip v1,v2]
 *     [--state <path>] [--output <file>] [--github-output] [--json]
 */
import { appendFileSync, writeFileSync } from 'node:fs'
import {
  STATE_PATH,
  fetchPackument,
  isMain,
  parseCliArgs,
  readState,
  resolveChannelVersions,
  selectPendingVersions,
} from './lib.mjs'

export async function detectVersions({ statePath = STATE_PATH, target, skip = [], registry } = {}) {
  const state = readState(statePath)
  const packument = await fetchPackument(registry ? { registry } : {})
  const channels = resolveChannelVersions(state, packument)
  const versions = selectPendingVersions(state, packument, { target: target || undefined, skip })
  return { channels, versions, processed: state.processed }
}

async function main() {
  const options = parseCliArgs(process.argv.slice(2), {
    target: '',
    skip: { type: 'list', default: [] },
    state: STATE_PATH,
    output: '',
    githubOutput: { type: 'boolean', default: false },
    json: { type: 'boolean', default: false },
  })
  const result = await detectVersions({
    statePath: options.state,
    target: options.target || undefined,
    skip: options.skip,
  })

  if (options.json) {
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`)
  } else {
    const channels = Object.entries(result.channels).map(([channel, version]) => `${channel}=${version}`).join(' ') || '(none)'
    console.log(`channels: ${channels}`)
    console.log(`processed: ${result.processed.join(', ') || '(none)'}`)
    console.log(`pending: ${result.versions.join(', ') || '(none)'}`)
  }

  if (options.output) writeFileSync(options.output, `${JSON.stringify(result, null, 2)}\n`)

  if (options.githubOutput) {
    const outputFile = process.env.GITHUB_OUTPUT
    if (!outputFile) throw new Error('--github-output requires the GITHUB_OUTPUT environment variable')
    appendFileSync(outputFile, `versions=${JSON.stringify(result.versions)}\nhas_updates=${result.versions.length > 0}\n`)
  }
}

if (isMain(import.meta.url)) {
  main().catch((error) => {
    console.error(`[dsh-upgrade] detect failed: ${error instanceof Error ? error.message : String(error)}`)
    process.exitCode = 1
  })
}
