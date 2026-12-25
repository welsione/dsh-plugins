# dsh-plugins

为 **DeepSeek Harness（DSH）** 扩展编码子智能体能力：把 Google Antigravity CLI（`agy`）接入 DSH 做一次性编码委派，也可以用 `/codex`、`/antigravity` 斜杠命令直接指定子智能体。

[插件一览](#插件一览) · [快速开始](#快速开始) · [开发](#开发) · [DSH 自动升级与记录](#dsh-自动升级与记录) · [新增插件与发布](#新增插件与发布) · [来源与许可证](#来源与许可证)

## 插件一览

| 插件 | 版本 | 功能 |
|---|---|---|
| [dsh-subagent-antigravity](plugins/dsh-subagent-antigravity/README.zh.md) | 0.2.0 | 将 `agy` 接入 DSH，提供一次性编码委派工具 `subagent_antigravity` |
| [dsh-subagent-commands](plugins/dsh-subagent-commands/README.zh.md) | 0.1.0 | 提供 `/codex <任务>` 和 `/antigravity <任务>`，直接启动对应子智能体 |

每个插件都是可独立安装的 Cordis bundle。点击插件名查看兼容性、配置、权限、故障排查与卸载说明（English 版在各自的 `README.md`）。

## 快速开始

准备好 DSH、Node.js（`^22.19.0` 或 `>=24.0.0`）和 npm。以下命令在本仓库根目录执行，以 `desktop` profile 为例。

### 1. 接入 Antigravity 子智能体

先安装并登录 Google Antigravity CLI，确认 `agy models` 能正常列出模型。

```bash
npm run pack:antigravity
dsh plugin --profile desktop add ./dsh-subagent-antigravity-0.2.0.tgz
```

> 默认配置允许 Antigravity 自主修改文件、执行命令。请仅在可信工作区使用，并阅读[权限与数据说明](plugins/dsh-subagent-antigravity/README.zh.md#权限与数据-permissions--data)。

### 2. 添加 `/codex` 与 `/antigravity` 斜杠命令

```bash
npm run pack:commands
dsh plugin --profile desktop add ./dsh-subagent-commands-0.1.0.tgz
```

命令插件依赖对应的子智能体提供方已安装并启用：

- `/codex` 依赖 `@deepseek-ai/dsh-subagent-codex`
- `/antigravity` 依赖上面的 `dsh-subagent-antigravity`

重启或重新加载 DSH 后，在聊天输入框直接输入：

```text
/codex 为这个仓库规划一次重构，并列出验证步骤。
/antigravity 评审当前实现，重点检查边界条件与回归风险。
```

命令会直接启动子智能体，无需父模型先调用工具；任务完成后结果通过 DSH 的完成通知返回当前会话。

也可以在 DSH Desktop 的 **插件 → 添加插件** 里选择对应插件目录；安装器会把它加入 profile 的 `dsh.profile.bundles`。

## 开发

本仓库使用 npm workspaces；根包为 `private`，各插件位于 `plugins/<npm 包名>/`。

```bash
npm install                 # 安装全部工作区依赖
npm test                    # 全部插件测试 + 升级脚本测试

npm run test:antigravity    # Antigravity 子智能体插件
npm run test:commands       # 斜杠命令插件
npm run test:upgrade        # DSH 自动升级脚本

npm run smoke:antigravity   # 真实调用一次 agy（期望 PONG，需要已登录 agy）
npm run pack:antigravity    # 产出 dsh-subagent-antigravity-0.2.0.tgz
npm run pack:commands       # 产出 dsh-subagent-commands-0.1.0.tgz
```

`smoke:antigravity` 会发起真实请求，不包含在 `npm test` 中。要求 Node.js `^22.19.0` 或 `>=24.0.0`。

新增插件、目录约定、验证与发布流程见[贡献指南](CONTRIBUTING.md)；统一 CI 模板 [docs/github-actions-ci.yml](docs/github-actions-ci.yml) 尚未启用。

## DSH 自动升级与记录

[DSH Upgrade](.github/workflows/dsh-upgrade.yml) 每 6 小时检查一次 npm `@deepseek-ai/dsh` 的 `latest`、`next`、`alpha` 通道，也支持手动触发。

发现新版本后，工作流按需更新 `engines.dsh`，由升级代理审查目标版本升级指南并迁移插件；通过 `npm test` 与隔离环境中的安装、配置层和启动验证后，记录已处理版本并自动合并到 `main`。正常流程走 PR（squash 合并）；创建 PR 失败时会在验证通过后尝试直接推送 `main`。代理执行或验证未通过时，会创建或更新 issue，并暂停该版本的自动重试。

| 想了解什么 | 查看位置 |
|---|---|
| 已处理哪些 DSH 版本 | [state.json](scripts/dsh-upgrade/state.json) 的 `processed` |
| 每次运行的结果与日志 | [DSH Upgrade Actions](https://github.com/welsione/dsh-plugins/actions/workflows/dsh-upgrade.yml)（Summary 与步骤日志） |
| 实际修改了哪些文件 | [升级 PR](https://github.com/welsione/dsh-plugins/pulls?q=is%3Apr+%22support+DSH%22) · [提交历史](https://github.com/welsione/dsh-plugins/commits/main/) |
| 哪些升级未通过 | [升级相关 Issues](https://github.com/welsione/dsh-plugins/issues?q=is%3Aissue+%22dsh-upgrade%22) |
| 各插件的版本变更 | [Antigravity](plugins/dsh-subagent-antigravity/CHANGELOG.md) · [Commands](plugins/dsh-subagent-commands/CHANGELOG.md) |

配置 OpenCode Go 多 key、提交署名、GitHub App 自定义身份、手动重试与本地验证，详见 [DSH 自动升级指南](docs/dsh-auto-upgrade.md)。

## 新增插件与发布

每个插件独立遵循 SemVer，并在自己的 `CHANGELOG.md` 记录变更；Git tag 使用 `<package-name>-v<version>`（例如 `dsh-subagent-antigravity-v0.2.0`）。默认不发布到 npm。

新增插件规范、提交前检查与按需发布流程见[贡献指南](CONTRIBUTING.md)。

## 来源与许可证

- `dsh-subagent-antigravity`：上游 [PipeDream941/dsh-subagent-antigravity](https://github.com/PipeDream941/dsh-subagent-antigravity) 0.1.0 的 MIT 修复版；[独立 fork](https://github.com/welsione/dsh-subagent-antigravity) 用于保留上游关系与提交 PR，新功能与修复以本仓库为准。
- `dsh-subagent-commands`：本仓库新增。

根仓库采用 [MIT License](LICENSE)。各插件目录保留自己的 `LICENSE` 与上游署名；第三方名称与商标归其权利人所有。
