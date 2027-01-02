# dsh-emobile-desk

e-mobile 跟进台：在 DeepSeek Harness 里的 e-mobile **消息客户端 + 跟进台**——右侧栏直接看会话、读消息、输入发送；同时关注私聊/群聊、按水位增量阅读、维护待处理事项、记住说话风格，并用**对话内可编辑的回复卡片**确认后发送。

## Overview / 简介

MCP 的 `emobile_*` 工具负责单次读取与发送；本插件补上跨轮次的「记忆 + 流程」：

- **关注列表**：把私聊（`uid:<uid>`）和群聊（`group_id`）加入关注，可关联 Jira 单号。
- **增量阅读**：`emobile_desk_catchup` 按每个会话的已读水位只返回新消息（含自己发出的作上下文）；同秒多条消息按 msgid 去重，扫描不完整时不推进水位，不会静默丢消息。
- **待处理事项**：登记/更新「待回复 / 等待反馈 / 已解决」。
- **说话风格档案**：保存后自动注入系统提示，拟回复时必须遵循。
- **对话内回复卡片**：`emobile_desk_reply_card` 在当前回复末尾渲染一张卡片；你可以直接编辑每一条文案、删除空行再重发，点卡片上的「发送」才会真正发送。多条按顺序发送，任一条失败立即停止；回执不确定（可能已送达）时不会自动重试，先在卡片上确认「已送达 / 未送达」。
- **消息客户端（「消息」页签）**：会话列表（搜索、全部/未读/关注筛选、置顶优先、最近消息预览、未读徽标）；点开会话后按气泡展示聊天记录（历史上滑加载、当前会话每 2.6 秒增量刷新、群聊显示发送人、日期分隔）；**图片消息内嵌显示、文件消息以文件卡片下载**；底部输入框支持文本与附件（Enter 发送、Shift+Enter 换行、输入法安全、草稿本地保留、发送失败保留原文）；群聊有 **@成员选择器**（搜索并插入 @姓名）；消息悬停可 **回复**（带回复预览条）；右上角「搜消息」可搜索聊天记录（最近 30 天），点击结果打开会话并定位高亮该消息；聊天头部 **AI 助手** 菜单可「总结这段会话 / 提取待办事项 / 帮我拟回复」，把请求发送到当前 DSH 主对话由 Agent 完成。窄面板单栏切换，展开/全屏自动双栏（左侧会话列表 + 右侧聊天）。
- **右侧「e-mobile 跟进台」面板**：头部「消息 / 跟进 / 流程 / 工时」四个页签。跟进页查看关注会话与同步时间、未解决事项、最近草稿、风格档案是否已保存；工时为轻量页，完整时间线在左侧栏「工时记录」全局页。
- **发送守卫**：开启后模型直接调用 `emobile_send_message` 以及 `emobile_forward_messages` / `emobile_recall_message` 都会被拒绝；发送只能由你在消息页输入框或回复卡片上确认。

## Compatibility / 兼容性

