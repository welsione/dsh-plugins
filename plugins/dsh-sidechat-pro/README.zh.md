<p align="center">
  <img src="./icon.svg" width="56" height="56" alt="dsh-sidechat-pro icon">
</p>

<h1 align="center">dsh-sidechat-pro</h1>

<p align="center"><strong>右侧栏里的原生侧聊与多 Agent 群聊。</strong></p>

<p align="center">
  <a href="package.json"><img src="https://img.shields.io/badge/version-0.2.0-4D6BFE?style=flat-square" alt="version 0.2.0"></a>
  <a href="#compatibility"><img src="https://img.shields.io/badge/DSH-0.4-4D6BFE?style=flat-square" alt="DSH 0.4"></a>
  <img src="https://img.shields.io/badge/Node-22.19%2B-2AB67B?style=flat-square" alt="Node 22.19+">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-6E7781?style=flat-square" alt="MIT License"></a>
</p>

<p align="center"><a href="README.md">English</a> · 简体中文</p>

<p align="center">
  <img src="./assets/readme/hero.svg" width="100%" alt="dsh-sidechat-pro：右侧旁侧对话与主对话并排，支持 @成员、@主会话 与只读主对话快照">
</p>

## Overview

给 DeepSeek Harness（DSH）加一个真正复用原生 Chat 界面的**旁侧对话 Pro**：

- **复用原生聊天界面**：右侧栏 tab 里直接挂载 `conversation.content`（embedded 变体、固定 Chat 视图），消息、推理、工具步骤、耗时、Token 用量和消息操作栏与主对话一致；侧聊输入区由专用 Composer 接管，主对话输入区保持原生不变。
- **实时读取主对话上下文**：每次旁侧对话发起模型请求时，Host 读取主对话最新消息生成只读参考快照，仅注入该次模型请求，不写入旁侧会话日志，也不改动主对话日志。
- **直接发送到主对话**：旁侧对话里每条已定稿的助手回复操作栏提供「发送到主对话」；点击后把该回复作为用户消息发送到来源主对话（`queue` 模式）并唤醒主 Agent 回复。
- **唯一入口**：右侧栏「开始」页只保留一张「旁侧对话」卡片；点击后为该主会话打开（或恢复）同一个统一会话 tab，并替换掉开始页 tab。
- **持久化且强绑定**：每个主会话一条旁侧对话（`origin: 'side'`、`parentSession` 指向主会话），不出现在左侧会话列表；关闭 tab 不删除会话，重新从开始页卡片打开即可继续。
- **统一会话窗口，自动单聊/群聊切换**：窗口顶部只显示已加入成员的基础管理。在 `@` 菜单中选择或直接在消息里 `@provider` 时，成员会自动加入 Room；同一个侧聊消息区和专用 Composer 继续使用。**ACP 参与者只在显式 `@` 时运行**；没有任何可识别的 `@` 时，消息只通过 `delivery: 'caller'` 并行发给 Room 内的直连成员（ACP 成员不参与广播），如果 Room 只有 ACP 成员则普通消息回退给旁侧助手。`@主会话`/`@main` 让主会话作为参与者回复。结果由 Host 汇总为一条带成员标签的助手消息写回同一条旁侧会话，不会向真实主对话发送消息。Stop 可取消整轮；保留发送回答到主对话和重启恢复。群聊默认不附带主对话上下文，可在窗口顶部勾选附带只读快照（对该 Room 的后续消息生效）。
- **私有 ACP（仅辅助会话）**：`@pi`、`@codex`、`@zcode`、`@agy`（`@antigravity` 也映射到 `agy`）分别通过私有 ACP 执行器运行：Pi 用 `pi-acp` 适配器，Codex 用 `@agentclientprotocol/codex-acp` 适配器，Agy 用原生 `agy acp`，ZCode 用插件内置 ACP bridge 调用 `zcode --prompt … --json`。这些 ACP 参与者**不注册到全局 `ctx.subagents`**，只存在于辅助会话的 `@` 菜单和 Room，主对话、普通插件设置页和其他插件看不到。ACP 不会因加入 Room 而参与无 @ 广播；同名直连 Provider 在辅助会话中由 ACP 版本替换。ACP 权限回调为 `allow`（子进程可按自身配置执行工具），请仅在可信环境使用。
- **@ 成员与 @ 主会话（仅侧聊）**：侧聊专用 Composer 的 `@` 菜单只列出 Room 成员、**尚未加入的 ACP 参与者**、其他已安装且兼容的直连 Provider，以及「主会话」；不再显示 DSH 自带的 `@文件`/`@会话`/`@插件` 引用。选择未加入的 Provider 会立即加入 Room 并插入 `@alias`；直接手动输入 `@provider` 发送时也会自动加入。选中「主会话」插入 `@主会话`。Host 按消息里的 @ 路由：指定了成员时只发给这些成员；只写 `@主会话` 时只让主会话参与；同时 @ 多个对象则并行执行。`@主会话` 在没有群聊成员的单聊模式也可用。每次 @主会话 会用主会话只读快照和主会话当前模型启动一次性本地子 Agent（优先 `spawn`，挂在侧聊会话下；`spawn` 不可用时回退 `fork`，继承主会话历史并挂在主会话下），回复标为「主会话」与其他成员结果一起写回侧聊会话；不会向主对话发送用户消息或改动主对话消息记录。
- **同一个侧聊会话与专用 Composer**：单聊和群聊共用同一个 `sidechatpro-*` 侧聊会话、同一个原生 Chat 消息区和同一个侧聊专用 Composer；没有独立的群聊 textarea 或消息列表。Composer 复用 DSH 原生输入状态与提交链路，保留草稿、发送和 Stop；但只接管 `sidechatpro-*` 会话，主对话继续使用原生输入区。群聊成员、运行记录和上下文开关保存在 profile 的 `sidechat-pro-rooms.json`；汇总后的助手消息进入侧聊会话历史，重启可恢复。保留唯一的 `prepareCall` 包装器；群聊执行只依赖 DSH subagent 服务，不静态绑定具体 Provider 插件。
- **`$` 文件候选与 Host 路径解析（第一阶段）**：在侧聊 Composer 输入 `$` 会通过 DSH 的 `fileReferences` remote 列出当前侧聊工作区内的文件/目录，选择后插入 `$path` 或 `$"path with spaces"`（目录保留 `/` 以便继续下钻）。Host 会解析文件引用区间并把路径作为纯元数据附给显式 Agent/主会话；不读取文件内容，文件路径中的 `@` 不参与 Agent 路由。未闭合引号或空路径在发送时拒绝；侧聊拒绝 canonical `@[...](dsh-session:…)` 会话引用并提示改用 `@main` 或 `@主会话`，主对话不受影响。
- **Composer MVP 范围**：当前专用 Composer 重建了文本输入、发送/Stop、草稿、IME 安全回车、`@` 菜单和 `$` 文件候选；暂未重建附件上传、`/` 命令菜单、模型选择等原生工具栏。

