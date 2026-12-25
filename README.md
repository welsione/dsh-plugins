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

## 版本与发布 Release

- 每个插件独立 SemVer；在 `CHANGELOG.md` 记录变更。
- Git tag 约定：`<package-name>-v<version>`，例如 `dsh-subagent-antigravity-v0.2.0`。
- 默认不发布 npm；需要时在对应插件目录执行 `npm publish`（或 `npm publish --workspace <name>`）。
- 上游 fork 只用于保留 fork 关系与向上游提交 PR；**新功能与新修复以本 monorepo 为准**。

## License

根目录 MIT（见 `LICENSE`）。每个插件目录保留自己的 `LICENSE` 与上游署名；第三方名称与商标归其权利人所有。
