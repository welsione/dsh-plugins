# dsh-sidechat-pro

[English](README.md) | 中文

## Overview

给 DeepSeek Harness（DSH）加一个真正复用原生 Chat 界面的**旁侧对话 Pro**：

- **复用原生 UI**：右侧栏 tab 里直接挂载 `conversation.content`（embedded 变体、固定 Chat 视图），输入框、推理、工具步骤、耗时、Token 用量、消息操作栏与主对话一致。
- **实时读取主对话上下文**：每次旁侧对话发起模型请求时，Host 读取主对话最新消息生成只读参考快照，仅注入该次模型请求，不写入旁侧会话日志，也不改动主对话日志。
- **直接发送到主对话**：旁侧对话里每条已定稿的助手回复操作栏提供「发送到主对话」；点击后把该回复作为用户消息发送到来源主对话（`queue` 模式）并唤醒主 Agent 回复。
- **入口在右侧栏「开始」页**：以一张「旁侧对话」卡片呈现；点击后为该主会话打开（或恢复）旁侧对话 tab，并替换掉开始页 tab。
- **持久化且强绑定**：每个主会话一条旁侧对话（`origin: 'side'`、`parentSession` 指向主会话），不出现在左侧会话列表；关闭 tab 不删除会话，重新从开始页卡片打开即可继续。

## Compatibility

| 依赖 | 版本 |
|---|---|
| DeepSeek Harness | `0.4.0-rc.2`（`engines.dsh: >=0.4.0-rc.2 <0.5.0-0`） |
| Node.js | `^22.19.0 || >=24.0.0` |

Based on DSH 0.4.0-rc.2 client contracts (`SessionProvider`, `conversation.content`, `conversation.chat.assistant-actions`, `sidebar.right.tab.guide.entry`, `ctx.llm.prepareCall`).

## Installation

从仓库根目录打包并安装到 `desktop` profile：

```bash
npm pack --workspace dsh-sidechat-pro
dsh plugin --profile desktop add ./dsh-sidechat-pro-0.1.0.tgz
```

也可以在 DSH Desktop 的 **插件 → 添加插件** 里选择 `plugins/dsh-sidechat-pro` 目录，或让 agent 用 `plugin_manager` 的 `install_bundle` 安装。**安装/更新后需要重启 DSH** 以加载浏览器侧 bundle。

> 若之前安装了其他侧聊插件（例如 `dsh-sidechat`、`@deepseek-ai/dsh-client-ui-sidechat` 或 `dsh-side-chat`），请先停用/卸载，避免「开始」页出现重复卡片或 `/side` 命令冲突。

## Quick start

1. 重启 DSH 后打开任意有内容的主对话。
2. 打开右侧栏，切到「开始」页，点击 **旁侧对话** 卡片；右侧栏会打开旁侧对话 tab（首次自动创建，之后恢复同一条）。
3. 在旁侧对话的原生输入框里提问。主对话已有内容会作为只读参考随本次请求发给模型；主对话之后的新消息，在下一次旁侧提问时会重新抓取。
4. 旁侧回答完成后，在该回答下方操作栏点击 **发送到主对话**。该回答会作为用户消息进入主对话并触发主 Agent 继续回复。

## Configuration

无配置项。当前固定限制：

- 主对话快照总长度上限：24000 字符
- 快照中单条消息上限：6000 字符（超出保留头尾）
- 每个主会话一条持久旁侧对话

## Permissions & data

- 旁侧会话通过正常 Agent 生命周期创建，沿用主会话的工作目录、Agent preset 和模型选择（创建时的模型；之后可在侧聊输入框里正常切换模型）。
- 旁侧会话与主会话保存在同一份 DSH 会话存储中；其日志只含旁侧自己的消息、工具步骤与用量，不含主对话副本或注入的快照。
- 快照仅存在于模型请求副本中，发送给当前模型提供方；不写入任何会话事件。
- 「发送到主对话」会向来源主会话提交一条普通用户消息并唤醒其 Agent，因此在主对话中产生一条可见用户消息与正常模型调用（消耗相应 Token）。
- 旁侧会话不出现在左侧会话列表，不会修改主对话的标题、统计或成员关系；工作区文件修改与主会话共享同一工作目录。

## Troubleshooting

- **开始页没有「旁侧对话」卡片**：确认插件已启用、已重启 DSH；打开的是有会话的页面（开始页按当前会话渲染入口）。检查 Plugins 页是否有加载报错。
- **点击卡片无反应或报错**：打开开发者工具 Console 查看 `[dsh-side-chat-pro]` 日志；检查 Host 是否已加载（插件行 `dsh-side-chat-pro` 是否 active），必要时重启 DSH。
- **发送到主对话按钮不出现**：该按钮只在**旁侧对话里的已定稿助手回复**上显示；确认当前会话是该插件创建的旁侧会话（session id 以 `sidechatpro-` 开头、`origin: 'side'`）。
- **提示发送失败**：确认主会话仍在且未被归档/删除；旁侧回答文本为空时不会发送；查看 Console 里的错误详情。
- **旁侧没有读到主对话内容**：主对话快照只在主会话处于打开/驻留（live）状态时抓取；如果主会话是冷会话，先打开主会话再提问。

## Development

```bash
npm test --workspace dsh-sidechat-pro
npm pack --workspace dsh-sidechat-pro --dry-run
```

实现文件：`lib/index.js`（Host：旁侧会话创建/恢复、请求期快照注入、RPC）、`lib/client.js`（Client：开始页卡片、侧栏 tab、原生 Chat 视图、发送到主对话操作）、`test/snapshot.test.mjs`（快照与元数据测试）。快照注入思路参考 MIT 许可的社区插件（YuanX1a0/dsh-side-chat、rannyrjjy/dsh-sidechat）；原生侧栏 tab/开始页接入参考官方 `dsh-client-ui-sidechat` 0.4.0-rc.2。

## License

MIT