## Compatibility

| 依赖 | 版本 |
|---|---|
| DeepSeek Harness | `0.4.0-rc.2` / `0.4.1-alpha.2`（`validate.mjs` 矩阵全部 PASS） |
| Node.js | `^22.19.0 || >=24.0.0` |

Based on DSH 0.4.0-rc.2 client contracts (`SessionProvider`, `conversation.content`, `conversation.composer`, `conversation.chat.assistant-actions`, `sidebar.right.tab.guide.entry`, `remote.fileReferences`, `ctx.llm.prepareCall`).

## Installation

从仓库根目录打包并安装到 `desktop` profile：

```bash
npm pack --workspace dsh-sidechat-pro
dsh plugin --profile desktop add ./dsh-sidechat-pro-0.2.0.tgz
```

也可以在 DSH Desktop 的 **插件 → 添加插件** 里选择 `plugins/dsh-sidechat-pro` 目录，或让 agent 用 `plugin_manager` 的 `install_bundle` 安装。**安装/更新后需要重启 DSH** 以加载浏览器侧 bundle。

私有 ACP 的运行时依赖 `@agentclientprotocol/sdk@1.4.0`、`pi-acp@0.0.36`、`@agentclientprotocol/codex-acp@2.18.0` 已列在插件 `package.json`；直接 link 源码使用时请在仓库根目录先执行 `npm install`。本机还需要可执行的 `pi`、`zcode`、`agy` 并已登录各自账号；Codex 适配器自带兼容的 Codex 依赖。缺少 CLI 的参与者会被标记为不可用并不会出现在 `@` 菜单，Host 日志会给出警告。

> 若之前安装了其他侧聊插件（例如 `dsh-sidechat`、`@deepseek-ai/dsh-client-ui-sidechat` 或 `dsh-side-chat`），请先停用/卸载，避免「开始」页出现重复卡片或 `/side` 命令冲突。

## Quick start

