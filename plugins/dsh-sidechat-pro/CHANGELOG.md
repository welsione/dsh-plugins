# Changelog

## [0.1.0] - 2026-12-30

### Added
- 右侧栏「开始」页「旁侧对话」入口卡片；点击创建/恢复当前主会话的旁侧对话 tab。
- 旁侧对话复用原生 Chat 界面（`conversation.content` embedded 固定 Chat 视图）。
- Host 侧请求期主对话快照注入（只读参考，不写入会话日志）。
- 旁侧已定稿助手回复的「发送到主对话」操作：作为用户消息直接发送到来源主会话并唤醒主 Agent。
- 每主会话一条持久侧聊（`origin: 'side'`、`parentSession`），隐藏于左侧会话列表。
