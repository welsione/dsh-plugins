# Changelog

## [Unreleased]

- **DSH 0.4.1-alpha.2 审计（无需代码变更）**：核对 `0.4.0-rc.2` → `0.4.1-alpha.2` 的升级指南与源码差异（Cordis 4.3.1 函数插件 effect 校验、`fiber.inject` getter、符号宿主与服务可见性、`api-session/removed` 语义、客户端槽位/会话服务更新），确认 Host `ctx.on('session/event')`、`ctx.systemPrompt.section`、`ctx.tools.register/guard`、`ctx.agents`、`ctx.sessions`、`ctx.inject(['webServer'])` 与 Client `sessions`/`sidebarRight`/`slots` 接口兼容。`npm test` 通过，`validate.mjs` 在 `0.4.0-rc.2` 与 `0.4.1-alpha.2` PASS。

## 0.13.0

- 第一批 AI 工作流（「帮我处理」）：
  - 入口：消息悬停操作区新增「帮我处理」按钮（单条）；多选工具条新增「帮我处理」（多条，主按钮）。弹出处理面板：来源会话与选中条数、消息预览、四个可勾选步骤（查历史相似问题 / 关联/登记事项 / 生成回复草稿 / 完成后记录工时，默认全开）、发送目标选择（复用主会话/辅助会话选择器，默认当前主会话）、提示与错误信息。
  - 处理请求：前端按选中消息生成结构化 prompt（来源会话名+key、每条消息的时间/发送人/正文/msgid），要求 Agent：先读消息并按需只读补上下文，输出问题概述/已确认事实/可能原因/证据与来源/还缺什么/建议排查步骤；按勾选项用 emobile_search_messages 查历史相似问题、用 emobile_desk_issues 登记/更新事项（带 sourceKey 与第一条消息 sourceMsgid）、用 emobile_desk_reply_card 按风格拟回复但不发送、用 issue_hours_list 查重后 issue_hours_save 记录工时；安全边界明确禁止调用 e-mobile 发送/转发/撤回工具，不编造结论。发送成功后退出多选并提示目标会话名，失败在面板内显示并可重试。
  - 事项来源关联：Host 的 publicState() 现在返回 issue.sourceKey 与 issue.sourceMsgid（前端此前已有依赖但字段缺失）；跟进页事项「打开」会带 sourceMsgid 跳到来源会话并定位高亮该消息。修复 openChatRequest 在会话列表刷新时重复执行导致手动切换后又被拉回的问题（按 nonce 只消费一次），并支持解析临时会话。
  - 测试：扩展客户端字典断言（work.* 中英文键）；30 项单测通过；客户端构建 241150 字节。
  - 文档：README/README.en/CHANGELOG/locale/根 README 更新；版本 0.13.0。

## 0.12.0

