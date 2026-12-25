<p align="center">
  <img src="./assets/logo.svg" width="88" height="88" alt="dsh-plugins logo">
</p>

<p align="center">
  <img src="./assets/readme/hero.svg" width="100%" alt="dsh-plugins：把编码子智能体接入 DeepSeek Harness。左侧为 dsh-plugins 标题，右侧为 DSH prompt 节点连接 Antigravity 与斜杠命令两个插件">
</p>

<p align="center">
  <img src="https://img.shields.io/badge/DSH-Plugin%20Monorepo-4D6BFE?style=flat-square" alt="DSH Plugin Monorepo">
  <img src="https://img.shields.io/badge/Node-%5E22.19%20%7C%20%3E%3D24-1B1F24?style=flat-square" alt="Node ^22.19 or >=24">
  <img src="https://img.shields.io/badge/License-MIT-4D6BFE?style=flat-square" alt="MIT License">
</p>

# dsh-plugins

**给 DeepSeek Harness（DSH）扩展编码子智能体能力。** 一个仓库管理多个可独立安装的 DSH 插件：用 `subagent_antigravity` 把任务委派给 Google Antigravity CLI（`agy`），或用 `/codex`、`/antigravity` 斜杠命令直接指定子智能体。

## 插件 Plugins

| 插件 | 版本 | 能力 |
|---|---|---|
| <img src="plugins/dsh-subagent-antigravity/icon.svg" width="28" height="28" align="center"> [dsh-subagent-antigravity](plugins/dsh-subagent-antigravity/README.zh.md) | `0.2.0` | 把 `agy` 作为一次性编码子智能体接入 DSH，提供 `subagent_antigravity` 工具 |
| <img src="plugins/dsh-subagent-commands/icon.svg" width="28" height="28" align="center"> [dsh-subagent-commands](plugins/dsh-subagent-commands/README.zh.md) | `0.1.0` | 提供 `/codex <任务>` 与 `/antigravity <任务>`，把任务直接交给对应子智能体 |

每个插件都是可独立安装的 Cordis bundle；兼容性、配置、权限、卸载与故障排查见各插件 README（English 版在各自的 `README.md`）。

## 快速开始 Quick start

准备 DSH、Node.js（`^22.19.0` 或 `>=24.0.0`）与 npm。在仓库根目录执行（以 `desktop` profile 为例）：

```bash
npm run pack:antigravity && dsh plugin --profile desktop add ./dsh-subagent-antigravity-0.2.0.tgz
npm run pack:commands    && dsh plugin --profile desktop add ./dsh-subagent-commands-0.1.0.tgz
```

- `/antigravity` 需要先安装上面的 Antigravity 子智能体插件；`/codex` 需要已安装并启用官方 Codex 子智能体插件。
- 默认配置允许 Antigravity 自主改文件、执行命令，请在可信工作区使用（[权限与数据](plugins/dsh-subagent-antigravity/README.zh.md#权限与数据-permissions--data)）。
- 也可以在 DSH Desktop 的 **插件 → 添加插件** 里选择插件目录。

启动会话后直接在聊天输入框使用：

```text
/codex 为这个仓库规划一次重构，并列出验证步骤。
/antigravity 评审当前实现，重点检查边界条件与回归风险。
```

## 自动升级 Auto-upgrade

<p align="center">
  <img src="./assets/readme/flow.svg" width="100%" alt="DSH 自动升级流程：release → detect → migrate → gates → merge">
</p>

[DSH Upgrade](.github/workflows/dsh-upgrade.yml) 每 6 小时检查一次 `@deepseek-ai/dsh` 的 `latest`、`next`、`alpha` 通道；发现新版本后更新 `engines.dsh`，由 DSH headless 升级代理读升级指南并迁移插件，通过 `npm test` 与隔离环境验证后自动开 PR 并合并到 `main`；失败会开 issue 暂停该版本重试。

升级记录：[`state.json`](scripts/dsh-upgrade/state.json) 的 `processed` · [Actions 运行日志](https://github.com/welsione/dsh-plugins/actions/workflows/dsh-upgrade.yml) · [升级 PR](https://github.com/welsione/dsh-plugins/pulls?q=is%3Apr+%22support+DSH%22) · [失败 Issues](https://github.com/welsione/dsh-plugins/issues?q=is%3Aissue+%22dsh-upgrade%22) · 插件变更日志 [Antigravity](plugins/dsh-subagent-antigravity/CHANGELOG.md) / [Commands](plugins/dsh-subagent-commands/CHANGELOG.md)

配置 OpenCode Go 多 key、GitHub App 身份、手动重试与本地命令，见 [DSH 自动升级指南](docs/dsh-auto-upgrade.md)。

## 开发 Development

```bash
npm install                 # 安装全部工作区依赖
npm test                    # 全部插件测试 + 升级脚本测试
npm run test:antigravity    # Antigravity 子智能体插件
npm run test:commands       # 斜杠命令插件
npm run test:upgrade        # DSH 自动升级脚本
npm run pack:antigravity    # 产出 dsh-subagent-antigravity-0.2.0.tgz
npm run pack:commands       # 产出 dsh-subagent-commands-0.1.0.tgz
```

`npm run smoke:antigravity` 会真实调用 `agy`（期望 `PONG`，需已登录），不包含在 `npm test` 中。新增插件规范、提交检查、版本发布与 CI 模板见 [贡献指南](CONTRIBUTING.md) 与 [统一 CI 模板](docs/github-actions-ci.yml)（尚未启用）。

## 来源与许可证 License

- `dsh-subagent-antigravity`：上游 [PipeDream941/dsh-subagent-antigravity](https://github.com/PipeDream941/dsh-subagent-antigravity) 0.1.0 的 MIT 修复版；[独立 fork](https://github.com/welsione/dsh-subagent-antigravity) 用于保留上游关系与提交 PR，新功能与修复以本仓库为准。
- `dsh-subagent-commands`：本仓库新增。

根仓库采用 [MIT License](LICENSE)。各插件目录保留自己的 `LICENSE` 与上游署名；第三方名称与商标归其权利人所有。
