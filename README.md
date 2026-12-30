<p align="center">
  <img src="./assets/logo.svg" width="88" height="88" alt="dsh-plugins logo">
</p>

<p align="center">
  <img src="./assets/readme/hero.svg" width="100%" alt="dsh-plugins：一个仓库管理多种 DeepSeek Harness 插件。左侧标题与“子智能体、模型路由与多模态，一站接入 DSH”，右侧为 DSH prompt 中枢连接多类插件图标与更多加号">
</p>

<p align="center">
  <img src="https://img.shields.io/badge/DSH-Plugin%20Collection-4D6BFE?style=flat-square" alt="DSH Plugin Collection">
  <img src="https://img.shields.io/badge/Node-%5E22.19%20%7C%20%3E%3D24-1B1F24?style=flat-square" alt="Node ^22.19 or >=24">
  <img src="https://img.shields.io/badge/License-MIT-4D6BFE?style=flat-square" alt="MIT License">
</p>

# dsh-plugins

**DeepSeek Harness（DSH）的插件集合。** 一个仓库持续收录可独立安装的 DSH 插件：从编码子智能体、斜杠命令，到模型路由、多模态桥接与更多类型，统一测试、统一跟随 DSH 升级。

## 插件 Plugins

| 插件 | 版本 | 类型 | 能力 |
|---|---|---|---|
| <img src="plugins/dsh-subagent-codex/icon.svg" width="28" height="28" align="center"> [dsh-subagent-codex](plugins/dsh-subagent-codex/README.zh.md) | `0.4.0-rc.1-dsh.1` | 子智能体 | 官方 Codex 提供方的 fork：自动发现宿主 Codex CLI（内置 0.180.0 回退），在完成通知中回传 model、token 用量、context window、账号额度与耗时 |
| <img src="plugins/dsh-subagent-antigravity/icon.svg" width="28" height="28" align="center"> [dsh-subagent-antigravity](plugins/dsh-subagent-antigravity/README.zh.md) | `0.2.0` | 子智能体 | 把 `agy` 作为一次性编码子智能体接入 DSH，提供 `subagent_antigravity` 工具 |
| <img src="plugins/dsh-subagent-zcode/icon.svg" width="28" height="28" align="center"> [dsh-subagent-zcode](plugins/dsh-subagent-zcode/README.zh.md) | `0.1.0` | 子智能体 | 把 `zcode` 作为一次性编码子智能体接入 DSH，提供 `subagent_zcode` 工具 |
| <img src="plugins/dsh-subagent-pi/icon.svg" width="28" height="28" align="center"> [dsh-subagent-pi](plugins/dsh-subagent-pi/README.zh.md) | `0.1.0` | 子智能体 | 把 `pi` 作为一次性编码子智能体接入 DSH，提供 `subagent_pi` 工具 |
| <img src="plugins/dsh-subagent-router/icon.svg" width="28" height="28" align="center"> [dsh-subagent-router](plugins/dsh-subagent-router/README.zh.md) | `0.6.2` | 子智能体委派 | 通用子智能体接入：手动绑定或由主 Agent 自动配置任意已注册 DSH Provider、动态路由与状态展示、Profile 隔离 State v3、稳定任务/用量归因、主 Agent 受限管理与配置、四页签设置页（接入 Agent / 路由 / 任务 / 用量记录）；使用 `delegate`，不再保留旧版兼容或斜杠命令 |
| <img src="plugins/dsh-model-router/icon.svg" width="28" height="28" align="center"> [dsh-model-router](plugins/dsh-model-router/README.md) | `0.0.10` | 模型路由 | 一个逻辑 ModelID 汇聚多家供应商候选链：首 token 前故障转移与冷却、三档候选链、设置面板管理 |
| <img src="plugins/dsh-mmx-bridge/icon.svg" width="28" height="28" align="center"> [dsh-mmx-bridge](plugins/dsh-mmx-bridge/README.md) | `1.0.10` | 多模态桥接 | 一个 `mmx_bridge` 工具覆盖 MiniMax 全模态：看图、画图、视频、语音、音乐、翻唱、搜索、查额度 |
| <img src="plugins/dsh-sidechat-pro/icon.svg" width="28" height="28" align="center"> [dsh-sidechat-pro](plugins/dsh-sidechat-pro/README.zh.md) | `0.1.0` | 旁侧对话 | 右侧栏「开始」页入口：复用原生 Chat UI 的侧聊 tab，实时读取主对话上下文，并把旁侧回答直接发送到主对话 |