- 合并「e-mobile 问题工时记录」独立插件：
  - Host：新增 lib/hours.js（IssueHoursStore v1 账本、校验、原子写 0600、字节级迁移函数 migrateLegacyLedgerSync、createIssueHoursTools）；集成进 lib/index.js：独立系统提示区块（不依赖 injectStylePrompt 开关）、三个原样保留的 issue_hours_list / issue_hours_save / issue_hours_delete 工具、配置 hoursEnabled（默认 true）与 hoursFile（默认 profile 目录 issue-hours.json）。
  - 数据迁移：首次启用且目标不存在时，把旧独立插件账本 ~/.dsh/plugin-data/view-f623e63d-f58c-4b6c-bfbb-04394971626d/issue-hours.json 原样复制到 profile/issue-hours.json，不动旧文件；实测 69 条、revision 96、14.1 工时、SHA-256 cbb27802… 完全一致，0600 权限保留。
  - 新增本地 API：GET /hours、POST /hours/save、POST /hours/delete（Owner + 同源 + CSRF 校验；校验规则与旧插件一致：日期有效、requester ≤100、summary ≤1000、hours 0.1–9999.9 一位小数）。顺带修复 readJsonBody 未按 UTF-8 分块解码导致中文/Emoji 乱码的问题。
  - Client：右侧栏新增「工时」页签（本月/今日合计、月份切换、按天分组的记录、记一笔、编辑、删除确认、6 秒刷新）；左侧栏保留「工时记录」全局页（main slot key issue-hours + sidebar.panellist id issue-hours，4 秒刷新；初始月份自动落到最近有记录的月份）；中英文字典。
  - 部署：备份旧账本与 profile 配置到 ~/.dsh/plugin-backups/issue-hours-merge-20270102-202131；通过 plugin_manager 停用旧工时插件；启用合并版后验证 issue_hours_list 返回 69 条/14.1 工时；原 19:00 定时任务因工具名未变无需修改。旧插件依赖仍保留在 profile.package.json 供回滚观察。
  - 测试：新增 tests/hours.test.mjs（迁移幂等/字节一致、保存更新删除与合计、工具原名与形状、损坏账本校验）；扩展 tests/client.test.mjs（工时页签、全局页与 sidebar 注册、中英文字典）。30 项单测通过。
  - 文档：README/README.en/CHANGELOG/locale/根 README 更新；版本 0.12.0。


## 0.11.0

- V3 第六批（AI 助手与多选消息可选择 DSH 会话目标）：
  - aiApi 扩展：新增 listSessions()，从 DSH 客户端 ctx.sessions.list.getSnapshot().byId 读取会话（当前主会话 id 来自 sidebarRight.mounted；过滤 blank 与 subagent，按当前/主视图优先、updatedAt 倒序，最多 60 条）；send(text, { sessionId }) 支持向指定会话 retain().ready.session.prompt('queue') 排队发送，默认仍为当前主会话。
  - 新增 DsSessionPicker 组件：搜索框 + 「主会话（当前）」+「辅助会话」列表（显示标题/运行中状态，最多 20 条），可复用于不同入口。
  - AI 助手菜单新增「发送到：主会话（当前）」目标按钮，展开后选择主会话或任一辅助会话；总结/提取待办/帮我拟回复会发送到所选会话，提示「已发送到「会话名」」；提醒面板的「让 Agent 跟进」仍默认发当前主会话。
  - 多选消息新增「发到 DSH 会话」按钮：打开同一会话选择器，选择目标后把选中的 e-mobile 消息按「时间 发送人：内容」格式组装成上下文，加上「不要直接发送、先按风格给草稿」的说明，经 aiApi.send 发到所选 DSH 会话；成功后退出多选并提示目标会话名。不会发送任何 e-mobile 消息。
  - 验证：客户端构建通过、26 项测试全过；界面确认 AI 菜单显示「发送到：主会话（当前）」，展开后显示主会话与辅助会话列表（包含 CLOUD-15492 等 DSH 会话）。为避免向正在使用的 DSH 会话注入测试消息，多选「发到 DSH 会话」未实际点击发送。
  - README/README.en/locale/根 README 更新；版本 0.11.0。

## 0.10.0

- V3 第五批（Agent 联动、群成员开私聊、多选批量转发）：
  - 主动提醒 → 让 Agent 跟进：提醒面板每条提醒右侧新增 AI 按钮，点击通过 aiApi.send 把「会话名 + 稳定键」发送到当前主对话，提示 Agent 用 emobile_desk_catchup 归纳新消息、按风格用 emobile_desk_reply_card 给草稿、用 emobile_desk_issues 登记事项；发送后自动标记该提醒已读，失败在面板内提示。不自动发送任何 e-mobile 消息。
  - 群成员点击开私聊：群成员面板的成员行改为按钮，点击直接打开与该成员的私聊（不在会话列表时合成临时会话并切过去），无需先搜同事。
  - 多选消息批量转发（逐条）：聊天头部新增多选开关；多选模式下每条消息显示「选择/已选」，底部选中栏显示已选数量，可取消或「转发选中」；复用转发目标选择器，确认后顺序调用 /im/forward 逐条转发，成功提示「已转发 N 条到 …」，中途失败提示已成功数量。不会打包成合并转发的聊天记录卡片。
  - 合并转发（type=17）说明：emobile-cli forward.mjs 的 forwardMerged/buildMergedPayload 仅覆盖群→群，且注释标明报文尚未实发验证；为避免误发或 1016 失败，界面暂不开放合并卡片，继续保留在「暂未支持」。
  - 验证：客户端构建通过、26 项测试全过；界面确认多选模式、消息「选择」按钮与底部选中栏渲染正常；后端逐条转发此前已真机验证；0.10.0 安装测试通过。
  - README/README.en/locale/根 README 更新；版本 0.10.0。

