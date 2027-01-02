<p align="center">
  <img src="./assets/logo.svg" width="96" height="96" alt="dsh-plugins logo">
</p>

<h1 align="center">dsh-plugins</h1>

<p align="center">
  <strong>DeepSeek Harness 插件集合</strong><br>
  子智能体、模型路由、多模态与旁侧对话，一站接入 DSH。
</p>

<p align="center">
  <a href="https://github.com/deepseek-ai/deepseek-harness"><img src="https://img.shields.io/badge/DSH-Plugin%20Collection-4D6BFE?style=flat-square" alt="DSH Plugin Collection"></a>
  <img src="https://img.shields.io/badge/Node-%5E22.19%20%7C%20%3E%3D24-2AB67B?style=flat-square" alt="Node ^22.19 or >=24">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-6E7781?style=flat-square" alt="MIT License"></a>
</p>

<p align="center">
  <a href="README.en.md">English</a> · 简体中文
</p>

<p align="center">
  <img src="./assets/readme/hero.svg" width="100%" alt="dsh-plugins：一个仓库管理多种 DeepSeek Harness 插件，prompt 中枢连接子智能体、模型路由、多模态、旁侧对话与套件模块">
</p>

**dsh-plugins** 持续收录可独立安装的 DeepSeek Harness（DSH）插件：从编码子智能体、委派路由，到模型路由、多模态桥接与旁侧对话。每个插件都是独立的 Cordis bundle，可单独安装；整个仓库统一测试，并跟随 DSH 升级自动迁移。

## 插件一览

| 插件 | 版本 | 类型 | 能力 |
|---|---|---|---|
| <img src="plugins/dsh-subagent-codex/icon.svg" width="28" height="28" align="center" alt=""> [dsh-subagent-codex](plugins/dsh-subagent-codex/README.zh.md) | `0.4.0-rc.1-dsh.1` | 子智能体 | 官方 Codex 提供方的 fork：发现宿主 Codex CLI（兼容时回退内置 0.180.0），完成通知附模型、token、上下文窗口、账号额度与耗时 |
| <img src="plugins/dsh-subagent-antigravity/icon.svg" width="28" height="28" align="center" alt=""> [dsh-subagent-antigravity](plugins/dsh-subagent-antigravity/README.zh.md) | `0.2.0` | 子智能体 | 把 Google Antigravity CLI（`agy`）接入为一次性编码子智能体，沿用已登录账号、模型与工具 |
| <img src="plugins/dsh-subagent-zcode/icon.svg" width="28" height="28" align="center" alt=""> [dsh-subagent-zcode](plugins/dsh-subagent-zcode/README.zh.md) | `0.1.0` | 子智能体 | 把 ZCode CLI（`zcode`）接入为一次性编码子智能体，沿用登录、模型、MCP 与工具 |
| <img src="plugins/dsh-subagent-pi/icon.svg" width="28" height="28" align="center" alt=""> [dsh-subagent-pi](plugins/dsh-subagent-pi/README.zh.md) | `0.1.0` | 子智能体 | 把 pi CLI 接入为一次性编码子智能体，沿用 `~/.pi` 登录、模型与扩展 |
| <img src="plugins/dsh-subagent-router/icon.svg" width="28" height="28" align="center" alt=""> [dsh-subagent-router](plugins/dsh-subagent-router/README.zh.md) | `0.6.2` | 子智能体委派 | 绑定任意已注册 Provider，按任务在稳定实例之间路由与预检回退；四页签设置页、任务与用量记录、主 Agent 受限管理 |
| <img src="plugins/dsh-model-router/icon.svg" width="28" height="28" align="center" alt=""> [dsh-model-router](plugins/dsh-model-router/README.md) | `0.0.10` | 模型路由 | 一个逻辑 ModelID 聚合多家供应商：三档候选链、首 token 前故障转移、健康度排序与冷却 |
| <img src="plugins/dsh-mmx-bridge/icon.svg" width="28" height="28" align="center" alt=""> [dsh-mmx-bridge](plugins/dsh-mmx-bridge/README.md) | `1.0.10` | 多模态桥接 | 一个 `mmx_bridge` 工具覆盖 MiniMax 多模态：看图、画图、视频、语音、音乐、翻唱、搜索与额度查询 |
| <img src="plugins/dsh-sidechat-pro/icon.svg" width="28" height="28" align="center" alt=""> [dsh-sidechat-pro](plugins/dsh-sidechat-pro/README.zh.md) | `0.2.0` | 旁侧对话 | 右侧栏「旁侧对话」：侧聊专用 Composer 支持 @ 调用私有 ACP 子 Agent（pi/codex/zcode/agy）或主会话、$ 文件候选，回答汇总到同一条侧聊，可发送到主对话 |
| <img src="plugins/dsh-subagent-suite/icon.svg" width="28" height="28" align="center" alt=""> [dsh-subagent-suite](plugins/dsh-subagent-suite/README.zh.md) | `0.1.0` | 子智能体套件 | 一次安装管理 Codex / Antigravity / Pi / ZCode Provider 与 `delegate` 路由；Provider 默认关闭，提供统一设置页 |
| <img src="plugins/dsh-bot/icon.svg" width="28" height="28" align="center" alt=""> [dsh-bot](plugins/dsh-bot/README.zh.md) | `0.1.0` | Bot 总机 | 一等公民 Root / 工作区 Bot：文本对话与切换、异步委派、安全确认、本地 WebSocket；右侧栏光球面、可选 Mac 悬浮球与本地全双工语音引擎 |