1. 重启 DSH 后打开任意有内容的主对话。
2. 打开右侧栏，切到「开始」页，点击 **旁侧对话** 卡片；右侧栏会打开旁侧对话 tab（首次自动创建，之后恢复同一条）。
3. 在旁侧对话的侧聊 Composer 里提问。主对话已有内容会作为只读参考随本次请求发给模型；主对话之后的新消息，在下一次旁侧提问时会重新抓取。
4. 旁侧回答完成后，在该回答下方操作栏点击 **发送到主对话**。该回答会作为用户消息进入主对话并触发主 Agent 继续回复。
5. 要使用群聊/ACP：在同一个窗口的侧聊 Composer 输入 `@`，选择 `pi`、`codex`、`zcode`、`agy`（ACP 参与者尚未加入时会自动加入 Room），或直接输入 `@pi`。也可以选择/输入 `@主会话`（`@main`）让主会话以一次性本地子 Agent 回复。**ACP 只在显式 @ 时运行**；直接发送且没有任何 @ 时，消息只发给 Room 内的直连成员，若 Room 只有 ACP 成员则回退给旁侧助手。各对象回答由 Host 按成员标注汇总成一条助手消息写回同一条旁侧会话。可用 **Stop** 取消整轮。需要时勾选顶部的「附带主对话上下文（只读快照）」。已加入成员在顶部以标签显示，点击 × 移除全部成员后，没有 @ 的消息重新发给旁侧助手。输入 `$` 可打开工作区文件候选并插入路径。

> 单聊和群聊复用同一个原生 Chat 消息区与侧聊专用 Composer；主对话继续使用原生输入区，群聊没有独立的自绘表单。一次群聊问题会显示为一条包含各成员结果的助手消息。

## 侧聊专用 Composer（MVP）

- 通过 `conversation.composer` 的 session chain 只接管 `sidechatpro-*` 会话，主对话继续使用原生输入区。
- `@` 只展示 Room 成员、未加入的 ACP/直连参与者和「主会话」；`$` 只展示当前侧聊工作区的文件/目录候选。
- 发送、草稿持久化与 Stop 继续使用 DSH 原生 `inputActions` 和 session cancel；Enter 提交对 IME 组合输入安全（同时检查 `isComposing` 和 `keyCode === 229`）。
- 文件引用当前只做路径解析与路径元数据传递，不自动读取文件内容；未闭合引号、空路径以及侧聊中的 canonical `@[...](dsh-session:…)` 会话引用会被拒绝；文件路径中的 `@` 不参与 Agent 路由。自动读取文件内容与权限策略留待后续。
- 暂未重建附件、`/` 命令菜单、模型选择等原生工具栏；群聊模式仍只向子 Agent 发送文本。

## Agent 群聊

- 只有一个侧栏 tab 和「开始」页卡片；单聊/群聊由当前 Room 是否有成员自动决定，不再有单独的「Agent 群聊」开始页入口。
- 成员通过 `@` 菜单显式选择或消息里的 `@provider` 加入 Room；顶部只保留已加入成员标签（× 移除）和上下文开关，不再有单独的「可用 Provider」按钮行。用 `@成员alias` 只发给被 @ 的成员（可同时 @ 多个）；只有 `@主会话`/`@main` 时只执行主会话参与者；同时 @ 成员和主会话时两者并行。**ACP 参与者只接受显式 @，不会收到无 @ 广播**；没有任何可识别 @ 时，消息只发给 Room 内的直连成员，若 Room 只有 ACP 成员则回退给旁侧助手。`@alias` 后必须是空白或常见标点才会识别，`@pi/`、`@pi.svg` 这类文件引用不会误触发子 Agent。
- `@主会话` 由一次性本地 DSH Agent 参与者回复：优先使用 `spawn` Provider，以侧聊 Agent 为 parent、附带主会话只读快照，并用 `agentOptions` 覆盖为主会话当前模型；没有 `spawn` 时回退 `fork`（以主会话为 parent，继承主会话已完成历史）。结果标为「主会话」，与成员结果汇总在同一条助手消息中。它不会触发真实主会话 Agent 或向主对话写入消息。Host 会为这次本地子 Agent 留下 Subagents 目录记录（spawn 记录在侧聊会话下，fork 回退记录在主会话下）。
- 辅助会话的成员优先级为：私有 ACP 参与者（`pi`、`codex`、`zcode`、`agy`）+ 其余 `ctx.subagents` 中 `continuable !== true && typeof start === 'function'` 的一次性直连 Provider；同名直连 Provider（`pi`、`codex`、`zcode`、`antigravity`）在辅助会话中被 ACP 版本遮蔽，续聊型 Provider 不支持群聊。ACP 服务只在显式 @ 时启动，不注册为全局 Provider。
- 每个主会话一个群聊 Room；成员和运行记录持久化在 profile 内，重启后已完成的旁侧会话消息保留，遗留运行状态标为 `unknown`，不会自动重新执行。
- 并行运行每个参与者最多 5 分钟；群聊使用侧聊 Composer 的 Stop 取消整轮；单个参与者失败会以失败说明出现在汇总回复中，重新发送问题即可重试。Agent 回复中的 @ 不会触发其他 Agent。
- 默认不发送主对话历史；在窗口顶部勾选「附带主对话上下文（只读快照）」后，对后续群聊消息生效，快照仅注入成员调用，不写入 Room 日志。
- 群聊模式目前只把文本内容发给子 Agent；侧聊 Composer MVP 暂未重建附件上传，因此目前不能从侧聊输入区选择或拖拽文件作为附件（文件可通过 `$` 候选插入路径；Host 仅解析并传递路径，不读取文件内容）。
- ACP 参与者每次以独立子进程运行，权限请求按 `allow` 自动应答；子进程可使用其自身授权和工具。直连 Provider 的权限由各自插件负责。成员必须由用户显式添加。