## 0.9.0

- V3 第四批（常驻监听、主动提醒、定时巡检）：
  - 桥接层新增 pollNewMessages：复用 emobile-cli lib/watch.mjs 的只读 pollOnce + drainUnsolicited（只用会话列表 15511 与拉消息命令，不标已读、不写 e-mobile）；返回新消息事件（会话、发送人、正文节选、是否 @我）。
  - Host 常驻监听：插件加载后每 watchPollSec（默认 20 秒）轮询一次，首次只记录会话水位不补发历史；事件与水位持久化到 profile 目录 emobile-desk-watch.json（0600，最近 100 条提醒），与状态文件分开；配置新增 watchEnabled（默认 true）、watchPollSec（10–300，默认 20），轮询支持立即检查。
  - 提醒接口：GET /notify、POST /notify/ack、POST /notify/settings（桌面通知开关）、POST /notify/poll；全部在 Owner + 同源 + CSRF 保护下。
  - 前端：面板头部新增铃铛按钮与未读数徽标，弹出提醒面板：桌面通知开关、立即检查、上次检查时间与错误、全部已读、最近提醒列表（@我标记、发送人、片段、时间）；点击提醒会打开对应会话并标记已读；新提醒可通过系统 Notification 弹出桌面通知（可关闭，点击通知跳转会话）。
  - 调查结论：流程审批操作无可用写接口（emobile-cli flow.mjs 仅只读；EMobile10 客户端为远程页面，未能确认可安全调用的审批端点），保持只读；流程/通知类会话（fuser.uid=0）调 15103 返回 ret=1016、用 session_id 调 15302 也返回 1016，协议不支持读取正文，维持只读预览。
  - 真机验证：首次轮询记录 67 个会话水位；界面铃铛/面板/立即检查正常（lastPollAt 更新）；文档/README/locale/根 README 更新。

## 0.8.0

- V3 第三批（流程待办接入）：
  - 后端：桥接层新增 `listFlows` / `getFlowDetail`（emobile-cli `lib/flow.mjs` 的 listFlows / countFlows / getFlowDetail / flowPageUrl / fmtFlowRow；创建人姓名用 getEmployees 解析）；新增 `GET /flows?kind=&page=&limit=&keyword=` 与 `GET /flow?requestId=` 路由。返回归一化字段：requestId、标题、当前节点、创建人、时间、超时标记、模板、详情状态/部门/提交时间/浏览器链接。
  - 前端：跟进台新增「流程」页签（`FlowsView`）：待办/已办/我发起/全部四种筛选、标题搜索（本地翻最多 5 页）、总数显示、上一页/下一页；点击流程打开详情卡片（状态、当前节点、创建人及职位/部门/公司、提交时间、流程模板、在浏览器打开按钮）；只读提示（审批同意/驳回在 e-mobile 客户端做）。
  - 真机验证：待办总数 12466 条，列表创建人姓名正常解析（陶梦颖/徐子昂/王伟伟等），详情面板状态「审批中」等字段正常显示。
  - README/README.en/locale/根 README 更新；版本 0.8.0。

## 0.7.0

