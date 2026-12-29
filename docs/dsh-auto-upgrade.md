# DSH 自动升级指南

仓库自带一条 GitHub Actions 自动升级流程：持续跟踪 DeepSeek Harness（DSH）的新版本，审计并迁移 `plugins/*` 下的插件，验证全绿后自动合并到 `main`。根 [README](../README.md) 只保留摘要；本文件记录完整机制、配置与运维排查。

## 入口与触发

- 工作流：[`.github/workflows/dsh-upgrade.yml`](../.github/workflows/dsh-upgrade.yml)
- 定时：每 6 小时检查一次（cron `23 */6 * * *`，UTC）
- 手动：`workflow_dispatch`，可填 `target_version`（强制重试指定版本）或 `dry_run`（只探测）
- 跟踪通道：[`scripts/dsh-upgrade/state.json`](../scripts/dsh-upgrade/state.json) 的 `channels`（默认 `latest` / `next` / `alpha`），取 npm `@deepseek-ai/dsh` 的 dist-tags

```bash
# 立即运行一次常规检测（有新版本才真正升级）
gh workflow run dsh-upgrade.yml --repo welsione/dsh-plugins --ref main
# 只探测，不安装/不改文件
gh workflow run dsh-upgrade.yml --repo welsione/dsh-plugins --ref main -f dry_run=true
# 强制重试某个版本（绕过 processed 与 issue 阻塞）
gh workflow run dsh-upgrade.yml --repo welsione/dsh-plugins --ref main -f target_version=0.4.0-alpha.1
```

## 每个新版本的处理流程

由 [`scripts/dsh-upgrade/run.mjs`](../scripts/dsh-upgrade/run.mjs) 驱动，按版本从旧到新依次处理：

1. **维护兼容矩阵（不丢旧版本）**：每个插件已支持的 DSH 区间登记在 [`scripts/dsh-upgrade/compat.json`](../scripts/dsh-upgrade/compat.json)（每个区间包含 `range` 与已验证的代表版本 `verified`）。如果目标版本不在任何已登记区间内，[`prepare.mjs`](../scripts/dsh-upgrade/prepare.mjs) 只**追加**目标版本所在的新兼容线 `>=<target> <下一个兼容边界>`（DSH 0.x 取下一个 minor，例如目标 `0.4.0-alpha.1` 得到 `>=0.4.0-alpha.1 <0.5.0-0`），旧区间保持不变；`engines.dsh` 写成所有已登记区间的并集（如 `>=0.3.0-rc.5 <0.4.0-0 || >=0.4.0-alpha.1 <0.5.0-0`）。
   - 新加入的插件如果不在 `compat.json` 中，会先按其现有 `engines.dsh` 的每个 OR 区间、取 npm 上该区间的最低/最高已发布版本作为初始验证代表。
   - 每次验证的矩阵 = 每个区间已验证的最低/最新版本代表（每区间最多两个）+ 本次目标版本。
2. **安装矩阵中的全部 DSH 版本**：把验证矩阵里的每个 DSH 版本都安装到临时 npm prefix，后续各组合验证与升级代理都使用这些 CLI；同时把 `agentDshVersion` 指定的 DSH CLI 安装为升级代理运行器。
3. **升级代理**：用 `dsh --profile headless --patch scripts/dsh-upgrade/opencode-go.patch.yml` 运行 DSH headless。代理：
   - 阅读目标版本 `docs/upgrade-guide/` 与 `@deepseek-ai/*` 包源码/README；
   - 按验证矩阵要求**同时兼容旧版本与新版本**（不能为了新版本只保留新版本区间；必要时通过版本兼容层实现）；
   - 审计并修改 `plugins/**`（根 `README.md` 确有必要时也可改；`.github/`、`scripts/`、根 `package.json` / `package-lock.json` 若被改动会被回滚）；
   - 每个新版本都会过一遍；无需改动时只报告，不改插件文件。
4. **合并门禁**：
   - 根目录 `npm test`（全部 workspace 插件测试 + `scripts/dsh-upgrade/*.test.mjs`）；
   - [`validate.mjs`](../scripts/dsh-upgrade/validate.mjs) 对**每个插件 × 矩阵中的每个 DSH 版本**逐一验证：在一次性 `DSH_HOME` 中 `npm pack` → `dsh plugin --profile web add` → 检查 `dsh.profile.bundles` → `--dump-config` 层检查 → web profile 启动冒烟（启动后稳定存活 `bootSeconds`）。所有组合都必须通过。
