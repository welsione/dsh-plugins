# dsh-plugins

用 **一个仓库管理多个 DeepSeek Harness（DSH）插件**（Cordis bundle monorepo）。
每个插件位于 `plugins/<npm 包名>/`，可以单独打包、安装、发版，也共享根目录的测试与 CI。

> GitHub: https://github.com/welsione/dsh-plugins

## 插件 Plugins

| 插件 | 版本 | 作用 | 来源 |
|---|---|---|---|
| [dsh-subagent-antigravity](plugins/dsh-subagent-antigravity/README.zh.md) | 0.2.0 | 把 Google Antigravity CLI（`agy`）作为一次性编码子智能体接入 DSH，提供 `subagent_antigravity` 工具 | [PipeDream941/dsh-subagent-antigravity](https://github.com/PipeDream941/dsh-subagent-antigravity) 0.1.0 的 MIT 修复版；fork 在 [welsione/dsh-subagent-antigravity](https://github.com/welsione/dsh-subagent-antigravity) |

## 目录结构 Layout

```text
.
├── package.json                 # npm workspaces 根（private）
├── docs/github-actions-ci.yml   # 统一 CI 工作流模板（启用方法见下）
└── plugins/
    └── dsh-subagent-antigravity/   # 一个完整、可独立安装的 DSH bundle
        ├── package.json            # dsh.bundle.patch + files + engines.dsh
        ├── cordis.patch.yml
        ├── lib/                    # 运行时实现
        ├── test/                   # node:test 单元测试
        ├── scripts/smoke.mjs
        ├── locale/  icon.svg
        └── README.md  README.zh.md  CHANGELOG.md  LICENSE
```

## 开发 Development

```bash
npm install                 # 根目录安装一次，workspaces 共享 node_modules
npm test                    # 运行 plugins/* 下所有插件的 test 脚本
npm run test:antigravity    # 只跑 dsh-subagent-antigravity 的 36 个单测
npm run smoke:antigravity   # 真实调用一次 agy（期望 PONG）
npm run pack:antigravity    # 产出 dsh-subagent-antigravity-*.tgz
```

要求 Node `^22.19.0` 或 `>=24`。CI 工作流在 Node 22/24 上各跑一遍。

> GitHub Actions 工作流模板位于 `docs/github-actions-ci.yml`。当前环境的 gh OAuth token 没有 `workflow` scope，
> 因此尚未提交 `.github/workflows/ci.yml`（GitHub 会拒绝推送）；需要启用 CI 时先
> `gh auth refresh -h github.com -s workflow`，再把模板复制到 `.github/workflows/ci.yml` 并提交。

## 安装某个插件到 DSH

从仓库根打包后安装（以 desktop profile 为例）：

```bash
npm pack --workspace dsh-subagent-antigravity
dsh plugin --profile desktop add ./dsh-subagent-antigravity-0.2.0.tgz
```

也可以在 DSH Desktop 的 **插件 → 添加插件** 里选择某个插件目录；或由 agent 用
`plugin_manager` 的 `install_bundle` 指定 `plugins/<name>` 的绝对路径。
安装器会把该 bundle 加入 profile 的 `dsh.profile.bundles`。

> 注意：本机已安装的 `dsh-subagent-antigravity` 是 link 到本仓库
> `plugins/dsh-subagent-antigravity` 的；改动仓库内该目录即改动本机插件。

## 新增一个插件 Adding a plugin

1. 新建 `plugins/dsh-<name>/`，npm 包名用 `dsh-<name>`（kebab-case，npm 上未被占用）或自有 scope。
2. `package.json` 必须声明：
   - `"dsh": { "bundle": { "patch": "./cordis.patch.yml" } }`
   - `"type": "module"`、`main` / `exports`、`files` 白名单、`license`、`engines.dsh`、`repository.directory`
3. `cordis.patch.yml` 里用**包名**引用（不要用 `./` 相对路径），行 `id` 加插件前缀避免与其他插件撞名。
4. Host 插件入口导出 `name`、`apply`，需要配置时导出 Schemastery `Config`；服务依赖放 `inject`。
5. `scripts.test` 用 `node --test`；测试放 `test/`；同时在根目录 `npm test` 能跑通。
6. README 中英文（9 小节：Overview / Compatibility / Installation / Quick start / Configuration /
   Permissions & data / Troubleshooting / Development / License）、`CHANGELOG.md`、`LICENSE`、
   `icon.svg` 与 `locale/{en,zh}.json`。
7. 提交前在根目录跑 `npm test` 与 `npm pack --workspace <name> --dry-run`；也可用
   `dsh-plugin-developer/scripts/check.mjs` 做静态检查、`test.mjs` 做隔离运行测试。

插件之间不要共享可变运行时状态；跨插件能力通过 DSH service / hook / slot 组合。

## DSH 自动升级 Auto-upgrade

仓库自带 GitHub Actions 能力：自动发现 DeepSeek Harness（DSH）新版本，审计/升级 `plugins/*` 下的插件，验证全绿后自动合并到 `main`。

### 工作方式

- **入口**：[`.github/workflows/dsh-upgrade.yml`](.github/workflows/dsh-upgrade.yml)，每 6 小时定时检查，也可 `workflow_dispatch` 手动触发（`target_version` 强制重试指定版本，`dry_run` 只探测）。
- **跟踪通道**：[`scripts/dsh-upgrade/state.json`](scripts/dsh-upgrade/state.json) 的 `channels`（默认 `latest`、`next`、`alpha` 全部通道），取 npm `@deepseek-ai/dsh` 的 dist-tags。
- **每个新版本的处理**（[`scripts/dsh-upgrade/run.mjs`](scripts/dsh-upgrade/run.mjs)）：
  1. [`prepare.mjs`](scripts/dsh-upgrade/prepare.mjs) 确定性更新各插件 `engines.dsh` 区间（如 `>=0.4.0-alpha.1 <0.5.0-0`）；
  2. 把目标版本 DSH 安装到临时 npm prefix；
  3. 用 `state.json` 的 `agentDshVersion`（固定的已验证 DSH CLI 版本，不随升级自动前移）运行 `dsh --profile headless --patch scripts/dsh-upgrade/opencode-go.patch.yml` 升级代理：模型请求**直连 OpenCode Go**（`https://opencode.ai/inference/go/openai/v1`，模型 `deepseek-v4.1-flash`，不依赖本机 Magpie 网关），读目标版本 `docs/upgrade-guide/`、对照新包源码审计并迁移插件代码（每次新版本都会过一遍；无需改动时只报告）；
  4. 合并门禁：根目录 `npm test` + [`validate.mjs`](scripts/dsh-upgrade/validate.mjs)（隔离 `DSH_HOME` 中 `npm pack` → `dsh plugin add` → `--dump-config` 层检查 → web profile 启动冒烟，使用目标 DSH CLI）；
  5. 全绿：更新 `state.json`（`processed` 增加该版本）→ 分支提交 → 开 PR → squash 合并到 `main`（若 token 不能建 PR，回退为绿后直接推送 `main`）。失败：不合并，开/更新 issue `[dsh-upgrade] DSH <version> 升级未通过验证`；该 issue 关闭前跳过这个版本避免重复消耗，修好后关闭 issue 或手动 `workflow_dispatch` 填 `target_version` 重试。
- **OpenCode Go 多 Key 轮换**：代理从 `OPENCODE_GO_API_KEY*` secrets 读取 keys；每次尝试只把一个 key 注入子进程环境（`OPENCODE_GO_API_KEY`），按 run id 计算起始游标依次尝试；遇到 401/402/403/429、quota / rate-limit / usage limit 等 key 相关失败自动切下一个 key，非 key 原因失败不重试。日志与 issue 只出现 key 序号，并对 key 值做脱敏。
- **提交署名**：自动提交的 Git author 为 `Deepseek Harness`（邮箱 `deepseek-harness-bot@dsh-plugins.invalid`，不对应任何 GitHub 账号，因此不关联头像/账号链接）；在 GitHub 上 PR 与 issue 的操作者仍由执行用的 token 决定，默认显示 `github-actions[bot]`。如需连 PR/issue 操作者也显示为自定义名称，需要改用独立 GitHub App 或 PAT。

### 仓库前置条件

- 至少配置一个 **OpenCode Go API key** 的 Actions secret（推荐 4 个都配）：
  ```bash
  gh secret set OPENCODE_GO_API_KEY_1 --repo welsione/dsh-plugins
  gh secret set OPENCODE_GO_API_KEY_2 --repo welsione/dsh-plugins
  gh secret set OPENCODE_GO_API_KEY_3 --repo welsione/dsh-plugins
  gh secret set OPENCODE_GO_API_KEY_4 --repo welsione/dsh-plugins
  ```
  也支持只设一个 `OPENCODE_GO_API_KEY`，或用 `OPENCODE_GO_API_KEYS` 放多个 key（换行 / 逗号 / 空格分隔）。不需要 `DEEPSEEK_API_KEY`。
- 仓库 Settings → Actions → General 勾选 **Allow GitHub Actions to create and approve pull requests**（API `can_approve_pull_request_reviews=true`；已在本仓库启用）；否则 workflow 会回退为测试全绿后直接推送 `main`。
- 推送 `.github/workflows/` 需要 `workflow` scope。
- 工作流在 Node 24 上执行，并会 `npm install -g pnpm@10` 供 `dsh plugin` 使用。

### 把 PR / Issue 操作者改成自定义身份（可选，GitHub App）

不配时流程使用 `GITHUB_TOKEN`：PR/Issue 操作者显示 `github-actions[bot]`，但 Git 提交作者已经是 `Deepseek Harness`。若要让 PR / Issue / 合并操作者也显示为自定义名称，需要创建一个 GitHub App 并安装到本仓库：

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
4. 两项都配置好后，下一次运行会通过 `actions/create-github-app-token@v3` 自动换取只含 `contents` / `pull-requests` / `issues` 写权限的短时 token，PR / Issue / 合并操作者显示为 `<slug>[bot]`，提交作者仍是 `Deepseek Harness`。缺少任意一项时自动回退 `GITHUB_TOKEN`，不影响现有功能。

### 本地执行

```bash
npm run dsh-upgrade:detect                     # 查看通道 / 已处理 / 待处理版本
npm run dsh-upgrade:run -- --dry-run           # 只探测，不改文件
node scripts/dsh-upgrade/validate.mjs --dsh dsh --boot-seconds 10   # 针对当前 dsh 版本做隔离运行验证
node scripts/dsh-upgrade/prepare.mjs --version 0.4.0-alpha.1        # 只做 engines.dsh 确定性更新（会改文件）
```

本地手动试升级代理的 OpenCode Go 配置（先在本机 `export OPENCODE_GO_API_KEY=...`）：

```bash
dsh --profile headless --patch scripts/dsh-upgrade/opencode-go.patch.yml \
  --permission-mode danger-full-access --approval-policy never \
  "Reply with exactly this single word and nothing else: PONG"
```

> `state.json` 是人工可编辑的状态文件：`processed` 里的版本不会再自动处理；想重新验证某版本，用 `workflow_dispatch` 的 `target_version`（绕过 processed 与该版本 issue 的阻塞）。`agentDshVersion` 是升级代理自身运行的 DSH CLI 版本，固定不自动前移；确需更换时手动改它（先用上面的本地命令确认新的 `--patch` 仍兼容）。

## 版本与发布 Release

- 每个插件独立 SemVer；在 `CHANGELOG.md` 记录变更。
- Git tag 约定：`<package-name>-v<version>`，例如 `dsh-subagent-antigravity-v0.2.0`。
- 默认不发布 npm；需要时在对应插件目录执行 `npm publish`（或 `npm publish --workspace <name>`）。
- 上游 fork 只用于保留 fork 关系与向上游提交 PR；**新功能与新修复以本 monorepo 为准**。

## License

根目录 MIT（见 `LICENSE`）。每个插件目录保留自己的 `LICENSE` 与上游署名；第三方名称与商标归其权利人所有。