每个插件都是可独立安装的 Cordis bundle，兼容性、配置、权限、卸载与故障排查见各自 README（English 版在各自的 `README.md` / `README.en.md`）。未来还会有更多类型的 DSH 插件持续合入；`plugins/*` 下的每个插件都会自动纳入 `npm test` 与 DSH 自动升级流程。

## 快速开始 Quick start

准备 DSH、Node.js（`^22.19.0` 或 `>=24.0.0`）与 npm。插件都从仓库根目录打包安装，`<包名>` 即 `plugins/` 下的目录名：

```bash
npm pack --workspace <包名>
dsh plugin --profile desktop add ./<包名>-<版本>.tgz
```

当前已收录插件的快捷命令（以 `desktop` profile 为例）：

```bash
npm run pack:antigravity && dsh plugin --profile desktop add ./dsh-subagent-antigravity-0.2.0.tgz
npm run pack:codex      && dsh plugin --profile desktop add ./deepseek-ai-dsh-subagent-codex-0.4.0-rc.1-dsh.1.tgz
npm run pack:zcode       && dsh plugin --profile desktop add ./dsh-subagent-zcode-0.1.0.tgz
npm run pack:pi          && dsh plugin --profile desktop add ./dsh-subagent-pi-0.1.0.tgz
npm run pack:subagent-router && dsh plugin --profile desktop add ./dsh-subagent-router-0.6.2.tgz
npm run pack:model-router && dsh plugin --profile desktop add ./welsione-dsh-model-router-0.0.10.tgz
npm run pack:mmx-bridge   && dsh plugin --profile desktop add ./dsh-mmx-bridge-1.0.10.tgz
npm run pack:sidechat-pro && dsh plugin --profile desktop add ./dsh-sidechat-pro-0.1.0.tgz
```