- DeepSeek Harness：`>=0.4.0-rc.2 <0.5.0-0 || >=0.4.1-alpha.2 <0.5.0-0`（矩阵验证 `0.4.0-rc.2` / `0.4.1-alpha.2`）
- Node.js：^22.19.0 或 >=24.0.0
- 需要本机安装 [emobile-cli](https://github.com/welsione/emobile-cli)（默认自动探测常见目录，可用 `emobileCliPath` 指定）
- EMobile10 桌面客户端需运行且已登录（emobile-cli 复用它的登录态）
- 最后验证日期：2026-12-31

## Install / Uninstall · 安装 / 卸载

在仓库根目录：

```sh
npm run pack:emobile-desk
dsh plugin --profile desktop add ./dsh-emobile-desk-0.13.0.tgz
# 卸载
dsh plugin --profile desktop remove dsh-emobile-desk
```

发布到 npm 后也可直接 `dsh plugin --profile desktop add dsh-emobile-desk`。安装后重启 DSH Desktop 生效。

## Quick start / 快速开始

1. 对本会话的 Agent 说：「关注群 1798077605707001964 和邓茜茜的私聊，Jira 号 CLOUD-15492」。
2. 说「看看最新消息」→ Agent 调用 `emobile_desk_catchup` 返回增量消息并归纳问题；需要截图/转发记录/更早上下文时继续用 emobile MCP 工具。
3. 说「拟一下回复」→ Agent 读取风格档案（未设置时先用 `emobile_get_style` 采集并保存），然后调用 `emobile_desk_reply_card`。**当前回答的末尾会出现回复卡片**，直接在文本框里改文案。
4. 点卡片上的「发送 (\(N\))」→ 按顺序逐条发送；卡片逐条显示「已发送 / 失败 / 结果不确定」。
5. 新消息或反馈回来后，Agent 用 `emobile_desk_issues` 更新事项状态；你说「还有什么没解决」即可汇总。
6. 右侧栏开始页的「e-mobile 跟进台」入口打开面板，默认就是「消息」页签：选会话直接看消息、在输入框打字回车即发送；切到「跟进」页签看关注/待办/草稿/风格状态。

### 消息客户端（V1.5）说明与限制

- **本地已读**：在消息页打开会话并滚到底部时，插件记录该会话的本地已读水位（存 `emobile-desk-state.json` 的 `imRead`）。**读消息不会标记 e-mobile 官方已读**，官方客户端的未读数独立维护；列表中未读数仅在尚无本地已读记录时参考官方 `unread_count`，之后显示本地新消息圆点。
- **实时性**：当前打开的会话每 2.6 秒拉增量（按最新时间戳起 + msgid 去重）；会话列表每 15 秒刷新，窗口重新聚焦时立即刷新。不是 WebSocket 推送，延迟约 2–3 秒。
- **AI「帮我处理」**：消息悬停或底部多选工具条点「帮我处理」，可勾选「查历史相似问题 / 关联登记事项 / 生成回复草稿 / 完成后记录工时」并选择发送到主会话或任一辅助 DSH 会话。会把选中消息（时间、发送人、正文、msgid）组装成处理请求排队到所选会话：Agent 输出问题概述/已确认事实/可能原因/证据与来源/缺失信息/排查步骤，按需查历史、用 `emobile_desk_issues` 登记来源事项、用 `emobile_desk_reply_card` 拟回复（仍需你确认发送）、用 `issue_hours_list` 去重后 `issue_hours_save` 记工时；不会自动发送或转发任何 e-mobile 消息。跟进页事项可用来源字段直接打开来源会话并定位高亮消息；打开会话请求改为只消费一次，修复会话列表刷新后跳回的问题。
- **工时记录（已合并原「工时记录」插件）**：右侧栏「工时」页签（本月/今日合计、按日期分组、记一笔、编辑/删除）；左侧栏保留「工时记录」全局页（同样的月度时间线，适合集中查看）；中英文界面。默认月份自动落到最近有记录的月份。数据仍为独立账本 `issue-hours.json`（v1 格式、0600、原子写、revision 递增），首次启用时会从旧独立插件的 `plugin-data/.../issue-hours.json` 原样复制到当前 profile 目录，旧文件不改动，可随时回滚。Agent 工具沿用 `issue_hours_list` / `issue_hours_save` / `issue_hours_delete`（保留原参数与返回结构），现有 AGENTS.md 自动记工时规则和每天 19:00 的补记定时任务无需修改、继续可用。
- **流程页签**：查看流程待办 / 已办 / 我发起 / 全部（总数、标题搜索、分页）；点击查看详情（状态、当前节点、创建人、部门、提交时间、模板）；「在浏览器打开」用本机 OA 登录态打开流程页。只读，审批（同意/驳回）请在 e-mobile 客户端做。
- **主动提醒与常驻监听**：插件 Host 每 `watchPollSec`（默认 20 秒）只读轮询会话列表与新消息（复用 emobile-cli watch 的只读逻辑，不标已读、不写 e-mobile）；右上角铃铛显示未读提醒数，面板内可看最近提醒（含 @我 标记）、切换桌面通知、立即检查、全部已读；点击提醒打开对应会话并标已读；新提醒用系统桌面通知弹出（可关闭，点击通知跳转会话）。首次运行只记录水位、不补发历史；提醒与水位保存在 profile 目录的 `emobile-desk-watch.json`（0600，保留最近 100 条）。
- **已支持**：同事搜索（姓名/拼音/部门/职位，索引覆盖共同群/单聊/最近联系人）并可直接发起新私聊；群聊查看群成员（含搜索）；单聊/群聊文本与图片/文件查看和发送（附件上限 20MB）；历史分页；会话搜索与筛选；置顶/免打扰/未读字段；群聊 @成员选择器（插入 @姓名，含「全体成员」，显式提及经 resolveMentions 转真 @；也支持正文里 @姓名 自动升级）；消息回复与引用（reply / quote 两种模式，带预览条）；群聊里自己的消息可撤回（悬停「撤回」二次确认，仅本人消息）；消息搜索（服务端索引，最近 30 天；全局搜索覆盖最近 24 个可读会话、最多 50 条结果；点击结果打开会话并定位高亮；单会话搜索可按 key 限定）；AI 助手菜单（总结/提取待办/帮我回复，可选择发送到主会话（当前）或任一辅助会话，通过该 DSH 会话的会话服务排队发送用户请求给 Agent，不直接发送消息）；消息/多选「帮我处理」（历史相似问题、来源事项关联、回复草稿、完成后记工时，可发到主会话或辅助会话，同样不直接发送消息）；消息转发（悬停「转发」→ 选择目标会话，只列可读会话）；多选消息批量逐条转发（头部多选开关 → 选择消息 → 转发选中）；多选消息还可「发到 DSH 会话」（选择主会话或辅助会话，把选中消息的时间/发送人/内容作为上下文发到该 DSH 会话，不自动发 e-mobile 消息）；提醒面板每条提醒可「让 Agent 跟进」（把会话上下文发到当前主对话，不自动发消息）；群成员面板点击成员直接开私聊；输入区表情面板（插入光标处）；跟进页可直接「打开」会话、「取消关注」、「标为已解决」；账号自己发的消息右对齐气泡。
- **流程/通知类系统会话**（审批、抄送、签到、系统小助手等，无对端 `key=null`）不能按聊天记录读取：它们在列表中归类为「流程/通知」并排在可聊会话之后，点击显示只读说明面板（最后预览、未读数与原因提示）；服务号（如 eteams 小助手）标记为「服务号」只读。
- **暂未支持（后续版本）**：合并转发（打包聊天记录卡片；emobile-cli 的 15917 合并转发报文仅覆盖群→群且未实发验证，界面只提供逐条批量转发）、完整通讯录（仅覆盖共同群/单聊/最近联系人，无全公司检索）、群管理（建群/改群名/踢人等）、流程审批操作（emobile-cli 与协议未提供可安全调用的审批写接口，流程页签保持只读，同意/驳回去客户端）、流程通知会话正文读取（fuser.uid=0 的系统会话调 15103/15302 均返回 1016，协议不支持，维持只读预览）。会话列表里的最近预览对图片/文件仍显示文字占位，进入聊天后显示图片气泡/文件卡片；视频/语音只显示名称占位；图片以原图尺寸展示（未做压缩）。AI 助手需要当前有打开的会话、主对话能响应；它只是把请求排队到主对话，不会自动发送任何 e-mobile 消息。
- 发送失败会保留输入内容并显示错误；结果不确定（可能已送达）时提示刷新确认，不自动重发。

### 工具一览

| 工具 | 作用 |
|---|---|
| `emobile_desk_status` | 关注列表与水位、未解决事项、草稿摘要、风格档案、桥状态 |
| `emobile_desk_follow` | 关注 / 取消关注 / 查看关注（key：单聊 `uid:<uid>`，群聊 `group_id`） |
| `emobile_desk_catchup` | 按水位增量拉取关注会话的新消息，支持 `advance:false` 预览、`days` 重看最近 N 天 |
| `emobile_desk_issues` | 事项 `list / add / update` |
| `emobile_desk_style` | 风格档案 `get / save` |
| `emobile_desk_reply_card` | 生成对话内回复卡片（1–10 条文案）；旧的未完成卡片会被新卡片替代 |
| `issue_hours_list` | 查看工时记录（移动端账本），可按 `from`/`to` 日期过滤，返回条数与合计工时 |
| `issue_hours_save` | 新增（不带 id）或更新（带 id）一条工时记录；原参数 `requester/date/summary/hours` 不变 |
| `issue_hours_delete` | 删除明确重复或记错的工时记录（按 id） |

### 状态与安全规则

- 只有 `scan_complete`（分页完整）时才推进水位；每次最多返回 `maxMessagesPerCatchup` 条，未返回完的留在下次。
- 每条消息使用独立幂等键（草稿 + 条目 + 第几次尝试 + 内容哈希）；确定性失败重试会使用新键。
- 回执不确定（`mayHaveSent` 或进程中断遗留的 `sending`）条目标记为「结果不确定」，禁止继续发送或编辑；你在卡片上确认「已送达」或「未送达」后才能继续。
- 卡片自动保存：停止输入约 0.9 秒或失焦时保存；点「发送」会先带上当前文案一起提交。
- 编辑、换会话（新卡片）、替代都会使旧卡片只读（显示「已替代」）。

## Configuration / 配置

| 字段 | 默认值 | 说明 |
|---|---|---|
| `emobileCliPath` | `''` | emobile-cli 目录；空则自动探测 `EMOBILE_CLI_PATH`、`/Volumes/Data/coding/rea/emobile-cli`、`~/emobile-cli`、`~/.emobile-cli` |
| `stateFile` | `''` | 状态文件；空则用当前 profile 目录下的 `emobile-desk-state.json` |
| `initialLookbackDays` | `3` | 首次同步（无水位）回看天数，1–30 |
| `maxMessagesPerCatchup` | `80` | 每次 catchup 每个会话最多返回条数，1–300 |
| `sendGapMs` | `600` | 多条连续发送之间的间隔毫秒，0–5000 |
| `guardModelSend` | `true` | 拒绝模型直接调用 `emobile_send_message` / `forward_messages` / `recall_message`，发送必须由用户在消息页或回复卡片确认 |
| `injectStylePrompt` | `true` | 把工作流与风格档案注入系统提示 |
| `watchEnabled` | `true` | 常驻监听：Host 定时只读轮询新消息并产成提醒 |
| `watchPollSec` | `20` | 常驻监听轮询间隔秒数，10–300 |
| `hoursEnabled` | `true` | 启用合并后的工时记录（账本、三个 `issue_hours_*` 工具、工时页签与全局页） |
| `hoursFile` | `''` | 工时账本路径；空则用 profile 目录下 `issue-hours.json` |

在 profile 的 `cordis.patch.yml` 按行 id 覆盖：

```yaml
- id: emobile-desk
  config:
    emobileCliPath: /Volumes/Data/coding/rea/emobile-cli
    sendGapMs: 800
```

## Permissions & data / 权限与数据

- **工时账本**：`issue-hours.json` 位于 profile 目录（或 `hoursFile`），权限 0600、目录 0700、临时文件原子替换；保留每条记录的日期、找人、摘要、工时与时间戳。首次启用若目标文件不存在且检测到旧插件账本，会先完整校验再按字节复制，不删除旧数据；旧独立插件停用后仍可从备份回滚。
- **状态存储**：只写入 profile 目录（或 `stateFile`）下的 `emobile-desk-state.json`，权限 0600、原子替换；常驻监听的水位与最近 100 条提醒（含消息片段）单独写入同目录 `emobile-desk-watch.json`（0600、原子替换），不写回 e-mobile。保存关注项、每会话水位（时间 + 该秒的 msgid 列表）、事项、风格档案、最近最多 80 个草稿（含文案），不缓存聊天原文或附件。
- **e-mobile 访问**：通过本机 emobile-cli 的模块读取消息与发送；登录态来自 EMobile10 客户端本地状态，本插件不保存任何凭据。
- **本地 HTTP**：`/api/emobile-desk/*` 提供状态、草稿以及消息客户端（`/im/sessions` `/im/messages` `/im/send` `/im/read` `/im/members` `/im/media` `/im/send-media`），要求 Owner 会话（`auth: 'required'` + owner 校验）与同源 + CSRF 头；无 webServer 的环境（如纯 CLI）不挂载这些路由。消息以纯文本渲染（React 转义），不注入 HTML；附件通过鉴权代理读取（`/im/media` 校验会话/msgid/fileid），上传上限 20MB，图片在浏览器端以 fetch 取 blob 展示，不暴露本地路径或登录凭据。
- **本地已读**：`imRead` 仅记录每个会话的已读时间戳与该秒的 msgid 列表，写入同一状态文件（0600、原子替换）；不上报给 e-mobile 服务器。输入框草稿保存在浏览器 localStorage（按会话 key）。
- **发送**：只有你在卡片上点击「发送」才会发送；模型无法通过任何工具直接发送。消息内容会作为工具结果给模型看，请勿让不要给模型看的内容进入关注会话。
- **网络**：仅由 emobile-cli 连接你的 e-mobile 服务端（WebSocket + HTTP），插件本身不发其他外部请求。

## Troubleshooting / 故障排查

- **卡片里提示 emobile-cli 不可用**：确认 emobile-cli 目录存在 `bin/emobile.mjs` 与 `lib/live.mjs`，并配置 `emobileCliPath`；用 `node <目录>/bin/emobile.mjs sessions` 验证链路。
- **状态显示未登录 / ETEAMSID 过期**：打开并重新登录 EMobile10 客户端后重试（emobile-cli 会重新读取本地会话标识）。
- **模型调用发送被拒绝**：这是发送守卫的预期行为；请让 Agent 用 `emobile_desk_reply_card` 生成卡片，在卡片上发送。
- **同一会话没看到新卡片 / 看不到卡片**：确认当前回答已经结束；卡片显示在回答末尾的 turn 尾。若仍无，刷新页面，或对 Agent 说「重新生成回复卡片」。旧卡片被新卡片替代后会显示「已替代」。
- **发送按钮灰掉了**：可能有「结果不确定」的条目需要先在卡片上点「已送达 / 未送达」，或正在发送中、草稿已被替代/全部已发送。
- **状态文件损坏**：启动时会报清楚错误而不会覆盖原文件；检查 JSON 或移走后重启（会回到初始空状态）。
- **层未生效**：`dsh --profile desktop --dump-config | grep emobile-desk` 确认行已组合。

## Development / 开发

```sh
npm test                       # 21 个单元测试（store / sender / tools）
npm run build:client           # 用 esbuild 重新构建 lib/client.js
node ~/.agents/skills/dsh-plugin-developer/scripts/check.mjs .   # 静态合规检查
node ~/.agents/skills/dsh-plugin-developer/scripts/test.mjs . --expect-marker "dsh-emobile-desk.*plugin ready"
```

目录：`lib/index.js` Host 入口；`lib/store.js` 状态与领域操作；`lib/emobile.js` emobile-cli 桥；`lib/sender.js` 顺序发送；`lib/tools.js` 六个工具；`src/client.jsx` 前端源码（构建产物 `lib/client.js`）；`tests/` 单元测试。

## License & security / 许可证与安全

MIT。本插件不会自动发送消息，也不会替用户修改 e-mobile 阅读状态；安全问题请私下反馈到仓库 issue。

图标说明：插件图标与界面里的 e-mobile 标识取自本机 EMobile10 客户端（泛微 e-mobile 官方应用图标，`EMobile10.app/Contents/Resources/icons/logo_512.png` 缩放为 256px PNG），仅用于标识所集成的 e-mobile 服务；e-mobile 名称与图标归泛微所有，本项目与泛微无隶属关系，公开再分发前请自行确认商标素材的使用授权。

## Changelog

见 `CHANGELOG.md`。

## Logo

<p align="center">
  <img src="./assets/emobile-icon.png" width="96" alt="e-mobile 官方图标（泛微 e-mobile）">
</p>

图标为泛微 e-mobile 官方应用图标（取自本机 EMobile10 客户端），仅用于标识集成对象；详见「许可证与安全」。