- V3 第二批（通讯录与新私聊、群成员查看）：
  - 同事搜索：桥接层新增 searchContacts（emobile-cli buildPeopleIndex + searchPeople，本地无姓名命中时补充 searchPeopleOnline 模糊结果）；`GET /im/contacts?q=&limit=&online=`。
  - 消息列表新增「找同事」模式：按姓名/拼音/部门/职位搜索同事索引（首次约 20 秒建立，缓存 6 小时），结果显示姓名、职位、部门；点击直接打开与该同事的私聊（不在最近会话里也能打开并读取历史、发送）。
  - 群聊头部新增「查看群成员」按钮，弹出群成员面板（人数、搜索、成员列表）。
  - 真机验证：找同事打开邓茜茜会话；搜索不在最近会话里的黄宇婷并成功打开读取历史；群成员面板显示 27 人。
  - README/README.en/locale/根 README 更新；版本 0.7.0。

## 0.6.0

- V3 第一批（转发、表情、跟进页可操作与互跳）：
  - 转发：桥接层新增 forwardMessage（findByMsgId + forwardOneByOne，正文按解码文本转发）；`POST /im/forward`；消息悬停新增「转发」，弹出可搜索的会话选择器（只列可读会话），转发后提示目标会话名。
  - 表情：输入区新增表情按钮与表情面板（24 个常用表情），点击插入光标处并保持光标位置；与 @ 成员面板互斥。
  - 跟进页可操作：关注行新增「打开」「取消关注」（`POST /follow/remove`）；事项行新增「标为已解决」（`POST /follow/issue`）与有来源会话时的「打开」；操作失败在面板顶部显示错误。
  - 关注/事项 ↔ 消息互跳：点击「打开」切换到消息页签并选中对应会话（openChatRequest）；转发目标也可从会话列表选择。
  - README/README.en/locale/根 README 更新；版本 0.6.0。

## 0.5.0

- V2 第三批（提及与消息操作）：
  - @提及：`/im/send` 支持显式 `mentions` 数组；桥接层优先用 resolveMentions + buildMentionContent（支持「全体成员」→ `:@88;`），否则回落自动 @姓名解析；成员选择器新增「全体成员」项并记录已插入提及。
  - 引用：消息悬停新增「引用」操作，回复条按 reply / quote 模式显示不同前缀，`/im/send` 传 replyMode=quote。
  - 群聊撤回：桥接层新增 recallMessage（recallGroupMessage，操作人=本人显示名）；新增 `POST /im/recall` 路由；群聊中本人消息悬停显示「撤回」，点击出现二次确认条，确认后撤回并刷新消息列表。
  - 悬停操作区改为 actions 容器（回复/引用/撤回），README/CHANGELOG 更新；版本 0.5.0。

## 0.4.0

- V2 第二批（搜索与 AI 联动）：
  - 消息搜索：桥接层新增 searchMessages（emobile-cli searchMessagesServer，按会话分组/单聊 tUser 检索、时间窗最近 30 天、最多 24 个最近可读会话/50 命中）；`GET /im/search` 接口；UI 新增「搜消息」筛选模式、防抖搜索、结果显示会话/发送人/时间/片段，点击结果打开会话并定位高亮消息（最多向上翻 8 页查找目标消息）。
  - AI 助手：聊天头部 AI 菜单（总结这段会话 / 提取待办事项 / 帮我拟回复），通过客户端 sessions.retain(currentSession).prompt('queue') 把请求发送到当前 DSH 主对话；`inject` 增加 sessions，pane tab 注入 aiApi。
  - 文档/README/CHANGELOG 更新；版本 0.4.0。

## 0.3.0