- Router 0.6.2 可手动在设置页「接入 Agent」绑定已注册的 Provider 并配置路由，也可在默认 `manage` 模式下由主 Agent 通过管理工具自动绑定与配置；它只通过 `delegate` 委派，不再提供旧版斜杠命令，也不保留旧状态迁移或旧 Provider 配置兼容。先按需安装上面的子智能体插件，其它插件的依赖与配置见各自 README。
- 默认配置允许 Antigravity / ZCode / pi 自主改文件、执行命令，请在可信工作区使用（[Antigravity](plugins/dsh-subagent-antigravity/README.zh.md#权限与数据-permissions--data) · [ZCode](plugins/dsh-subagent-zcode/README.zh.md#权限与数据-permissions--data) · [pi](plugins/dsh-subagent-pi/README.zh.md#权限与数据-permissions--data)）。
- 也可以在 DSH Desktop 的 **插件 → 添加插件** 里选择插件目录。

启动会话后直接描述任务即可。`dsh-subagent-router` 不再注册旧版斜杠命令：先在 **插件 → 子智能体委派 → 接入 Agent** 手动绑定 Provider 并配置路由，随后模型会按路由通过 `delegate` 委派任务。

## 自动升级 Auto-upgrade

<p align="center">
  <img src="./assets/readme/flow.svg" width="100%" alt="DSH 自动升级流程：release → detect → migrate → gates → merge">
</p>

[DSH Upgrade](.github/workflows/dsh-upgrade.yml) 每 6 小时检查一次 `@deepseek-ai/dsh` 的 `latest`、`next`、`alpha` 通道，对 `plugins/*` 下所有插件（包括未来合入的新插件）自动执行：发现新版本后更新 `engines.dsh`，由 DSH headless 升级代理读升级指南并迁移插件，通过 `npm test` 与隔离环境验证后自动开 PR 并合并到 `main`；失败会开 issue 暂停该版本重试。

升级记录：[`state.json`](scripts/dsh-upgrade/state.json) 的 `processed` · [Actions 运行日志](https://github.com/welsione/dsh-plugins/actions/workflows/dsh-upgrade.yml) · [升级 PR](https://github.com/welsione/dsh-plugins/pulls?q=is%3Apr+%22support+DSH%22) · [失败 Issues](https://github.com/welsione/dsh-plugins/issues?q=is%3Aissue+%22dsh-upgrade%22) · 插件变更日志 [Antigravity](plugins/dsh-subagent-antigravity/CHANGELOG.md) / [ZCode](plugins/dsh-subagent-zcode/CHANGELOG.md) / [pi](plugins/dsh-subagent-pi/CHANGELOG.md) / [Subagent Router](plugins/dsh-subagent-router/CHANGELOG.md) / [Model Router](plugins/dsh-model-router/CHANGELOG.md) / [MMX Bridge](plugins/dsh-mmx-bridge/CHANGELOG.md)

配置 OpenCode Go 多 key、GitHub App 身份、手动重试与本地命令，见 [DSH 自动升级指南](docs/dsh-auto-upgrade.md)。

## 开发 Development

```bash
npm install                 # 安装全部工作区依赖
npm test                    # 全部插件测试 + 升级脚本测试
npm run test:antigravity    # Antigravity 子智能体插件
npm run test:zcode          # ZCode 子智能体插件
npm run test:pi             # pi 子智能体插件
npm run test:subagent-router # 子智能体委派路由插件
npm run test:model-router   # 模型路由插件
npm run test:mmx-bridge     # 多模态桥接插件
npm run test:sidechat-pro   # 旁侧对话 Pro 插件
npm run test:upgrade        # DSH 自动升级脚本
npm run pack:antigravity    # 产出 dsh-subagent-antigravity-0.2.0.tgz
npm run pack:zcode          # 产出 dsh-subagent-zcode-0.1.0.tgz
npm run pack:pi             # 产出 dsh-subagent-pi-0.1.0.tgz
npm run pack:subagent-router # 产出 dsh-subagent-router-0.6.2.tgz
npm run pack:model-router   # 产出 welsione-dsh-model-router-0.0.10.tgz
npm run pack:mmx-bridge     # 产出 dsh-mmx-bridge-1.0.10.tgz
npm run pack:sidechat-pro   # 产出 dsh-sidechat-pro-0.1.0.tgz
```

`npm run smoke:antigravity` 会真实调用 `agy`（期望 `PONG`，需已登录），不包含在 `npm test` 中。新增插件规范、提交检查、版本发布与 CI 模板见 [贡献指南](CONTRIBUTING.md) 与 [统一 CI 模板](docs/github-actions-ci.yml)（尚未启用）。

## 来源与许可证 License

- `dsh-subagent-antigravity`：上游 [PipeDream941/dsh-subagent-antigravity](https://github.com/PipeDream941/dsh-subagent-antigravity) 0.1.0 的 MIT 修复版；[独立 fork](https://github.com/welsione/dsh-subagent-antigravity) 用于保留上游关系与提交 PR，新功能与修复以本仓库为准。
- `dsh-subagent-router`：本仓库新增。
- `dsh-subagent-zcode`、`dsh-subagent-pi`：本仓库新增；ZCode 图标取自 ZCode 应用图标，pi 图标取自 pi.dev 官方 logo。
- `dsh-model-router`：原独立仓库 [welsione/dsh-model-router](https://github.com/welsione/dsh-model-router)，已合入本仓库；MIT，npm 包名 `@welsione/dsh-model-router`。
- `dsh-mmx-bridge`：原独立仓库 [welsione/dsh-mmx-bridge](https://github.com/welsione/dsh-mmx-bridge)，已合入本仓库；MIT，npm 包名 `dsh-mmx-bridge`。
- `dsh-sidechat-pro`：本仓库新增。请求期快照思路参考 MIT 许可的社区插件 [YuanX1a0/dsh-side-chat](https://github.com/YuanX1a0/dsh-side-chat) 与 [rannyrjjy/dsh-sidechat](https://github.com/rannyrjjy/dsh-sidechat)；原生侧栏/开始页接入参考官方 `@deepseek-ai/dsh-client-ui-sidechat` 0.4.0-rc.2。

根仓库采用 [MIT License](LICENSE)。各插件目录保留自己的 `LICENSE` 与上游署名；第三方名称与商标归其权利人所有。
