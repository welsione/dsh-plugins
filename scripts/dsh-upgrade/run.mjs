#!/usr/bin/env node
/**
 * DSH auto-upgrade orchestrator.
 *
 * Detection: every npm dist-tag channel listed in state.json (latest, next,
 * alpha) is checked; versions already in `processed` are skipped, and versions
 * with an open `[dsh-upgrade] DSH <version>` issue are skipped until a manual
 * dispatch retries them.
 *
 * Per version:
 *   1. deterministic engines.dsh bump (prepare.mjs)
 *   2. install that exact DSH version into a throwaway npm prefix
 *   3. run the DSH headless migration agent (known-good `agentDshVersion` from
 *      state.json) so every new release is audited against its upgrade guides.
 *      The agent's model requests go directly to OpenCode Go through
 *      `scripts/dsh-upgrade/opencode-go.patch.yml`; its API keys come from the
 *      OPENCODE_GO_API_KEY* environment (one or more GitHub Actions secrets)
 *      and are rotated on key/quota failures. The agent may edit plugins/** only
 *      and may make no code changes when the plugins are already compatible
 *   4. run the repo tests + validate.mjs against the target CLI (isolated
 *      DSH_HOME); green is the merge gate
 *   5. on green: record the version in state.json, commit on a branch, open a
 *      PR and squash-merge it; on validation failure: open/update an issue with
 *      the diagnostics, leave the version unprocessed and exit non-zero
 *
 * Optional flags:
 *   --target <version>  force one exact version (manual retry, ignores state/issue blocks)
 *   --dry-run           detect and print only; do not install or modify anything
 *
 * Environment: GITHUB_REPOSITORY (or gh repo view), GH_TOKEN/GITHUB_TOKEN for
 * gh CLI in Actions, OPENCODE_GO_API_KEY_1..N / OPENCODE_GO_API_KEYS for the
 * migration agent, optional GITHUB_RUN_URL only via standard GITHUB_* variables.
 */
import { appendFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import process from 'node:process'
import semver from 'semver'
import {
  DSH_PACKAGE,
  ISSUE_PREFIX,
  REPO_ROOT,
  collectOpenCodeGoKeys,
  discoverPlugins,
  exec,
  fetchPackument,
  isMain,
  log,
  looksLikeKeyFailure,
  parseCliArgs,
  readState,
  redactSecrets,
  resolveChannelVersions,
  resolveExecutable,
  selectPendingVersions,
  tail,
  writeState,
} from './lib.mjs'
import { prepareVersion } from './prepare.mjs'

const BRANCH_PREFIX = 'dsh-upgrade/'
const OPENCODE_GO_PATCH = path.join(REPO_ROOT, 'scripts', 'dsh-upgrade', 'opencode-go.patch.yml')
let installedAgentVersion = null
let agentKeyCursor = null

function git(args, options = {}) {
  return exec('git', args, { cwd: REPO_ROOT, ...options })
}

function gh(args, options = {}) {
  return exec('gh', args, { cwd: REPO_ROOT, ...options })
}

function requireOk(result, label) {
  if (!result.ok) {
    throw new Error(`${label} failed (exit ${result.status}${result.signal ? `, signal ${result.signal}` : ''}):\n${tail(result.stderr || result.stdout, 30, 4000)}`)
  }
  return result
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function getRepo() {
  if (process.env.GITHUB_REPOSITORY) return process.env.GITHUB_REPOSITORY
  const viewed = gh(['repo', 'view', '--json', 'nameWithOwner', '--jq', '.nameWithOwner'])
  return viewed.ok ? viewed.stdout.trim() : ''
}

function getRunUrl() {
  const server = process.env.GITHUB_SERVER_URL || 'https://github.com'
  const repo = process.env.GITHUB_REPOSITORY
  const runId = process.env.GITHUB_RUN_ID
  return repo && runId ? `${server}/${repo}/actions/runs/${runId}` : ''
}

function listOpenIssues(repo) {
  if (!repo) return []
  const result = gh(['issue', 'list', '--repo', repo, '--state', 'open', '--limit', '200', '--json', 'number,title'])
  if (!result.ok) {
    log(`WARN: cannot list open issues for ${repo}: ${tail(result.stderr || result.stdout, 3, 1000)}`)
    return []
  }
  try {
    const parsed = JSON.parse(result.stdout)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function issueTitle(version) {
  return `${ISSUE_PREFIX} DSH ${version} 升级未通过验证`
}

function issueForVersion(issues, version) {
  const exact = issueTitle(version)
  return issues.find((issue) => typeof issue.title === 'string' && (issue.title === exact || issue.title.startsWith(`${ISSUE_PREFIX} DSH ${version} `))) ?? null
}

function changedPathFromLine(line) {
  let p = line.slice(3)
  const arrow = p.indexOf(' -> ')
  if (arrow >= 0) p = p.slice(arrow + 4)
  if (p.startsWith('"') && p.endsWith('"')) {
    try {
      p = JSON.parse(p)
    } catch {
      /* keep raw */
    }
  }
  return p
}

function listChangedFiles() {
  const status = git(['status', '--porcelain=v1', '-uall'])
  if (!status.ok) return []
  return status.stdout.split(/\r?\n/).filter(Boolean).map(changedPathFromLine)
}

function prepareBranch(version) {
  const status = git(['status', '--porcelain'])
  if (!status.ok) throw new Error(`git status failed: ${tail(status.stderr, 10, 1000)}`)
  if (status.stdout.trim() !== '') throw new Error(`working tree is not clean before DSH ${version}:\n${tail(status.stdout, 20, 2000)}`)
  requireOk(git(['fetch', 'origin', 'main']), 'git fetch origin main')
  const suffix = `${process.env.GITHUB_RUN_ID || Date.now()}-${process.env.GITHUB_RUN_ATTEMPT || '1'}`
  const branch = `${BRANCH_PREFIX}${version}-${suffix}`
  requireOk(git(['checkout', '-B', branch, 'origin/main']), `git checkout -B ${branch} origin/main`)
  return branch
}

function syncMain() {
  requireOk(git(['fetch', 'origin', 'main']), 'git fetch origin main')
  requireOk(git(['checkout', '-B', 'main', 'origin/main']), 'git checkout -B main origin/main')
}

function resetWorkspace() {
  git(['fetch', 'origin', 'main'])
  git(['reset', '--hard', 'origin/main'])
  git(['clean', '-fd'])
  git(['checkout', '-B', 'main', 'origin/main'])
}

function installTargetDsh(version) {
  const base = process.env.RUNNER_TEMP || tmpdir()
  const prefix = mkdtempSync(path.join(base, 'dsh-target-'))
  log(`installing target DSH ${version} into ${prefix}`)
  const install = exec('npm', ['install', '--prefix', prefix, '--no-fund', '--no-audit', '--loglevel=error', `${DSH_PACKAGE}@${version}`], {
    cwd: REPO_ROOT,
    env: process.env,
    timeout: 20 * 60 * 1000,
  })
  if (!install.ok) {
    rmSync(prefix, { recursive: true, force: true })
    throw new Error(`npm install ${DSH_PACKAGE}@${version} failed:\n${tail(install.stderr || install.stdout, 30, 3000)}`)
  }
  const bin = path.join(prefix, 'node_modules', '.bin', process.platform === 'win32' ? 'dsh.cmd' : 'dsh')
  const pkgDir = path.join(prefix, 'node_modules', '@deepseek-ai', 'dsh')
  const check = exec(bin, ['--version'], { timeout: 30000 })
  if (!check.ok || check.stdout.trim() !== version) {
    rmSync(prefix, { recursive: true, force: true })
    throw new Error(`installed target dsh reports ${JSON.stringify(check.stdout.trim())}, expected ${version}`)
  }
  return { prefix, bin, pkgDir, nodeModules: path.join(prefix, 'node_modules') }
}

function ensureAgentDsh(version) {
  if (installedAgentVersion === version) return
  log(`installing DSH ${version} globally as the migration agent runner`)
  const install = exec('npm', ['install', '-g', '--no-fund', '--no-audit', '--loglevel=error', `${DSH_PACKAGE}@${version}`], {
    cwd: REPO_ROOT,
    env: process.env,
    timeout: 20 * 60 * 1000,
  })
  if (!install.ok) {
    throw new Error(`npm install -g ${DSH_PACKAGE}@${version} failed:\n${tail(install.stderr || install.stdout, 30, 3000)}`)
  }
  const resolved = resolveExecutable('dsh')
  const check = resolved ? exec(resolved, ['--version'], { timeout: 30000 }) : { ok: false, stdout: '', stderr: 'dsh not found' }
  if (!check.ok || check.stdout.trim() !== version) {
    throw new Error(`agent dsh reports ${JSON.stringify(check.stdout.trim())}, expected ${version}`)
  }
  installedAgentVersion = version
}

function baselineVersion(state, target) {
  const older = state.processed.filter((version) => semver.valid(version) && semver.lt(version, target)).sort(semver.compare)
  return older.length > 0 ? older[older.length - 1] : '(none)'
}

function buildAgentPrompt({ version, baseline, target, plugins, repoRoot }) {
  return [
    `你是 dsh-plugins 仓库的自动升级工程师。目标：针对 DSH ${version} 的更新，审计并升级本仓库 plugins/ 下的所有插件，使它们兼容并验证通过 DSH ${version}。`,
    '',
    '环境信息：',
    `- 仓库根目录：${repoRoot}`,
    `- 本仓库上次已处理的 DSH 基线版本：${baseline}；目标是 ${version}`,
    `- 目标 DSH ${version} 安装前缀：${target.prefix}`,
    `- 目标版本 CLI：${target.bin}（运行它 --version 应输出 ${version}）`,
    `- 目标版本的 @deepseek-ai/* 包源码与 README：${target.nodeModules}/@deepseek-ai/`,
    `- 目标版本的升级指南：${target.pkgDir}/docs/upgrade-guide/（README.md 是按版本 vT 汇总的索引，vT 表示升级前版本，每个条目有 guide.md / guide.zh.md）`,
    `- 本仓库插件：${plugins.join(', ')}`,
    '- 注意：当前 PATH 上的 `dsh` 是升级代理自身使用的已知可用版本，不是目标版本；验证插件请使用上面的目标版本 CLI。',
    '',
    '步骤：',
    `1. 读 ${target.pkgDir}/docs/upgrade-guide/README.md 的索引。重点看从基线 ${baseline} 之后（包括基线所在或前一个 rc 分组，若其中条目实际对应 ${version} 的变更）每一节里与插件 surface 有关的变化：subagent / agent / session / tool / cordis / service / plugin / config 等。必要时直接查看目标版本 @deepseek-ai/* 包的源码与 README 验证。`,
    '2. 逐个检查 plugins/* 的 package.json、cordis.patch.yml、lib/*.js、test/*：列出它使用的 DSH service/扩展点、@deepseek-ai/* 导入，以及从 DSH 源码复制/改写的本地实现（例如 lib/seam.js）。对照目标版本源码/README/升级指南判断哪些需要改。',
    `3. 直接修改插件源码、测试、配置和文档，使其在 DSH ${version} 上正确工作。若核对后插件已完全兼容，可以不改插件文件，直接报告“无需代码变更”。保持已有行为与测试覆盖；接口变化导致测试必须调整时，保留同等或更强的断言并说明原因。`,
    '',
    '硬性约束：',
    '- 只允许修改 plugins/ 下的文件；根目录只有 README.md 在确有必要时允许修改。禁止修改 .github/、scripts/、根 package.json、package-lock.json。',
    '- 不要修改 plugins/*/package.json 里的 engines.dsh（流程已设置为兼容区间；如确需调整，请在最终答复里说明原因）。',
    '- 禁止删除或弱化测试来让测试变绿；禁止在测试或脚本里写死版本号来绕过检查。',
    '- 不要 git commit、不要创建分支、不要 push；只修改工作区文件。',
    '- 不要读取、输出或写入任何密钥/凭据。',
    '',
    '验证（必须执行，升级代理运行后流程也会再次执行这两项）：',
    '- 在仓库根目录运行 `npm test`，直到全部通过。',
    `- 运行 \`node scripts/dsh-upgrade/validate.mjs --version ${version} --dsh ${target.bin}\` 自检（只读使用，禁止修改该脚本），确认每个插件安装、层生效、启动冒烟都 PASS。`,
    '- 如果某项验证受环境限制无法运行，在最终答复里明确写出未验证项与原因。',
    '',
    '最后请用中文给出简要报告：修改了哪些文件、每个插件的迁移要点、`npm test` 与 validate 的结果、仍存在的风险。',
  ].join('\n')
}

function runAgentAttempt(prompt, apiKey) {
  // Least privilege: the agent edits the workspace and runs tests; it gets one
  // OpenCode Go key for this attempt and no GitHub / Actions runtime tokens.
  const agentEnv = { ...process.env }
  for (const name of Object.keys(agentEnv)) {
    if (
      /^OPENCODE_GO_API_KEY(_\d+)?$/.test(name) ||
      name === 'OPENCODE_GO_API_KEYS' ||
      name === 'DEEPSEEK_API_KEY' ||
      ['GH_TOKEN', 'GITHUB_TOKEN', 'ACTIONS_RUNTIME_TOKEN', 'ACTIONS_ID_TOKEN_REQUEST_TOKEN', 'ACTIONS_ID_TOKEN_REQUEST_URL', 'ACTIONS_RESULTS_URL', 'ACTIONS_CACHE_URL'].includes(name)
    ) {
      delete agentEnv[name]
    }
  }
  agentEnv.OPENCODE_GO_API_KEY = apiKey
  return exec('dsh', ['--profile', 'headless', '--patch', OPENCODE_GO_PATCH, '--permission-mode', 'danger-full-access', '--approval-policy', 'never', '-'], {
    cwd: REPO_ROOT,
    env: agentEnv,
    input: prompt,
    timeout: 45 * 60 * 1000,
    maxBuffer: 128 * 1024 * 1024,
  })
}

function runAgentWithRotation(prompt, keys = collectOpenCodeGoKeys()) {
  if (keys.length === 0) throw new Error('no OpenCode Go API key is configured')
  if (agentKeyCursor === null) {
    const seed = Number.parseInt(process.env.GITHUB_RUN_ID || '', 10)
    agentKeyCursor = Number.isFinite(seed) ? seed % keys.length : 0
  }
  let last = null
  const start = agentKeyCursor
  for (let offset = 0; offset < keys.length; offset += 1) {
    const index = (start + offset) % keys.length
    log(`running upgrade agent with OpenCode Go key #${index + 1}/${keys.length}`)
    const result = runAgentAttempt(prompt, keys[index])
    last = {
      ...result,
      stdout: redactSecrets(result.stdout, keys),
      stderr: redactSecrets(result.stderr, keys),
    }
    if (last.ok) {
      agentKeyCursor = index
      return last
    }
    if (!looksLikeKeyFailure(`${last.stdout}\n${last.stderr}`)) {
      log(`agent attempt with key #${index + 1} failed for a non-key reason; not rotating`)
      return last
    }
    log(`agent attempt with key #${index + 1} hit a key/quota/rate-limit failure; trying the next key`)
  }
  agentKeyCursor = (start + 1) % keys.length
  return last
}

function runChecks(version, target) {
  const tests = exec('npm', ['test'], { cwd: REPO_ROOT, env: process.env, timeout: 20 * 60 * 1000 })
  const validation = exec(process.execPath, ['scripts/dsh-upgrade/validate.mjs', '--version', version, '--dsh', target.bin], {
    cwd: REPO_ROOT,
    env: process.env,
    timeout: 30 * 60 * 1000,
  })
  return { tests, validation, ok: tests.ok && validation.ok }
}

function reportChecks(checks, stage = '') {
  const prefix = stage ? `${stage}: ` : ''
  log(`${prefix}npm test: ${checks.tests.ok ? 'PASS' : 'FAIL'}`)
  if (!checks.tests.ok) log(tail(`${checks.tests.stdout}\n${checks.tests.stderr}`, 60, 6000))
  const validationTail = tail(`${checks.validation.stdout}\n${checks.validation.stderr}`, checks.validation.ok ? 8 : 70, checks.validation.ok ? 1500 : 7000)
  log(`${prefix}validate: ${checks.validation.ok ? 'PASS' : 'FAIL'}${validationTail ? `\n${validationTail}` : ''}`)
}

function checksFailureText(checks) {
  const parts = []
  if (!checks.tests.ok) parts.push(`npm test FAIL:\n${tail(`${checks.tests.stdout}\n${checks.tests.stderr}`, 60, 4000)}`)
  if (!checks.validation.ok) parts.push(`validate FAIL:\n${tail(`${checks.validation.stdout}\n${checks.validation.stderr}`, 70, 4000)}`)
  return parts.join('\n\n')
}

function restoreDisallowedPaths() {
  const status = git(['status', '--porcelain=v1', '-uall'])
  if (!status.ok) return
  for (const line of status.stdout.split(/\r?\n/).filter(Boolean)) {
    const p = changedPathFromLine(line)
    if (p === 'README.md' || p.startsWith('plugins/')) continue
    const tracked = git(['ls-files', '--error-unmatch', '--', p]).ok
    if (tracked) git(['checkout', 'HEAD', '--', p])
    else rmSync(path.join(REPO_ROOT, p), { recursive: true, force: true })
    log(`reverted agent change outside allowed paths: ${p}`)
  }
}

function updateStateAfterSuccess(version) {
  const state = readState()
  if (!state.processed.includes(version)) state.processed.push(version)
  writeState(state)
}

function closeOpenIssueForVersion(repo, version, prUrl) {
  if (!repo) return
  const issue = issueForVersion(listOpenIssues(repo), version)
  if (!issue) return
  const comment = `DSH ${version} 的自动升级已通过验证并合并${prUrl ? `：${prUrl}` : ''}。`
  const closed = gh(['issue', 'close', String(issue.number), '--repo', repo, '--comment', comment])
  if (closed.ok) log(`closed issue #${issue.number} for DSH ${version}`)
  else log(`WARN: could not close issue #${issue.number}: ${tail(closed.stderr || closed.stdout, 3, 1000)}`)
}

async function fileFailureIssue(repo, version, detail) {
  if (!repo) {
    log('WARN: no GitHub repository resolved; skipping failure issue')
    return
  }
  const runUrl = getRunUrl()
  const title = issueTitle(version)
  const body = [
    `DSH \`${version}\` 的自动升级尝试未通过验证，因此**没有合并**，也没有把该版本记入 \`scripts/dsh-upgrade/state.json\` 的 processed。`,
    '',
    '只要本 issue 处于打开状态，定时检测会跳过这个版本（避免重复消耗 token / 重复失败）；修复后可在本 issue 关闭，或手动触发 `DSH Upgrade` 工作流并填写 `target_version` 重试。',
    '',
    detail ? `### 失败诊断\n\n\`\`\`text\n${tail(detail, 120, 6000)}\n\`\`\`` : '',
    runUrl ? `\n运行记录：${runUrl}` : '',
  ].filter((line) => line !== undefined).join('\n')
  const existing = issueForVersion(listOpenIssues(repo), version)
  if (existing) {
    const commented = gh(['issue', 'comment', String(existing.number), '--repo', repo, '--body', body])
    if (commented.ok) log(`commented on existing issue #${existing.number} for DSH ${version}`)
    else log(`WARN: could not comment on issue #${existing.number}: ${tail(commented.stderr || commented.stdout, 5, 1500)}`)
    return
  }
  const created = gh(['issue', 'create', '--repo', repo, '--title', title, '--body', body])
  if (created.ok) {
    const url = created.stdout.trim().split(/\r?\n/).find((line) => line.startsWith('https://')) || created.stdout.trim()
    log(`opened issue for failed DSH ${version}: ${url}`)
  } else {
    log(`WARN: could not create failure issue for DSH ${version}: ${tail(created.stderr || created.stdout, 8, 2000)}`)
  }
}

async function commitAndOpenMergePr({ version, branch, repo, agentUsed, prep, channels, runUrl, changedFiles }) {
  const title = `chore(dsh): support DSH ${version}`
  requireOk(git(['add', '-A']), 'git add -A')
  const commit = git(['commit', '-m', title])
  if (!commit.ok) throw new Error(`git commit failed:\n${tail(commit.stdout || commit.stderr, 20, 2000)}`)
  const headSha = requireOk(git(['rev-parse', 'HEAD']), 'git rev-parse HEAD').stdout.trim()
  requireOk(git(['push', '-u', 'origin', `HEAD:refs/heads/${branch}`]), 'git push')

  const channelsText = Object.entries(channels).map(([channel, versionAtTag]) => `${channel}=${versionAtTag}`).join(', ')
  const prepText = prep.changes.length
    ? prep.changes.map((change) => `\`${change.plugin}\`: \`engines.dsh\` \`${change.from ?? '(none)'}\` → \`${change.to}\``).join('；')
    : '`engines.dsh` 已兼容，无需改动'
  const body = [
    `## DSH ${version} 自动升级`,
    '',
    `- 目标版本：\`${version}\`（npm 通道：${channelsText || '(manual target)'}）`,
    `- 确定性升级：${prepText}`,
    `- 升级代理（DSH headless + OpenCode Go 多 key 轮换）：${agentUsed ? '已运行（审计目标版本升级指南并迁移插件；无需改动时只报告）' : '未运行'}`,
    `- 验证：\`npm test\` 通过；隔离 \`DSH_HOME\` 下以目标 DSH 完成 \`dsh plugin add\`、\`--dump-config\` 层检查与 web profile 启动冒烟`,
    `- 变更文件：${changedFiles.map((file) => `\`${file}\``).join(', ')}`,
    runUrl ? `- 运行记录：${runUrl}` : '',
    '',
    '由 `.github/workflows/dsh-upgrade.yml` 自动生成；全绿后自动合并到 `main`。',
  ].join('\n')

  const pr = gh(['pr', 'create', '--repo', repo, '--base', 'main', '--head', branch, '--title', title, '--body', body])
  if (!pr.ok) {
    log(`WARN: gh pr create failed (${tail(pr.stderr || pr.stdout, 3, 1000)}); falling back to direct push to main after green checks`)
    requireOk(git(['push', 'origin', 'HEAD:main']), 'git push origin HEAD:main (fallback)')
    syncMain()
    return { via: 'direct-push', url: '' }
  }
  const match = pr.stdout.match(/https:\/\/github\.com\/[^\s]+\/pull\/\d+/)
  const prUrl = match ? match[0] : pr.stdout.trim().split(/\r?\n/).filter(Boolean).pop()
  log(`opened PR for DSH ${version}: ${prUrl}`)

  let merged = null
  for (let attempt = 1; attempt <= 10; attempt += 1) {
    const merge = gh(['pr', 'merge', prUrl, '--repo', repo, '--squash', '--delete-branch', '--match-head-commit', headSha])
    if (merge.ok) {
      merged = merge
      break
    }
    log(`gh pr merge attempt ${attempt} failed: ${tail(merge.stderr || merge.stdout, 4, 1200)}`)
    await sleep(3000)
  }
  if (!merged) {
    throw new Error(`PR ${prUrl} was created and all checks are green, but auto-merge failed; merge it manually`)
  }
  log(`merged PR for DSH ${version}: ${prUrl}`)
  syncMain()
  return { via: 'pr', url: prUrl }
}

async function failVersion({ repo, version, detail, agentUsed, runUrl }) {
  log(`DSH ${version} upgrade failed; refusing to merge.`)
  await fileFailureIssue(repo, version, detail)
  resetWorkspace()
  return { status: 'failed', version, agentUsed }
}

async function processVersion(version, { repo, agentRunnerVersion, channels, runUrl }) {
  log(`=== processing DSH ${version} ===`)
  const branch = prepareBranch(version)
  let target = null
  try {
    const prep = prepareVersion({ targetVersion: version, repoRoot: REPO_ROOT })
    if (prep.changes.length === 0) log(`engines.dsh already accepts DSH ${version}; no manifest change`)
    else for (const change of prep.changes) log(`updated ${change.path}: engines.dsh ${change.from ?? '(none)'} -> ${change.to}`)

    target = installTargetDsh(version)

    const agentKeys = collectOpenCodeGoKeys()
    log(`invoking the DSH headless upgrade agent for DSH ${version} (runner ${agentRunnerVersion}, provider OpenCode Go, ${agentKeys.length} key(s))`)
    if (agentKeys.length === 0) {
      throw new Error('No OpenCode Go API key is configured; cannot run the DSH headless upgrade agent. Add repository Actions secrets OPENCODE_GO_API_KEY_1..4 (or OPENCODE_GO_API_KEY / OPENCODE_GO_API_KEYS) and re-run (no failure issue was filed, so the next run retries this version).')
    }
    ensureAgentDsh(agentRunnerVersion)
    const plugins = discoverPlugins(REPO_ROOT).map((plugin) => plugin.name)
    const prompt = buildAgentPrompt({
      version,
      baseline: baselineVersion(readState(), version),
      target,
      plugins,
      repoRoot: REPO_ROOT,
    })
    const headBefore = requireOk(git(['rev-parse', 'HEAD']), 'git rev-parse HEAD').stdout.trim()
    const startedAt = Date.now()
    const agent = runAgentWithRotation(prompt, agentKeys)
    log(`upgrade agent finished in ${Math.round((Date.now() - startedAt) / 1000)}s (exit ${agent.status}${agent.signal ? `, signal ${agent.signal}` : ''})`)
    if (agent.stdout) log(`agent final answer:\n${tail(agent.stdout, 40, 3000)}`)
    if (!agent.ok) log(`agent stderr:\n${tail(agent.stderr, 40, 3000)}`)
    if (!agent.ok) {
      return await failVersion({
        repo,
        version,
        agentUsed: true,
        runUrl,
        detail: `DSH headless 升级代理执行失败（exit ${agent.status}${agent.signal ? `, signal ${agent.signal}` : ''}）。\n\nstderr:\n${tail(agent.stderr, 50, 3000)}\n\nstdout:\n${tail(agent.stdout, 20, 1500)}`,
      })
    }
    const headAfter = git(['rev-parse', 'HEAD']).stdout.trim()
    if (headAfter !== headBefore) {
      log('agent created a commit; folding it back into the working tree')
      requireOk(git(['reset', '--mixed', headBefore]), 'git reset --mixed agent commit')
    }
    restoreDisallowedPaths()
    const checks = runChecks(version, target)
    reportChecks(checks)
    if (!checks.ok) {
      return await failVersion({
        repo,
        version,
        agentUsed: true,
        runUrl,
        detail: `升级代理运行后验证仍未通过。\n\n${checksFailureText(checks)}`,
      })
    }

    updateStateAfterSuccess(version)
    const changedFiles = listChangedFiles()
    if (changedFiles.length === 0) {
      log(`DSH ${version} validated; no repository changes needed`)
      return { status: 'verified', version, agentUsed: true }
    }
    const result = await commitAndOpenMergePr({ version, branch, repo, agentUsed: true, prep, channels, runUrl, changedFiles })
    closeOpenIssueForVersion(repo, version, result.url)
    log(`DSH ${version} ${result.via === 'pr' ? `merged via ${result.url}` : 'pushed directly to main'}`)
    return { status: 'merged', version, agentUsed: true, ...result }
  } finally {
    if (target) rmSync(target.prefix, { recursive: true, force: true })
    try {
      // Keep the workspace clean for the next version in this run.
      const dirty = git(['status', '--porcelain'])
      if (dirty.ok && dirty.stdout.trim() !== '') {
        log('workspace changed after version processing; resetting to origin/main for the next step')
        resetWorkspace()
      }
    } catch {
      /* ignore cleanup errors */
    }
  }
}

function writeStepSummary({ channels, processed, versions, skipped, results, dryRun }) {
  const file = process.env.GITHUB_STEP_SUMMARY
  if (!file) return
  const lines = ['## DSH 自动升级', '']
  lines.push(`- npm 通道：${Object.entries(channels).map(([channel, version]) => `\`${channel}\` = \`${version}\``).join('，') || '(none)'}`)
  lines.push(`- 已记录 processed：${processed.join(', ') || '(none)'}`)
  lines.push(`- 本次${dryRun ? '待处理（dry-run）' : '选中'}版本：${versions.join(', ') || '(none)'}`)
  if (Object.keys(skipped).length > 0) {
    lines.push(`- 因未关闭 issue 跳过：${Object.entries(skipped).map(([version, issue]) => `\`${version}\` (#${issue})`).join(', ')}`)
  }
  if (results.length > 0) {
    lines.push('', '| DSH 版本 | 结果 | 升级代理 | PR / 备注 |', '|---|---|---|---|')
    for (const result of results) {
      const outcome = result.status === 'merged' ? '已合并' : result.status === 'verified' ? '验证通过（无需改动）' : result.status === 'failed' ? '失败（未合并，已开 issue）' : result.status
      lines.push(`| ${result.version} | ${outcome} | ${result.agentUsed ? '已运行' : '未需要'} | ${result.url || ''} |`)
    }
  }
  appendFileSync(file, `${lines.join('\n')}\n`)
  log(`wrote step summary to ${file}`)
}

async function main() {
  const options = parseCliArgs(process.argv.slice(2), {
    target: '',
    dryRun: { type: 'boolean', default: false },
  })
  const repo = getRepo()
  const runUrl = getRunUrl()
  const state = readState()
  const agentRunnerVersion = state.agentDshVersion
  const packument = await fetchPackument()
  const channels = resolveChannelVersions(state, packument)
  const issues = listOpenIssues(repo)

  let versions = []
  const skipped = {}
  if (options.target) {
    versions = selectPendingVersions(state, packument, { target: options.target })
  } else {
    for (const version of selectPendingVersions(state, packument)) {
      const issue = issueForVersion(issues, version)
      if (issue) skipped[version] = issue.number
      else versions.push(version)
    }
  }

  log(`DSH channels: ${Object.entries(channels).map(([channel, version]) => `${channel}=${version}`).join(', ') || '(none)'}`)
  log(`processed: ${state.processed.join(', ') || '(none)'}`)
  log(`pending: ${versions.join(', ') || '(none)'}${Object.keys(skipped).length ? ` | skipped via open issues: ${Object.entries(skipped).map(([version, issue]) => `${version} (#${issue})`).join(', ')}` : ''}`)

  if (options.dryRun) {
    log('dry-run: detection only; not installing or modifying anything')
    writeStepSummary({ channels, processed: state.processed, versions, skipped, results: [], dryRun: true })
    return
  }
  if (versions.length === 0) {
    log('nothing to upgrade')
    writeStepSummary({ channels, processed: state.processed, versions, skipped, results: [], dryRun: false })
    return
  }

  const results = []
  for (const version of versions) {
    try {
      const result = await processVersion(version, { repo, agentRunnerVersion, channels, runUrl })
      results.push(result)
      if (result.status === 'failed') {
        process.exitCode = 1
        break
      }
    } catch (error) {
      log(`ERROR while processing DSH ${version}: ${error instanceof Error ? error.message : String(error)}`)
      results.push({ version, status: 'error', agentUsed: false, url: '' })
      process.exitCode = 1
      break
    }
  }
  writeStepSummary({ channels, processed: readState().processed, versions, skipped, results, dryRun: false })
  if (results.some((result) => result.status === 'failed' || result.status === 'error')) process.exitCode = 1
}

if (isMain(import.meta.url)) {
  main().catch((error) => {
    console.error(`[dsh-upgrade] fatal: ${error instanceof Error ? error.stack || error.message : String(error)}`)
    process.exitCode = 1
  })
}