- V2 第一批（媒体与互动）：
  - 媒体：消息附件解析（图片/文件/视频/语音）；`/im/media` 鉴权代理下载（图片走 fetch blob 内嵌展示，文件卡片点击下载）；`/im/send-media` 上传并发送图片/文件（上限 20MB；图片走 sendImageTo，其余 sendFileTo；幂等键 + 不确定结果提示）。
  - 群聊 @ 成员：`/im/members` 拉取群成员并解析姓名；输入区 @ 按钮打开可搜索的成员选择器，插入 @姓名（发送时自动升级真 @）。
  - 回复：`/im/send` 支持 `replyToMsgid` / `replyMode`（reply / quote），桥接层用 findByMsgId + buildReplyInfo 构造引用；消息悬停「回复」按钮 → 输入区显示回复预览条。
  - 桥接层 normalizeMessages 修复自己消息的 mine 判断（直接比较 from_uid），并返回 attachments / text 字段；listSessions 过滤幽灵通知、服务号/通知分类。
  - README/CHANGELOG 更新；版本 0.3.0。

## 0.2.0

- 轻量 IM 客户端（V1.5）：
  - Host 新增 IM API：`/api/emobile-desk/im/sessions`（会话列表 + 预览 + 未读/置顶/免打扰 + 本地已读判断）、`/im/messages`（历史分页 + sinceTs 增量）、`/im/send`（用户直发文本，幂等键 + 不确定结果提示）、`/im/read`（本地已读水位）。
  - 桥接层新增 listSessions / fetchChat：真实会话名、最后消息预览、未读/置顶/免打扰、历史按 before_msgid 分页、消息不过度截断；自己消息的 mine 判断改为直接比较 from_uid。
  - UI：右侧面板改为「消息 / 跟进」双页签；消息页含会话搜索、全部/未读/关注筛选、置顶优先、预览与未读徽标、气泡聊天流（日期分隔、群聊发送人、加载更早、当前会话 2.6s 增量轮询、自动滚动 / 回到底部、本地已读）、composer（Enter 发送 / Shift+Enter 换行、输入法安全、本地草稿、失败保留原文）；窄面板单栏切换、宽屏/全屏双栏。
  - 发送守卫扩展到 `emobile_forward_messages` / `emobile_recall_message`；系统提示同步更新。
  - 存储：状态文件新增 `imRead` 本地已读水位（向后兼容旧状态文件）；
  - 修复流程/通知类系统会话（`key=null`）被误当作私聊导致点击无反应：归类为「流程/通知」并排在可聊会话之后，点击显示只读说明面板（最后预览、未读、为何无法读历史）；过滤零字段幽灵会话；服务号 `uid:10000` 标为「服务号」只读；

## 0.1.0

- 初始版本：e-mobile 跟进台。
  - 关注私聊/群聊（稳定键 uid:<uid> / group_id），关联 Jira 单号。
  - 按已读水位增量拉取新消息（同秒按 msgid 去重、扫描不完整不推进、分页上限 + hasMore）。
  - 待处理事项（pending-reply / waiting-feedback / resolved）。
  - 说话风格档案，自动注入系统提示。
  - 对话内回复卡片（turn 尾部）：直接编辑每条文案，逐条发送；确定失败可重试（新幂等键），回执不确定需用户确认，替代与全量发送后只读。
  - 右侧「e-mobile 跟进台」面板与开始页入口。
  - 发送守卫：默认拒绝模型直接调用 emobile_send_message。
  - Owner + 同源 + CSRF 保护的本地 API（/api/emobile-desk/*）。
- 图标：插件图标与界面标识改用 EMobile10 客户端自带的官方 e-mobile 应用图标（256px PNG，35 KB）；README 增加来源与商标说明。
- UI 重做：
  - 回复卡片与右侧面板按宿主设计语言重做：浅色卡面 + 0.5px 细边 + 16px 圆角、图标块、状态色点/浅色胶囊、深色主按钮；修正成功态霓虹绿与深色模式主按钮对比度问题。
  - 卡片：发送后文案用正文样式直接展示，成功信息不再以红色提醒；失败/不确定用浅色警示块与清晰确认按钮；工具调用行精简为一行灰色元信息。
  - 面板：分组卡片列表、头像首字、同步状态点、空状态与底部使用提示。
