# 插件开发与贡献指南

本仓库用 npm workspaces 管理一组 DeepSeek Harness（DSH）插件，类型不限：子智能体、委派路由、模型路由、多模态桥接、旁侧对话与 Web UI 等。每个插件位于 `plugins/<npm 包名>/`，是一个可独立安装的 Cordis bundle；本文件记录仓库约定、新增插件规范与提交前检查。

## 仓库结构

```text
.
├── package.json                 # npm workspaces 根（private）
├── README.md / README.en.md     # 仓库入口与快速开始（中文 / English）
├── CONTRIBUTING.md              # 本文件
├── assets/                      # 仓库 Logo、README Hero 与流程图
├── docs/
│   ├── dsh-auto-upgrade.md      # DSH 自动升级完整指南
│   └── github-actions-ci.yml    # 统一 CI 工作流模板（尚未启用）
├── scripts/dsh-upgrade/         # 自动升级与隔离验证脚本
├── .github/workflows/
│   └── dsh-upgrade.yml          # DSH 自动升级工作流
└── plugins/
    ├── dsh-subagent-codex/           # Codex 子智能体（官方提供方 fork）
    ├── dsh-subagent-antigravity/     # Antigravity 子智能体
    ├── dsh-subagent-zcode/           # ZCode 子智能体
    ├── dsh-subagent-pi/              # pi 子智能体
    ├── dsh-subagent-router/          # 通用子智能体委派路由（delegate + 设置页）
    ├── dsh-subagent-suite/           # 子智能体套件（Provider + Router）
    ├── dsh-model-router/             # 统一模型路由（@welsione/dsh-model-router）
    ├── dsh-mmx-bridge/               # MiniMax 多模态桥接（dsh-mmx-bridge）
    ├── dsh-sidechat-pro/             # 旁侧对话与 Agent 群聊
    ├── dsh-bot/                      # Bot 总机与可选悬浮球
    └── ...                           # 更多类型插件持续合入
```

当前已收录 9 个插件，覆盖子智能体提供方、委派路由与套件、模型路由、多模态桥接和旁侧对话，未来还会持续加入更多类型插件。自动升级与隔离验证按 `plugins/*` 动态发现，新增插件无需改动这些脚本。

每个插件目录一般包含：`package.json`（`dsh.bundle.patch` / `files` / `engines.dsh`）、`cordis.patch.yml`、`lib/` 运行时实现、`test/` 单测、`locale/`、`icon.svg`、双语 README（`README.md` + `README.zh.md`，或中文 `README.md` + `README.en.md`）、`CHANGELOG.md`、`LICENSE`。

## 开发环境

- Node.js `^22.19.0` 或 `>=24.0.0`
- npm（使用仓库根 `package-lock.json`）
- 真实冒烟（可选）：已登录的 Antigravity CLI `agy`

```bash
npm install
npm test                       # 全部插件测试 + scripts/dsh-upgrade 测试
npm run test:<name>            # 仅某个插件，脚本名见根 package.json
npm run pack:<name>            # 打包某个插件
npm run test:upgrade           # 仅自动升级脚本
npm run smoke:antigravity      # 真实调用 agy（需要已登录，期望 PONG）
```

`smoke:antigravity` 会发起真实请求，不在 `npm test` 内。

## 新增插件

1. 新建 `plugins/dsh-<name>/`，npm 包名用 `dsh-<name>`（kebab-case，npm 上未被占用）或自有 scope。
2. `package.json` 必须声明：
   - `"dsh": { "bundle": { "patch": "./cordis.patch.yml" } }`
   - `"type": "module"`、`main` / `exports`、`files` 白名单、`license`、`engines.dsh`、`repository.directory`
3. `cordis.patch.yml` 里用**包名**引用（不要用 `./` 相对路径），行 `id` 加插件前缀避免与其他插件撞名。
4. Host 插件入口导出 `name`、`apply`，需要配置时导出 Schemastery `Config`；服务依赖放 `inject`。所有注册与清理放在对应的注册 API / `ctx.effect` 中。
5. `scripts.test` 用 `node --test`；测试放 `test/`；同时在根目录 `npm test` 能跑通。若新增测试或常用脚本，记得同步到根 `package.json` 的 `scripts`。
6. 插件 README 中英文（9 小节：Overview / Compatibility / Installation / Quick start / Configuration / Permissions & data / Troubleshooting / Development / License），采用仓库统一页眉：`icon.svg`、居中的标题、一句简介、版本 / DSH / Node / License 徽章和语言切换。需要配图时放在 `assets/readme/`（中文 `hero.svg`、英文 `hero.en.svg`），并将 `assets` 加入 `files`。同时提供 `CHANGELOG.md`、`LICENSE`、`icon.svg` 与 `locale/{en,zh}.json`。第一方插件图标使用 DSH 的 36×36 透明图形规范；第三方品牌图标保持原样。
7. 提交前在根目录跑 `npm test` 与 `npm pack --workspace <name> --dry-run`；也可用 `dsh-plugin-developer/scripts/check.mjs` 做静态检查、`test.mjs` 做隔离运行测试。

插件之间不要共享可变运行时状态；跨插件能力通过 DSH service / hook / slot 组合。

## 验证与安装

- 从仓库根打包：`npm pack --workspace <包名>`（或 `npm run pack:antigravity` / `npm run pack:subagent-router`）。
- 安装到 `desktop` profile：`dsh plugin --profile desktop add ./<包名>-<版本>.tgz`。
- 也可以在 DSH Desktop 的 **插件 → 添加插件** 里选择插件目录；或由 agent 用 `plugin_manager` 的 `install_bundle` 指定 `plugins/<name>` 的绝对路径。安装器会把该 bundle 加入 profile 的 `dsh.profile.bundles`。
- 隔离运行验证（不碰真实 profile）：`node scripts/dsh-upgrade/validate.mjs --dsh dsh --boot-seconds 10`。它会针对当前 `dsh` 版本打包、安装并启动全部插件；参见 [DSH 自动升级指南](docs/dsh-auto-upgrade.md)。

## 版本与发布

- 每个插件独立 SemVer，并在自己的 `CHANGELOG.md` 记录变更（Keep a Changelog 格式）。
- Git tag 约定：`<package-name>-v<version>`，例如 `dsh-subagent-antigravity-v0.2.0`。
- 默认不发布 npm；需要时在对应插件目录执行 `npm publish`（或 `npm publish --workspace <name>`）。
- 上游 fork 只用于保留 fork 关系与向上游提交 PR；**新功能与新修复以本 monorepo 为准**。

## CI 与自动升级

- [docs/github-actions-ci.yml](docs/github-actions-ci.yml) 是统一 CI 工作流模板，尚未复制到 `.github/workflows/ci.yml` 启用；启用时把它复制过去并提交即可（推送 `.github/workflows/` 需要 `workflow` scope）。
- 自动升级工作流 `.github/workflows/dsh-upgrade.yml` 已启用：每 6 小时检查 DSH 新版本并自动升级插件；完整说明见 [DSH 自动升级指南](docs/dsh-auto-upgrade.md)。