5. **全绿落库**：`state.json` 的 `processed` 加入该版本；把目标版本记入 `compat.json` 中接受它的区间（`verified` 保留该区间最低与最新代表），并重新将 `engines.dsh` 写成全部已验证区间的并集 → 分支提交 `chore(dsh): support DSH <version>` → 开 PR（正文附验证矩阵）→ squash 合并到 `main`。如果 token 不能建 PR，会在测试全绿后回退为直接推送 `main`。
6. **失败兜底**：任何组合（新目标或旧版本）验证失败都不合并，自动开/更新 issue `[dsh-upgrade] DSH <version> 升级未通过验证`，附失败组合、诊断与运行链接；**不会自动删掉旧版本区间**。确需放弃某个已登记区间时，人工从 `compat.json` 删除对应 `entries` 并提交。该 issue 打开期间定时检测会跳过这个版本，避免重复消耗。修复后关闭 issue，或用 `target_version` 手动重试。

> 如果只是缺少 OpenCode Go key secret 导致代理无法启动，工作流会直接失败并在日志中报错，不创建 issue；配置好 secret 后下一次运行会重试。

## 状态与记录

[`scripts/dsh-upgrade/state.json`](../scripts/dsh-upgrade/state.json) 是权威状态文件：

- `channels`：要跟踪的 npm dist-tag 通道（`latest` / `next` / `alpha`）
- `processed`：已经完成验证并合并的目标 DSH 版本；其中的版本不会再被自动处理
- `agentDshVersion`：升级代理自身运行的 DSH CLI 版本（当前固定 `0.3.0-rc.5`，不随目标版本自动前移）

升级记录在哪看：