每个插件都附带双语 README，可通过顶部的语言开关切换。兼容性、配置、权限、卸载与故障排查见各自 README；`plugins/*` 下的每个插件都会自动纳入 `npm test` 与 DSH 自动升级流程。

## 如何选择

- **只想要一个编码子智能体** → 安装对应的 `dsh-subagent-codex` / `dsh-subagent-antigravity` / `dsh-subagent-zcode` / `dsh-subagent-pi`。
- **想在多个子智能体之间按任务路由** → `dsh-subagent-router` + 上述 Provider；或者直接安装 `dsh-subagent-suite`，一次管理全部适配器与路由。
- **想让同一个模型 ID 在多家供应商之间自动切换** → `dsh-model-router`。
- **想让纯文本模型看图、画图、说话、做视频** → `dsh-mmx-bridge`。
- **想在主对话旁开一个原生侧聊，或用 `@` 组织多 Agent 群聊** → `dsh-sidechat-pro`。
- **想用 Root / 工作区 Bot 做文本总机，或接悬浮球** → `dsh-bot`。

> `dsh-sidechat-pro` 在辅助会话中内置私有 ACP 参与者（pi/codex/zcode/agy），同时仍通过 `ctx.subagents` 动态发现其他兼容的一次性直连 Provider；主对话的 ACP 不可见。

## 快速开始

需要 DSH 与 Node.js（仓库开发要求 `^22.19.0` 或 `>=24.0.0`；各插件的具体兼容范围见其 README）。以下命令都在仓库根目录执行，以 `desktop` profile 为例，按实际 profile 名替换即可。

**从 DSH Desktop 安装**：打开 **插件 → 添加插件**，选择 `plugins/<插件目录>` 或打包好的 `.tgz`。

**从命令行安装**：

```bash
npm pack --workspace <包名>                      # 生成 .tgz
dsh plugin --profile desktop add ./<包名>-<版本>.tgz
```

`<包名>` 是插件的 npm 包名（通常与 `plugins/` 下的目录名一致）。安装/更新后按提示重启 DSH。`dsh-mmx-bridge` 与 `@welsione/dsh-model-router` 已发布到 npm，也可以直接 `dsh plugin --profile desktop add <包名>` 安装。

<details>
<summary><strong>各插件的打包安装快捷命令</strong>（desktop profile）</summary>

```bash
npm run pack:antigravity    && dsh plugin --profile desktop add ./dsh-subagent-antigravity-0.2.0.tgz
npm run pack:codex          && dsh plugin --profile desktop add ./deepseek-ai-dsh-subagent-codex-0.4.0-rc.1-dsh.1.tgz
npm run pack:zcode          && dsh plugin --profile desktop add ./dsh-subagent-zcode-0.1.0.tgz
npm run pack:pi             && dsh plugin --profile desktop add ./dsh-subagent-pi-0.1.0.tgz
npm run pack:subagent-router && dsh plugin --profile desktop add ./dsh-subagent-router-0.6.2.tgz
npm run pack:model-router   && dsh plugin --profile desktop add ./welsione-dsh-model-router-0.0.10.tgz
npm run pack:mmx-bridge     && dsh plugin --profile desktop add ./dsh-mmx-bridge-1.0.10.tgz
npm run pack:sidechat-pro   && dsh plugin --profile desktop add ./dsh-sidechat-pro-0.2.0.tgz
npm run pack:subagent-suite && dsh plugin --profile desktop add ./dsh-subagent-suite-0.1.0.tgz
```

</details>