## Configuration

无配置项。当前固定限制：

- 主对话快照总长度上限：24000 字符
- 快照中单条消息上限：6000 字符（超出保留头尾）
- 每个主会话一条持久旁侧对话
- 私有 ACP 参与者：`pi`、`codex`、`zcode`、`agy`；ACP 权限回调固定为 `allow`

## Permissions & data

- 旁侧会话通过正常 Agent 生命周期创建，沿用主会话的工作目录、Agent preset 和模型选择（创建时的模型）。侧聊专用 Composer MVP 暂未重建模型切换控件，因此侧聊中目前不能直接切换模型。
- 旁侧会话与主会话保存在同一份 DSH 会话存储中；其日志只含旁侧自己的消息、工具步骤与用量，不含主对话副本或注入的快照。
- 群聊模式下，每个成员是一次性外部子 Agent 调用；成员结果由 Host 汇总为一条助手消息写入同一条旁侧会话，成员运行明细与上下文开关仍保存在 Room 文件。
- 私有 ACP 参与者是独立子进程，继承当前 Host 进程环境（包括各 CLI 的登录/凭证环境）与侧聊工作目录；其最终文本结果写回侧聊会话。ACP 权限回调为 `allow`，子进程可按自身配置执行工具；请只在可信环境使用并在外部 CLI 中控制权限。
- 快照仅存在于模型请求副本中，发送给当前模型提供方；不写入任何会话事件。
- 侧聊 Composer 产生的 `$` 路径会作为纯文本元数据发给已显式选中的 Agent/主会话；插件 Host 不读取或上传文件内容。侧聊拒绝 canonical `@会话` 引用，主对话的原生引用行为不受影响。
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

实现文件：`lib/index.js`（Host：旁侧会话创建/恢复、请求期快照注入、侧聊输入校验与拒绝、在有群聊成员时把侧聊模型请求路由到并行参与者并把汇总文本作为原生助手回复、RPC）、`lib/group.js`（Host：群聊 Room、私有 ACP 与直连参与者路由、并行运行、持久化与同步等待结果）、`lib/input-syntax.js`（Host：`$` 文件引用、`@` 提及与 canonical 会话引用的纯解析与校验）、`lib/acp.js`（仅辅助会话的私有 ACP 参与者目录与命令解析）、`lib/acp-client.js`（私有 ACP 客户端/会话/取消/子进程清理）、`lib/acp-zcode-bridge.js`（ZCode 的 ACP 桥接）、`lib/client.js`（Client：唯一开始页卡片、统一会话 tab、原生 Chat 消息区、仅 sidechatpro-* 会话的侧聊专用 Composer（@ 成员菜单、$ 文件候选、原生 inputActions 发送/草稿/Stop）、顶部成员管理、@ 菜单与上下文开关、发送到主对话操作）、`test/snapshot.test.mjs` / `test/group.test.mjs` / `test/client-smoke.test.mjs` / `test/native-route.test.mjs` / `test/acp.test.mjs` / `test/input-syntax.test.mjs`。快照注入思路参考 MIT 许可的社区插件（YuanX1a0/dsh-side-chat、rannyrjjy/dsh-sidechat）；原生侧栏 tab/开始页接入参考官方 `dsh-client-ui-sidechat` 0.4.0-rc.2。

## License

MIT