| 想看什么 | 位置 |
|---|---|
| 已处理哪些 DSH 版本 | [`state.json`](../scripts/dsh-upgrade/state.json) 的 `processed` |
| 各插件声明并验证支持哪些 DSH 区间 | [`compat.json`](../scripts/dsh-upgrade/compat.json) 的 `entries`（`engines.dsh` 是其区间并集） |
| 每次运行结果与 Summary | [DSH Upgrade Actions](https://github.com/welsione/dsh-plugins/actions/workflows/dsh-upgrade.yml)（运行详情页的 Summary 与步骤日志） |
| 实际改了哪些文件 | [升级 PR](https://github.com/welsione/dsh-plugins/pulls?q=is%3Apr+%22support+DSH%22) 与 [提交历史](https://github.com/welsione/dsh-plugins/commits/main/) |
| 哪些版本升级失败/被阻塞 | [升级相关 Issues](https://github.com/welsione/dsh-plugins/issues?q=is%3Aissue+%22dsh-upgrade%22) |
| 各插件版本变更 | [Antigravity CHANGELOG](../plugins/dsh-subagent-antigravity/CHANGELOG.md) · [Subagent Router CHANGELOG](../plugins/dsh-subagent-router/CHANGELOG.md) |

> `processed` 只表示该目标版本跑过并通过了当时的门禁，不等同于插件在所有版本上的完整兼容性证明。

## 升级代理：OpenCode Go 配置

GitHub 托管 runner 访问不到本机 Magpie 网关（`http://127.0.0.1:3425`），所以通过仓库内 [`scripts/dsh-upgrade/opencode-go.patch.yml`](../scripts/dsh-upgrade/opencode-go.patch.yml) 让 DSH headless 直连 OpenCode Go：

- OpenAI 兼容端点：`https://opencode.ai/inference/go/openai/v1`
- 模型：`deepseek-v4.1-flash`（reasoning effort `max`）
- patch 覆盖 `llm-pi-ai` 的 `opencode-go` provider 与 `agent-default-model`；provider 通过 `apiKeyEnv: OPENCODE_GO_API_KEY` 从启动环境读取 key

Actions secrets 里配置 key（至少一个，推荐 4 个都配）：

- `OPENCODE_GO_API_KEY_1` ～ `OPENCODE_GO_API_KEY_4`
- 或只配一个 `OPENCODE_GO_API_KEY`
- 或 `OPENCODE_GO_API_KEYS`（换行 / 逗号 / 空格分隔多个 key）

不需要 `DEEPSEEK_API_KEY`。

多 key 轮换：

- 每次代理尝试只把一个 key 注入子进程的 `OPENCODE_GO_API_KEY`；其它 key 及 GitHub / Actions token 会从子进程环境中移除。
- 起始 key 由 `GITHUB_RUN_ID` 计算；遇到 401 / 402 / 403 / 429、quota、rate-limit、usage limit、balance is empty 等 key 相关失败，自动切换下一个 key；非 key 原因失败不重试。
- 日志与 issue 只显示 key 序号；输出中的完整 key 值会被替换为 `<redacted-key>`。
- 如果 4 个 key 都额度用尽，本次代理失败并按失败流程开 issue（不合并），等额度恢复后重试。

## 仓库前置条件

- 至少配置一个 OpenCode Go API key 的 Actions secret（见上）。
- 仓库 **Settings → Actions → General** 勾选 **Allow GitHub Actions to create and approve pull requests**（对应 API `can_approve_pull_request_reviews=true`；本仓库已启用）。不开时 PR 创建失败，工作流会回退为验证通过后直接推送 `main`。
- 推送 `.github/workflows/` 需要 `workflow` scope。
- 工作流在 Node 24 上执行，并会 `npm install -g pnpm@10` 供 `dsh plugin` 使用。

Actions secrets 可在本机配置（不要把 key 写入仓库或日志）：

```bash
gh secret set OPENCODE_GO_API_KEY_1 --repo welsione/dsh-plugins
gh secret set OPENCODE_GO_API_KEY_2 --repo welsione/dsh-plugins
gh secret set OPENCODE_GO_API_KEY_3 --repo welsione/dsh-plugins
gh secret set OPENCODE_GO_API_KEY_4 --repo welsione/dsh-plugins
```

## 提交署名与 GitHub 操作身份

- 工作流里配置的 git identity 是 `welsione <765952327@qq.com>`：自动提交的 Git author 固定为它，与仓库维护者本地提交一致。
- 默认使用 `GITHUB_TOKEN`：PR / Issue / 合并操作者显示 `github-actions[bot]`。
- 可选配置 GitHub App，让 PR / Issue / 合并操作者也显示为自定义身份（`<slug>[bot]`）；Git 提交作者仍是 `welsione`。

创建并配置 GitHub App：

1. GitHub **Settings → Developer settings → GitHub Apps → New GitHub App**：
   - **GitHub App name**：`Deepseek Harness`（slug 被占用时 GitHub 会自动加后缀，PR 上显示为 `<slug>[bot]`）
   - **Homepage URL**：`https://github.com/welsione/dsh-plugins`
   - **Webhook**：取消勾选 Active
   - **Repository permissions**：`Contents: Read and write`、`Pull requests: Read and write`、`Issues: Read and write`
   - 创建后在 **Install App** 里安装到 `welsione/dsh-plugins`（或自己的账号下选择 Only select repositories → 本仓库）
2. 把 App 的 **Client ID** 写入仓库 Variable：
   ```bash
   gh variable set DSH_UPGRADE_APP_CLIENT_ID --repo welsione/dsh-plugins --body <Client ID>
   ```
3. 在该 App 页面生成 **Private key**（`.pem` 文件），写入仓库 Secret：
   ```bash
   gh secret set DSH_UPGRADE_APP_PRIVATE_KEY --repo welsione/dsh-plugins < app.private-key.pem
   ```
4. 两项都配置好后，下一次运行会通过 `actions/create-github-app-token@v3` 自动换取只含 `contents` / `pull-requests` / `issues` 写权限的短时 token，PR / Issue / 合并操作者显示为 `<slug>[bot]`，提交作者仍是 `welsione`。缺少任意一项时自动回退 `GITHUB_TOKEN`，不影响现有功能。

## 本地执行与排查

```bash
npm run dsh-upgrade:detect                     # 查看通道 / 已处理 / 待处理版本
npm run dsh-upgrade:run -- --dry-run           # 只探测，不改文件
node scripts/dsh-upgrade/validate.mjs --dsh dsh --boot-seconds 10   # 针对当前 dsh 版本做隔离运行验证
node scripts/dsh-upgrade/prepare.mjs --version 0.4.0-alpha.1        # 按 compat.json 并集更新 engines.dsh 并打印验证矩阵（会改文件）
```

注意：`prepare.mjs` 会修改插件 `package.json`；完整 `run.mjs` 会创建分支、提交、推送并在成功时切回 `main`。请只在干净的专用工作区运行它（只做探测用 `--dry-run` 即可）。

本地手动试升级代理的 OpenCode Go 配置（先在本机 `export OPENCODE_GO_API_KEY=...`）：

```bash
dsh --profile headless --patch scripts/dsh-upgrade/opencode-go.patch.yml \
  --permission-mode danger-full-access --approval-policy never \
  "Reply with exactly this single word and nothing else: PONG"
```

`state.json` 是人工可编辑的状态文件：`processed` 里的版本不会再自动处理；想重新验证某版本，用 `workflow_dispatch` 的 `target_version`（绕过 `processed` 与该版本 issue 的阻塞）。`agentDshVersion` 固定不自动前移；确需更换时手动改它，并先用上面的本地命令确认新版本仍兼容 `--patch`。
