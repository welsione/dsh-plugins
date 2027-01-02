<p align="center">
  <img src="./icon.svg" width="56" height="56" alt="dsh-model-router icon">
</p>

<h1 align="center">dsh-model-router</h1>

<p align="center"><strong>一个逻辑 ModelID，多家供应商，自动故障转移。</strong></p>

<p align="center">
  <a href="https://www.npmjs.com/package/@welsione/dsh-model-router"><img src="https://img.shields.io/npm/v/@welsione%2Fdsh-model-router?style=flat-square" alt="npm version"></a>
  <a href="https://www.npmjs.com/package/@welsione/dsh-model-router"><img src="https://img.shields.io/npm/dm/@welsione%2Fdsh-model-router?style=flat-square" alt="npm downloads"></a>
  <img src="https://img.shields.io/badge/DSH-0.1%20%E2%80%93%200.4-4D6BFE?style=flat-square" alt="DSH 0.1 to 0.4">
  <img src="https://img.shields.io/badge/Node-%E2%89%A522-2AB67B?style=flat-square" alt="Node &gt;= 22">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-6E7781?style=flat-square" alt="MIT License"></a>
  <a href="https://awesome-dsh-plugin.com"><img src="https://awesome-dsh-plugin.com/badge.svg" alt="Awesome DSH Plugin"></a>
</p>

<p align="center"><a href="README.en.md">English</a> · 简体中文</p>

<p align="center">
  <img src="./assets/readme/hero.svg" width="100%" alt="dsh-model-router：一个逻辑 ModelID 汇聚多家供应商，三档候选链自动故障转移">
</p>

> 统一模型路由插件：一个逻辑 **ModelID** 汇聚多家供应商的同名模型，按**套餐**组织候选链（每套餐三档 `tier1/2/3`）——首 token 前失败自动切换并冷却、健康度择优、每候选思考级别；对话窗口可手动选档，设置面板改路由与模型能力**自动保存、即时生效**。

## Screenshots / 界面预览

| 对话窗口 · 套餐与手动档位 | 设置面板 · 路由管理 |
|---|---|
| ![对话窗口档位选择器](assets/readme/screenshot-chat-tier-picker.png) | ![设置面板路由管理](assets/readme/screenshot-settings-panel.png) |

左：对话窗口「套餐 · 档位」选择器——每套餐独立档位名（如 穷鬼套餐：夯 / NPC / 拉完了），点击即可**手动选档**，底部显示当前命中的 `provider/model + 思考级别`。
右：设置页「统一模型路由」管理面板——每套餐候选链 + 每候选**失败/成功计数**（健康度）、思考级别、切换统计（280 请求 · 切 9）、冷却与模型能力编辑，修改自动保存。

## Overview / 简介

| 能力 | 一句话 |
|---|---|
| 多套餐路由 | 多个套餐（Route Group）并存，每套餐独立三档候选链与档位名，按需选用 |
| 自动故障转移 | 主候选首 token 前失败（限流/配额/认证/网络/模型不存在/空响应）自动切下一候选；失败候选**分级冷却**（限流短、服务端中、认证长）+ 连续失败**指数退避**（封顶 30 分钟） |
| 健康度择优 | 候选按滑动窗口**时间衰减 + 错误码加权**评分重排——最近结果权重高，服务端类失败扣分重、限流类轻，稳定成功的提前、频繁失败的延后，可一键关闭 |
| 三档分级 + 手动档位 | 每套餐 `tier1` 轻量 · `tier2` 标准 · `tier3` 强大，按 `purpose` 自动选档、档空逐级降档；对话窗口可**会话级手动选档** |
| 思考级别 | 每候选可配 `reasoningEffort`，保存时实际请求预检，只允许宿主真正支持的档位 |
| 档位名称 | 每套餐独立自定义档位显示名（`routes.<id>.tierNames`），彩色胶囊点击即改名，对话窗口同步展示 |
| 模型能力写回 | 管理面板可编辑自定义供应商模型能力（思考级别档位/contextWindow/maxTokens）并写回宿主 `llm-pi-ai`，热重载生效 |
| 管理面板 | DSH 设置页内置「模型路由」卡片，路由统计/冷却/健康度/能力编辑，修改自动保存；对话窗口套餐选择器实时路由状态 |
| 界面语言 | 面板文案经宿主 locale 注册表（`model-router` 命名空间）提供 zh/en 双语，跟随界面语言免刷新切换；第三方语言包可对同一命名空间补充翻译 |
| 会话安全 | 会话事件可恢复、跨 provider 自动清洗 `replayState` |