- **子智能体委派**：安装 `dsh-subagent-router` 后，在 **插件 → 子智能体委派 → 接入 Agent** 绑定已注册的 Provider 并配置路由（或使用 `dsh-subagent-suite` 的统一设置页）。Router 只通过 `delegate` 委派，不注册旧版斜杠命令，也不读取旧版状态。
- **文件与命令权限**：默认配置允许外部子智能体自主改文件、执行命令，请在可信工作区使用（[Antigravity](plugins/dsh-subagent-antigravity/README.zh.md#权限与数据-permissions--data) · [ZCode](plugins/dsh-subagent-zcode/README.zh.md#权限与数据-permissions--data) · [pi](plugins/dsh-subagent-pi/README.zh.md#权限与数据-permissions--data)）。
- **旁侧对话**：重启 DSH 后打开任意有内容的主对话，在右侧栏「开始」页点击 **旁侧对话** 卡片即可使用。

## 自动升级

<p align="center">
  <img src="./assets/readme/flow.svg" width="100%" alt="DSH 自动升级流程：release → detect → migrate → gates → merge">
</p>

[DSH Upgrade](.github/workflows/dsh-upgrade.yml) 每 6 小时检查一次 `@deepseek-ai/dsh` 的 `latest`、`next`、`alpha` 通道，对 `plugins/*` 下所有插件（包括未来合入的新插件）自动执行：发现新版本后更新 `engines.dsh`，由 DSH headless 升级代理阅读升级指南并迁移插件，通过 `npm test` 与隔离环境验证后自动开 PR 并合并到 `main`；失败会开 issue 暂停该版本重试。

- 运行记录：[`state.json`](scripts/dsh-upgrade/state.json) · [Actions 运行日志](https://github.com/welsione/dsh-plugins/actions/workflows/dsh-upgrade.yml) · [升级 PR](https://github.com/welsione/dsh-plugins/pulls?q=is%3Apr+%22support+DSH%22) · [失败 Issues](https://github.com/welsione/dsh-plugins/issues?q=is%3Aissue+%22dsh-upgrade%22)
- 插件变更日志位于各自的 `CHANGELOG.md`；配置 OpenCode Go 多 key、GitHub App 身份、手动重试与本地命令，见 [DSH 自动升级指南](docs/dsh-auto-upgrade.md)。

## 开发

```bash
npm install   # 安装全部工作区依赖
npm test      # 全部插件测试 + 升级脚本测试
```

- 单个插件测试与打包：`npm run test:<name>` / `npm run pack:<name>`，完整列表见 [package.json](package.json) 与各插件 README。
- `npm run smoke:antigravity` 会真实调用 `agy`（期望 `PONG`，需已登录），不包含在 `npm test` 中。
- 新增插件规范、提交检查、版本发布与 CI 模板见 [贡献指南](CONTRIBUTING.md) 与 [统一 CI 模板](docs/github-actions-ci.yml)（尚未启用）。

## 来源与许可证

- `dsh-subagent-antigravity`：上游 [PipeDream941/dsh-subagent-antigravity](https://github.com/PipeDream941/dsh-subagent-antigravity) 0.1.0 的 MIT 修复版；[独立 fork](https://github.com/welsione/dsh-subagent-antigravity) 用于保留上游关系与提交 PR，新功能与修复以本仓库为准。
- `dsh-subagent-codex`：官方 `@deepseek-ai/dsh-subagent-codex` 0.4.0-rc.1 的 fork；宿主 CLI 自动发现与 `Usage:` 诊断由本仓库维护。
- `dsh-subagent-zcode`、`dsh-subagent-pi`、`dsh-subagent-router`、`dsh-subagent-suite`：本仓库新增；Suite 内部模块化复用同仓库 MIT 许可的 Provider 与 Router 实现，独立插件继续保留。Suite 不包含侧聊/群聊。
- `dsh-model-router`：原独立仓库 [welsione/dsh-model-router](https://github.com/welsione/dsh-model-router)，已合入本仓库；MIT，npm 包名 `@welsione/dsh-model-router`。
- `dsh-mmx-bridge`：原独立仓库 [welsione/dsh-mmx-bridge](https://github.com/welsione/dsh-mmx-bridge)，已合入本仓库；MIT，npm 包名 `dsh-mmx-bridge`。
- `dsh-sidechat-pro`：本仓库新增。请求期快照思路参考 MIT 许可的社区插件 [YuanX1a0/dsh-side-chat](https://github.com/YuanX1a0/dsh-side-chat) 与 [rannyrjjy/dsh-sidechat](https://github.com/rannyrjjy/dsh-sidechat)；原生侧栏/开始页接入参考官方 `@deepseek-ai/dsh-client-ui-sidechat` 0.4.0-rc.2。

根仓库采用 [MIT License](LICENSE)。各插件目录保留自己的 `LICENSE` 与上游署名。Codex、Antigravity、ZCode、pi 的名称与图标归各自权利人所有（ZCode 图标取自 ZCode 应用图标，pi 图标取自 pi.dev 官方 logo）；本仓库自绘的 Logo 与第一方插件图标以 MIT 随仓库提供。