## Compatibility / 兼容性

- `engines.dsh`：`>=0.1.5-rc.2 <0.2.0-0 || >=0.2.2-rc.5 <0.3.0-0 || >=0.3.0-rc.5 <0.4.0-0 || >=0.4.0-alpha.1 <0.5.0-0 || >=0.4.1-alpha.1 <0.5.0-0`。
- 已在本仓库验证 DSH `0.1.5-rc.2` / `0.2.2-rc.5` / `0.3.0-rc.5` / `0.4.0-alpha.1` / `0.4.0-alpha.2` / `0.4.0-alpha.3` / `0.4.0-rc.1` / `0.4.0-rc.2` / `0.4.1-alpha.1` / `0.4.1-alpha.2`：隔离安装、层加载、web profile 启动冒烟与 `/api/model-router/*` 端点/设置保存。`0.4.0-rc.1` / `0.4.0-rc.2` / `0.4.1-alpha.1` / `0.4.1-alpha.2` 经 `validate.mjs` 验证，插件的相关接口自 `0.4.0-alpha.3` 起没有变化（`0.4.0-rc.2` 仅调整 DSH 文件写入默认权限；`0.4.1-alpha.1` / `0.4.1-alpha.2` 的 Cordis 内部变更与本插件无关）。
- Node.js ≥ 22（React 18/19）；同时兼容 0.1.x 的 `SettingsProvider.installSection` 与 0.2+ 的 `SettingsForms`（导出 `Config` 顶层 volatile 字段 + profile 条目 id）。

## Install / Uninstall · 安装 / 卸载

在仓库根目录打包并安装到 `desktop` profile（按实际 profile 名替换）：

```sh
npm run pack:model-router
dsh plugin --profile desktop add ./welsione-dsh-model-router-0.0.10.tgz
```

已发布到 npm 的版本也可以直接安装：

```sh
dsh plugin --profile desktop add @welsione/dsh-model-router      # 安装
dsh plugin --profile desktop remove @welsione/dsh-model-router   # 卸载
```

装好后设置页出现「模型路由」卡片；对话窗口模型选择器变为「套餐」选择器（三档切换）。详见 [docs/usage.md](docs/usage.md)。

## Quick start / 快速开始

打开 设置 → 模型路由，添加统一 ModelID（如 `deepseek-v4-flash`），为 tier1/2/3 各配候选即可——**修改自动保存、即时生效**。最小配置与完整示例见 [docs/usage.md](docs/usage.md#快速开始)。

## Configuration / 配置

面板可视化编辑 `enabled / cooldownMs / maxSwitchesPerStep / healthRanking / reasoningEffortsFallback / routes`（含每套餐 `tierNames`）。完整配置表、模型能力写回宿主 `llm-pi-ai` 与面板 API 见 [docs/usage.md](docs/usage.md#配置)。

## Permissions & data / 权限与数据

不对外发请求、不读写工作区文件、不上报遥测、不接触 API key；运行时状态为内存态，手动档位持久化到宿主 settings。

## Troubleshooting / 故障排查

设置页无卡片 / 候选不在目录 / 自动保存失败 / 一直切换 / 会话打不开 → 快速排查清单见 [docs/usage.md](docs/usage.md#故障排查)。

## Development / 开发

本插件已合入 [welsione/dsh-plugins](https://github.com/welsione/dsh-plugins) 的 `plugins/dsh-model-router`，在仓库根目录执行：

```sh
npm run test:model-router   # 单元测试（node:test，零依赖）
npm run pack:model-router   # 打包产出 welsione-dsh-model-router-0.0.10.tgz
```

纯逻辑 `lib/core.mjs` + 接线 `lib/index.js` + Web UI `lib/client.js`；合规自检与证据见 [docs/self-check.md](docs/self-check.md)。

### 发布新版本

版本号遵循仓库根 [README](../../README.md) 的约定：先更新 `package.json` 与 `CHANGELOG.md`，需要发布到 npm 时在仓库根执行 `npm publish --workspace @welsione/dsh-model-router`（需要 npm 登录凭据）。

## License & security / 许可证与安全

MIT。安全问题请通过仓库 issue 私下报告。
