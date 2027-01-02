import React, { useCallback, useEffect, useRef, useState } from 'react'
import emobileIcon from '../assets/emobile-icon.png'

const NS = 'emobileDesk'
const PANEL_ID = 'dsh-emobile-desk-panel'
const PANEL_KIND = 'emobile-desk'
const API = '/api/emobile-desk'
const CSRF_HEADER = 'x-dsh-emobile-desk-csrf'
const TOOL_NAME = 'emobile_desk_reply_card'
const DRAFT_KEY = 'dsh-emobile-desk:drafts:v1'

const zh = {
  'guide.title': 'e-mobile 跟进台',
  'guide.description': '消息客户端、关注会话、待办与回复草稿',
  'panel.title': 'e-mobile 跟进台',
  'panel.sub': '消息 · 关注会话 · 待办事项',
  'panel.refresh': '刷新',
  'panel.loading': '正在读取跟进台…',
  'panel.error': '读取失败，请稍后重试。',
  'panel.bridgeUnavailable': 'emobile-cli 不可用：',
  'panel.startTitle': '开始跟进',
  'panel.empty.hint': '对 Agent 说：「关注邓茜茜的私聊」或「关注群 <群号>」。',
  'tab.messages': '消息',
  'tab.follow': '跟进',
  'tab.flows': '流程',
  'flows.kindsLabel': '流程类型',
  'flows.kind.todo': '待办',
  'flows.kind.done': '已办',
  'flows.kind.mine': '我发起',
  'flows.kind.all': '全部',
  'flows.search': '搜索流程标题',
  'flows.loading': '正在加载流程…',
  'flows.count': '共 {n} 条',
  'flows.error': '加载流程失败：',
  'flows.empty': '没有流程',
  'flows.retry': '重试',
  'flows.prev': '上一页',
  'flows.next': '下一页',
  'flows.back': '返回列表',
  'flows.detailLoading': '正在加载流程详情…',
  'flows.detailError': '加载流程详情失败：',
  'flows.status': '状态',
  'flows.currentNode': '当前节点',
  'flows.template': '流程模板',
  'flows.type': '流程类型',
  'flows.creator': '创建人',
  'flows.submittedAt': '提交时间',
  'flows.overdue': '超时',
  'flows.openBrowser': '在浏览器打开',
  'flows.readonly': '只读：审批（同意/驳回）请在 e-mobile 客户端里做。',
  'notify.title': '主动提醒',
  'notify.desktop': '桌面通知',
  'notify.desktopDenied': '系统已拒绝桌面通知权限，请在系统设置里允许本应用通知。',
  'notify.checkNow': '立即检查',
  'notify.checking': '检查中…',
  'notify.ackAll': '全部已读',
  'notify.empty': '暂无提醒',
  'notify.mention': '@我',
  'notify.pollInfo': '每 {n} 秒检查一次新消息',
  'notify.lastCheck': '上次检查：',
  'notify.never': '尚未检查',
  'notify.error': '检查失败：',
  'notify.desktopTitle': 'e-mobile 新消息',
  'notify.desktopMentionTitle': 'e-mobile：有人 @你',
  'notify.aria': '新消息提醒',
  'notify.askAgent': '让 Agent 跟进',
  'notify.agentPrompt': 'e-mobile 有新消息提醒：{name}（{key}）。请先用 emobile_desk_catchup 查看该会话的新消息并归纳要点；需要我回复的话，按我的说话风格用 emobile_desk_reply_card 给出草稿；需要跟踪的事项用 emobile_desk_issues 登记或更新。',
  'notify.agentSent': '已发送到主对话，请到对话里查看。',
  'notify.agentError': '无法发送到主对话：',
  'notify.on': '开',
  'notify.off': '关',
  'notify.disabled': '配置里已关闭常驻监听（watchEnabled=false）',
  'tab.listLabel': '跟进台视图',
  'section.follows': '关注的会话',
  'section.follows.empty': '还没有关注任何会话。',
  'section.issues': '待处理事项',
  'section.issues.empty': '暂无未解决事项。',
  'section.drafts': '回复草稿',
  'section.drafts.empty': '暂无回复草稿。',
  'section.style': '说话风格档案',
  'section.style.saved': '已保存 · 更新于 ',
  'section.style.unsaved': '尚未保存。对 Agent 说：整理一下我的说话风格。',
  'follow.synced': '已同步 ',
  'follow.unsynced': '尚未同步',
  'follow.watermark': '水位 ',
  'kind.group': '群聊',
  'kind.private': '私聊',
  'kind.service': '服务号',
  'kind.notice': '流程/通知',
  'notice.bodyTitle': '流程/通知会话',
  'notice.hint': '这是 e-mobile 的流程/通知类会话，没有可回复的对端，e-mobile 协议无法按聊天记录读取正文。请在官方客户端查看，或让 Agent 用流程工具（emobile_list_flows / emobile_get_flow）处理待办。',
  'notice.empty': '这条通知没有可显示的预览内容。',
  'notice.unread': '未读 ',
  'issue.pending-reply': '待回复',
  'issue.waiting-feedback': '等待反馈',
  'issue.resolved': '已解决',
  'draft.active': '待确认',
  'draft.sending': '发送中',
  'draft.partially-sent': '部分已发',
  'draft.sent': '已发送',
  'draft.superseded': '已替代',
  'card.title': '回复卡片',
  'card.note': '直接修改文案，确认无误后点发送。',
  'card.send': '发送',
  'card.sendBusy': '发送中…',
  'card.saving': '保存中…',
  'card.itemLabel': '消息',
  'card.messagesSuffix': '条消息',
  'card.sentShort': '已发',
  'card.sent': '已发送',
  'card.sending': '发送中…',
  'card.pending': '待发送',
  'card.failed': '发送失败',
  'card.failedHint': '发送失败，可修改后重试：',
  'card.uncertain': '发送结果不确定：这条可能已送达。请到 e-mobile 核对后再确认。',
  'card.uncertainBadge': '结果不确定',
  'card.confirmSent': '已送达',
  'card.confirmFailed': '未送达',
  'card.allSent': '全部消息已发送。',
  'card.superseded': '这张卡片已被新的回复卡片替代，不能再编辑或发送。',
  'card.noTarget': '无法识别回复卡片。',
  'row.preparing': '准备回复卡片…',
  'row.running': '正在生成回复卡片…',
  'row.ready': '回复卡片',
  'row.error': '回复卡片生成失败',
  'footer.tip': '对 Agent 说：「看看最新消息」或「拟一下回复」',
  'im.searchPlaceholder': '搜索会话',
  'im.filterLabel': '会话筛选',
  'im.filter.all': '全部',
  'im.filter.unread': '未读',
  'im.filter.followed': '关注',
  'im.noSessions': '暂无会话',
  'im.noMatches': '没有匹配的会话',
  'im.loadError': '读取会话失败：',
  'im.me': '我',
  'im.pinned': '置顶',
  'im.pickChat': '选择一个会话开始聊天',
  'im.back': '返回会话列表',
  'im.messagesLabel': '聊天记录',
  'im.loadingMessages': '正在读取消息…',
  'im.loadMessagesError': '读取消息失败：',
  'im.loadOlder': '加载更早消息',
  'im.loadingOlder': '加载中…',
  'im.emptyChat': '还没有消息，发一条开始对话吧。',
  'im.jumpBottom': '回到底部',
  'im.placeholder': '发消息…',
  'im.inputLabel': '输入消息',
  'im.send': '发送',
  'im.hint': 'Enter 发送 · Shift+Enter 换行',
  'im.cannotSend': '该会话不支持发送',
  'im.today': '今天',
  'im.yesterday': '昨天',
  'im.attach': '添加附件',
  'im.attach.tooBig': '文件过大（上限 20MB）',
  'im.attach.remove': '移除附件',
  'im.imageLoadError': '图片加载失败',
  'im.imageLoading': '图片加载中…',
  'im.download': '下载',
  'im.replyAction': '回复',
  'im.replyTo': '回复 ',
  'im.replyCancel': '取消回复',
  'im.members.title': '选择要 @ 的成员',
  'im.members.search': '搜索成员',
  'im.members.empty': '没有匹配的成员',
  'im.mention': '@ 成员',
  'im.close': '关闭',
  'im.searchMessages': '搜消息',
  'im.searchHint': '输入关键词搜索最近 30 天的聊天记录',
  'im.searching': '搜索中…',
  'im.searchNoResults': '没有找到匹配的消息',
  'im.searchError': '搜索失败：',
  'im.ai': 'AI 助手',
  'im.ai.summary': '总结这段会话',
  'im.ai.todos': '提取待办事项',
  'im.ai.reply': '帮我拟回复',
  'im.ai.hint': '会把请求发送到所选 DSH 会话',
  'im.ai.sent': '已发送到主对话，请查看对话中的回复。',
  'im.ai.error': '无法发送到主对话：',
  'im.ai.sentTo': '已发送到「{name}」，请到该会话查看回复。',
  'ai.sendTo': '发送到',
  'ai.sendToLabel': '发送到：{name}',
  'ai.target': '选择目标会话',
  'ai.targetCurrent': '主会话（当前）',
  'ai.targetOther': '辅助会话',
  'ai.searchSession': '搜索会话',
  'ai.noSession': '没有其他辅助会话',
  'ai.running': '运行中',
  'im.sendToDs': '发到 DSH 会话',
  'im.sendToDsPrompt': '以下是我从 e-mobile 会话「{name}」选中的 {n} 条消息：\n\n{body}\n\n请阅读这些消息并结合上下文帮我处理；需要回复时先按我的风格给草稿，不要直接发送。',
  'im.sendToDsDone': '已发送到「{name}」',
  'work.action': '帮我处理',
  'work.title': '帮我处理这个问题',
  'work.summary': '来源：{name} · 已选 {n} 条消息',
  'work.optHistory': '查历史相似问题',
  'work.optIssue': '关联/登记事项',
  'work.optReply': '生成回复草稿',
  'work.optHours': '完成后记录工时',
  'work.targetLabel': '发送到：{name}',
  'work.hint': '只会在所选 DSH 会话中分析，不会自动发送或转发任何 e-mobile 消息。',
  'work.start': '开始处理',
  'work.starting': '发送中…',
  'work.sentTo': '已发送 {n} 条消息到「{name}」，请到该会话查看分析结果。',
  'work.error': '无法发起处理：',
  'hours.tab': '工时',
  'hours.globalLabel': '工时记录',
  'hours.pageTitle': 'e-mobile 问题工时记录',
  'hours.pageSubtitle': '记录在 e-mobile 中找我的问题：日期、找人、摘要和工时可由 AI 自动填写，也可在页面修改。记录保存在本机。',
  'hours.panelHint': '左侧栏「工时记录」可查看完整页面',
  'hours.thisMonth': '本月',
  'hours.today': '今日',
  'hours.unit': '工时',
  'hours.add': '记一笔',
  'hours.edit': '编辑',
  'hours.delete': '删除',
  'hours.cancel': '取消',
  'hours.save': '保存',
  'hours.saving': '保存中…',
  'hours.prevMonth': '上个月',
  'hours.nextMonth': '下个月',
  'hours.backThisMonth': '回到本月',
  'hours.count': '本月 {n} 条',
  'hours.empty': '本月还没有工时记录',
  'hours.loading': '正在读取工时记录…',
  'hours.loadError': '读取工时记录失败：',
  'hours.retry': '重试',
  'hours.formNew': '记一笔工时',
  'hours.formEdit': '编辑工时记录',
  'hours.fieldDate': '找我的日期',
  'hours.fieldRequester': '找我的人',
  'hours.requesterPlaceholder': '例如：邓茜茜',
  'hours.fieldSummary': '摘要',
  'hours.summaryPlaceholder': '一句话描述问题、客户或系统',
  'hours.fieldHours': '工时（1 工时 = 8 小时）',
  'hours.hoursPlaceholder': '例如 0.3、1',
  'hours.formHint': '按 0.1 一位小数填写；AI 估算值可在页面修正。',
  'hours.savedNew': '已新增工时记录',
  'hours.savedEdit': '已更新工时记录',
  'hours.deleted': '工时记录已删除',
  'hours.confirmDelete': '删除这条工时记录？',
  'hours.confirmDeleteAction': '确认删除',
  'hours.dayTotal': '当日 {n} 工时',
  'hours.invalidDate': '请输入有效日期',
  'hours.invalidRequester': '请填写找我的人（最多 100 字）',
  'hours.invalidSummary': '请填写摘要（最多 1000 字）',
  'hours.invalidHours': '工时需为 0.1–9999.9 的一位小数',
  'im.quoteAction': '引用',
  'im.quoteTo': '引用 ',
  'im.members.all': '全体成员',
  'im.recall': '撤回',
  'im.recallConfirm': '撤回这条消息？',
  'im.recallYes': '确认撤回',
  'im.recallNo': '取消',
  'im.recalled': '消息已撤回',
  'im.recallError': '撤回失败：',
  'im.forward': '转发',
  'im.forwardTo': '转发到…',
  'im.forwardSearch': '搜索会话',
  'im.forwarded': '已转发',
  'im.forwardError': '转发失败：',
  'im.selectMode': '多选',
  'im.select': '选择',
  'im.selected': '已选',
  'im.selectedCount': '已选 {n} 条',
  'im.forwardSelected': '转发选中',
  'im.cancelSelect': '取消',
  'im.forwardedCount': '已转发 {n} 条到 ',
  'im.forwardPartial': '转发中断（成功 {done}/{total}）：',
  'im.emoji': '表情',
  'im.contacts': '找同事',
  'im.contactsPlaceholder': '搜索同事姓名 / 拼音 / 部门 / 职位',
  'im.contactsHint': '在同事索引里找人（共同群 / 单聊 / 最近联系人）；点结果发起新私聊',
  'im.contactsSearching': '正在搜索同事…首次搜索需建立索引，约十几秒',
  'im.contactsEmpty': '没有找到匹配的同事',
  'im.contactsError': '搜索同事失败：',
  'im.contactsOnline': '部分结果来自服务端模糊搜索',
  'im.members.listTitle': '群成员',
  'im.members.empty2': '暂无成员信息',
  'im.members.loadError': '加载成员失败：',
  'im.members.open': '查看群成员',
  'im.startChat': '发起新私聊',
  'follow.open': '打开',
  'follow.resolve': '标为已解决',
  'follow.unfollow': '取消关注',
  'follow.actionError': '操作失败：',
}
const en = {
  'guide.title': 'e-mobile Desk',
  'guide.description': 'Chat client, followed chats, issues, and reply drafts',
  'panel.title': 'e-mobile Desk',
  'panel.sub': 'Messages · Followed chats · Issues',
  'panel.refresh': 'Refresh',
  'panel.loading': 'Loading e-mobile Desk…',
  'panel.error': 'Failed to load. Please retry.',
  'panel.bridgeUnavailable': 'emobile-cli unavailable: ',
  'panel.startTitle': 'Get started',
  'panel.empty.hint': 'Ask the agent: "follow the chat with Alice" or "follow group <id>".',
  'tab.messages': 'Messages',
  'tab.follow': 'Follow-up',
  'tab.flows': 'Flows',
  'flows.kindsLabel': 'Flow kinds',
  'flows.kind.todo': 'To-do',
  'flows.kind.done': 'Done',
  'flows.kind.mine': 'Mine',
  'flows.kind.all': 'All',
  'flows.search': 'Search flow titles',
  'flows.loading': 'Loading flows…',
  'flows.count': '{n} total',
  'flows.error': 'Could not load flows: ',
  'flows.empty': 'No flows',
  'flows.retry': 'Retry',
  'flows.prev': 'Previous',
  'flows.next': 'Next',
  'flows.back': 'Back to list',
  'flows.detailLoading': 'Loading flow details…',
  'flows.detailError': 'Could not load flow details: ',
  'flows.status': 'Status',
  'flows.currentNode': 'Current node',
  'flows.template': 'Template',
  'flows.type': 'Type',
  'flows.creator': 'Creator',
  'flows.submittedAt': 'Submitted',
  'flows.overdue': 'Overdue',
  'flows.openBrowser': 'Open in browser',
  'flows.readonly': 'Read-only: approve or reject in the e-mobile client.',
  'notify.title': 'Alerts',
  'notify.desktop': 'Desktop notifications',
  'notify.desktopDenied': 'Desktop notifications are denied; allow notifications for this app in system settings.',
  'notify.checkNow': 'Check now',
  'notify.checking': 'Checking…',
  'notify.ackAll': 'Mark all read',
  'notify.empty': 'No alerts',
  'notify.mention': '@me',
  'notify.pollInfo': 'Checks for new messages every {n}s',
  'notify.lastCheck': 'Last check: ',
  'notify.never': 'Not checked yet',
  'notify.error': 'Check failed: ',
  'notify.desktopTitle': 'e-mobile message',
  'notify.desktopMentionTitle': 'e-mobile: you were mentioned',
  'notify.aria': 'Alerts',
  'notify.askAgent': 'Ask agent to follow up',
  'notify.agentPrompt': 'e-mobile alert: {name} ({key}) has new messages. Use emobile_desk_catchup to read and summarize them; if I need to reply, draft one with emobile_desk_reply_card in my speaking style; log or update follow-ups with emobile_desk_issues.',
  'notify.agentSent': 'Sent to the main conversation — check the reply there.',
  'notify.agentError': 'Could not send to the main conversation: ',
  'notify.on': 'on',
  'notify.off': 'off',
  'notify.disabled': 'Persistent watching is disabled in config (watchEnabled=false)',
  'tab.listLabel': 'Desk views',
  'section.follows': 'Followed chats',
  'section.follows.empty': 'No followed chats yet.',
  'section.issues': 'Open issues',
  'section.issues.empty': 'No open issues.',
  'section.drafts': 'Reply drafts',
  'section.drafts.empty': 'No reply drafts.',
  'section.style': 'Speaking style profile',
  'section.style.saved': 'Saved · updated ',
  'section.style.unsaved': 'Not saved yet. Ask the agent to profile your style.',
  'follow.synced': 'Synced ',
  'follow.unsynced': 'Not synced yet',
  'follow.watermark': 'Watermark ',
  'kind.group': 'Group',
  'kind.private': 'Direct',
  'kind.service': 'Service',
  'kind.notice': 'Notification',
  'notice.bodyTitle': 'Notification thread',
  'notice.hint': 'This is an e-mobile flow/notification thread with no peer to reply to; the chat protocol cannot page its history. View it in the official client or ask the agent to use the flow tools (emobile_list_flows / emobile_get_flow).',
  'notice.empty': 'No preview is available for this notification.',
  'notice.unread': 'Unread ',
  'issue.pending-reply': 'Reply needed',
  'issue.waiting-feedback': 'Waiting',
  'issue.resolved': 'Resolved',
  'draft.active': 'Pending',
  'draft.sending': 'Sending',
  'draft.partially-sent': 'Partial',
  'draft.sent': 'Sent',
  'draft.superseded': 'Replaced',
  'card.title': 'Reply card',
  'card.note': 'Edit the text, then press Send.',
  'card.send': 'Send',
  'card.sendBusy': 'Sending…',
  'card.saving': 'Saving…',
  'card.itemLabel': 'Message',
  'card.messagesSuffix': 'messages',
  'card.sentShort': 'Sent',
  'card.sent': 'Sent',
  'card.sending': 'Sending…',
  'card.pending': 'Pending',
  'card.failed': 'Failed',
  'card.failedHint': 'Send failed. Edit and retry: ',
  'card.uncertain': 'Delivery is uncertain: this message may have been sent. Check e-mobile before confirming.',
  'card.uncertainBadge': 'Uncertain',
  'card.confirmSent': 'Delivered',
  'card.confirmFailed': 'Not delivered',
  'card.allSent': 'All messages were sent.',
  'card.superseded': 'This card was replaced by a newer reply card and can no longer be edited or sent.',
  'card.noTarget': 'Reply card could not be identified.',
  'row.preparing': 'Preparing reply card…',
  'row.running': 'Generating reply card…',
  'row.ready': 'Reply card',
  'row.error': 'Failed to create reply card',
  'footer.tip': 'Ask the agent: "what is new?" or "draft a reply".',
  'im.searchPlaceholder': 'Search chats',
  'im.filterLabel': 'Chat filters',
  'im.filter.all': 'All',
  'im.filter.unread': 'Unread',
  'im.filter.followed': 'Followed',
  'im.noSessions': 'No chats yet',
  'im.noMatches': 'No matching chats',
  'im.loadError': 'Could not load chats: ',
  'im.me': 'Me',
  'im.pinned': 'Pinned',
  'im.pickChat': 'Pick a chat to start messaging',
  'im.back': 'Back to chat list',
  'im.messagesLabel': 'Messages',
  'im.loadingMessages': 'Loading messages…',
  'im.loadMessagesError': 'Could not load messages: ',
  'im.loadOlder': 'Load earlier messages',
  'im.loadingOlder': 'Loading…',
  'im.emptyChat': 'No messages yet. Say hello.',
  'im.jumpBottom': 'Jump to latest',
  'im.placeholder': 'Message…',
  'im.inputLabel': 'Message input',
  'im.send': 'Send',
  'im.hint': 'Enter to send · Shift+Enter for a new line',
  'im.cannotSend': 'Sending is not supported in this chat',
  'im.today': 'Today',
  'im.yesterday': 'Yesterday',
  'im.attach': 'Add attachment',
  'im.attach.tooBig': 'File is too large (max 20MB)',
  'im.attach.remove': 'Remove attachment',
  'im.imageLoadError': 'Image failed to load',
  'im.imageLoading': 'Loading image…',
  'im.download': 'Download',
  'im.replyAction': 'Reply',
  'im.replyTo': 'Reply to ',
  'im.replyCancel': 'Cancel reply',
  'im.members.title': 'Mention a member',
  'im.members.search': 'Search members',
  'im.members.empty': 'No matching members',
  'im.mention': '@ Mention',
  'im.close': 'Close',
  'im.searchMessages': 'Search messages',
  'im.searchHint': 'Search messages from the last 30 days',
  'im.searching': 'Searching…',
  'im.searchNoResults': 'No messages found',
  'im.searchError': 'Search failed: ',
  'im.ai': 'AI assistant',
  'im.ai.summary': 'Summarize this chat',
  'im.ai.todos': 'Extract action items',
  'im.ai.reply': 'Draft a reply',
  'im.ai.hint': 'Sends the request to the selected DSH session',
  'im.ai.sent': 'Sent to the main conversation — check the reply there.',
  'im.ai.error': 'Could not send to the main conversation: ',
  'im.ai.sentTo': 'Sent to "{name}" — check the reply there.',
  'ai.sendTo': 'Send to',
  'ai.sendToLabel': 'Send to: {name}',
  'ai.target': 'Choose target session',
  'ai.targetCurrent': 'Main session (current)',
  'ai.targetOther': 'Auxiliary sessions',
  'ai.searchSession': 'Search sessions',
  'ai.noSession': 'No auxiliary sessions',
  'ai.running': 'running',
  'im.sendToDs': 'Send to DSH chat',
  'im.sendToDsPrompt': 'I selected {n} messages from e-mobile chat "{name}":\n\n{body}\n\nPlease read them and help me handle them; if a reply is needed, draft it in my style first and do not send it directly.',
  'im.sendToDsDone': 'Sent to "{name}"',
  'work.action': 'Help me handle',
  'work.title': 'Help me handle this',
  'work.summary': 'Source: {name} · {n} messages selected',
  'work.optHistory': 'Search similar past issues',
  'work.optIssue': 'Link / log an issue',
  'work.optReply': 'Draft a reply',
  'work.optHours': 'Log time when done',
  'work.targetLabel': 'Send to: {name}',
  'work.hint': 'Analysis runs only in the selected DSH session; no e-mobile message is sent or forwarded automatically.',
  'work.start': 'Start',
  'work.starting': 'Sending…',
  'work.sentTo': 'Sent {n} messages to "{name}" — check the analysis there.',
  'work.error': 'Could not start: ',
  'hours.tab': 'Hours',
  'hours.globalLabel': 'Time log',
  'hours.pageTitle': 'E-mobile issue time log',
  'hours.pageSubtitle': 'Log issues that reach you in e-mobile: date, requester, summary and hours can be filled by AI automatically or edited here. Saved on this computer.',
  'hours.panelHint': 'Open Time log in the left sidebar for the full page',
  'hours.thisMonth': 'This month',
  'hours.today': 'Today',
  'hours.unit': 'h',
  'hours.add': 'Add',
  'hours.edit': 'Edit',
  'hours.delete': 'Delete',
  'hours.cancel': 'Cancel',
  'hours.save': 'Save',
  'hours.saving': 'Saving…',
  'hours.prevMonth': 'Previous month',
  'hours.nextMonth': 'Next month',
  'hours.backThisMonth': 'This month',
  'hours.count': '{n} records',
  'hours.empty': 'No time records this month',
  'hours.loading': 'Loading time log…',
  'hours.loadError': 'Could not load the time log: ',
  'hours.retry': 'Retry',
  'hours.formNew': 'Log time',
  'hours.formEdit': 'Edit time record',
  'hours.fieldDate': 'Date it reached me',
  'hours.fieldRequester': 'Requester',
  'hours.requesterPlaceholder': 'e.g. Jane Doe',
  'hours.fieldSummary': 'Summary',
  'hours.summaryPlaceholder': 'Briefly describe the issue, customer or system',
  'hours.fieldHours': 'Hours (1 = 8h workday)',
  'hours.hoursPlaceholder': 'e.g. 0.3 or 1',
  'hours.formHint': 'One decimal place; AI estimates can be corrected here.',
  'hours.savedNew': 'Time record added',
  'hours.savedEdit': 'Time record updated',
  'hours.deleted': 'Time record deleted',
  'hours.confirmDelete': 'Delete this time record?',
  'hours.confirmDeleteAction': 'Delete',
  'hours.dayTotal': '{n} h that day',
  'hours.invalidDate': 'Enter a valid date',
  'hours.invalidRequester': 'Requester is required (max 100 chars)',
  'hours.invalidSummary': 'Summary is required (max 1000 chars)',
  'hours.invalidHours': 'Hours must be 0.1–9999.9 with one decimal place',
  'im.quoteAction': 'Quote',
  'im.quoteTo': 'Quote ',
  'im.members.all': 'All members',
  'im.recall': 'Recall',
  'im.recallConfirm': 'Recall this message?',
  'im.recallYes': 'Recall',
  'im.recallNo': 'Cancel',
  'im.recalled': 'Message recalled',
  'im.recallError': 'Recall failed: ',
  'im.forward': 'Forward',
  'im.forwardTo': 'Forward to…',
  'im.forwardSearch': 'Search chats',
  'im.forwarded': 'Forwarded',
  'im.forwardError': 'Forward failed: ',
  'im.selectMode': 'Select messages',
  'im.select': 'Select',
  'im.selected': 'Selected',
  'im.selectedCount': '{n} selected',
  'im.forwardSelected': 'Forward selected',
  'im.cancelSelect': 'Cancel',
  'im.forwardedCount': 'Forwarded {n} messages to ',
  'im.forwardPartial': 'Forward interrupted ({done}/{total} succeeded): ',
  'im.emoji': 'Emoji',
  'im.contacts': 'People',
  'im.contactsPlaceholder': 'Search name / pinyin / department / title',
  'im.contactsHint': 'Search the colleague index (shared groups / chats / recent contacts); click a result to start a chat',
  'im.contactsSearching': 'Searching colleagues… the first search builds an index (may take ~15s)',
  'im.contactsEmpty': 'No matching colleagues',
  'im.contactsError': 'Colleague search failed: ',
  'im.contactsOnline': 'Some results come from fuzzy server search',
  'im.members.listTitle': 'Members',
  'im.members.empty2': 'No member information',
  'im.members.loadError': 'Could not load members: ',
  'im.members.open': 'View members',
  'im.startChat': 'Start a new chat',
  'follow.open': 'Open',
  'follow.resolve': 'Mark resolved',
  'follow.unfollow': 'Unfollow',
  'follow.actionError': 'Action failed: ',
}

/* ------------------------------ shared state ------------------------------ */

let snapshot = null
let csrfToken = ''
let lastError = ''
let refreshing = null
let pollTimer = null
const listeners = new Set()

function notify() {
  for (const listener of [...listeners]) {
    try { listener() } catch (error) { console.warn('[dsh-emobile-desk] listener failed:', error) }
  }
}

async function doFetchState() {
  const res = await fetch(API + '/state', { credentials: 'same-origin', headers: { accept: 'application/json' } })
  let data = null
  try { data = await res.json() } catch (error) { /* non-JSON */ }
  if (!res.ok || !data || data.ok !== true) {
    const message = data && data.error && data.error.message ? data.error.message : ('HTTP ' + res.status)
    const error = new Error(message)
    error.code = data && data.error ? data.error.code : ''
    throw error
  }
  if (typeof data.csrfToken === 'string' && data.csrfToken !== '') csrfToken = data.csrfToken
  snapshot = data
  lastError = ''
  notify()
  return data
}

function refreshState() {
  if (refreshing) return refreshing
  refreshing = doFetchState()
    .catch((error) => {
      lastError = String(error && error.message ? error.message : error)
      notify()
      throw error
    })
    .finally(() => { refreshing = null })
  return refreshing
}

function ensurePolling() {
  if (pollTimer !== null || typeof window === 'undefined') return
  pollTimer = setInterval(() => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
    void refreshState().catch(() => {})
  }, 3000)
}

function stopPolling() {
  if (pollTimer !== null) { clearInterval(pollTimer); pollTimer = null }
}

function subscribeState(listener) {
  listeners.add(listener)
  ensurePolling()
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) stopPolling()
  }
}

function useDeskState() {
  const [snap, setSnap] = useState(snapshot)
  const [error, setError] = useState(lastError)
  useEffect(() => {
    let alive = true
    const onChange = () => { if (alive) { setSnap(snapshot); setError(lastError) } }
    const unsubscribe = subscribeState(onChange)
    const onFocus = () => { void refreshState().catch(() => {}) }
    window.addEventListener('focus', onFocus)
    document.addEventListener('visibilitychange', onFocus)
    void refreshState().catch(() => {})
    return () => {
      alive = false
      unsubscribe()
      window.removeEventListener('focus', onFocus)
      document.removeEventListener('visibilitychange', onFocus)
    }
  }, [])
  return { snap, error, refresh: refreshState }
}

async function apiGet(path) {
  const res = await fetch(API + path, { credentials: 'same-origin', headers: { accept: 'application/json' } })
  let data = null
  try { data = await res.json() } catch (error) { /* non-JSON */ }
  if (!res.ok || !data || data.ok !== true) {
    const message = data && data.error && data.error.message ? data.error.message : ('HTTP ' + res.status)
    const error = new Error(message)
    error.code = data && data.error ? data.error.code : ''
    throw error
  }
  return data
}

async function apiPost(path, body) {
  if (!csrfToken) {
    try { await refreshState() } catch (error) { /* proceed; request will report auth error */ }
  }
  const res = await fetch(API + path, {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json',
      [CSRF_HEADER]: csrfToken,
    },
    body: JSON.stringify(body),
  })
  let data = null
  try { data = await res.json() } catch (error) { /* non-JSON */ }
  if (!res.ok || !data || data.ok !== true) {
    const message = data && data.error && data.error.message ? data.error.message : ('HTTP ' + res.status)
    const error = new Error(message)
    error.code = data && data.error ? data.error.code : ''
    throw error
  }
  return data
}

/* --------------------------------- helpers -------------------------------- */

function formatTime(ts) {
  if (!ts) return ''
  try {
    return new Date(ts).toLocaleString(undefined, { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
  } catch (error) { return new Date(ts).toISOString() }
}

function initialOf(name) {
  const trimmed = typeof name === 'string' ? name.trim() : ''
  if (!trimmed) return '·'
  const first = Array.from(trimmed)[0]
  return first || '·'
}

function sessionRowId(session) {
  if (session.readable && session.key) return session.key
  return session.rowId || ('notice:' + (session.sessionId || ''))
}

function sessionTitle(session, t) {
  if (session.kind === 'notice') {
    const sender = session.previewSender && session.previewSender !== '我' ? session.previewSender : ''
    return sender ? t('kind.notice') + ' · ' + sender : t('kind.notice')
  }
  return session.name || session.key || ''
}

function kindLabel(kind, t) {
  if (kind === 'group') return t('kind.group')
  if (kind === 'service') return t('kind.service')
  if (kind === 'notice') return t('kind.notice')
  return t('kind.private')
}

function draftTone(state) {
  if (state === 'sent') return 'ok'
  if (state === 'superseded') return 'muted'
  if (state === 'sending') return 'warn'
  if (state === 'partially-sent') return 'warn'
  return 'accent'
}

function issueTone(status) {
  if (status === 'resolved') return 'ok'
  if (status === 'waiting-feedback') return 'warn'
  return 'accent'
}

function itemLabel(item, t) {
  if (item.status === 'sent') return t('card.sent')
  if (item.status === 'sending') return t('card.sending')
  if (item.status === 'failed') return item.uncertain ? t('card.uncertainBadge') : t('card.failed')
  return t('card.pending')
}

function itemDot(item) {
  if (item.status === 'sent') return 'emdesk-dot emdesk-dot-ok'
  if (item.status === 'sending') return 'emdesk-dot emdesk-dot-accent'
  if (item.status === 'failed') return item.uncertain ? 'emdesk-dot emdesk-dot-warn' : 'emdesk-dot emdesk-dot-danger'
  return 'emdesk-dot emdesk-dot-muted'
}

function sameLocalDay(a, b) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
}

function dayKey(ts) {
  const d = new Date(ts * 1000)
  return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate()
}

function formatDayLabel(ts, t) {
  const d = new Date(ts * 1000)
  const now = new Date()
  if (sameLocalDay(d, now)) return t('im.today')
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)
  if (sameLocalDay(d, yesterday)) return t('im.yesterday')
  try {
    if (d.getFullYear() === now.getFullYear()) return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(d)
    return new Intl.DateTimeFormat(undefined, { year: 'numeric', month: 'short', day: 'numeric' }).format(d)
  } catch (error) { return d.toLocaleDateString() }
}

function formatSessionTime(sec, t) {
  if (!sec) return ''
  const d = new Date(sec * 1000)
  const now = new Date()
  if (sameLocalDay(d, now)) {
    try { return new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', hour12: false }).format(d) } catch (error) { return '' }
  }
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)
  if (sameLocalDay(d, yesterday)) return t('im.yesterday')
  try {
    if (d.getFullYear() === now.getFullYear()) return new Intl.DateTimeFormat(undefined, { month: 'numeric', day: 'numeric' }).format(d)
    return new Intl.DateTimeFormat(undefined, { year: '2-digit', month: 'numeric', day: 'numeric' }).format(d)
  } catch (error) { return d.toLocaleDateString() }
}

function formatBytes(value) {
  const n = Number(value) || 0
  if (n < 1024) return n + ' B'
  if (n < 1024 * 1024) return (n / 1024).toFixed(n < 10240 ? 1 : 0) + ' KB'
  return (n / 1024 / 1024).toFixed(1) + ' MB'
}

function mediaUrl(sessionKey, msgid, fileid, name, thumb) {
  const query = new URLSearchParams()
  query.set('key', sessionKey)
  if (msgid) query.set('msgid', msgid)
  query.set('fileid', fileid)
  if (name) query.set('name', name)
  if (thumb) query.set('thumb', '1')
  return API + '/im/media?' + query.toString()
}

async function downloadAttachment(url, name) {
  try {
    const res = await fetch(url, { credentials: 'same-origin' })
    if (!res.ok) throw new Error('HTTP ' + res.status)
    const blob = await res.blob()
    const objectUrl = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = objectUrl
    anchor.download = name || 'file'
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    setTimeout(() => URL.revokeObjectURL(objectUrl), 2000)
  } catch (error) {
    console.warn('[dsh-emobile-desk] download failed:', error)
  }
}

function readDrafts() {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') return {}
  try { return JSON.parse(window.localStorage.getItem(DRAFT_KEY) || '{}') || {} } catch (error) { return {} }
}

function readDraft(key) {
  const all = readDrafts()
  return typeof all[key] === 'string' ? all[key] : ''
}

function writeDraft(key, value) {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') return
  try {
    const all = readDrafts()
    if (value === '' || value === undefined || value === null) delete all[key]
    else all[key] = String(value)
    window.localStorage.setItem(DRAFT_KEY, JSON.stringify(all))
  } catch (error) { /* storage may be unavailable */ }
}

/* ---------------------------------- icons --------------------------------- */

function DeskIcon({ size = 18, className }) {
  return (
    <img
      src={emobileIcon}
      width={size}
      height={size}
      alt=""
      aria-hidden="true"
      draggable={false}
      className={className === undefined ? 'emdesk-logo' : 'emdesk-logo ' + className}
    />
  )
}

function RefreshIcon({ size = 16, className }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path d="M20 12a8 8 0 1 1-2.34-5.66" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M20 4.5V10h-5.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function BackIcon({ size = 16, className }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path d="M14.5 5.5 8 12l6.5 6.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function SearchIcon({ size = 14, className }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <circle cx="11" cy="11" r="6" stroke="currentColor" strokeWidth="1.8" />
      <path d="m16 16 4 4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  )
}

function NoticeIcon({ size = 14, className }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path d="M6 9.5a6 6 0 1 1 12 0c0 4 1.8 5.2 1.8 5.2H4.2S6 13.5 6 9.5Z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
      <path d="M10 18a2 2 0 0 0 4 0" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  )
}

function FileIcon({ size = 16, className }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path d="M7 3.5h6.5L18 8v12.5H7V3.5Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M13.2 3.8V8.2H17.6" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
    </svg>
  )
}

function PaperclipIcon({ size = 16, className }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path d="M20 11.5 12.2 19.3a5 5 0 0 1-7.1-7.1L13 4.3a3.4 3.4 0 0 1 4.8 4.8l-7.8 7.8a1.8 1.8 0 0 1-2.5-2.5l7.1-7.1" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function AtIcon({ size = 16, className }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <circle cx="12" cy="12" r="4" stroke="currentColor" strokeWidth="1.6" />
      <path d="M16 8v5.2a2.4 2.4 0 0 0 4.8 0V12a8.8 8.8 0 1 0-3.4 6.9" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  )
}

function ReplyIcon({ size = 12, className }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path d="M9.5 6 4 11.5 9.5 17" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M4.8 11.5H13a6 6 0 0 1 6 6v1" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  )
}

function SparkIcon({ size = 15, className }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path d="M12 3.5 13.9 9l5.6 1.9-5.6 1.9L12 18.4l-1.9-5.6L4.5 10.9 10.1 9 12 3.5Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M18.5 15.5v3M17 17h3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  )
}

function SmileIcon({ size = 16, className }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <circle cx="12" cy="12" r="8.5" stroke="currentColor" strokeWidth="1.6" />
      <path d="M8.6 14.2c.8 1.2 1.9 1.8 3.4 1.8s2.6-.6 3.4-1.8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      <circle cx="9.2" cy="10.2" r="1" fill="currentColor" /><circle cx="14.8" cy="10.2" r="1" fill="currentColor" />
    </svg>
  )
}

function ForwardIcon({ size = 12, className }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path d="M13.5 6.5 20 12l-6.5 5.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M4 12h15" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  )
}

function PeopleIcon({ size = 16, className }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <circle cx="9" cy="8.5" r="3" stroke="currentColor" strokeWidth="1.6" />
      <path d="M3.5 19c.4-3 2.6-5 5.5-5s5.1 2 5.5 5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M16 6.5a3 3 0 0 1 0 5.8M17.5 14.5c1.7.7 2.8 2.4 3 4.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  )
}

function FlowIcon({ size = 15, className }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <rect x="5" y="4" width="14" height="16" rx="2.5" stroke="currentColor" strokeWidth="1.6" />
      <path d="M8.5 9h7M8.5 12.5h7M8.5 16h4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  )
}

function BellIcon({ size = 15, className }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path d="M6 16.5V11a6 6 0 1 1 12 0v5.5l1.5 1.8H4.5L6 16.5Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M10 20.5a2.2 2.2 0 0 0 4 0" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  )
}

function SelectIcon({ size = 15, className }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <rect x="4" y="4" width="16" height="16" rx="3.5" stroke="currentColor" strokeWidth="1.6" />
      <path d="m8 12.2 2.8 2.8L16.2 9.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function DsSessionPicker({ t, aiApi, value, onChange }) {
  const [query, setQuery] = useState('')
  const info = aiApi && typeof aiApi.listSessions === 'function' ? aiApi.listSessions() : { currentId: null, currentTitle: '', sessions: [] }
  const q = query.trim().toLowerCase()
  const others = (info.sessions || []).filter((session) => session.id !== info.currentId && (!q || String(session.title).toLowerCase().includes(q)))
  return (
    <div className="emdesk-dspicker">
      <div className="emdesk-dsp-searchwrap">
        <SearchIcon size={13} />
        <input className="emdesk-dsp-search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t('ai.searchSession')} aria-label={t('ai.searchSession')} spellCheck={false} />
      </div>
      <div className="emdesk-dsp-list" role="listbox" aria-label={t('ai.target')}>
        <button type="button" role="option" aria-selected={value === null} className={'emdesk-dsp-item' + (value === null ? ' is-active' : '')} onClick={() => onChange(null)}>
          <span className="emdesk-dsp-name">{t('ai.targetCurrent')}</span>
          {info.currentTitle ? <span className="emdesk-dsp-meta">{info.currentTitle}</span> : null}
        </button>
        <div className="emdesk-dsp-sep">{t('ai.targetOther')}</div>
        {others.slice(0, 20).map((session) => (
          <button key={session.id} type="button" role="option" aria-selected={value === session.id} className={'emdesk-dsp-item' + (value === session.id ? ' is-active' : '')} title={session.id} onClick={() => onChange(session.id)}>
            <span className="emdesk-dsp-name">{session.title}</span>
            {session.running ? <span className="emdesk-dsp-meta">{t('ai.running')}</span> : null}
          </button>
        ))}
        {others.length === 0 ? <p className="emdesk-dsp-empty">{t('ai.noSession')}</p> : null}
      </div>
    </div>
  )
}

function ClockIcon({ size = 16, className }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <circle cx="12" cy="12" r="8.5" stroke="currentColor" strokeWidth="1.6" />
      <path d="M12 7.2v5.1l3.2 1.9" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

/* --------------------------------- styles --------------------------------- */

const CSS = `
.emdesk-logo { display: block; flex: none; border-radius: 9px; object-fit: contain; user-select: none; }
.emdesk-tile {
  display: inline-flex; align-items: center; justify-content: center; flex: none;
  width: 32px; height: 32px; border-radius: 9px; overflow: hidden;
}
.emdesk-tile-lg { width: 34px; height: 34px; border-radius: 10px; }
.emdesk-dot { display: inline-block; flex: none; width: 6px; height: 6px; border-radius: 999px; background: var(--dsw-alias-label-tertiary); }
.emdesk-dot-ok { background: var(--dsw-alias-state-success-primary, #22c55e); }
.emdesk-dot-warn { background: var(--dsw-alias-state-warn-primary, #f59e0b); }
.emdesk-dot-danger { background: var(--dsw-alias-state-error-primary, #ec1313); }
.emdesk-dot-accent { background: var(--dsw-alias-link, #4176e6); }
.emdesk-dot-muted { background: var(--dsw-alias-label-tertiary); }

.emdesk-pill {
  display: inline-flex; align-items: center; gap: 5px; flex: none; height: 22px; padding: 0 9px;
  border-radius: 999px; font-size: 11px; font-weight: 500; line-height: 16px; white-space: nowrap;
  color: var(--dsw-alias-label-primary);
  background: color-mix(in srgb, var(--dsw-alias-label-primary) 6%, transparent);
}
.emdesk-pill .emdesk-dot { width: 6px; height: 6px; }
.emdesk-pill-ok { background: var(--dsw-alias-state-success-tertiary, #e6faed); }
.emdesk-pill-warn { background: var(--dsw-alias-state-warn-tertiary, #fef5e7); }
.emdesk-pill-muted { color: var(--dsw-alias-label-secondary); background: color-mix(in srgb, var(--dsw-alias-label-primary) 5%, transparent); }
.emdesk-pill-accent { background: color-mix(in srgb, var(--dsw-alias-link, #4176e6) 11%, transparent); }

/* ------------------------------- reply card ------------------------------- */

.emdesk-card {
  display: flex; flex-direction: column; gap: 14px; box-sizing: border-box; width: 100%;
  margin: 10px 0 4px; padding: 16px 18px 14px;
  color: var(--dsw-alias-label-primary);
  font-family: inherit; font-size: 13px; line-height: 20px;
  background: var(--dsw-alias-card-fill, var(--dsw-alias-bg-base, #fafafa));
  border: 0.5px solid var(--dsw-alias-border-l1, #0000000a);
  border-radius: var(--dsw-radius-lg, 16px);
}
.emdesk-card-head { display: flex; align-items: flex-start; gap: 12px; min-width: 0; }
.emdesk-head-text { display: flex; flex-direction: column; gap: 2px; flex: 1 1 auto; min-width: 0; }
.emdesk-head-title { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px; font-size: 14px; font-weight: 600; line-height: 22px; color: var(--dsw-alias-label-primary); }
.emdesk-head-sep { color: var(--dsw-alias-label-tertiary); font-weight: 400; }
.emdesk-target { font-weight: 600; overflow-wrap: anywhere; }
.emdesk-head-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); }
.emdesk-head-chip { display: inline-flex; align-items: center; height: 18px; padding: 0 6px; border-radius: 5px; font-size: 11px; line-height: 16px; color: var(--dsw-alias-label-secondary); background: color-mix(in srgb, var(--dsw-alias-label-primary) 6%, transparent); }
.emdesk-note { margin: 0; font-size: 13px; line-height: 20px; color: var(--dsw-alias-label-secondary); }
.emdesk-mutedbox {
  display: flex; align-items: flex-start; gap: 8px; margin: 0; padding: 8px 10px; border-radius: 10px;
  font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary);
  background: color-mix(in srgb, var(--dsw-alias-label-primary) 5%, transparent);
}
.emdesk-mutedbox .emdesk-dot { margin-top: 6px; }

.emdesk-items { list-style: none; display: flex; flex-direction: column; gap: 12px; margin: 0; padding: 0; }
.emdesk-item { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.emdesk-item + .emdesk-item { padding-top: 12px; border-top: 0.5px solid var(--dsw-alias-border-l1, #0000000a); }
.emdesk-item-head { display: flex; align-items: center; gap: 8px; min-height: 20px; }
.emdesk-item-no {
  display: inline-flex; align-items: center; justify-content: center; flex: none; width: 20px; height: 20px;
  border-radius: 999px; font-size: 11px; font-weight: 600; line-height: 1;
  color: var(--dsw-alias-label-secondary);
  background: color-mix(in srgb, var(--dsw-alias-label-primary) 7%, transparent);
  font-variant-numeric: tabular-nums;
}
.emdesk-item-status { display: inline-flex; align-items: center; gap: 6px; font-size: 11px; line-height: 16px; color: var(--dsw-alias-label-tertiary); }
.emdesk-item[data-status="failed"] .emdesk-item-status { color: var(--dsw-alias-label-primary); }
.emdesk-item-text {
  margin: 0; padding: 0 2px; white-space: pre-wrap; overflow-wrap: anywhere;
  font-size: var(--dsh-content-font-size, 14px); line-height: calc(24px + var(--dsh-content-font-delta, 0px));
  color: var(--dsw-alias-label-primary);
}
.emdesk-textarea {
  box-sizing: border-box; width: 100%; min-height: 46px; resize: vertical; padding: 10px 12px;
  font-family: inherit; font-size: var(--dsh-content-font-size, 14px);
  line-height: calc(22px + var(--dsh-content-font-delta, 0px));
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-base, #fff);
  border: 0.5px solid var(--dsw-alias-border-l2, #0000001a); border-radius: 12px;
  transition: border-color 120ms ease, box-shadow 120ms ease;
}
.emdesk-textarea::placeholder { color: var(--dsw-alias-label-tertiary); }
.emdesk-textarea:hover:not(:disabled) { border-color: var(--dsw-alias-border-l3, #0000001f); }
.emdesk-textarea:focus-visible {
  outline: none;
  border-color: var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #4176e6));
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsw-focus-ring-color, #4176e6) 18%, transparent);
}
.emdesk-textarea:disabled { color: var(--dsw-alias-label-secondary); opacity: 0.72; resize: none; }
.emdesk-item-error { margin: 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-state-error-primary, #ec1313); white-space: pre-wrap; overflow-wrap: anywhere; }
.emdesk-uncertain {
  display: flex; flex-direction: column; gap: 8px; padding: 9px 11px; border-radius: 10px;
  font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-state-warn-tertiary, #fef5e7);
}
.emdesk-uncertain-actions { display: flex; flex-wrap: wrap; gap: 6px; }
.emdesk-card-foot { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; padding-top: 2px; }
.emdesk-foot-left { flex: 1 1 220px; min-width: 0; display: flex; align-items: center; gap: 7px; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary); }
.emdesk-foot-hint { color: var(--dsw-alias-label-tertiary); }
.emdesk-done { display: inline-flex; align-items: center; gap: 6px; color: var(--dsw-alias-label-secondary); }
.emdesk-notice { display: inline-flex; align-items: flex-start; gap: 6px; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-primary); overflow-wrap: anywhere; }
.emdesk-notice .emdesk-dot { margin-top: 6px; }
.emdesk-notice-danger { color: var(--dsw-alias-state-error-primary, #ec1313); }
.emdesk-notice-warn { color: var(--dsw-alias-state-warn-label, #dd8629); }
.emdesk-saving { display: inline-flex; align-items: center; gap: 6px; font-size: 11px; line-height: 16px; color: var(--dsw-alias-label-tertiary); }

.emdesk-btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 5px;
  height: 28px; padding: 0 11px; border-radius: var(--dsw-radius-sm, 8px);
  font-family: inherit; font-size: 12px; font-weight: 500; line-height: 18px; white-space: nowrap; cursor: pointer;
  color: var(--dsw-alias-label-primary);
  background: transparent;
  border: 0.5px solid var(--dsw-alias-border-l3, #0000001f);
  transition: background-color 120ms ease, border-color 120ms ease, opacity 120ms ease;
}
.emdesk-btn:disabled { opacity: 0.45; cursor: default; }
.emdesk-btn:focus-visible { outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #4176e6)); outline-offset: 1px; }
@media (hover: hover) {
  .emdesk-btn:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover, #2631480f); }
}
.emdesk-btn-small { height: 24px; padding: 0 9px; font-size: 11px; border-radius: 7px; }
.emdesk-btn-primary {
  color: var(--dsw-alias-label-primary-foreground, #fff);
  background: var(--dsw-alias-button-primary-fill, #1b1b1c);
  border-color: transparent;
}
@media (hover: hover) {
  .emdesk-btn-primary:hover:not(:disabled) { background: var(--dsw-alias-button-primary-hover, var(--dsw-alias-button-primary-fill, #1b1b1c)); }
}

/* ------------------------------ tool call row ----------------------------- */

.emdesk-toolrow {
  display: flex; flex-wrap: wrap; align-items: center; gap: 6px; min-height: 22px; padding: 1px 0;
  font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary);
}
.emdesk-toolrow-title { color: var(--dsw-alias-label-secondary); }
.emdesk-toolrow-target { color: var(--dsw-alias-label-tertiary); }
.emdesk-toolrow-error { color: var(--dsw-alias-state-error-primary, #ec1313); }
.emdesk-spinner {
  width: 11px; height: 11px; flex: none; border-radius: 999px;
  border: 1.5px solid var(--dsw-alias-border-l2, #0000001a); border-top-color: var(--dsw-alias-label-secondary);
  animation: emdesk-spin 0.8s linear infinite;
}
@keyframes emdesk-spin { to { transform: rotate(360deg); } }

/* ------------------------------ sidebar panel ----------------------------- */

.emdesk-panel {
  display: flex; flex-direction: column; gap: 10px; box-sizing: border-box;
  height: 100%; min-height: 0; overflow: hidden; padding: 14px 14px 0;
  color: var(--dsw-alias-label-primary);
  font-family: inherit; font-size: 13px; line-height: 20px;
}
.emdesk-panel-head { position: relative; display: flex; align-items: center; gap: 10px; min-width: 0; }
.emdesk-panel-titles { display: flex; flex-direction: column; gap: 1px; flex: 1 1 auto; min-width: 0; }
.emdesk-h2 { margin: 0; font-size: 15px; font-weight: 600; line-height: 22px; letter-spacing: -0.01em; }
.emdesk-sub { margin: 0; font-size: 11px; line-height: 16px; color: var(--dsw-alias-label-tertiary); }
.emdesk-iconbtn {
  display: inline-flex; align-items: center; justify-content: center; flex: none; width: 28px; height: 28px;
  padding: 0; border-radius: var(--dsw-radius-sm, 8px); cursor: pointer;
  color: var(--dsw-alias-label-secondary); background: transparent; border: 0.5px solid var(--dsw-alias-border-l2, #0000001a);
  transition: background-color 120ms ease, color 120ms ease;
}
.emdesk-iconbtn:focus-visible { outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #4176e6)); outline-offset: 1px; }
@media (hover: hover) {
  .emdesk-iconbtn:hover { background: var(--dsw-alias-interactive-bg-hover, #2631480f); color: var(--dsw-alias-label-primary); }
}
.emdesk-tabs {
  display: flex; gap: 2px; padding: 3px; border-radius: 10px; flex: none;
  background: color-mix(in srgb, var(--dsw-alias-label-primary) 5%, transparent);
}
.emdesk-tab {
  flex: 1 1 0; height: 26px; border: 0; border-radius: 8px; background: transparent;
  color: var(--dsw-alias-label-secondary); font-family: inherit; font-size: 12px; font-weight: 500; line-height: 18px;
  cursor: pointer; transition: background-color 120ms ease, color 120ms ease;
}
.emdesk-tab.is-active { background: var(--dsw-alias-bg-base, #fff); color: var(--dsw-alias-label-primary); box-shadow: var(--dsw-shadow-lv1, 0 1px 2px rgba(0,0,0,.06)); }
.emdesk-tab:focus-visible { outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #4176e6)); outline-offset: 1px; }
@media (hover: hover) {
  .emdesk-tab:not(.is-active):hover { color: var(--dsw-alias-label-primary); }
}
.emdesk-body { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; }
.emdesk-follow { display: flex; flex-direction: column; gap: 18px; flex: 1 1 auto; min-height: 0; overflow-y: auto; padding-bottom: 28px; }
.emdesk-panel-state { display: flex; align-items: center; gap: 8px; padding: 22px 4px; color: var(--dsw-alias-label-tertiary); font-size: 12px; }
.emdesk-section { display: flex; flex-direction: column; gap: 8px; }
.emdesk-sec-head { display: flex; align-items: center; gap: 6px; padding: 0 2px; }
.emdesk-sec-title { margin: 0; font-size: 12px; font-weight: 600; line-height: 18px; color: var(--dsw-alias-label-secondary); }
.emdesk-count {
  display: inline-flex; align-items: center; justify-content: center; min-width: 16px; height: 16px; padding: 0 4px;
  border-radius: 999px; font-size: 10px; font-weight: 600; line-height: 1;
  color: var(--dsw-alias-label-tertiary);
  background: color-mix(in srgb, var(--dsw-alias-label-primary) 6%, transparent);
  font-variant-numeric: tabular-nums;
}
.emdesk-group {
  list-style: none; display: flex; flex-direction: column; margin: 0; padding: 0; overflow: hidden;
  background: var(--dsw-alias-card-fill, var(--dsw-alias-bg-base, #fafafa));
  border: 0.5px solid var(--dsw-alias-border-l1, #0000000a);
  border-radius: var(--dsw-radius-md, 12px);
}
.emdesk-row { display: flex; align-items: flex-start; gap: 10px; padding: 10px 12px; min-width: 0; }
.emdesk-row + .emdesk-row { border-top: 0.5px solid var(--dsw-alias-border-l1, #0000000a); }
.emdesk-row-plain { align-items: center; }
.emdesk-avatar {
  display: inline-flex; align-items: center; justify-content: center; flex: none; width: 28px; height: 28px;
  border-radius: 999px; font-size: 12px; font-weight: 600; line-height: 1;
  color: var(--dsw-alias-link, var(--dsw-alias-state-business-primary, #4176e6));
  background: color-mix(in srgb, var(--dsw-alias-link, #4176e6) 12%, transparent);
}
.emdesk-row-main { display: flex; flex-direction: column; gap: 2px; flex: 1 1 auto; min-width: 0; }
.emdesk-row-top { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; min-width: 0; }
.emdesk-name { font-size: 13px; font-weight: 500; line-height: 20px; color: var(--dsw-alias-label-primary); overflow-wrap: anywhere; }
.emdesk-tag {
  display: inline-flex; align-items: center; height: 18px; padding: 0 6px; border-radius: 5px;
  font-size: 10px; font-weight: 500; line-height: 16px; letter-spacing: 0.01em;
  color: var(--dsw-alias-label-secondary);
  background: color-mix(in srgb, var(--dsw-alias-label-primary) 6%, transparent);
  white-space: nowrap;
}
.emdesk-tag-muted { color: var(--dsw-alias-label-tertiary); font-size: 11px; line-height: 16px; white-space: nowrap; }
.emdesk-row-sub { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; font-size: 11px; line-height: 16px; color: var(--dsw-alias-label-tertiary); min-width: 0; }
.emdesk-mono { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, monospace; font-size: 10.5px; letter-spacing: -0.01em; overflow-wrap: anywhere; }
.emdesk-sync { display: inline-flex; align-items: center; gap: 5px; white-space: nowrap; }
.emdesk-empty {
  margin: 0; padding: 12px; border-radius: var(--dsw-radius-md, 12px);
  font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary);
  border: 0.5px dashed var(--dsw-alias-border-l2, #0000001a);
}
.emdesk-emptycard {
  display: flex; flex-direction: column; gap: 4px; padding: 14px; border-radius: var(--dsw-radius-md, 12px);
  background: color-mix(in srgb, var(--dsw-alias-link, #4176e6) 7%, transparent);
}
.emdesk-empty-title { font-size: 13px; font-weight: 600; line-height: 20px; color: var(--dsw-alias-label-primary); }
.emdesk-empty-hint { margin: 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); }
.emdesk-style-text { font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.emdesk-banner {
  display: flex; align-items: flex-start; gap: 8px; padding: 10px 12px; border-radius: var(--dsw-radius-md, 12px);
  font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-primary);
}
.emdesk-banner-warn { background: var(--dsw-alias-state-warn-tertiary, #fef5e7); }
.emdesk-banner-danger { color: var(--dsw-alias-state-error-primary, #ec1313); background: color-mix(in srgb, var(--dsw-alias-state-error-primary, #ec1313) 9%, transparent); }
.emdesk-banner .emdesk-dot { margin-top: 6px; }
.emdesk-banner .emdesk-btn { margin-left: auto; flex: none; }
.emdesk-tip { margin: 2px 0 0; padding-top: 14px; border-top: 0.5px solid var(--dsw-alias-border-l1, #0000000a); font-size: 11px; line-height: 16px; color: var(--dsw-alias-label-tertiary); }

/* ----------------------------------- IM ----------------------------------- */

.emdesk-im { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; container-type: inline-size; }
.emdesk-im-panes { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; padding-bottom: 8px; }
.emdesk-im[data-chat-open="1"] .emdesk-im-listpane { display: none; }
.emdesk-im[data-chat-open="0"] .emdesk-im-chatpane { display: none; }
.emdesk-im-listpane { flex: 1 1 auto; min-height: 0; min-width: 0; display: flex; flex-direction: column; gap: 8px; }
.emdesk-im-chatpane { flex: 1 1 auto; min-height: 0; min-width: 0; display: flex; flex-direction: column; }
@container (min-width: 620px) {
  .emdesk-im[data-chat-open="1"] .emdesk-im-panes { display: grid; grid-template-columns: 216px minmax(0, 1fr); gap: 10px; }
  .emdesk-im[data-chat-open="1"] .emdesk-im-listpane { display: flex; }
  .emdesk-chat-back { display: none; }
}
.emdesk-im-tools { display: flex; flex-direction: column; gap: 6px; }
.emdesk-searchwrap {
  display: flex; align-items: center; gap: 6px; height: 32px; padding: 0 10px; box-sizing: border-box;
  border-radius: 9px; border: 0.5px solid var(--dsw-alias-border-l2, #0000001a);
  background: var(--dsw-alias-bg-base, #fff); color: var(--dsw-alias-label-tertiary);
  transition: border-color 120ms ease, box-shadow 120ms ease;
}
.emdesk-searchwrap:focus-within {
  border-color: var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #4176e6));
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsw-focus-ring-color, #4176e6) 16%, transparent);
}
.emdesk-search {
  flex: 1 1 auto; min-width: 0; border: 0; outline: none; background: transparent;
  color: var(--dsw-alias-label-primary); font-family: inherit; font-size: 12px; line-height: 18px;
}
.emdesk-search::placeholder { color: var(--dsw-alias-label-tertiary); }
.emdesk-filters { display: flex; gap: 4px; flex-wrap: wrap; }
.emdesk-filter {
  height: 24px; padding: 0 10px; border-radius: 999px; border: 0; background: transparent;
  color: var(--dsw-alias-label-tertiary); font-family: inherit; font-size: 11px; font-weight: 500; line-height: 16px; cursor: pointer;
  transition: background-color 120ms ease, color 120ms ease;
}
.emdesk-filter.is-active { background: color-mix(in srgb, var(--dsw-alias-label-primary) 8%, transparent); color: var(--dsw-alias-label-primary); }
.emdesk-filter:focus-visible { outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #4176e6)); outline-offset: 1px; }
@media (hover: hover) {
  .emdesk-filter:not(.is-active):hover { color: var(--dsw-alias-label-primary); background: var(--dsw-alias-interactive-bg-hover, #2631480f); }
}
.emdesk-session-list { list-style: none; margin: 0; padding: 0 0 8px; display: flex; flex-direction: column; gap: 2px; overflow-y: auto; flex: 1 1 auto; min-height: 0; }
.emdesk-session {
  display: flex; align-items: center; gap: 10px; width: 100%; box-sizing: border-box; padding: 8px;
  border: 0; border-radius: 11px; background: transparent; color: inherit; font-family: inherit; text-align: left; cursor: pointer;
  transition: background-color 120ms ease;
}
.emdesk-session:focus-visible { outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #4176e6)); outline-offset: -2px; }
@media (hover: hover) {
  .emdesk-session:hover { background: var(--dsw-alias-interactive-bg-hover, #2631480f); }
}
.emdesk-session.is-active { background: color-mix(in srgb, var(--dsw-alias-link, #4176e6) 10%, transparent); }
.emdesk-session-main { display: flex; flex-direction: column; gap: 2px; flex: 1 1 auto; min-width: 0; }
.emdesk-session-top { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; min-width: 0; }
.emdesk-session-name { font-size: 13px; font-weight: 500; line-height: 20px; color: var(--dsw-alias-label-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.emdesk-pin { flex: none; margin-left: 5px; font-size: 10px; font-weight: 500; color: var(--dsw-alias-label-tertiary); }
.emdesk-session-time { flex: none; font-size: 10px; line-height: 16px; color: var(--dsw-alias-label-tertiary); font-variant-numeric: tabular-nums; }
.emdesk-session-sub { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-width: 0; }
.emdesk-session-preview { flex: 1 1 auto; min-width: 0; font-size: 11px; line-height: 16px; color: var(--dsw-alias-label-tertiary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.emdesk-unread {
  display: inline-flex; align-items: center; justify-content: center; flex: none; min-width: 16px; height: 16px; padding: 0 4px;
  border-radius: 999px; font-size: 10px; font-weight: 600; line-height: 1;
  background: var(--dsw-alias-button-primary-fill, #1b1b1c); color: var(--dsw-alias-label-primary-foreground, #fff);
  font-variant-numeric: tabular-nums;
}
.emdesk-im-placeholder { flex: 1 1 auto; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; padding: 24px; color: var(--dsw-alias-label-tertiary); font-size: 12px; line-height: 18px; text-align: center; }
.emdesk-im-placeholder p { margin: 0; }
.emdesk-im-placeholder .emdesk-logo { opacity: 0.35; }

.emdesk-chat { position: relative; flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; gap: 8px; }
.emdesk-chat-head { display: flex; align-items: center; gap: 8px; padding: 2px 2px 8px; border-bottom: 0.5px solid var(--dsw-alias-border-l1, #0000000a); min-width: 0; }
.emdesk-chat-titles { display: flex; flex-direction: column; min-width: 0; flex: 1 1 auto; }
.emdesk-chat-name { font-size: 13px; font-weight: 600; line-height: 20px; color: var(--dsw-alias-label-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.emdesk-chat-meta { font-size: 10px; line-height: 16px; color: var(--dsw-alias-label-tertiary); }
.emdesk-msgs { flex: 1 1 auto; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 6px; padding: 6px 2px 8px; }
.emdesk-day { align-self: center; padding: 4px 0 2px; font-size: 10px; line-height: 16px; color: var(--dsw-alias-label-tertiary); }
.emdesk-msg { display: flex; flex-direction: column; gap: 2px; max-width: 86%; min-width: 0; }
.emdesk-msg-mine { align-self: flex-end; align-items: flex-end; }
.emdesk-msg-other { align-self: flex-start; align-items: flex-start; }
.emdesk-msg-sender { padding: 0 4px; font-size: 10px; line-height: 16px; color: var(--dsw-alias-label-tertiary); }
.emdesk-bubble {
  box-sizing: border-box; padding: 8px 11px; border-radius: 14px; white-space: pre-wrap; overflow-wrap: anywhere;
  font-size: var(--dsh-content-font-size, 14px); line-height: calc(22px + var(--dsh-content-font-delta, 0px));
}
.emdesk-msg-mine .emdesk-bubble { background: var(--dsw-alias-button-primary-fill, #1b1b1c); color: var(--dsw-alias-label-primary-foreground, #fff); border-bottom-right-radius: 4px; }
.emdesk-msg-other .emdesk-bubble { background: var(--dsw-alias-card-fill, #fafafa); color: var(--dsw-alias-label-primary); border: 0.5px solid var(--dsw-alias-border-l1, #0000000a); border-bottom-left-radius: 4px; }
.emdesk-loadmore-wrap { display: flex; justify-content: center; padding: 4px 0; }
.emdesk-loadmore {
  height: 24px; padding: 0 10px; border-radius: 999px; border: 0.5px dashed var(--dsw-alias-border-l2, #0000001a); background: transparent;
  color: var(--dsw-alias-label-tertiary); font-family: inherit; font-size: 11px; line-height: 16px; cursor: pointer;
}
.emdesk-loadmore:disabled { opacity: 0.55; cursor: default; }
.emdesk-loadmore:focus-visible { outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #4176e6)); outline-offset: 1px; }
@media (hover: hover) {
  .emdesk-loadmore:hover:not(:disabled) { color: var(--dsw-alias-label-primary); background: var(--dsw-alias-interactive-bg-hover, #2631480f); }
}
.emdesk-chat-empty { margin: 20px 0; text-align: center; color: var(--dsw-alias-label-tertiary); font-size: 12px; line-height: 18px; }
.emdesk-jump {
  position: absolute; right: 12px; bottom: 96px; height: 26px; padding: 0 10px; border-radius: 999px;
  border: 0.5px solid var(--dsw-alias-border-l2, #0000001a); background: var(--dsw-alias-bg-base, #fff);
  color: var(--dsw-alias-label-secondary); font-family: inherit; font-size: 11px; line-height: 16px; cursor: pointer;
  box-shadow: var(--dsw-shadow-lv1-blur, 0 4px 12px rgba(0,0,0,.05));
}
.emdesk-jump:focus-visible { outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #4176e6)); outline-offset: 1px; }
@media (hover: hover) {
  .emdesk-jump:hover { background: var(--dsw-alias-interactive-bg-hover, #2631480f); }
}
.emdesk-composer { display: flex; flex-direction: column; gap: 6px; padding-top: 8px; border-top: 0.5px solid var(--dsw-alias-border-l1, #0000000a); }
.emdesk-composer-row { display: flex; align-items: flex-end; gap: 8px; }
.emdesk-composer-input {
  flex: 1 1 auto; min-width: 0; box-sizing: border-box; resize: none; min-height: 36px; max-height: 120px; padding: 8px 11px;
  font-family: inherit; font-size: 13px; line-height: 20px; color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-base, #fff); border: 0.5px solid var(--dsw-alias-border-l2, #0000001a); border-radius: 12px;
  transition: border-color 120ms ease, box-shadow 120ms ease;
}
.emdesk-composer-input::placeholder { color: var(--dsw-alias-label-tertiary); }
.emdesk-composer-input:focus-visible {
  outline: none;
  border-color: var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #4176e6));
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsw-focus-ring-color, #4176e6) 18%, transparent);
}
.emdesk-composer-input:disabled { opacity: 0.7; }
.emdesk-sendbtn { height: 36px; padding: 0 14px; border-radius: 11px; flex: none; font-size: 12px; }
.emdesk-composer-hint { font-size: 10px; line-height: 16px; color: var(--dsw-alias-label-tertiary); padding-bottom: 8px; }

/* ------------------------------ media & composer --------------------------- */

.emdesk-attachments { display: flex; flex-direction: column; gap: 6px; max-width: 100%; }
.emdesk-msg-image { display: block; max-width: min(240px, 100%); max-height: 260px; border-radius: 12px; border: 0.5px solid var(--dsw-alias-border-l1, #0000000a); background: var(--dsw-alias-card-fill, #fafafa); object-fit: cover; }
.emdesk-media-loading { display: block; width: 160px; height: 110px; border-radius: 12px; background: color-mix(in srgb, var(--dsw-alias-label-primary) 6%, transparent); }
.emdesk-media-error { display: inline-flex; align-items: center; padding: 8px 10px; border-radius: 10px; font-size: 11px; color: var(--dsw-alias-label-tertiary); background: var(--dsw-alias-card-fill, #fafafa); border: 0.5px solid var(--dsw-alias-border-l1, #0000000a); }
.emdesk-filecard { display: flex; align-items: center; gap: 9px; max-width: 250px; padding: 9px 11px; border-radius: 12px; border: 0.5px solid var(--dsw-alias-border-l1, #0000000a); background: var(--dsw-alias-card-fill, #fafafa); color: var(--dsw-alias-label-primary); font-family: inherit; text-align: left; cursor: pointer; }
.emdesk-filecard:focus-visible { outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #4176e6)); outline-offset: 1px; }
@media (hover: hover) { .emdesk-filecard:hover { background: var(--dsw-alias-card-fill-hover, #f5f5f5); } }
.emdesk-filecard-main { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.emdesk-filecard-name { font-size: 12px; font-weight: 500; line-height: 18px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.emdesk-filecard-size { font-size: 10px; line-height: 16px; color: var(--dsw-alias-label-tertiary); }
.emdesk-msg-actions { display: flex; flex-wrap: wrap; gap: 2px; opacity: 0; transition: opacity 120ms ease; }
.emdesk-msg-mine .emdesk-msg-actions { align-self: flex-end; }
.emdesk-msg-other .emdesk-msg-actions { align-self: flex-start; }
.emdesk-msg:hover .emdesk-msg-actions, .emdesk-msg-actions:focus-within { opacity: 1; }
@media (hover: none) { .emdesk-msg-actions { opacity: 1; } }
.emdesk-msg-reply { display: inline-flex; align-items: center; gap: 3px; height: 20px; padding: 0 5px; border: 0; border-radius: 6px; background: transparent; color: var(--dsw-alias-label-tertiary); font-family: inherit; font-size: 10px; line-height: 16px; cursor: pointer; transition: background-color 120ms ease, color 120ms ease; }
.emdesk-msg-reply:focus-visible { outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #4176e6)); outline-offset: 1px; }
@media (hover: hover) { .emdesk-msg-reply:hover { background: var(--dsw-alias-interactive-bg-hover, #2631480f); color: var(--dsw-alias-label-secondary); } }
.emdesk-recallbar { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; padding: 6px 8px; border-radius: 9px; background: var(--dsw-alias-state-warn-tertiary, #fef5e7); font-size: 11px; line-height: 16px; color: var(--dsw-alias-label-secondary); }
.emdesk-msg-mine .emdesk-recallbar { align-self: flex-end; }
.emdesk-replybar { display: flex; align-items: center; gap: 6px; padding: 6px 8px; border-radius: 9px; background: color-mix(in srgb, var(--dsw-alias-link, #4176e6) 8%, transparent); color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 16px; }
.emdesk-replybar-text { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.emdesk-iconbtn-xs { width: 20px; height: 20px; border-radius: 6px; border: 0; }
.emdesk-attachchip { display: flex; align-items: center; gap: 6px; align-self: flex-start; max-width: 100%; padding: 5px 8px; border-radius: 9px; background: var(--dsw-alias-card-fill, #fafafa); border: 0.5px solid var(--dsw-alias-border-l1, #0000000a); font-size: 11px; line-height: 16px; color: var(--dsw-alias-label-secondary); }
.emdesk-attachchip-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 220px; }
.emdesk-attachchip-size { color: var(--dsw-alias-label-tertiary); flex: none; }
.emdesk-composer { position: relative; }
.emdesk-composer-tools { display: flex; align-items: center; gap: 2px; flex: none; }
.emdesk-toolbtn { display: inline-flex; align-items: center; justify-content: center; width: 30px; height: 36px; padding: 0; border: 0; border-radius: 9px; background: transparent; color: var(--dsw-alias-label-secondary); cursor: pointer; transition: background-color 120ms ease, color 120ms ease; }
.emdesk-toolbtn:disabled { opacity: 0.4; cursor: default; }
.emdesk-toolbtn:focus-visible { outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #4176e6)); outline-offset: 1px; }
@media (hover: hover) { .emdesk-toolbtn:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover, #2631480f); color: var(--dsw-alias-label-primary); } }
.emdesk-mentions { position: absolute; left: 0; right: 0; bottom: calc(100% + 6px); z-index: 5; display: flex; flex-direction: column; gap: 6px; padding: 8px; max-height: 260px; overflow: hidden; border-radius: 12px; border: 0.5px solid var(--dsw-alias-border-l3, #0000001f); background: var(--dsw-alias-bg-base, #fff); box-shadow: var(--dsw-shadow-lv2, 0 4px 12px rgba(0,0,0,.08)); }
.emdesk-mentions-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 11px; line-height: 16px; color: var(--dsw-alias-label-secondary); }
.emdesk-mentions-search { height: 28px; box-sizing: border-box; width: 100%; padding: 0 9px; border-radius: 8px; border: 0.5px solid var(--dsw-alias-border-l2, #0000001a); background: var(--dsw-alias-bg-base, #fff); color: var(--dsw-alias-label-primary); font-family: inherit; font-size: 12px; outline: none; }
.emdesk-mentions-search:focus-visible { border-color: var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #4176e6)); box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsw-focus-ring-color, #4176e6) 16%, transparent); }
.emdesk-mentions-list { list-style: none; margin: 0; padding: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 1px; }
.emdesk-mention-item { display: flex; align-items: center; gap: 8px; width: 100%; padding: 6px 7px; border: 0; border-radius: 8px; background: transparent; color: inherit; font-family: inherit; text-align: left; cursor: pointer; }
.emdesk-mention-item:focus-visible { outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #4176e6)); outline-offset: -2px; }
@media (hover: hover) { .emdesk-mention-item:hover { background: var(--dsw-alias-interactive-bg-hover, #2631480f); } }
.emdesk-mention-name { font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.emdesk-att-plain { font-size: 12px; color: var(--dsw-alias-label-secondary); }

/* ------------------------------ search & AI ------------------------------- */

.emdesk-filter-toggles { display: inline-flex; gap: 4px; margin-left: auto; }
.emdesk-filter-toggle { border: 0.5px solid var(--dsw-alias-border-l2, #0000001a); }
.emdesk-search-results-wrap { flex: 1 1 auto; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 6px; padding-bottom: 8px; }
.emdesk-search-state { display: flex; align-items: center; gap: 6px; margin: 0; padding: 10px 2px; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary); }
.emdesk-search-results { list-style: none; display: flex; flex-direction: column; gap: 2px; margin: 0; padding: 0; }
.emdesk-result { display: flex; flex-direction: column; gap: 3px; width: 100%; box-sizing: border-box; padding: 8px 9px; border: 0; border-radius: 11px; background: transparent; color: inherit; font-family: inherit; text-align: left; cursor: pointer; transition: background-color 120ms ease; }
.emdesk-result:focus-visible { outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #4176e6)); outline-offset: -2px; }
@media (hover: hover) { .emdesk-result:hover { background: var(--dsw-alias-interactive-bg-hover, #2631480f); } }
.emdesk-result-top { display: flex; align-items: baseline; gap: 6px; min-width: 0; }
.emdesk-result-chat { font-size: 12px; font-weight: 500; line-height: 18px; color: var(--dsw-alias-label-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.emdesk-result-time { flex: none; margin-left: auto; font-size: 10px; line-height: 16px; color: var(--dsw-alias-label-tertiary); }
.emdesk-result-sub { display: flex; gap: 5px; min-width: 0; font-size: 11px; line-height: 16px; color: var(--dsw-alias-label-secondary); }
.emdesk-result-sender { flex: none; color: var(--dsw-alias-label-tertiary); }
.emdesk-result-content { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.emdesk-msg.is-focused .emdesk-bubble,
.emdesk-msg.is-focused .emdesk-msg-image { box-shadow: 0 0 0 2px color-mix(in srgb, var(--dsw-alias-link, #4176e6) 55%, transparent); }
.emdesk-chat-head { position: relative; }
.emdesk-ai-btn { margin-left: auto; }
.emdesk-members-btn { margin-left: auto; }
.emdesk-members-btn + .emdesk-ai-btn { margin-left: 0; }
.emdesk-head-actions { display: flex; align-items: center; gap: 4px; margin-left: auto; flex: none; }
.emdesk-head-actions .emdesk-members-btn, .emdesk-head-actions .emdesk-ai-btn { margin-left: 0; }
.emdesk-chat.is-selecting .emdesk-msg-actions { opacity: 1; }
.emdesk-msg-select { border: 0.5px solid var(--dsw-alias-border-l2, #0000001a); }
.emdesk-msg-select.is-selected { color: var(--dsw-alias-label-primary); border-color: var(--dsw-alias-state-business-primary, #4176e6); background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #4176e6) 10%, transparent); }
.emdesk-selectbar { display: flex; align-items: center; gap: 6px; padding: 6px 8px; border-radius: 10px; background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #4176e6) 8%, transparent); }
.emdesk-selectbar-count { margin-right: auto; font-size: 11px; line-height: 16px; color: var(--dsw-alias-label-secondary); }
.emdesk-ai-menu { position: absolute; right: 0; top: calc(100% + 4px); z-index: 6; display: flex; flex-direction: column; gap: 2px; width: 240px; max-width: calc(100vw - 32px); max-height: 440px; overflow-y: auto; padding: 6px; border-radius: 12px; border: 0.5px solid var(--dsw-alias-border-l3, #0000001f); background: var(--dsw-alias-bg-base, #fff); box-shadow: var(--dsw-shadow-lv2, 0 4px 12px rgba(0,0,0,.08)); }
.emdesk-ai-target { display: flex; align-items: center; justify-content: space-between; gap: 8px; width: 100%; box-sizing: border-box; padding: 6px 8px; border: 0.5px solid var(--dsw-alias-border-l2, #0000001a); border-radius: 8px; background: transparent; color: var(--dsw-alias-label-primary); font-family: inherit; font-size: 11px; font-weight: 500; line-height: 16px; text-align: left; cursor: pointer; }
.emdesk-ai-target:focus-visible { outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #4176e6)); outline-offset: 1px; }
@media (hover: hover) { .emdesk-ai-target:hover { background: var(--dsw-alias-interactive-bg-hover, #2631480f); } }
.emdesk-dspicker { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.emdesk-dsp-searchwrap { display: flex; align-items: center; gap: 5px; height: 28px; padding: 0 8px; box-sizing: border-box; border-radius: 8px; border: 0.5px solid var(--dsw-alias-border-l2, #0000001a); color: var(--dsw-alias-label-tertiary); }
.emdesk-dsp-search { flex: 1 1 auto; min-width: 0; border: 0; outline: none; background: transparent; color: var(--dsw-alias-label-primary); font-family: inherit; font-size: 11px; line-height: 16px; }
.emdesk-dsp-list { display: flex; flex-direction: column; gap: 1px; max-height: 200px; overflow-y: auto; }
.emdesk-dsp-item { display: flex; align-items: center; gap: 6px; width: 100%; padding: 6px 8px; border: 0; border-radius: 8px; background: transparent; color: inherit; font-family: inherit; text-align: left; cursor: pointer; }
.emdesk-dsp-item.is-active { background: color-mix(in srgb, var(--dsw-alias-label-primary) 8%, transparent); }
.emdesk-dsp-item:focus-visible { outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #4176e6)); outline-offset: -2px; }
@media (hover: hover) { .emdesk-dsp-item:hover { background: var(--dsw-alias-interactive-bg-hover, #2631480f); } }
.emdesk-dsp-name { flex: 1 1 auto; min-width: 0; font-size: 12px; line-height: 17px; color: var(--dsw-alias-label-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.emdesk-dsp-meta { flex: none; max-width: 45%; font-size: 10px; line-height: 15px; color: var(--dsw-alias-label-tertiary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.emdesk-dsp-sep { padding: 4px 6px 2px; font-size: 10px; line-height: 15px; color: var(--dsw-alias-label-tertiary); }
.emdesk-dsp-empty { margin: 0; padding: 6px 8px; font-size: 11px; color: var(--dsw-alias-label-tertiary); }
.emdesk-ai-item { display: flex; flex-direction: column; align-items: flex-start; width: 100%; padding: 7px 9px; border: 0; border-radius: 8px; background: transparent; color: var(--dsw-alias-label-primary); font-family: inherit; font-size: 12px; font-weight: 500; line-height: 18px; text-align: left; cursor: pointer; }
.emdesk-ai-item:focus-visible { outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #4176e6)); outline-offset: -2px; }
@media (hover: hover) { .emdesk-ai-item:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover, #2631480f); } }
.emdesk-ai-item:disabled { opacity: 0.5; cursor: default; }
.emdesk-ai-hint { padding: 4px 9px 2px; font-size: 10px; line-height: 16px; color: var(--dsw-alias-label-tertiary); }
.emdesk-ai-notice { padding: 6px 9px; border-radius: 9px; background: color-mix(in srgb, var(--dsw-alias-link, #4176e6) 8%, transparent); color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 16px; }

/* ---------------------------------- work ----------------------------------- */

.emdesk-work-panel { max-height: 82%; overflow-y: auto; }
.emdesk-work-summary { margin: 0; font-size: 11px; line-height: 16px; color: var(--dsw-alias-label-secondary); }
.emdesk-work-preview { margin: 0; padding: 6px 8px; border-radius: 8px; background: color-mix(in srgb, var(--dsw-alias-label-primary) 4%, transparent); font-size: 11px; line-height: 16px; color: var(--dsw-alias-label-secondary); max-height: 58px; overflow: hidden; white-space: pre-wrap; overflow-wrap: anywhere; }
.emdesk-work-checks { display: flex; flex-direction: column; gap: 4px; }
.emdesk-work-check { display: flex; align-items: center; gap: 6px; font-size: 11px; line-height: 17px; color: var(--dsw-alias-label-primary); cursor: pointer; }
.emdesk-work-check input { margin: 0; }
.emdesk-work-actions { display: flex; justify-content: flex-end; gap: 6px; margin-top: 2px; }

/* -------------------------------- alerts ---------------------------------- */

.emdesk-bell { position: relative; flex: none; }
.emdesk-bell-badge { position: absolute; top: -4px; right: -4px; min-width: 14px; height: 14px; padding: 0 3px; box-sizing: border-box; border-radius: 999px; background: var(--dsw-alias-state-danger, #c73e3e); color: #fff; font-size: 9px; line-height: 14px; text-align: center; font-weight: 600; }
.emdesk-notify-panel { position: absolute; right: 0; top: calc(100% + 4px); z-index: 20; width: min(300px, calc(100vw - 24px)); max-height: 430px; display: flex; flex-direction: column; gap: 8px; padding: 10px; box-sizing: border-box; border-radius: 12px; border: 0.5px solid var(--dsw-alias-border-l3, #0000001f); background: var(--dsw-alias-bg-base, #fff); box-shadow: var(--dsw-shadow-lv2, 0 4px 12px rgba(0,0,0,.08)); }
.emdesk-notify-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 12px; font-weight: 600; color: var(--dsw-alias-label-primary); }
.emdesk-notify-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.emdesk-notify-toggle { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-primary); cursor: pointer; }
.emdesk-notify-actions { display: flex; justify-content: flex-end; }
.emdesk-notify-list { list-style: none; margin: 0; padding: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 2px; min-height: 0; flex: 1 1 auto; }
.emdesk-notify-item { display: flex; flex-direction: column; gap: 2px; width: 100%; box-sizing: border-box; padding: 7px 8px; border: 0; border-radius: 8px; background: transparent; color: inherit; font-family: inherit; text-align: left; cursor: pointer; }
.emdesk-notify-itemrow { display: flex; align-items: stretch; gap: 2px; border-radius: 8px; }
.emdesk-notify-itemrow.is-unread { background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #4176e6) 6%, transparent); }
.emdesk-notify-item { flex: 1 1 auto; min-width: 0; }
.emdesk-notify-agent { flex: none; width: 26px; border: 0; border-radius: 8px; background: transparent; color: var(--dsw-alias-label-tertiary); cursor: pointer; display: inline-flex; align-items: center; justify-content: center; }
.emdesk-notify-agent:focus-visible { outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #4176e6)); outline-offset: -2px; }
@media (hover: hover) { .emdesk-notify-agent:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover, #2631480f); color: var(--dsw-alias-label-primary); } }
.emdesk-notify-agent:disabled { opacity: 0.5; cursor: default; }
.emdesk-notify-item:focus-visible { outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #4176e6)); outline-offset: -2px; }
@media (hover: hover) { .emdesk-notify-item:hover { background: var(--dsw-alias-interactive-bg-hover, #2631480f); border-radius: 8px; } }
.emdesk-notify-item-top { display: flex; align-items: center; gap: 5px; min-width: 0; }
.emdesk-notify-name { font-size: 12px; font-weight: 500; line-height: 18px; color: var(--dsw-alias-label-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.emdesk-notify-mention { flex: none; padding: 0 5px; border-radius: 999px; background: color-mix(in srgb, var(--dsw-alias-state-danger, #c73e3e) 12%, transparent); color: var(--dsw-alias-state-danger, #c73e3e); font-size: 10px; line-height: 16px; font-weight: 500; }
.emdesk-notify-time { flex: none; margin-left: auto; font-size: 10px; line-height: 16px; color: var(--dsw-alias-label-tertiary); }
.emdesk-notify-preview { font-size: 11px; line-height: 16px; color: var(--dsw-alias-label-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

/* ------------------------------ forward & emoji ---------------------------- */

.emdesk-emoji-wrap { position: absolute; left: 0; bottom: calc(100% + 6px); z-index: 6; display: flex; flex-direction: column; gap: 6px; width: 268px; padding: 8px; border-radius: 12px; border: 0.5px solid var(--dsw-alias-border-l3, #0000001f); background: var(--dsw-alias-bg-base, #fff); box-shadow: var(--dsw-shadow-lv2, 0 4px 12px rgba(0,0,0,.08)); }
.emdesk-emoji-grid { display: grid; grid-template-columns: repeat(8, 1fr); gap: 2px; }
.emdesk-emoji-item { width: 28px; height: 28px; padding: 0; border: 0; border-radius: 8px; background: transparent; font-size: 16px; line-height: 28px; cursor: pointer; }
.emdesk-emoji-item:focus-visible { outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #4176e6)); outline-offset: -2px; }
@media (hover: hover) { .emdesk-emoji-item:hover { background: var(--dsw-alias-interactive-bg-hover, #2631480f); } }
.emdesk-forward-panel, .emdesk-members-panel { position: absolute; top: 46px; right: 4px; left: 4px; z-index: 7; display: flex; flex-direction: column; gap: 6px; max-height: 68%; padding: 8px; overflow: hidden; border-radius: 12px; border: 0.5px solid var(--dsw-alias-border-l3, #0000001f); background: var(--dsw-alias-bg-base, #fff); box-shadow: var(--dsw-shadow-lv2, 0 4px 12px rgba(0,0,0,.08)); }
.emdesk-forward-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 11px; line-height: 16px; color: var(--dsw-alias-label-secondary); }
.emdesk-forward-list { list-style: none; margin: 0; padding: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 1px; }
.emdesk-forward-item { display: flex; align-items: center; gap: 8px; width: 100%; padding: 6px 7px; border: 0; border-radius: 8px; background: transparent; color: inherit; font-family: inherit; text-align: left; cursor: pointer; }
.emdesk-forward-item:focus-visible { outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #4176e6)); outline-offset: -2px; }
@media (hover: hover) { .emdesk-forward-item:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover, #2631480f); } }
.emdesk-forward-item:disabled { opacity: 0.5; cursor: default; }
.emdesk-forward-name { font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.emdesk-member-row { display: flex; align-items: center; gap: 8px; padding: 6px 7px; min-width: 0; }
.emdesk-member-meta { margin-left: auto; flex: none; font-size: 10px; line-height: 16px; color: var(--dsw-alias-label-tertiary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 45%; }
.emdesk-result-person .emdesk-result-top { align-items: center; gap: 8px; }
.emdesk-result-tag { flex: none; padding: 0 6px; border-radius: 999px; background: color-mix(in srgb, var(--dsw-alias-label-primary) 6%, transparent); font-size: 10px; line-height: 16px; color: var(--dsw-alias-label-tertiary); }
.emdesk-result-avatar { flex: none; }
.emdesk-person-main { display: flex; flex-direction: column; min-width: 0; gap: 2px; }
.emdesk-row-actions { display: inline-flex; align-items: center; gap: 4px; margin-left: auto; flex: none; }
.emdesk-row-actions .emdesk-btn { height: 22px; padding: 0 7px; font-size: 10px; border-radius: 6px; }

/* ---------------------------------- flows ---------------------------------- */

.emdesk-flows { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; gap: 8px; }
.emdesk-flow-tools { display: flex; flex-direction: column; gap: 6px; }
.emdesk-flow-kinds { display: flex; gap: 4px; flex-wrap: wrap; }
.emdesk-flow-list { list-style: none; margin: 0; padding: 0 0 8px; display: flex; flex-direction: column; gap: 4px; overflow-y: auto; flex: 1 1 auto; min-height: 0; }
.emdesk-flow-row { display: flex; flex-direction: column; gap: 3px; width: 100%; box-sizing: border-box; padding: 8px 9px; border: 0; border-radius: 11px; background: transparent; color: inherit; font-family: inherit; text-align: left; cursor: pointer; transition: background-color 120ms ease; }
.emdesk-flow-row:focus-visible { outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #4176e6)); outline-offset: -2px; }
@media (hover: hover) { .emdesk-flow-row:hover { background: var(--dsw-alias-interactive-bg-hover, #2631480f); } }
.emdesk-flow-title { font-size: 12px; font-weight: 500; line-height: 18px; color: var(--dsw-alias-label-primary); overflow-wrap: anywhere; }
.emdesk-flow-meta { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font-size: 10px; line-height: 16px; color: var(--dsw-alias-label-tertiary); }
.emdesk-flow-node { padding: 0 6px; border-radius: 999px; background: color-mix(in srgb, var(--dsw-alias-label-primary) 6%, transparent); color: var(--dsw-alias-label-secondary); }
.emdesk-flow-overdue { color: var(--dsw-alias-state-danger, #c73e3e); font-weight: 500; }
.emdesk-flow-pager { display: flex; align-items: center; gap: 6px; justify-content: center; padding-bottom: 4px; }
.emdesk-flow-detail { display: flex; flex-direction: column; gap: 10px; overflow-y: auto; flex: 1 1 auto; min-height: 0; }
.emdesk-flow-detailcard { padding: 12px; border-radius: 12px; border: 0.5px solid var(--dsw-alias-border-l2, #0000001a); background: var(--dsw-alias-bg-base, #fff); display: flex; flex-direction: column; gap: 10px; }
.emdesk-flow-title-lg { font-size: 14px; font-weight: 600; line-height: 20px; color: var(--dsw-alias-label-primary); overflow-wrap: anywhere; }
.emdesk-kv { display: flex; gap: 8px; font-size: 12px; line-height: 18px; }
.emdesk-kv-key { flex: none; width: 64px; color: var(--dsw-alias-label-tertiary); }
.emdesk-kv-val { flex: 1 1 auto; min-width: 0; color: var(--dsw-alias-label-primary); overflow-wrap: anywhere; }
.emdesk-flow-hint { margin: 0; font-size: 11px; line-height: 16px; color: var(--dsw-alias-label-tertiary); }
.emdesk-flow-actions { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
.emdesk-flow-pill { display: inline-flex; align-items: center; gap: 4px; padding: 1px 8px; border-radius: 999px; background: color-mix(in srgb, var(--dsw-alias-label-primary) 6%, transparent); font-size: 11px; line-height: 18px; color: var(--dsw-alias-label-secondary); }

/* ---------------------------------- hours ---------------------------------- */

.emdesk-hours { display: flex; flex-direction: column; gap: 8px; min-height: 0; }
.emdesk-hours.is-panel { flex: 1 1 auto; overflow-y: auto; padding-bottom: 8px; }
.emdesk-hours.is-page { max-width: 760px; margin: 0 auto; gap: 12px; }
.emdesk-hours-page { height: 100%; overflow-y: auto; padding: 22px 24px 48px; box-sizing: border-box; background: var(--dsw-alias-bg-base, #fff); color: var(--dsw-alias-label-primary); }
.emdesk-hours-head h1 { margin: 0 0 4px; font-size: 18px; line-height: 26px; font-weight: 600; }
.emdesk-hours-head p { margin: 0 0 6px; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); }
.emdesk-hours-summary { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.emdesk-hours-stat { display: flex; align-items: baseline; gap: 4px; padding: 6px 10px; border-radius: 10px; background: color-mix(in srgb, var(--dsw-alias-label-primary) 5%, transparent); }
.emdesk-hours-stat-label { font-size: 10px; line-height: 15px; color: var(--dsw-alias-label-tertiary); }
.emdesk-hours-stat-value { font-size: 15px; line-height: 20px; font-weight: 600; color: var(--dsw-alias-label-primary); }
.emdesk-hours-stat-unit { font-size: 10px; line-height: 15px; color: var(--dsw-alias-label-tertiary); }
.emdesk-hours-summary .emdesk-btn { margin-left: auto; }
.emdesk-hours-toolbar { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.emdesk-hours-month { font-size: 12px; font-weight: 600; line-height: 18px; min-width: 58px; text-align: center; }
.emdesk-hours-count { margin-left: auto; font-size: 10px; line-height: 15px; color: var(--dsw-alias-label-tertiary); }
.emdesk-hours-form { display: flex; flex-direction: column; gap: 8px; padding: 10px; border-radius: 12px; border: 0.5px solid var(--dsw-alias-border-l2, #0000001a); background: color-mix(in srgb, var(--dsw-alias-label-primary) 2%, transparent); }
.emdesk-hours-form-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 12px; line-height: 18px; }
.emdesk-hours-field { display: flex; flex-direction: column; gap: 3px; font-size: 11px; line-height: 16px; color: var(--dsw-alias-label-secondary); }
.emdesk-hours-input { width: 100%; box-sizing: border-box; padding: 6px 8px; border-radius: 8px; border: 0.5px solid var(--dsw-alias-border-l2, #0000001a); background: var(--dsw-alias-bg-base, #fff); color: var(--dsw-alias-label-primary); font-family: inherit; font-size: 12px; line-height: 18px; outline: none; }
.emdesk-hours-input:focus-visible { border-color: var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #4176e6)); box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsw-focus-ring-color, #4176e6) 16%, transparent); }
textarea.emdesk-hours-input { resize: vertical; min-height: 54px; }
.emdesk-hours-form-actions { display: flex; gap: 6px; justify-content: flex-end; }
.emdesk-hours-day { display: flex; flex-direction: column; gap: 4px; }
.emdesk-hours-day-head { display: flex; align-items: baseline; gap: 8px; padding: 4px 2px 0; }
.emdesk-hours-day-date { font-size: 11px; font-weight: 600; line-height: 16px; color: var(--dsw-alias-label-secondary); }
.emdesk-hours-day-total { margin-left: auto; font-size: 10px; line-height: 15px; color: var(--dsw-alias-label-tertiary); }
.emdesk-hours-entry { display: flex; flex-direction: column; gap: 4px; padding: 8px 9px; border-radius: 10px; border: 0.5px solid var(--dsw-alias-border-l1, #0000000a); background: var(--dsw-alias-bg-base, #fff); }
.emdesk-hours-entry-top { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.emdesk-hours-requester { font-size: 12px; font-weight: 600; line-height: 18px; color: var(--dsw-alias-label-primary); }
.emdesk-hours-hours { margin-left: auto; font-size: 12px; font-weight: 600; line-height: 18px; color: var(--dsw-alias-label-primary); }
.emdesk-hours-actions { display: inline-flex; gap: 3px; }
.emdesk-hours-summary-text { margin: 0; font-size: 11px; line-height: 17px; color: var(--dsw-alias-label-secondary); white-space: pre-wrap; overflow-wrap: anywhere; }
.emdesk-hours-notice { margin: 0; padding: 4px 8px; border-radius: 8px; background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #4176e6) 8%, transparent); font-size: 11px; line-height: 16px; color: var(--dsw-alias-label-secondary); }
.emdesk-hours .emdesk-recallbar { flex-wrap: wrap; }

/* ------------------------------ notice thread ----------------------------- */

.emdesk-avatar-notice { color: var(--dsw-alias-state-warn-label, #dd8629); background: var(--dsw-alias-state-warn-tertiary, #fef5e7); }
.emdesk-notice-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 10px; padding: 4px 2px 16px; }
.emdesk-notice-card {
  display: flex; flex-direction: column; gap: 6px; padding: 12px 14px; border-radius: var(--dsw-radius-md, 12px);
  background: var(--dsw-alias-card-fill, #fafafa); border: 0.5px solid var(--dsw-alias-border-l1, #0000000a);
}
.emdesk-notice-from { font-size: 11px; line-height: 16px; color: var(--dsw-alias-label-tertiary); }
.emdesk-notice-text {
  font-size: var(--dsh-content-font-size, 14px); line-height: calc(22px + var(--dsh-content-font-delta, 0px));
  color: var(--dsw-alias-label-primary); white-space: pre-wrap; overflow-wrap: anywhere;
}
.emdesk-notice-hint {
  margin: 0; padding: 10px 12px; border-radius: var(--dsw-radius-md, 12px);
  font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary);
  background: color-mix(in srgb, var(--dsw-alias-label-primary) 5%, transparent);
}

/* ------------------------------- guide entry ------------------------------ */

.emdesk-guide-entry {
  display: flex; align-items: center; gap: 12px; box-sizing: border-box; width: 100%; min-height: 56px;
  padding: 12px 16px; text-align: left; font-family: inherit; cursor: pointer;
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-layer-1, #fff);
  border: 0.5px solid var(--dsw-alias-border-l3, #0000001f);
  border-radius: var(--dsw-radius-lg, 16px);
  transition: background-color 120ms ease, border-color 120ms ease;
}
.emdesk-guide-entry:focus-visible { outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #4176e6)); outline-offset: 1px; }
@media (hover: hover) {
  .emdesk-guide-entry:hover { background: var(--dsw-alias-interactive-bg-hover, #2631480f); }
}
.emdesk-guide-icon { display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; flex: none; border-radius: 9px; overflow: hidden; }
.emdesk-guide-text { display: flex; flex: 1 1 auto; flex-direction: column; gap: 1px; min-width: 0; }
.emdesk-guide-title { font-size: 13px; font-weight: 500; line-height: 20px; }
.emdesk-guide-desc { color: var(--dsw-alias-label-tertiary); font-size: 11px; line-height: 16px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

@media (prefers-reduced-motion: reduce) {
  .emdesk-spinner { animation: none; }
  .emdesk-btn, .emdesk-textarea, .emdesk-iconbtn, .emdesk-guide-entry, .emdesk-tab, .emdesk-filter, .emdesk-session, .emdesk-searchwrap, .emdesk-composer-input { transition: none; }
}
`

function injectStyle() {
  if (typeof document === 'undefined') return () => {}
  const existing = document.querySelector('style[data-dsh-emobile-desk-style]')
  if (existing) existing.remove()
  const style = document.createElement('style')
  style.setAttribute('data-dsh-emobile-desk-style', '')
  style.textContent = CSS
  document.head.appendChild(style)
  return () => { style.remove() }
}

/* ------------------------------- reply card ------------------------------- */

function ReplyCard({ draft, t }) {
  const [edits, setEdits] = useState({})
  const [notice, setNotice] = useState(null)
  const [busy, setBusy] = useState(false)
  const [saving, setSaving] = useState(false)
  const draftRef = useRef(draft)
  draftRef.current = draft
  const editsRef = useRef(edits)
  editsRef.current = edits

  const flushNow = useCallback(async () => {
    const current = draftRef.current
    const cur = editsRef.current
    if (!current) return true
    const items = []
    for (const item of current.items) {
      if (item.status === 'sent' || item.uncertain) continue
      const value = cur[item.id]
      if (value !== undefined && value !== item.text) items.push({ id: item.id, text: value })
    }
    if (!items.length) return true
    setSaving(true)
    try {
      const res = await apiPost('/draft/update', { draftId: current.id, items })
      const persisted = new Map(((res.draft && res.draft.items) || []).map((entry) => [entry.id, entry.text]))
      setEdits((prev) => {
        const next = { ...prev }
        for (const [id, value] of Object.entries(prev)) {
          if (persisted.get(id) === value) delete next[id]
        }
        return next
      })
      await refreshState().catch(() => {})
      return true
    } catch (error) {
      setNotice({ tone: 'danger', text: String(error && error.message ? error.message : error) })
      return false
    } finally {
      setSaving(false)
    }
  }, [])

  useEffect(() => {
    const hasDirty = draft.items.some((item) => item.status !== 'sent' && !item.uncertain && edits[item.id] !== undefined && edits[item.id] !== item.text)
    if (!hasDirty) return undefined
    const timer = setTimeout(() => { void flushNow() }, 900)
    return () => clearTimeout(timer)
  }, [edits, draft, flushNow])

  const onSend = async () => {
    if (busy) return
    setBusy(true)
    setNotice(null)
    try {
      const saved = await flushNow()
      if (!saved) { setBusy(false); return }
      const current = draftRef.current
      const items = []
      for (const item of current.items) {
        if (item.status === 'sent' || item.uncertain) continue
        const value = editsRef.current[item.id] !== undefined ? editsRef.current[item.id] : item.text
        items.push({ id: item.id, text: value })
      }
      const res = await apiPost('/draft/send', { draftId: current.id, items })
      setEdits({})
      await refreshState().catch(() => {})
      const after = (res.draft && res.draft.items) || []
      const bad = after.find((entry) => entry.status === 'failed')
      if (bad) {
        setNotice(bad.uncertain
          ? { tone: 'warn', text: t('card.uncertain') }
          : { tone: 'danger', text: t('card.failedHint') + (bad.error || '') })
      } else {
        setNotice(null)
      }
    } catch (error) {
      setNotice({ tone: 'danger', text: String(error && error.message ? error.message : error) })
      void refreshState().catch(() => {})
    } finally {
      setBusy(false)
    }
  }

  const onMark = async (itemId, outcome) => {
    if (busy) return
    setBusy(true)
    setNotice(null)
    try {
      await apiPost('/draft/mark', { draftId: draft.id, itemId, outcome })
      await refreshState().catch(() => {})
    } catch (error) {
      setNotice({ tone: 'danger', text: String(error && error.message ? error.message : error) })
    } finally {
      setBusy(false)
    }
  }

  const items = draft.items || []
  const sentCount = items.filter((item) => item.status === 'sent').length
  const unresolved = items.filter((item) => item.status !== 'sent')
  const anyUncertain = items.some((item) => item.uncertain)
  const sendingState = busy || draft.state === 'sending' || items.some((item) => item.status === 'sending')
  const replaceable = draft.state === 'superseded'
  const allSent = draft.state === 'sent'
  const canSend = !busy && !replaceable && !allSent && !anyUncertain && !sendingState && unresolved.length > 0
  const tone = draftTone(draft.state)

  const metaParts = [draft.targetKind === 'group' ? t('kind.group') : t('kind.private')]
  if (draft.jiraKey) metaParts.push(draft.jiraKey)
  metaParts.push(items.length + ' ' + t('card.messagesSuffix'))

  return (
    <div className="emdesk-card" data-emdesk-reply-card={draft.id} data-state={draft.state}>
      <div className="emdesk-card-head">
        <span className="emdesk-tile"><DeskIcon size={17} /></span>
        <div className="emdesk-head-text">
          <div className="emdesk-head-title">
            <span>{t('card.title')}</span>
            <span className="emdesk-head-sep" aria-hidden="true">·</span>
            <span className="emdesk-target">{draft.targetName}</span>
          </div>
          <div className="emdesk-head-meta">
            {metaParts.map((part, index) => (
              <React.Fragment key={part + index}>
                {index > 0 ? <span aria-hidden="true">·</span> : null}
                <span>{part}</span>
              </React.Fragment>
            ))}
            {sentCount > 0 ? <span className="emdesk-head-chip">{t('card.sentShort') + ' ' + sentCount + '/' + items.length}</span> : null}
          </div>
        </div>
        <span className={'emdesk-pill emdesk-pill-' + tone}><i className={'emdesk-dot emdesk-dot-' + (tone === 'accent' ? 'accent' : tone === 'ok' ? 'ok' : tone === 'warn' ? 'warn' : 'muted')} aria-hidden="true" />{t('draft.' + draft.state)}</span>
      </div>
      {replaceable ? <div className="emdesk-mutedbox"><i className="emdesk-dot emdesk-dot-muted" aria-hidden="true" /><span>{t('card.superseded')}</span></div> : null}
      {draft.note ? <p className="emdesk-note">{draft.note}</p> : null}
      <ol className="emdesk-items">
        {items.map((item, index) => {
          const value = edits[item.id] !== undefined ? edits[item.id] : item.text
          const locked = sendingState || replaceable || item.status === 'sent' || item.uncertain
          return (
            <li key={item.id} className="emdesk-item" data-status={item.status} data-uncertain={item.uncertain ? '1' : undefined}>
              <div className="emdesk-item-head">
                <span className="emdesk-item-no">{index + 1}</span>
                <span className="emdesk-item-status">
                  {item.status === 'sending'
                    ? <span className="emdesk-spinner" aria-hidden="true" />
                    : <i className={itemDot(item)} aria-hidden="true" />}
                  {itemLabel(item, t)}
                </span>
              </div>
              {item.status === 'sent'
                ? <p className="emdesk-item-text">{item.text}</p>
                : (
                  <textarea
                    className="emdesk-textarea"
                    aria-label={t('card.itemLabel') + ' ' + (index + 1)}
                    value={value}
                    rows={Math.min(8, Math.max(2, Math.ceil(value.length / 32)))}
                    disabled={locked}
                    spellCheck={false}
                    onChange={(event) => {
                      const next = event.target.value
                      if (notice) setNotice(null)
                      setEdits((prev) => ({ ...prev, [item.id]: next }))
                    }}
                    onBlur={() => { void flushNow() }}
                  />
                )}
              {item.error && !item.uncertain ? <div className="emdesk-item-error" role="alert">{item.error}</div> : null}
              {item.uncertain ? (
                <div className="emdesk-uncertain" role="alert">
                  <span>{t('card.uncertain')}</span>
                  <span className="emdesk-uncertain-actions">
                    <button type="button" className="emdesk-btn emdesk-btn-small emdesk-btn-primary" disabled={busy} onClick={() => { void onMark(item.id, 'sent') }}>{t('card.confirmSent')}</button>
                    <button type="button" className="emdesk-btn emdesk-btn-small" disabled={busy} onClick={() => { void onMark(item.id, 'failed') }}>{t('card.confirmFailed')}</button>
                  </span>
                </div>
              ) : null}
            </li>
          )
        })}
      </ol>
      <div className="emdesk-card-foot">
        <div className="emdesk-foot-left">
          {notice
            ? <span className={'emdesk-notice emdesk-notice-' + notice.tone} role={notice.tone === 'danger' ? 'alert' : 'status'}><i className={'emdesk-dot ' + (notice.tone === 'danger' ? 'emdesk-dot-danger' : notice.tone === 'warn' ? 'emdesk-dot-warn' : 'emdesk-dot-muted')} aria-hidden="true" /><span>{notice.text}</span></span>
            : saving
              ? <span className="emdesk-saving" role="status"><span className="emdesk-spinner" aria-hidden="true" />{t('card.saving')}</span>
              : allSent
                ? <span className="emdesk-done" role="status"><i className="emdesk-dot emdesk-dot-ok" aria-hidden="true" />{t('card.allSent')}</span>
                : replaceable ? null : <span className="emdesk-foot-hint">{t('card.note')}</span>}
        </div>
        {canSend ? (
          <button type="button" className="emdesk-btn emdesk-btn-primary" disabled={busy} onClick={() => { void onSend() }}>
            {busy ? t('card.sendBusy') : (t('card.send') + ' (' + unresolved.length + ')')}
          </button>
        ) : null}
      </div>
    </div>
  )
}

function parseDraftMeta(block) {
  let meta = block && block.meta && typeof block.meta === 'object' ? block.meta : null
  if (!meta || typeof meta.draftId !== 'string') {
    const content = block && Array.isArray(block.content) ? block.content : []
    const text = content.map((part) => (part && part.type === 'text' && typeof part.text === 'string' ? part.text : '')).join('')
    try {
      const parsed = JSON.parse(text)
      if (parsed && typeof parsed.draftId === 'string') meta = parsed
    } catch (error) { /* ignore */ }
  }
  return meta
}

function ReplyToolRow(props) {
  const { phase, t } = props
  if (phase === 'preparing') {
    return <div className="emdesk-toolrow"><span className="emdesk-spinner" aria-hidden="true" /><span>{t('row.preparing')}</span></div>
  }
  if (phase === 'start') {
    return <div className="emdesk-toolrow"><span className="emdesk-spinner" aria-hidden="true" /><span>{t('row.running')}</span></div>
  }
  const block = props.block
  if (block && block.isError) {
    return <div className="emdesk-toolrow emdesk-toolrow-error" role="alert"><span>{t('row.error')}</span></div>
  }
  const meta = parseDraftMeta(block)
  const targetName = meta && typeof meta.targetName === 'string' ? meta.targetName : ''
  return (
    <div className="emdesk-toolrow">
      <span className="emdesk-toolrow-title">{t('row.ready')}</span>
      {targetName ? <span className="emdesk-toolrow-target">· {targetName}</span> : null}
    </div>
  )
}

function DeskTurnTailCard(props) {
  const { turn, sessionId, t } = props
  const state = useDeskState()
  if (!state.snap) return null
  const turnNumber = turn && typeof turn === 'object' && Number.isFinite(turn.turn) ? turn.turn : null
  if (turnNumber === null) return null
  let match = null
  for (const draft of (state.snap.drafts || [])) {
    if (draft.turn !== turnNumber) continue
    if (sessionId !== undefined && draft.sessionId !== null && draft.sessionId !== sessionId) continue
    match = draft
  }
  if (!match) return null
  return <ReplyCard key={match.id} draft={match} t={t} />
}

/* ------------------------------ follow view ------------------------------- */

function FollowView({ t, snap, error, refresh, onOpenChat }) {
  const [busyKey, setBusyKey] = useState(null)
  const [actionError, setActionError] = useState('')
  const resolveIssue = async (issueId) => {
    setBusyKey('issue:' + issueId)
    setActionError('')
    try {
      await apiPost('/follow/issue', { issueId, status: 'resolved' })
      await refresh()
    } catch (err) {
      setActionError(String(err && err.message ? err.message : err))
    } finally { setBusyKey(null) }
  }
  const unfollow = async (follow) => {
    setBusyKey('follow:' + follow.id)
    setActionError('')
    try {
      await apiPost('/follow/remove', { key: follow.key })
      await refresh()
    } catch (err) {
      setActionError(String(err && err.message ? err.message : err))
    } finally { setBusyKey(null) }
  }
  const follows = snap ? (snap.follows || []) : []
  const issues = snap ? (snap.issues || []).filter((issue) => issue.status !== 'resolved') : []
  const drafts = snap ? (snap.drafts || []).filter((draft) => draft.state !== 'superseded').slice(-5).reverse() : []
  const styleSaved = !!(snap && snap.style && snap.style.saved)
  const allEmpty = follows.length === 0 && issues.length === 0 && drafts.length === 0
  return (
    <div className="emdesk-follow">
      {!snap ? (
        error
          ? <div className="emdesk-banner emdesk-banner-danger" role="alert"><i className="emdesk-dot emdesk-dot-danger" aria-hidden="true" /><span>{t('panel.error') + ' ' + error}</span></div>
          : <div className="emdesk-panel-state" role="status"><span className="emdesk-spinner" aria-hidden="true" /><span>{t('panel.loading')}</span></div>
      ) : (
        <>
          {snap.bridge && snap.bridge.available === false ? <div className="emdesk-banner emdesk-banner-warn" role="alert"><i className="emdesk-dot emdesk-dot-warn" aria-hidden="true" /><span>{t('panel.bridgeUnavailable') + (snap.bridge.error || '')}</span></div> : null}
          {error ? <div className="emdesk-banner emdesk-banner-danger" role="alert"><i className="emdesk-dot emdesk-dot-danger" aria-hidden="true" /><span>{t('panel.error') + ' ' + error}</span></div> : null}
          {actionError ? <div className="emdesk-banner emdesk-banner-danger" role="alert"><i className="emdesk-dot emdesk-dot-danger" aria-hidden="true" /><span>{t('follow.actionError') + actionError}</span></div> : null}
          {allEmpty ? (
            <div className="emdesk-emptycard">
              <div className="emdesk-empty-title">{t('panel.startTitle')}</div>
              <p className="emdesk-empty-hint">{t('panel.empty.hint')}</p>
            </div>
          ) : null}

          <section className="emdesk-section">
            <div className="emdesk-sec-head"><h3 className="emdesk-sec-title">{t('section.follows')}</h3><span className="emdesk-count">{follows.length}</span></div>
            {follows.length === 0
              ? <p className="emdesk-empty">{t('section.follows.empty')}</p>
              : (
                <ul className="emdesk-group">
                  {follows.map((follow) => (
                    <li key={follow.id} className="emdesk-row">
                      <span className="emdesk-avatar" aria-hidden="true">{initialOf(follow.name)}</span>
                      <div className="emdesk-row-main">
                        <div className="emdesk-row-top">
                          <span className="emdesk-name">{follow.name}</span>
                          {follow.jiraKey ? <span className="emdesk-tag">{follow.jiraKey}</span> : null}
                          <span className="emdesk-tag-muted">{follow.kind === 'group' ? t('kind.group') : t('kind.private')}</span>
                          <span className="emdesk-row-actions">
                            <button type="button" className="emdesk-btn emdesk-btn-small" onClick={() => onOpenChat(follow.key)}>{t('follow.open')}</button>
                            <button type="button" className="emdesk-btn emdesk-btn-small" disabled={busyKey === 'follow:' + follow.id} onClick={() => { void unfollow(follow) }}>{t('follow.unfollow')}</button>
                          </span>
                        </div>
                        <div className="emdesk-row-sub">
                          <span className="emdesk-mono">{follow.key}</span>
                          <span className="emdesk-sync">
                            <i className={'emdesk-dot ' + (follow.lastSyncedAt ? 'emdesk-dot-ok' : 'emdesk-dot-muted')} aria-hidden="true" />
                            {follow.lastSyncedAt ? t('follow.synced') + formatTime(follow.lastSyncedAt) : (follow.watermark ? t('follow.watermark') + formatTime(follow.watermark.ts * 1000) : t('follow.unsynced'))}
                          </span>
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
          </section>

          <section className="emdesk-section">
            <div className="emdesk-sec-head"><h3 className="emdesk-sec-title">{t('section.issues')}</h3><span className="emdesk-count">{issues.length}</span></div>
            {issues.length === 0
              ? <p className="emdesk-empty">{t('section.issues.empty')}</p>
              : (
                <ul className="emdesk-group">
                  {issues.map((issue) => (
                    <li key={issue.id} className="emdesk-row">
                      <div className="emdesk-row-main">
                        <div className="emdesk-row-top">
                          <span className={'emdesk-pill emdesk-pill-' + issueTone(issue.status)}><i className={'emdesk-dot emdesk-dot-' + (issue.status === 'resolved' ? 'ok' : issue.status === 'waiting-feedback' ? 'warn' : 'accent')} aria-hidden="true" />{t('issue.' + issue.status)}</span>
                          <span className="emdesk-name">{issue.title}</span>
                          <span className="emdesk-row-actions">
                            {issue.sourceKey ? <button type="button" className="emdesk-btn emdesk-btn-small" onClick={() => onOpenChat(issue.sourceKey, issue.sourceMsgid || null)}>{t('follow.open')}</button> : null}
                            <button type="button" className="emdesk-btn emdesk-btn-small" disabled={busyKey === 'issue:' + issue.id} onClick={() => { void resolveIssue(issue.id) }}>{t('follow.resolve')}</button>
                          </span>
                        </div>
                        {(issue.note || issue.jiraKey) ? (
                          <div className="emdesk-row-sub">
                            {issue.jiraKey ? <span className="emdesk-mono">{issue.jiraKey}</span> : null}
                            {issue.note ? <span>{issue.note}</span> : null}
                          </div>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
          </section>

          <section className="emdesk-section">
            <div className="emdesk-sec-head"><h3 className="emdesk-sec-title">{t('section.drafts')}</h3><span className="emdesk-count">{drafts.length}</span></div>
            {drafts.length === 0
              ? <p className="emdesk-empty">{t('section.drafts.empty')}</p>
              : (
                <ul className="emdesk-group">
                  {drafts.map((draft) => (
                    <li key={draft.id} className="emdesk-row">
                      <div className="emdesk-row-main">
                        <div className="emdesk-row-top">
                          <span className="emdesk-name">{draft.targetName}</span>
                          <span className={'emdesk-pill emdesk-pill-' + draftTone(draft.state)}><i className={'emdesk-dot emdesk-dot-' + (draft.state === 'sent' ? 'ok' : draft.state === 'active' ? 'accent' : 'warn')} aria-hidden="true" />{t('draft.' + draft.state)}</span>
                        </div>
                        <div className="emdesk-row-sub">
                          <span>{t('card.sentShort') + ' ' + draft.items.filter((item) => item.status === 'sent').length + '/' + draft.items.length}</span>
                          {draft.jiraKey ? <span className="emdesk-mono">{draft.jiraKey}</span> : null}
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
          </section>

          <section className="emdesk-section">
            <div className="emdesk-sec-head"><h3 className="emdesk-sec-title">{t('section.style')}</h3></div>
            <div className="emdesk-group">
              <div className="emdesk-row emdesk-row-plain">
                <i className={'emdesk-dot ' + (styleSaved ? 'emdesk-dot-ok' : 'emdesk-dot-muted')} aria-hidden="true" />
                <span className="emdesk-style-text">{styleSaved ? t('section.style.saved') + formatTime(snap.style.updatedAt) : t('section.style.unsaved')}</span>
              </div>
            </div>
          </section>

          <p className="emdesk-tip">{t('footer.tip')}</p>
        </>
      )}
    </div>
  )
}

/* --------------------------------- IM view -------------------------------- */

function AuthImage({ url, alt, t }) {
  const [state, setState] = useState({ status: 'loading', src: '' })
  useEffect(() => {
    let alive = true
    let objectUrl = ''
    setState({ status: 'loading', src: '' })
    fetch(url, { credentials: 'same-origin' })
      .then((res) => { if (!res.ok) throw new Error('HTTP ' + res.status); return res.blob() })
      .then((blob) => { if (!alive) return; objectUrl = URL.createObjectURL(blob); setState({ status: 'ready', src: objectUrl }) })
      .catch(() => { if (alive) setState({ status: 'error', src: '' }) })
    return () => { alive = false; if (objectUrl) URL.revokeObjectURL(objectUrl) }
  }, [url])
  if (state.status === 'error') return <span className="emdesk-media-error">{t('im.imageLoadError')}</span>
  if (state.status === 'loading') return <span className="emdesk-media-loading" role="status" aria-label={t('im.imageLoading')} />
  return <img className="emdesk-msg-image" src={state.src} alt={alt || ''} loading="lazy" />
}

function MessageContent({ message, sessionKey, t }) {
  const attachments = Array.isArray(message.attachments) ? message.attachments : []
  const hasAttachments = attachments.length > 0
  const text = hasAttachments ? (message.text || '') : (message.content || '')
  return (
    <>
      {hasAttachments ? (
        <div className="emdesk-attachments">
          {attachments.map((att, index) => {
            if (att.kind === 'image' && att.fileid) {
              return <AuthImage key={att.fileid + '-' + index} url={mediaUrl(sessionKey, message.msgid, att.fileid, att.name, true)} alt={att.name || ''} t={t} />
            }
            if (att.kind === 'file' && att.fileid) {
              return (
                <button key={att.fileid + '-' + index} type="button" className="emdesk-filecard" onClick={() => { void downloadAttachment(mediaUrl(sessionKey, message.msgid, att.fileid, att.name, false), att.name) }}>
                  <FileIcon size={16} />
                  <span className="emdesk-filecard-main">
                    <span className="emdesk-filecard-name">{att.name}</span>
                    <span className="emdesk-filecard-size">{formatBytes(att.size)} · {t('im.download')}</span>
                  </span>
                </button>
              )
            }
            return <span key={'att-' + index} className="emdesk-att-plain">{att.name}{att.kind === 'video' ? ' · 视频' : att.kind === 'audio' ? ' · 语音' : ''}</span>
          })}
        </div>
      ) : null}
      {text ? <div className="emdesk-bubble" title={new Date(message.ts * 1000).toLocaleString()}>{text}</div> : null}
      {!hasAttachments && !text ? <div className="emdesk-bubble" title={new Date(message.ts * 1000).toLocaleString()}>{' '}</div> : null}
    </>
  )
}

const EMOJIS = ['😀', '😄', '😅', '😂', '🙂', '😉', '😊', '🥰', '😎', '🤔', '👍', '👌', '👏', '🙏', '🤝', '💪', '🎉', '❤️', '🔥', '✅', '🌟', '😢', '😭', '😡']

function ImChat({ t, sessionKey, sessionName, sessionKind, canSend, refreshToken, onRead, onActivity, onBack, focusMsgId, aiApi, forwardTargets, onOpenMember }) {
  const [messages, setMessages] = useState([])
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState('')
  const [hasMore, setHasMore] = useState(false)
  const [loadingOlder, setLoadingOlder] = useState(false)
  const [composer, setComposer] = useState(() => readDraft(sessionKey))
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState('')
  const [atBottom, setAtBottom] = useState(true)
  const [replyTarget, setReplyTarget] = useState(null)
  const [attached, setAttached] = useState(null)
  const [members, setMembers] = useState(null)
  const [mentionOpen, setMentionOpen] = useState(false)
  const [memberQuery, setMemberQuery] = useState('')
  const [aiOpen, setAiOpen] = useState(false)
  const [aiNotice, setAiNotice] = useState('')
  const [aiTarget, setAiTarget] = useState(null)
  const [aiTargetOpen, setAiTargetOpen] = useState(false)
  const [dsSendOpen, setDsSendOpen] = useState(false)
  const [workOpen, setWorkOpen] = useState(false)
  const [workItems, setWorkItems] = useState([])
  const [workTarget, setWorkTarget] = useState(null)
  const [workTargetOpen, setWorkTargetOpen] = useState(false)
  const [workOptions, setWorkOptions] = useState({ history: true, issue: true, reply: true, hours: true })
  const [workError, setWorkError] = useState('')
  const [working, setWorking] = useState(false)
  const [mentions, setMentions] = useState([])
  const [recallConfirm, setRecallConfirm] = useState(null)
  const [emojiOpen, setEmojiOpen] = useState(false)
  const [forwardItems, setForwardItems] = useState([])
  const [forwardQuery, setForwardQuery] = useState('')
  const [selectMode, setSelectMode] = useState(false)
  const [selectedIds, setSelectedIds] = useState([])
  const [membersOpen, setMembersOpen] = useState(false)
  const [membersLoading, setMembersLoading] = useState(false)
  const fileInputRef = useRef(null)
  const inputRef = useRef(null)
  const focusedRef = useRef(null)
  const listRef = useRef(null)
  const stickRef = useRef(true)
  const preserveRef = useRef(null)
  const messagesRef = useRef(messages)
  messagesRef.current = messages
  const lastReadRef = useRef(0)
  const composingRef = useRef(false)

  const mergeIncoming = useCallback((incoming, forceStick) => {
    const list = listRef.current
    const nearBottom = forceStick === true || !list || (list.scrollHeight - list.scrollTop - list.clientHeight) < 120
    setMessages((prev) => {
      const seen = new Set(prev.map((m) => m.msgid))
      const add = (incoming || []).filter((m) => m && m.msgid && !seen.has(m.msgid))
      if (!add.length) return prev
      const next = [...prev, ...add]
      next.sort((a, b) => a.ts - b.ts || (a.msgid < b.msgid ? -1 : a.msgid > b.msgid ? 1 : 0))
      return next
    })
    if (nearBottom) stickRef.current = true
  }, [])

  useEffect(() => {
    let alive = true
    let pollTimer = null
    setMessages([])
    setLoaded(false)
    setError('')
    setHasMore(false)
    lastReadRef.current = 0
    stickRef.current = true
    preserveRef.current = null
    setReplyTarget(null)
    setAttached(null)
    setMentionOpen(false)
    setMemberQuery('')
    setAiOpen(false)
    setAiNotice('')
    setAiTarget(null)
    setAiTargetOpen(false)
    setDsSendOpen(false)
    setWorkOpen(false)
    setWorkItems([])
    setWorkTarget(null)
    setWorkTargetOpen(false)
    setWorkOptions({ history: true, issue: true, reply: true, hours: true })
    setWorkError('')
    setWorking(false)
    setMentions([])
    setRecallConfirm(null)
    setEmojiOpen(false)
    setForwardItems([])
    setForwardQuery('')
    setSelectMode(false)
    setSelectedIds([])
    setMembersOpen(false)
    setMembersLoading(false)
    focusedRef.current = null
    const loadInitial = async () => {
      try {
        const data = await apiGet('/im/messages?key=' + encodeURIComponent(sessionKey) + '&limit=40')
        if (!alive) return
        setMessages(data.messages || [])
        setHasMore(data.hasMore === true)
        setLoaded(true)
        stickRef.current = true
      } catch (err) {
        if (!alive) return
        setError(String(err && err.message ? err.message : err))
        setLoaded(true)
      }
    }
    const poll = async () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
      const cur = messagesRef.current
      if (!cur.length) return
      const newest = cur[cur.length - 1].ts
      try {
        const data = await apiGet('/im/messages?key=' + encodeURIComponent(sessionKey) + '&sinceTs=' + newest + '&limit=100')
        if (!alive) return
        const incoming = data.messages || []
        if (incoming.length) mergeIncoming(incoming, false)
      } catch (err) { /* polling errors are transient */ }
    }
    void loadInitial()
    pollTimer = setInterval(() => { void poll() }, 2600)
    return () => { alive = false; clearInterval(pollTimer) }
  }, [sessionKey, mergeIncoming])

  useEffect(() => {
    const list = listRef.current
    if (!list) return
    if (preserveRef.current) {
      const info = preserveRef.current
      preserveRef.current = null
      list.scrollTop = info.scrollTop + (list.scrollHeight - info.height)
      return
    }
    if (stickRef.current) {
      list.scrollTop = list.scrollHeight
      setAtBottom(true)
    }
  }, [messages])

  const markReadLatest = useCallback(() => {
    const cur = messagesRef.current
    if (!cur.length) return
    const last = cur[cur.length - 1]
    if (!last || !last.ts) return
    if (last.ts <= lastReadRef.current) return
    lastReadRef.current = last.ts
    const msgids = cur.filter((m) => m.ts === last.ts).map((m) => m.msgid)
    void apiPost('/im/read', { key: sessionKey, ts: last.ts, msgids }).then(() => {
      if (typeof onRead === 'function') onRead(sessionKey, last.ts)
    }).catch(() => {})
  }, [sessionKey, onRead])

  useEffect(() => {
    if (!loaded) return
    if (stickRef.current) markReadLatest()
  }, [messages, loaded, markReadLatest])

  const loadOlder = async () => {
    if (loadingOlder || !hasMore) return
    const oldest = messagesRef.current[0]
    if (!oldest) return
    const list = listRef.current
    const prevHeight = list ? list.scrollHeight : 0
    const prevTop = list ? list.scrollTop : 0
    setLoadingOlder(true)
    try {
      const data = await apiGet('/im/messages?key=' + encodeURIComponent(sessionKey) + '&before=' + encodeURIComponent(oldest.msgid) + '&limit=40')
      const seen = new Set(messagesRef.current.map((m) => m.msgid))
      const older = (data.messages || []).filter((m) => m && m.msgid && !seen.has(m.msgid))
      setHasMore(data.hasMore === true && (data.messages || []).length > 0)
      if (older.length) {
        stickRef.current = false
        preserveRef.current = { height: prevHeight, scrollTop: prevTop }
        setMessages((prev) => {
          const seenNow = new Set(prev.map((m) => m.msgid))
          const added = older.filter((m) => !seenNow.has(m.msgid))
          if (!added.length) return prev
          return [...added, ...prev]
        })
      }
    } catch (err) {
      setSendError(String(err && err.message ? err.message : err))
    } finally {
      setLoadingOlder(false)
    }
  }

  const onListScroll = () => {
    const list = listRef.current
    if (!list) return
    const near = (list.scrollHeight - list.scrollTop - list.clientHeight) < 80
    setAtBottom(near)
    stickRef.current = near
    if (near) markReadLatest()
  }

  const send = async () => {
    const text = composer.trim()
    if ((!text && !attached) || sending || !canSend) return
    setSending(true)
    setSendError('')
    try {
      if (text) {
        const clientId = 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10)
        const body = { key: sessionKey, text, clientId }
        if (replyTarget && replyTarget.msgid) { body.replyToMsgid = replyTarget.msgid; body.replyMode = replyTarget.mode === 'quote' ? 'quote' : 'reply' }
        const activeMentions = mentions.filter((name) => text.includes('@' + name))
        if (activeMentions.length) body.mentions = activeMentions
        await apiPost('/im/send', body)
        setComposer('')
        writeDraft(sessionKey, '')
        setReplyTarget(null)
        setMentions([])
      }
      if (attached) {
        const file = attached
        const clientId = 'f' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10)
        const res = await fetch(API + '/im/send-media?key=' + encodeURIComponent(sessionKey) + '&name=' + encodeURIComponent(file.name || 'file') + '&clientId=' + encodeURIComponent(clientId), {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'content-type': file.type || 'application/octet-stream', [CSRF_HEADER]: csrfToken },
          body: file,
        })
        let data = null
        try { data = await res.json() } catch (error) { /* non-JSON */ }
        if (!res.ok || !data || data.ok !== true) {
          const message = data && data.error && data.error.message ? data.error.message : ('HTTP ' + res.status)
          throw new Error(message)
        }
        setAttached(null)
      }
      stickRef.current = true
      const cur = messagesRef.current
      const since = cur.length ? cur[cur.length - 1].ts : 0
      if (since > 0) {
        try {
          const data = await apiGet('/im/messages?key=' + encodeURIComponent(sessionKey) + '&sinceTs=' + since + '&limit=100')
          mergeIncoming(data.messages || [], true)
        } catch (err) { /* the poll will catch up */ }
      }
      if (typeof onActivity === 'function') onActivity()
    } catch (err) {
      setSendError(String(err && err.message ? err.message : err))
    } finally {
      setSending(false)
    }
  }

  const onComposerKeyDown = (event) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent?.isComposing && !composingRef.current) {
      event.preventDefault()
      void send()
    }
  }

  const openMentions = async () => {
    if (!isGroup) return
    setMentionOpen((prev) => !prev)
    setEmojiOpen(false)
    setMemberQuery('')
    if (members === null) {
      try {
        const data = await apiGet('/im/members?key=' + encodeURIComponent(sessionKey))
        setMembers(data.members || [])
      } catch (err) {
        setMembers([])
        setSendError(String(err && err.message ? err.message : err))
      }
    }
  }

  const openMembers = async () => {
    setMembersOpen(true)
    setMemberQuery('')
    if (members === null && !membersLoading) {
      setMembersLoading(true)
      try {
        const data = await apiGet('/im/members?key=' + encodeURIComponent(sessionKey))
        setMembers(data.members || [])
      } catch (err) {
        setMembers([])
        setSendError(t('im.members.loadError') + String(err && err.message ? err.message : err))
      } finally {
        setMembersLoading(false)
      }
    }
  }

  const insertMention = (name) => {
    const next = composer + (composer && !/\s$/.test(composer) ? ' ' : '') + '@' + name + ' '
    setComposer(next)
    writeDraft(sessionKey, next)
    setMentions((prev) => (prev.includes(name) ? prev : [...prev, name]))
    setMentionOpen(false)
    setMemberQuery('')
    if (inputRef.current) inputRef.current.focus()
  }

  const insertEmoji = (emoji) => {
    const el = inputRef.current
    let next = composer + emoji
    let caret = next.length
    if (el && typeof el.selectionStart === 'number') {
      const start = el.selectionStart
      const end = typeof el.selectionEnd === 'number' ? el.selectionEnd : start
      if (start <= composer.length && end <= composer.length) {
        next = composer.slice(0, start) + emoji + composer.slice(end)
        caret = start + emoji.length
      }
    }
    setComposer(next)
    writeDraft(sessionKey, next)
    setEmojiOpen(false)
    requestAnimationFrame(() => {
      const node = inputRef.current
      if (!node) return
      node.focus()
      try { node.setSelectionRange(caret, caret) } catch (error) { /* ignore */ }
    })
  }

  const toggleSelection = (msgid) => {
    setSelectedIds((prev) => (prev.includes(msgid) ? prev.filter((id) => id !== msgid) : [...prev, msgid]))
  }

  const openBatchForward = () => {
    const items = messages.filter((message) => selectedIds.includes(message.msgid))
    if (!items.length) return
    setForwardItems(items)
    setForwardQuery('')
  }

  const doForward = async (target) => {
    setSendError('')
    if (!target || !target.key) return
    const items = forwardItems
    if (!items.length) return
    let done = 0
    try {
      for (const item of items) {
        await apiPost('/im/forward', { fromKey: sessionKey, toKey: target.key, msgid: item.msgid })
        done++
      }
      setForwardItems([])
      setSelectMode(false)
      setSelectedIds([])
      setAiNotice((items.length > 1 ? t('im.forwardedCount').replace('{n}', String(items.length)) : t('im.forwarded')) + ' → ' + sessionTitle(target, t))
    } catch (error) {
      setForwardItems([])
      setSendError((done > 0 ? t('im.forwardPartial').replace('{done}', String(done)).replace('{total}', String(items.length)) : t('im.forwardError')) + String(error && error.message ? error.message : error))
    }
  }

  const sendSelectedToDs = async (sessionId) => {
    if (!aiApi || typeof aiApi.send !== 'function') return
    const items = messages.filter((message) => selectedIds.includes(message.msgid))
    if (!items.length) return
    setSendError('')
    try {
      const info = typeof aiApi.listSessions === 'function' ? aiApi.listSessions() : null
      const picked = sessionId && info ? (info.sessions || []).find((session) => session.id === sessionId) : null
      const targetTitle = sessionId ? ((picked && picked.title) || sessionId) : ((info && info.currentTitle) || t('ai.targetCurrent'))
      const body = items.map((message) => {
        const when = new Date((Number(message.ts) || 0) * 1000).toLocaleString()
        const sender = message.mine ? t('im.me') : message.sender
        const content = String(message.text || message.content || '').trim()
        return '[' + when + '] ' + sender + '：' + content
      }).join('\n')
      const prompt = t('im.sendToDsPrompt').replace('{name}', sessionName).replace('{n}', String(items.length)).replace('{body}', body)
      await aiApi.send(prompt, sessionId ? { sessionId } : undefined)
      setDsSendOpen(false)
      setSelectMode(false)
      setSelectedIds([])
      setAiNotice(t('im.sendToDsDone').replace('{name}', targetTitle))
    } catch (error) {
      setDsSendOpen(false)
      setSendError(t('im.ai.error') + String(error && error.message ? error.message : error))
    }
  }

  const openWork = (items) => {
    if (!aiApi) return
    const list = (items || []).filter((item) => item && item.msgid)
    if (!list.length) return
    setWorkItems(list)
    setWorkOpen(true)
    setWorkTarget(null)
    setWorkTargetOpen(false)
    setWorkError('')
    setForwardItems([])
    setDsSendOpen(false)
  }

  const startWork = async () => {
    if (!aiApi || working || !workItems.length) return
    setWorking(true)
    setWorkError('')
    try {
      const info = typeof aiApi.listSessions === 'function' ? aiApi.listSessions() : null
      const picked = workTarget && info ? (info.sessions || []).find((session) => session.id === workTarget) : null
      const targetTitle = workTarget ? ((picked && picked.title) || workTarget) : ((info && info.currentTitle) || t('ai.targetCurrent'))
      const prompt = buildWorkPrompt({ sessionKey, sessionName, items: workItems, options: workOptions })
      await aiApi.send(prompt, workTarget ? { sessionId: workTarget } : undefined)
      const count = workItems.length
      setWorkOpen(false)
      setWorkItems([])
      setWorkTarget(null)
      setWorkTargetOpen(false)
      setSelectMode(false)
      setSelectedIds([])
      setAiNotice(t('work.sentTo').replace('{n}', String(count)).replace('{name}', targetTitle))
    } catch (error) {
      setWorkError(String(error && error.message ? error.message : error))
    } finally {
      setWorking(false)
    }
  }

  const doRecall = async (msgid) => {
    setRecallConfirm(null)
    setSendError('')
    try {
      await apiPost('/im/recall', { key: sessionKey, msgid })
      setAiNotice(t('im.recalled'))
      try {
        const data = await apiGet('/im/messages?key=' + encodeURIComponent(sessionKey) + '&limit=40')
        setMessages(data.messages || [])
        setHasMore(data.hasMore === true)
      } catch (error) { /* refresh later */ }
    } catch (error) {
      setSendError(t('im.recallError') + String(error && error.message ? error.message : error))
    }
  }

  const onPickFile = (event) => {
    const file = event.target.files && event.target.files[0]
    event.target.value = ''
    if (!file) return
    if (file.size > 20 * 1024 * 1024) { setSendError(t('im.attach.tooBig')); return }
    setSendError('')
    setAttached(file)
  }

  useEffect(() => {
    if (!refreshToken || !loaded) return
    const cur = messagesRef.current
    if (!cur.length) return
    const newest = cur[cur.length - 1].ts
    let alive = true
    void (async () => {
      try {
        const data = await apiGet('/im/messages?key=' + encodeURIComponent(sessionKey) + '&sinceTs=' + newest + '&limit=100')
        if (alive && data.messages && data.messages.length) mergeIncoming(data.messages, false)
      } catch (err) { /* ignore */ }
    })()
    return () => { alive = false }
  }, [refreshToken, loaded, sessionKey, mergeIncoming])

  useEffect(() => {
    if (!focusMsgId) { focusedRef.current = null; return }
    const list = listRef.current
    if (!list) return
    const el = list.querySelector('[data-msgid="' + String(focusMsgId).replace(/"/g, '') + '"]')
    if (!el || focusedRef.current === focusMsgId) return
    focusedRef.current = focusMsgId
    stickRef.current = false
    setAtBottom(false)
    try { el.scrollIntoView({ block: 'center', inline: 'nearest' }) } catch (error) { /* ignore */ }
  }, [messages, focusMsgId])

  useEffect(() => {
    if (!focusMsgId || !loaded) return undefined
    if (messagesRef.current.some((m) => m.msgid === focusMsgId)) return undefined
    if (!hasMore) return undefined
    let cancelled = false
    void (async () => {
      let tries = 0
      while (!cancelled && tries < 8) {
        tries++
        const cur = messagesRef.current
        const oldest = cur[0]
        if (!oldest) break
        try {
          const data = await apiGet('/im/messages?key=' + encodeURIComponent(sessionKey) + '&before=' + encodeURIComponent(oldest.msgid) + '&limit=50')
          const seen = new Set(messagesRef.current.map((m) => m.msgid))
          const older = (data.messages || []).filter((m) => m && m.msgid && !seen.has(m.msgid))
          if (!older.length) { setHasMore(false); break }
          const list = listRef.current
          preserveRef.current = list ? { height: list.scrollHeight, scrollTop: list.scrollTop } : null
          stickRef.current = false
          setMessages((prev) => [...older.filter((m) => !prev.some((x) => x.msgid === m.msgid)), ...prev])
          setHasMore(data.hasMore === true && (data.messages || []).length > 0)
          await new Promise((resolve) => setTimeout(resolve, 60))
          if (older.some((m) => m.msgid === focusMsgId)) break
        } catch (error) { break }
      }
    })()
    return () => { cancelled = true }
  }, [focusMsgId, loaded, hasMore, sessionKey])

  const aiSessionInfo = aiApi && typeof aiApi.listSessions === 'function' ? aiApi.listSessions() : null
  const aiTargetTitle = aiTarget && aiSessionInfo ? ((aiSessionInfo.sessions || []).find((session) => session.id === aiTarget) || {}).title || aiTarget : ''
  const aiTargetLabel = aiTarget ? aiTargetTitle : t('ai.targetCurrent')
  const workTargetTitle = workTarget && aiSessionInfo ? ((aiSessionInfo.sessions || []).find((session) => session.id === workTarget) || {}).title || workTarget : ''
  const workTargetLabel = workTarget ? workTargetTitle : t('ai.targetCurrent')

  const runAi = async (action) => {
    if (!aiApi) return
    setAiOpen(false)
    setAiTargetOpen(false)
    setAiNotice('')
    const targetTitle = aiTarget ? (aiTargetTitle || aiTarget) : ((aiSessionInfo && aiSessionInfo.currentTitle) || t('ai.targetCurrent'))
    const base = 'e-mobile 会话「' + sessionName + '」（' + sessionKey + '）'
    const prompt = action === 'summary'
      ? '请总结 ' + base + ' 最近的讨论：读取最近 30~50 条消息，提炼背景、结论和待回复事项；不要替我发送任何消息。'
      : action === 'todos'
        ? '请从 ' + base + ' 最近的消息中提取需要我处理或回复的事项，并用 emobile_desk_issues 登记（已存在则更新，不要重复新增），最后列出清单。'
        : '请根据 ' + base + ' 最新的未回复消息，按我的说话风格档案拟一条回复，用 emobile_desk_reply_card 生成回复卡片给我确认；不要直接发送。'
    try {
      await aiApi.send(prompt, aiTarget ? { sessionId: aiTarget } : undefined)
      setAiNotice(t('im.ai.sentTo').replace('{name}', targetTitle))
    } catch (error) {
      setSendError(t('im.ai.error') + String(error && error.message ? error.message : error))
    }
  }

  const isGroup = sessionKind === 'group'
  return (
    <div className={'emdesk-chat' + (selectMode ? ' is-selecting' : '')}>
      <div className="emdesk-chat-head">
        <button type="button" className="emdesk-iconbtn emdesk-chat-back" aria-label={t('im.back')} title={t('im.back')} onClick={onBack}>
          <BackIcon size={16} />
        </button>
        <span className="emdesk-avatar" aria-hidden="true">{initialOf(sessionName)}</span>
        <div className="emdesk-chat-titles">
          <div className="emdesk-chat-name">{sessionName}</div>
          <div className="emdesk-chat-meta">{kindLabel(sessionKind, t)}</div>
        </div>
        <span className="emdesk-head-actions">
          <button type="button" className="emdesk-iconbtn emdesk-select-btn" aria-label={t('im.selectMode')} title={t('im.selectMode')} aria-pressed={selectMode} onClick={() => { setSelectMode((value) => !value); setSelectedIds([]); setForwardItems([]) }}>
            <SelectIcon size={15} />
          </button>
          {isGroup ? (
            <button type="button" className="emdesk-iconbtn emdesk-members-btn" aria-label={t('im.members.open')} title={t('im.members.open')} aria-expanded={membersOpen} onClick={() => { void openMembers() }}>
              <PeopleIcon size={15} />
            </button>
          ) : null}
          {aiApi ? (
            <button type="button" className="emdesk-iconbtn emdesk-ai-btn" aria-label={t('im.ai')} title={t('im.ai')} aria-expanded={aiOpen} onClick={() => { setAiTargetOpen(false); setAiOpen((value) => !value) }}>
              <SparkIcon size={15} />
            </button>
          ) : null}
        </span>
        {aiOpen ? (
          <div className="emdesk-ai-menu" role="menu" aria-label={t('im.ai')}>
            <button type="button" className="emdesk-ai-target" aria-expanded={aiTargetOpen} onClick={() => setAiTargetOpen((value) => !value)}>
              <span>{t('ai.sendToLabel').replace('{name}', aiTargetLabel)}</span>
              <span aria-hidden="true">▾</span>
            </button>
            {aiTargetOpen ? <DsSessionPicker t={t} aiApi={aiApi} value={aiTarget} onChange={(id) => { setAiTarget(id); setAiTargetOpen(false) }} /> : null}
            <button type="button" role="menuitem" className="emdesk-ai-item" onClick={() => { void runAi('summary') }}>{t('im.ai.summary')}</button>
            <button type="button" role="menuitem" className="emdesk-ai-item" onClick={() => { void runAi('todos') }}>{t('im.ai.todos')}</button>
            <button type="button" role="menuitem" className="emdesk-ai-item" onClick={() => { void runAi('reply') }}>{t('im.ai.reply')}</button>
            <div className="emdesk-ai-hint">{t('im.ai.hint')}</div>
          </div>
        ) : null}
      </div>
      {forwardItems.length > 0 ? (
        <div className="emdesk-forward-panel" role="dialog" aria-label={t('im.forwardTo')}>
          <div className="emdesk-forward-head">
            <span>{t('im.forwardTo')}{forwardItems.length > 1 ? ' · ' + forwardItems.length : ''}</span>
            <button type="button" className="emdesk-iconbtn emdesk-iconbtn-xs" aria-label={t('im.close')} title={t('im.close')} onClick={() => { setForwardItems([]); setForwardQuery('') }}>×</button>
          </div>
          <input className="emdesk-mentions-search" value={forwardQuery} onChange={(event) => setForwardQuery(event.target.value)} placeholder={t('im.forwardSearch')} aria-label={t('im.forwardSearch')} autoFocus />
          <ul className="emdesk-forward-list">
            {(forwardTargets || [])
              .filter((target) => !forwardQuery.trim() || sessionTitle(target, t).toLowerCase().includes(forwardQuery.trim().toLowerCase()) || String(target.preview || '').toLowerCase().includes(forwardQuery.trim().toLowerCase()))
              .map((target) => (
                <li key={sessionRowId(target)}>
                  <button type="button" className="emdesk-forward-item" disabled={sending} onClick={() => { void doForward(target) }}>
                    <span className="emdesk-avatar" aria-hidden="true">{initialOf(sessionTitle(target, t))}</span>
                    <span className="emdesk-forward-name">{sessionTitle(target, t)}</span>
                  </button>
                </li>
              ))}
            {(forwardTargets || []).length === 0 ? <li><p className="emdesk-empty">{t('panel.loading')}</p></li> : null}
          </ul>
        </div>
      ) : null}
      {dsSendOpen ? (
        <div className="emdesk-forward-panel emdesk-ds-panel" role="dialog" aria-label={t('im.sendToDs')}>
          <div className="emdesk-forward-head">
            <span>{t('im.sendToDs')} · {t('im.selectedCount').replace('{n}', String(selectedIds.length))}</span>
            <button type="button" className="emdesk-iconbtn emdesk-iconbtn-xs" aria-label={t('im.close')} title={t('im.close')} onClick={() => setDsSendOpen(false)}>×</button>
          </div>
          <DsSessionPicker t={t} aiApi={aiApi} value={null} onChange={(id) => { void sendSelectedToDs(id) }} />
        </div>
      ) : null}
      {workOpen ? (
        <div className="emdesk-forward-panel emdesk-work-panel" role="dialog" aria-label={t('work.title')}>
          <div className="emdesk-forward-head">
            <span>{t('work.title')}</span>
            <button type="button" className="emdesk-iconbtn emdesk-iconbtn-xs" aria-label={t('im.close')} title={t('im.close')} onClick={() => setWorkOpen(false)}>×</button>
          </div>
          <p className="emdesk-work-summary">{t('work.summary').replace('{name}', sessionName).replace('{n}', String(workItems.length))}</p>
          <p className="emdesk-work-preview">{workItems.slice(0, 3).map((item) => (item.mine ? t('im.me') : item.sender) + '：' + String(item.text || item.content || '').trim()).join('\n').slice(0, 320)}</p>
          <div className="emdesk-work-checks">
            {[['history', 'work.optHistory'], ['issue', 'work.optIssue'], ['reply', 'work.optReply'], ['hours', 'work.optHours']].map(([key, label]) => (
              <label key={key} className="emdesk-work-check">
                <input type="checkbox" checked={workOptions[key] !== false} onChange={(event) => setWorkOptions((prev) => ({ ...prev, [key]: event.target.checked }))} />
                <span>{t(label)}</span>
              </label>
            ))}
          </div>
          <button type="button" className="emdesk-ai-target" aria-expanded={workTargetOpen} onClick={() => setWorkTargetOpen((value) => !value)}>
            <span>{t('work.targetLabel').replace('{name}', workTargetLabel)}</span>
            <span aria-hidden="true">▾</span>
          </button>
          {workTargetOpen ? <DsSessionPicker t={t} aiApi={aiApi} value={workTarget} onChange={(id) => { setWorkTarget(id); setWorkTargetOpen(false) }} /> : null}
          <p className="emdesk-flow-hint">{t('work.hint')}</p>
          {workError ? <div className="emdesk-item-error" role="alert">{t('work.error') + workError}</div> : null}
          <div className="emdesk-work-actions">
            <button type="button" className="emdesk-btn emdesk-btn-small" disabled={working} onClick={() => setWorkOpen(false)}>{t('hours.cancel')}</button>
            <button type="button" className="emdesk-btn emdesk-btn-primary emdesk-btn-small" disabled={working || workItems.length === 0} onClick={() => { void startWork() }}>{working ? t('work.starting') : t('work.start')}</button>
          </div>
        </div>
      ) : null}
      {membersOpen ? (
        <div className="emdesk-members-panel" role="dialog" aria-label={t('im.members.listTitle')}>
          <div className="emdesk-forward-head">
            <span>{t('im.members.listTitle')}{members ? ' · ' + members.length : ''}</span>
            <button type="button" className="emdesk-iconbtn emdesk-iconbtn-xs" aria-label={t('im.close')} title={t('im.close')} onClick={() => setMembersOpen(false)}>×</button>
          </div>
          <input className="emdesk-mentions-search" value={memberQuery} onChange={(event) => setMemberQuery(event.target.value)} placeholder={t('im.members.search')} aria-label={t('im.members.search')} autoFocus />
          <ul className="emdesk-forward-list">
            {membersLoading ? <li><p className="emdesk-empty">{t('panel.loading')}</p></li> : null}
            {(members || [])
              .filter((member) => !memberQuery.trim() || String(member.name).toLowerCase().includes(memberQuery.trim().toLowerCase()))
              .map((member) => (
                <li key={member.uid}>
                  <button type="button" className="emdesk-forward-item" disabled={!onOpenMember} onClick={() => { if (onOpenMember) onOpenMember(member) }}>
                    <span className="emdesk-avatar" aria-hidden="true">{initialOf(member.name)}</span>
                    <span className="emdesk-forward-name">{member.name}</span>
                  </button>
                </li>
              ))}
            {!membersLoading && members && members.length === 0 ? <li><p className="emdesk-empty">{t('im.members.empty2')}</p></li> : null}
            {!membersLoading && members && members.length > 0 && !(members).some((member) => !memberQuery.trim() || String(member.name).toLowerCase().includes(memberQuery.trim().toLowerCase())) ? <li><p className="emdesk-empty">{t('im.members.empty')}</p></li> : null}
          </ul>
        </div>
      ) : null}
      <div className="emdesk-msgs" ref={listRef} onScroll={onListScroll} role="log" aria-label={t('im.messagesLabel')}>
        {hasMore ? (
          <div className="emdesk-loadmore-wrap">
            <button type="button" className="emdesk-loadmore" disabled={loadingOlder} onClick={() => { void loadOlder() }}>
              {loadingOlder ? t('im.loadingOlder') : t('im.loadOlder')}
            </button>
          </div>
        ) : null}
        {!loaded && !error ? <div className="emdesk-panel-state" role="status"><span className="emdesk-spinner" aria-hidden="true" /><span>{t('im.loadingMessages')}</span></div> : null}
        {error ? <div className="emdesk-banner emdesk-banner-danger" role="alert"><i className="emdesk-dot emdesk-dot-danger" aria-hidden="true" /><span>{t('im.loadMessagesError') + ' ' + error}</span></div> : null}
        {loaded && !error && messages.length === 0 ? <p className="emdesk-chat-empty">{t('im.emptyChat')}</p> : null}
        {messages.map((message, index) => {
          const prev = index > 0 ? messages[index - 1] : null
          const showDay = !prev || dayKey(prev.ts) !== dayKey(message.ts)
          const mine = message.mine === true
          const showSender = isGroup && !mine && (!prev || prev.mine || prev.sender !== message.sender || message.ts - prev.ts > 300)
          return (
            <React.Fragment key={message.msgid}>
              {showDay ? <div className="emdesk-day" role="separator">{formatDayLabel(message.ts, t)}</div> : null}
              <div className={(mine ? 'emdesk-msg emdesk-msg-mine' : 'emdesk-msg emdesk-msg-other') + (focusMsgId === message.msgid ? ' is-focused' : '')} data-msgid={message.msgid}>
                {showSender ? <div className="emdesk-msg-sender">{message.sender}</div> : null}
                <MessageContent message={message} sessionKey={sessionKey} t={t} />
                <div className="emdesk-msg-actions">
                  {selectMode ? (
                    <button
                      type="button"
                      className={'emdesk-msg-reply emdesk-msg-select' + (selectedIds.includes(message.msgid) ? ' is-selected' : '')}
                      aria-pressed={selectedIds.includes(message.msgid)}
                      title={t('im.select')}
                      onClick={() => toggleSelection(message.msgid)}
                    >
                      {selectedIds.includes(message.msgid) ? t('im.selected') : t('im.select')}
                    </button>
                  ) : null}
                  {!selectMode ? (
                    <>
                  <button
                    type="button"
                    className="emdesk-msg-reply"
                    title={t('im.replyAction')}
                    aria-label={t('im.replyAction')}
                    onClick={() => {
                      setReplyTarget({ msgid: message.msgid, sender: message.mine ? t('im.me') : message.sender, preview: String(message.text || message.content || '').replace(/\s+/g, ' ').slice(0, 80), mode: 'reply' })
                      if (inputRef.current) inputRef.current.focus()
                    }}
                  >
                    <ReplyIcon size={11} />
                    {t('im.replyAction')}
                  </button>
                  <button
                    type="button"
                    className="emdesk-msg-reply"
                    title={t('im.quoteAction')}
                    aria-label={t('im.quoteAction')}
                    onClick={() => {
                      setReplyTarget({ msgid: message.msgid, sender: message.mine ? t('im.me') : message.sender, preview: String(message.text || message.content || '').replace(/\s+/g, ' ').slice(0, 80), mode: 'quote' })
                      if (inputRef.current) inputRef.current.focus()
                    }}
                  >
                    <ReplyIcon size={11} />
                    {t('im.quoteAction')}
                  </button>
                  {aiApi ? (
                    <button
                      type="button"
                      className="emdesk-msg-reply"
                      title={t('work.action')}
                      aria-label={t('work.action')}
                      onClick={() => openWork([message])}
                    >
                      <SparkIcon size={11} />
                      {t('work.action')}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="emdesk-msg-reply"
                    title={t('im.forward')}
                    aria-label={t('im.forward')}
                    onClick={() => {
                      setForwardItems([message])
                      setForwardQuery('')
                    }}
                  >
                    <ForwardIcon size={11} />
                    {t('im.forward')}
                  </button>
                  {isGroup && message.mine ? (
                    <button type="button" className="emdesk-msg-reply" title={t('im.recall')} aria-label={t('im.recall')} onClick={() => setRecallConfirm(message.msgid)}>
                      {t('im.recall')}
                    </button>
                  ) : null}
                    </>
                  ) : null}
                </div>
                {recallConfirm === message.msgid ? (
                  <div className="emdesk-recallbar" role="alert">
                    <span>{t('im.recallConfirm')}</span>
                    <button type="button" className="emdesk-btn emdesk-btn-small" onClick={() => setRecallConfirm(null)}>{t('im.recallNo')}</button>
                    <button type="button" className="emdesk-btn emdesk-btn-small emdesk-btn-primary" onClick={() => { void doRecall(message.msgid) }}>{t('im.recallYes')}</button>
                  </div>
                ) : null}
              </div>
            </React.Fragment>
          )
        })}
      </div>
      {!atBottom && messages.length > 0 ? (
        <button type="button" className="emdesk-jump" onClick={() => {
          stickRef.current = true
          const el = listRef.current
          if (el) el.scrollTop = el.scrollHeight
          setAtBottom(true)
          markReadLatest()
        }}>{t('im.jumpBottom')}</button>
      ) : null}
      {selectMode ? (
        <div className="emdesk-selectbar" role="region" aria-label={t('im.selectMode')}>
          <span className="emdesk-selectbar-count">{t('im.selectedCount').replace('{n}', String(selectedIds.length))}</span>
          <button type="button" className="emdesk-btn emdesk-btn-small" onClick={() => { setSelectMode(false); setSelectedIds([]); setForwardItems([]); setDsSendOpen(false) }}>{t('im.cancelSelect')}</button>
          {aiApi ? <button type="button" className="emdesk-btn emdesk-btn-primary emdesk-btn-small" disabled={selectedIds.length === 0} onClick={() => openWork(messages.filter((message) => selectedIds.includes(message.msgid)))}>{t('work.action')}</button> : null}
          {aiApi ? <button type="button" className="emdesk-btn emdesk-btn-small" disabled={selectedIds.length === 0} onClick={() => { setForwardItems([]); setDsSendOpen(true) }}>{t('im.sendToDs')}</button> : null}
          <button type="button" className="emdesk-btn emdesk-btn-small" disabled={selectedIds.length === 0} onClick={openBatchForward}>{t('im.forwardSelected')}</button>
        </div>
      ) : null}
      <div className="emdesk-composer">
        {emojiOpen ? (
          <div className="emdesk-emoji-wrap" role="dialog" aria-label={t('im.emoji')}>
            <div className="emdesk-mentions-head">
              <span>{t('im.emoji')}</span>
              <button type="button" className="emdesk-iconbtn emdesk-iconbtn-xs" aria-label={t('im.close')} title={t('im.close')} onClick={() => setEmojiOpen(false)}>×</button>
            </div>
            <div className="emdesk-emoji-grid">
              {EMOJIS.map((emoji) => (
                <button key={emoji} type="button" className="emdesk-emoji-item" onClick={() => insertEmoji(emoji)}>{emoji}</button>
              ))}
            </div>
          </div>
        ) : null}
        {mentionOpen ? (
          <div className="emdesk-mentions" role="dialog" aria-label={t('im.members.title')}>
            <div className="emdesk-mentions-head">
              <span>{t('im.members.title')}</span>
              <button type="button" className="emdesk-iconbtn emdesk-iconbtn-xs" aria-label={t('im.close')} title={t('im.close')} onClick={() => setMentionOpen(false)}>×</button>
            </div>
            <input className="emdesk-mentions-search" value={memberQuery} onChange={(event) => setMemberQuery(event.target.value)} placeholder={t('im.members.search')} aria-label={t('im.members.search')} autoFocus />
            <ul className="emdesk-mentions-list">
              {!memberQuery.trim() || t('im.members.all').toLowerCase().includes(memberQuery.trim().toLowerCase()) ? (
                <li>
                  <button type="button" className="emdesk-mention-item" onClick={() => insertMention('全体成员')}>
                    <span className="emdesk-avatar" aria-hidden="true"><AtIcon size={13} /></span>
                    <span className="emdesk-mention-name">{t('im.members.all')}</span>
                  </button>
                </li>
              ) : null}
              {(members || []).filter((member) => !memberQuery.trim() || String(member.name).toLowerCase().includes(memberQuery.trim().toLowerCase())).map((member) => (
                <li key={member.uid}>
                  <button type="button" className="emdesk-mention-item" onClick={() => insertMention(member.name)}>
                    <span className="emdesk-avatar" aria-hidden="true">{initialOf(member.name)}</span>
                    <span className="emdesk-mention-name">{member.name}</span>
                  </button>
                </li>
              ))}
              {!(members || []).some((member) => !memberQuery.trim() || String(member.name).toLowerCase().includes(memberQuery.trim().toLowerCase()))
                ? <li><p className="emdesk-empty">{members === null ? t('panel.loading') : t('im.members.empty')}</p></li>
                : null}
            </ul>
          </div>
        ) : null}
        {replyTarget ? (
          <div className="emdesk-replybar">
            <ReplyIcon size={12} />
            <span className="emdesk-replybar-text">{replyTarget.mode === 'quote' ? t('im.quoteTo') : t('im.replyTo')}{replyTarget.sender}：{replyTarget.preview}</span>
            <button type="button" className="emdesk-iconbtn emdesk-iconbtn-xs" aria-label={t('im.replyCancel')} title={t('im.replyCancel')} onClick={() => setReplyTarget(null)}>×</button>
          </div>
        ) : null}
        {attached ? (
          <div className="emdesk-attachchip">
            <PaperclipIcon size={13} />
            <span className="emdesk-attachchip-name">{attached.name}</span>
            <span className="emdesk-attachchip-size">{formatBytes(attached.size)}</span>
            <button type="button" className="emdesk-iconbtn emdesk-iconbtn-xs" aria-label={t('im.attach.remove')} title={t('im.attach.remove')} disabled={sending} onClick={() => setAttached(null)}>×</button>
          </div>
        ) : null}
        {aiNotice ? <div className="emdesk-ai-notice" role="status">{aiNotice}</div> : null}
        {sendError ? <div className="emdesk-item-error" role="alert">{sendError}</div> : null}
        <div className="emdesk-composer-row">
          <div className="emdesk-composer-tools">
            <button type="button" className="emdesk-toolbtn" aria-label={t('im.attach')} title={t('im.attach')} disabled={!canSend || sending} onClick={() => { if (fileInputRef.current) fileInputRef.current.click() }}>
              <PaperclipIcon size={17} />
            </button>
            {isGroup ? (
              <button type="button" className="emdesk-toolbtn" aria-label={t('im.mention')} title={t('im.mention')} disabled={!canSend || sending} onClick={() => { void openMentions() }}>
                <AtIcon size={17} />
              </button>
            ) : null}
            <button type="button" className="emdesk-toolbtn" aria-label={t('im.emoji')} title={t('im.emoji')} disabled={!canSend || sending} onClick={() => { setEmojiOpen((prev) => !prev); setMentionOpen(false) }}>
              <SmileIcon size={17} />
            </button>
            <input ref={fileInputRef} type="file" style={{ display: 'none' }} onChange={onPickFile} aria-hidden="true" tabIndex={-1} />
          </div>
          <textarea
            ref={inputRef}
            className="emdesk-composer-input"
            value={composer}
            rows={Math.min(5, Math.max(1, Math.ceil(composer.length / 38) + composer.split('\n').length - 1))}
            placeholder={t('im.placeholder')}
            aria-label={t('im.inputLabel')}
            disabled={!canSend || sending}
            onChange={(event) => {
              const value = event.target.value
              setComposer(value)
              writeDraft(sessionKey, value)
              if (sendError) setSendError('')
            }}
            onKeyDown={onComposerKeyDown}
            onCompositionStart={() => { composingRef.current = true }}
            onCompositionEnd={() => { composingRef.current = false }}
          />
          <button type="button" className="emdesk-btn emdesk-btn-primary emdesk-sendbtn" disabled={!canSend || sending || (composer.trim() === '' && !attached)} onClick={() => { void send() }}>
            {sending ? t('card.sendBusy') : t('im.send')}
          </button>
        </div>
        <div className="emdesk-composer-hint">{canSend ? t('im.hint') : t('im.cannotSend')}</div>
      </div>
    </div>
  )
}

function NoticePane({ t, session, onBack }) {
  return (
    <div className="emdesk-chat">
      <div className="emdesk-chat-head">
        <button type="button" className="emdesk-iconbtn emdesk-chat-back" aria-label={t('im.back')} title={t('im.back')} onClick={onBack}>
          <BackIcon size={16} />
        </button>
        <span className="emdesk-avatar emdesk-avatar-notice" aria-hidden="true"><NoticeIcon size={15} /></span>
        <div className="emdesk-chat-titles">
          <div className="emdesk-chat-name">{t('notice.bodyTitle')}</div>
          <div className="emdesk-chat-meta">{session.previewSender ? session.previewSender + ' · ' : ''}{t('kind.notice')}{session.unread > 0 ? ' · ' + t('notice.unread') + session.unread : ''}</div>
        </div>
      </div>
      <div className="emdesk-notice-body">
        {session.preview
          ? (
            <div className="emdesk-notice-card">
              {session.previewSender ? <div className="emdesk-notice-from">{session.previewSender === '我' ? t('im.me') : session.previewSender}</div> : null}
              <div className="emdesk-notice-text">{session.preview}</div>
            </div>
          )
          : <p className="emdesk-empty">{t('notice.empty')}</p>}
        <p className="emdesk-notice-hint">{t('notice.hint')}</p>
      </div>
    </div>
  )
}

function ImView({ t, refreshToken, aiApi, openChatRequest }) {
  const [sessions, setSessions] = useState([])
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('all')
  const [activeKey, setActiveKey] = useState(null)
  const [searchMode, setSearchMode] = useState('chats')
  const [searchState, setSearchState] = useState({ loading: false, hits: [], error: '' })
  const [contactsState, setContactsState] = useState({ loading: false, people: [], error: '', online: false })
  const [extraSessions, setExtraSessions] = useState([])
  const [focusMsgId, setFocusMsgId] = useState(null)
  const consumedRequestRef = useRef(null)
  const aliveRef = useRef(true)

  const loadSessions = useCallback(async () => {
    try {
      const data = await apiGet('/im/sessions')
      if (!aliveRef.current) return
      const list = data.sessions || []
      setSessions(list)
      setExtraSessions((prev) => prev.filter((extra) => !list.some((session) => session.key === extra.key)))
      setLoaded(true)
      setError('')
    } catch (err) {
      if (!aliveRef.current) return
      setError(String(err && err.message ? err.message : err))
      setLoaded(true)
    }
  }, [])

  useEffect(() => {
    aliveRef.current = true
    void loadSessions()
    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
      void loadSessions()
    }, 15000)
    const onFocus = () => { void loadSessions() }
    window.addEventListener('focus', onFocus)
    return () => {
      aliveRef.current = false
      clearInterval(timer)
      window.removeEventListener('focus', onFocus)
    }
  }, [loadSessions])

  useEffect(() => {
    if (refreshToken > 0) void loadSessions()
  }, [refreshToken, loadSessions])

  useEffect(() => {
    if (!openChatRequest || !loaded) return
    if (consumedRequestRef.current === openChatRequest.nonce) return
    const target = sessions.find((session) => session.key === openChatRequest.key)
      || extraSessions.find((session) => session.key === openChatRequest.key)
    if (!target) return
    consumedRequestRef.current = openChatRequest.nonce
    setActiveKey(sessionRowId(target))
    setFocusMsgId(openChatRequest.msgid || null)
  }, [openChatRequest, loaded, sessions, extraSessions])

  useEffect(() => {
    if (searchMode !== 'messages') return undefined
    const q = query.trim()
    if (!q) {
      setSearchState({ loading: false, hits: [], error: '' })
      return undefined
    }
    let cancelled = false
    setSearchState((prev) => ({ ...prev, loading: true, error: '' }))
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const data = await apiGet('/im/search?q=' + encodeURIComponent(q) + '&limit=50&days=30')
          if (!cancelled) setSearchState({ loading: false, hits: data.hits || [], error: '' })
        } catch (err) {
          if (!cancelled) setSearchState({ loading: false, hits: [], error: String(err && err.message ? err.message : err) })
        }
      })()
    }, 350)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [searchMode, query])

  useEffect(() => {
    if (searchMode !== 'contacts') return undefined
    const q = query.trim()
    if (!q) {
      setContactsState({ loading: false, people: [], error: '', online: false })
      return undefined
    }
    let cancelled = false
    setContactsState((prev) => ({ ...prev, loading: true, error: '' }))
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const data = await apiGet('/im/contacts?q=' + encodeURIComponent(q) + '&limit=30')
          if (!cancelled) setContactsState({ loading: false, people: data.people || [], error: '', online: data.online === true })
        } catch (err) {
          if (!cancelled) setContactsState({ loading: false, people: [], error: String(err && err.message ? err.message : err), online: false })
        }
      })()
    }, 350)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [searchMode, query])

  const onRead = useCallback((key, ts) => {
    setSessions((prev) => prev.map((session) => session.key === key ? { ...session, localUnread: false, readAt: Math.max(session.readAt || 0, ts) } : session))
  }, [])
  const onActivity = useCallback(() => { void loadSessions() }, [loadSessions])

  const allSessions = [...sessions, ...extraSessions.filter((extra) => !sessions.some((session) => session.key === extra.key))]
  const openContactChat = (person) => {
    const key = person.key || ('uid:' + person.uid)
    const name = person.name + (person.position ? '（' + person.position + '）' : '') + (person.department ? ' ' + person.department : '')
    if (!sessions.some((session) => session.key === key)) {
      setExtraSessions((prev) => (prev.some((extra) => extra.key === key) ? prev : [...prev, { key, rowId: key, name, kind: 'private', readable: true, canSend: true, preview: '', previewSender: '', lastActivity: 0, unread: 0, pinned: false, followed: false }]))
    }
    setActiveKey(key)
    setFocusMsgId(null)
    setSearchMode('chats')
    setQuery('')
  }
  const openMemberChat = (member) => {
    if (!member || !member.uid) return
    const key = 'uid:' + String(member.uid)
    const name = String(member.name || ('uid ' + String(member.uid).slice(0, 8)))
    if (!sessions.some((session) => session.key === key)) {
      setExtraSessions((prev) => (prev.some((extra) => extra.key === key) ? prev : [...prev, { key, rowId: key, name, kind: 'private', readable: true, canSend: true, preview: '', previewSender: '', lastActivity: 0, unread: 0, pinned: false, followed: false }]))
    }
    setActiveKey(key)
    setFocusMsgId(null)
  }
  const activeSession = allSessions.find((session) => sessionRowId(session) === activeKey) || null
  const filtered = sessions.filter((session) => {
    if (filter === 'unread' && !session.localUnread) return false
    if (filter === 'followed' && !session.followed) return false
    const q = query.trim().toLowerCase()
    if (!q) return true
    return String(sessionTitle(session, t)).toLowerCase().includes(q)
      || String(sessionRowId(session)).toLowerCase().includes(q)
      || String(session.name || '').toLowerCase().includes(q)
      || String(session.preview || '').toLowerCase().includes(q)
  })

  const previewOf = (session) => {
    const text = session.preview || ''
    if (!text) return ''
    if (session.kind === 'group' && session.previewSender) {
      return (session.previewSender === '我' ? t('im.me') : session.previewSender) + ': ' + text
    }
    return text
  }

  return (
    <div className="emdesk-im" data-chat-open={activeKey ? '1' : '0'}>
      <div className="emdesk-im-panes">
        <div className="emdesk-im-listpane">
          <div className="emdesk-im-tools">
            <div className="emdesk-searchwrap">
              <SearchIcon size={14} />
              <input
                className="emdesk-search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={searchMode === 'contacts' ? t('im.contactsPlaceholder') : t('im.searchPlaceholder')}
                aria-label={searchMode === 'contacts' ? t('im.contactsPlaceholder') : t('im.searchPlaceholder')}
                spellCheck={false}
              />
            </div>
            <div className="emdesk-filters" role="group" aria-label={t('im.filterLabel')}>
              {['all', 'unread', 'followed'].map((id) => (
                <button key={id} type="button" className={'emdesk-filter' + (filter === id ? ' is-active' : '')} aria-pressed={filter === id} onClick={() => setFilter(id)}>
                  {t('im.filter.' + id)}
                </button>
              ))}
              <span className="emdesk-filter-toggles">
                <button type="button" className={'emdesk-filter emdesk-filter-toggle' + (searchMode === 'messages' ? ' is-active' : '')} aria-pressed={searchMode === 'messages'} onClick={() => { setQuery(''); setSearchMode((mode) => (mode === 'messages' ? 'chats' : 'messages')) }}>
                  {t('im.searchMessages')}
                </button>
                <button type="button" className={'emdesk-filter emdesk-filter-toggle' + (searchMode === 'contacts' ? ' is-active' : '')} aria-pressed={searchMode === 'contacts'} onClick={() => { setQuery(''); setSearchMode((mode) => (mode === 'contacts' ? 'chats' : 'contacts')) }}>
                  {t('im.contacts')}
                </button>
              </span>
            </div>
          </div>
          {error ? (
            <div className="emdesk-banner emdesk-banner-danger" role="alert">
              <i className="emdesk-dot emdesk-dot-danger" aria-hidden="true" />
              <span>{t('im.loadError') + ' ' + error}</span>
              <button type="button" className="emdesk-btn emdesk-btn-small" onClick={() => { void loadSessions() }}>{t('panel.refresh')}</button>
            </div>
          ) : null}
          {!loaded && !error ? <div className="emdesk-panel-state" role="status"><span className="emdesk-spinner" aria-hidden="true" /><span>{t('panel.loading')}</span></div> : null}
          {searchMode === 'chats' && loaded && filtered.length === 0 ? <p className="emdesk-empty">{sessions.length === 0 ? t('im.noSessions') : t('im.noMatches')}</p> : null}
          {searchMode === 'contacts' ? (
            <div className="emdesk-search-results-wrap">
              {!query.trim() ? <p className="emdesk-search-state">{t('im.contactsHint')}</p> : null}
              {query.trim() && contactsState.loading ? <p className="emdesk-search-state" role="status"><span className="emdesk-spinner" aria-hidden="true" />{t('im.contactsSearching')}</p> : null}
              {query.trim() && !contactsState.loading && contactsState.error ? <div className="emdesk-banner emdesk-banner-danger" role="alert"><i className="emdesk-dot emdesk-dot-danger" aria-hidden="true" /><span>{t('im.contactsError') + contactsState.error}</span></div> : null}
              {query.trim() && !contactsState.loading && !contactsState.error && contactsState.people.length === 0 ? <p className="emdesk-search-state">{t('im.contactsEmpty')}</p> : null}
              {contactsState.online ? <p className="emdesk-search-state">{t('im.contactsOnline')}</p> : null}
              {contactsState.people.length > 0 ? (
                <ul className="emdesk-search-results">
                  {contactsState.people.map((person) => (
                    <li key={person.key || person.uid}>
                      <button type="button" className="emdesk-result emdesk-result-person" onClick={() => openContactChat(person)}>
                        <span className="emdesk-result-top">
                          <span className="emdesk-avatar emdesk-result-avatar" aria-hidden="true">{initialOf(person.name)}</span>
                          <span className="emdesk-result-chat">{person.name}</span>
                          {person.position ? <span className="emdesk-result-tag">{person.position}</span> : null}
                        </span>
                        <span className="emdesk-result-sub">
                          <span className="emdesk-result-content">{[person.department, person.subCompany].filter(Boolean).join(' · ') || person.match || t('im.startChat')}</span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : searchMode === 'messages' ? (
            <div className="emdesk-search-results-wrap">
              {!query.trim() ? <p className="emdesk-search-state">{t('im.searchHint')}</p> : null}
              {query.trim() && searchState.loading ? <p className="emdesk-search-state" role="status"><span className="emdesk-spinner" aria-hidden="true" />{t('im.searching')}</p> : null}
              {query.trim() && !searchState.loading && searchState.error ? <div className="emdesk-banner emdesk-banner-danger" role="alert"><i className="emdesk-dot emdesk-dot-danger" aria-hidden="true" /><span>{t('im.searchError') + searchState.error}</span></div> : null}
              {query.trim() && !searchState.loading && !searchState.error && searchState.hits.length === 0 ? <p className="emdesk-search-state">{t('im.searchNoResults')}</p> : null}
              {query.trim() && !searchState.error && searchState.hits.length > 0 ? (
                <ul className="emdesk-search-results">
                  {searchState.hits.map((hit) => (
                    <li key={hit.key + ':' + hit.msgid}>
                      <button type="button" className="emdesk-result" onClick={() => { setActiveKey(hit.key); setFocusMsgId(hit.msgid) }}>
                        <span className="emdesk-result-top">
                          <span className="emdesk-result-chat">{hit.name}</span>
                          <span className="emdesk-result-time">{formatSessionTime(hit.ts, t)}</span>
                        </span>
                        <span className="emdesk-result-sub">
                          <span className="emdesk-result-sender">{hit.mine ? t('im.me') : hit.sender}:</span>
                          <span className="emdesk-result-content">{hit.content}</span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : (
            <ul className="emdesk-session-list">
              {filtered.map((session) => {
                const rowId = sessionRowId(session)
                const title = sessionTitle(session, t)
                return (
                  <li key={rowId}>
                    <button type="button" className={'emdesk-session' + (rowId === activeKey ? ' is-active' : '')} onClick={() => { setActiveKey(rowId); setFocusMsgId(null) }}>
                      {session.kind === 'notice'
                        ? <span className="emdesk-avatar emdesk-avatar-notice" aria-hidden="true"><NoticeIcon size={14} /></span>
                        : <span className="emdesk-avatar" aria-hidden="true">{initialOf(title)}</span>}
                      <span className="emdesk-session-main">
                        <span className="emdesk-session-top">
                          <span className="emdesk-session-name">{title}{session.pinned ? <span className="emdesk-pin">{t('im.pinned')}</span> : null}</span>
                          <span className="emdesk-session-time">{formatSessionTime(session.lastActivity, t)}</span>
                        </span>
                        <span className="emdesk-session-sub">
                          <span className="emdesk-session-preview">{previewOf(session) || kindLabel(session.kind, t)}</span>
                          {session.localUnread ? <span className="emdesk-unread">{session.unread > 0 && !session.readAt ? session.unread : '•'}</span> : null}
                        </span>
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
        <div className="emdesk-im-chatpane">
          {activeSession ? (
            activeSession.readable === false || activeSession.kind === 'notice'
              ? <NoticePane key={sessionRowId(activeSession)} t={t} session={activeSession} onBack={() => setActiveKey(null)} />
              : (
                <ImChat
                  key={activeSession.key}
                  t={t}
                  sessionKey={activeSession.key}
                  sessionName={activeSession.name}
                  sessionKind={activeSession.kind}
                  canSend={activeSession.canSend !== false}
                  refreshToken={refreshToken}
                  onRead={onRead}
                  onActivity={onActivity}
                  onBack={() => { setActiveKey(null); setFocusMsgId(null) }}
                  focusMsgId={focusMsgId}
                  aiApi={aiApi}
                  forwardTargets={allSessions.filter((session) => session.readable && session.key)}
                  onOpenMember={openMemberChat}
                />
              )
          ) : (
            <div className="emdesk-im-placeholder">
              <DeskIcon size={40} />
              <p>{t('im.pickChat')}</p>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

/* ---------------------------------- work ----------------------------------- */

function buildWorkPrompt({ sessionKey, sessionName, items, options }) {
  const lines = []
  lines.push('请帮我处理下面这个 e-mobile 问题。')
  lines.push('')
  lines.push('来源会话：' + sessionName + '（' + sessionKey + '）')
  lines.push('选中的消息（' + items.length + ' 条）：')
  for (const item of items) {
    const when = new Date((Number(item.ts) || 0) * 1000).toLocaleString()
    const sender = item.mine ? '我' : (item.sender || '未知')
    lines.push('- [' + when + ' · msgid=' + item.msgid + '] ' + sender + '：' + String(item.text || item.content || '').trim())
  }
  lines.push('')
  lines.push('处理要求：')
  lines.push('1. 先阅读所选消息；必要时用只读工具（如 emobile_get_messages / emobile_search_messages）补充上下文；消息含图片或文件时可查看附件。输出：问题概述、已确认事实、可能原因、证据与来源（消息/Jira/日志）、还缺少的信息、建议排查步骤。')
  let step = 2
  if (options && options.history) {
    lines.push((step++) + '. 查历史相似问题：搜索 e-mobile 历史消息中的关键词/异常名/Jira Key，并查看已解决事项与历史工时摘要（emobile_desk_status、issue_hours_list）；列出相似历史案例与处理结论并附出处，明确区分历史结论与本次事实。')
  }
  if (options && options.issue) {
    lines.push((step++) + '. 关联/登记事项：先看是否已有对应事项；没有则用 emobile_desk_issues（action=add）登记，带上 sourceKey="' + sessionKey + '" 与 sourceMsgid="' + items[0].msgid + '"；已有则更新状态/备注（如识别到 Jira Key 一并写入 jiraKey）。不要把未验证的推测写成结论。')
  }
  if (options && options.reply) {
    lines.push((step++) + '. 生成回复草稿：根据最新需要回复的内容，按我的说话风格档案用 emobile_desk_reply_card 生成回复卡片（目标会话 key=' + sessionKey + '，targetName=' + sessionName + '）；给出可直接发送的文案，不要自动发送。')
  }
  if (options && options.hours) {
    lines.push((step++) + '. 记录工时：先用 issue_hours_list 查看相关日期的已有记录并去重；本次确实完成了分析/拟稿后，用 issue_hours_save 记录本次处理工时（同问题带原 id 更新，不重复新增；requester 填对方姓名，date 为对方首次找我的上海本地日期，summary 不超过 100 字，hours 按 1 工时 = 8 小时保守估算一位小数，可超过 1）。若只是泛泛讨论或没有实际处理，不要记录。')
  }
  lines.push('安全边界：不要调用任何 e-mobile 发送、转发或撤回工具；任何对外回复只能通过 emobile_desk_reply_card 生成并经我确认。不确定的结论标注待验证，不要编造。')
  return lines.join('\n')
}

/* ---------------------------------- hours ---------------------------------- */

function todayLocalIso() {
  const now = new Date()
  const pad = (value) => String(value).padStart(2, '0')
  return now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate())
}

function currentMonthKey() { return todayLocalIso().slice(0, 7) }

function shiftMonthKey(key, delta) {
  const parts = String(key || '').split('-')
  const year = Number(parts[0])
  const month = Number(parts[1])
  const date = new Date(Number.isFinite(year) ? year : new Date().getFullYear(), (Number.isFinite(month) ? month : 1) - 1 + delta, 1)
  return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0')
}

function formatHoursValue(hours) {
  const tenths = Math.round((Number(hours) || 0) * 10)
  return tenths % 10 === 0 ? String(tenths / 10) : (tenths / 10).toFixed(1)
}

function sumHoursTenths(entries) {
  let tenths = 0
  for (const entry of entries || []) {
    if (entry && Number.isFinite(Number(entry.hours))) tenths += Math.round(Number(entry.hours) * 10)
  }
  return tenths
}

function validateHoursForm(form, t) {
  const date = String(form.date || '').trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date + 'T00:00:00.000Z'))) return t('hours.invalidDate')
  const requester = String(form.requester || '').replace(/\s+/g, ' ').trim()
  if (!requester || requester.length > 100) return t('hours.invalidRequester')
  const summary = String(form.summary || '').trim()
  if (!summary || summary.length > 1000) return t('hours.invalidSummary')
  const rawHours = String(form.hours || '').trim()
  if (!/^\d+(\.\d+)?$/.test(rawHours)) return t('hours.invalidHours')
  const hours = Number(rawHours)
  if (!(hours > 0) || hours > 9999.9) return t('hours.invalidHours')
  if (Math.abs(hours * 10 - Math.round(hours * 10)) > 1e-6) return t('hours.invalidHours')
  return ''
}

function HoursView({ t, mode = 'panel', refreshToken = 0 }) {
  const [snapshot, setSnapshot] = useState({ revision: 0, entries: [] })
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [month, setMonth] = useState(() => currentMonthKey())
  const [form, setForm] = useState(null)
  const [formError, setFormError] = useState('')
  const [saving, setSaving] = useState(false)
  const [confirmId, setConfirmId] = useState(null)
  const [deletingId, setDeletingId] = useState(null)
  const aliveRef = useRef(true)
  const initialMonthRef = useRef(false)

  const load = useCallback(async () => {
    try {
      const data = await apiGet('/hours')
      if (!aliveRef.current) return
      setSnapshot({ revision: Number(data.revision) || 0, entries: Array.isArray(data.entries) ? data.entries : [] })
      setLoaded(true)
      setError('')
    } catch (err) {
      if (!aliveRef.current) return
      setError(String(err && err.message ? err.message : err))
      setLoaded(true)
    }
  }, [])

  useEffect(() => {
    aliveRef.current = true
    void load()
    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
      void load()
    }, mode === 'page' ? 4000 : 6000)
    const onFocus = () => { void load() }
    window.addEventListener('focus', onFocus)
    return () => { aliveRef.current = false; clearInterval(timer); window.removeEventListener('focus', onFocus) }
  }, [load, mode])

  useEffect(() => {
    if (refreshToken > 0) void load()
  }, [refreshToken, load])

  useEffect(() => {
    if (initialMonthRef.current || !loaded) return
    initialMonthRef.current = true
    const hasCurrent = snapshot.entries.some((entry) => String(entry.date || '').startsWith(month + '-'))
    if (!hasCurrent && snapshot.entries.length > 0) {
      const latest = snapshot.entries.slice().sort((a, b) => (String(a.date) < String(b.date) ? 1 : -1))[0]
      if (latest && latest.date) setMonth(String(latest.date).slice(0, 7))
    }
  }, [loaded, snapshot, month])

  useEffect(() => {
    if (!notice) return undefined
    const timer = setTimeout(() => setNotice(''), 3500)
    return () => clearTimeout(timer)
  }, [notice])

  const today = todayLocalIso()
  const monthEntries = snapshot.entries
    .filter((entry) => String(entry.date || '').startsWith(month + '-'))
    .slice()
    .sort((a, b) => (a.date !== b.date ? (a.date < b.date ? 1 : -1) : (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0)))
  const monthTenths = sumHoursTenths(monthEntries)
  const todayTenths = sumHoursTenths(snapshot.entries.filter((entry) => entry.date === today))
  const groups = []
  for (const entry of monthEntries) {
    const last = groups[groups.length - 1]
    if (last && last.date === entry.date) last.entries.push(entry)
    else groups.push({ date: entry.date, entries: [entry] })
  }

  const openNew = () => {
    setForm({ id: '', date: todayLocalIso(), requester: '', summary: '', hours: '' })
    setFormError('')
    setConfirmId(null)
  }
  const openEdit = (entry) => {
    setForm({ id: entry.id, date: entry.date, requester: entry.requester || '', summary: entry.summary || '', hours: formatHoursValue(entry.hours) })
    setFormError('')
    setConfirmId(null)
  }
  const saveForm = async () => {
    if (!form || saving) return
    const invalid = validateHoursForm(form, t)
    if (invalid) { setFormError(invalid); return }
    setSaving(true)
    setFormError('')
    try {
      const payload = {
        requester: String(form.requester || '').replace(/\s+/g, ' ').trim(),
        date: String(form.date || '').trim(),
        summary: String(form.summary || '').trim(),
        hours: Number(String(form.hours || '').trim()),
      }
      if (form.id) payload.id = form.id
      const data = await apiPost('/hours/save', payload)
      setSnapshot({ revision: Number(data.revision) || 0, entries: Array.isArray(data.entries) ? data.entries : [] })
      setNotice(form.id ? t('hours.savedEdit') : t('hours.savedNew'))
      setForm(null)
    } catch (err) {
      setFormError(String(err && err.message ? err.message : err))
    } finally {
      setSaving(false)
    }
  }
  const deleteEntry = async (id) => {
    if (deletingId) return
    setDeletingId(id)
    try {
      const data = await apiPost('/hours/delete', { id })
      setSnapshot({ revision: Number(data.revision) || 0, entries: Array.isArray(data.entries) ? data.entries : [] })
      setConfirmId(null)
      setNotice(t('hours.deleted'))
    } catch (err) {
      setError(String(err && err.message ? err.message : err))
      setConfirmId(null)
    } finally {
      setDeletingId(null)
    }
  }

  return (
    <div className={'emdesk-hours ' + (mode === 'page' ? 'is-page' : 'is-panel')}>
      {mode === 'page' ? (
        <header className="emdesk-hours-head">
          <h1>{t('hours.pageTitle')}</h1>
          <p>{t('hours.pageSubtitle')}</p>
        </header>
      ) : null}
      <div className="emdesk-hours-summary">
        <div className="emdesk-hours-stat">
          <span className="emdesk-hours-stat-label">{t('hours.thisMonth')}</span>
          <span className="emdesk-hours-stat-value">{formatHoursValue(monthTenths)}</span>
          <span className="emdesk-hours-stat-unit">{t('hours.unit')}</span>
        </div>
        <div className="emdesk-hours-stat">
          <span className="emdesk-hours-stat-label">{t('hours.today')}</span>
          <span className="emdesk-hours-stat-value">{formatHoursValue(todayTenths)}</span>
          <span className="emdesk-hours-stat-unit">{t('hours.unit')}</span>
        </div>
        <button type="button" className="emdesk-btn emdesk-btn-primary emdesk-btn-small" onClick={openNew}>＋ {t('hours.add')}</button>
      </div>
      {mode === 'panel' ? <p className="emdesk-flow-hint">{t('hours.panelHint')}</p> : null}
      <div className="emdesk-hours-toolbar">
        <button type="button" className="emdesk-btn emdesk-btn-small" aria-label={t('hours.prevMonth')} title={t('hours.prevMonth')} onClick={() => setMonth((value) => shiftMonthKey(value, -1))}>‹</button>
        <span className="emdesk-hours-month">{month}</span>
        <button type="button" className="emdesk-btn emdesk-btn-small" aria-label={t('hours.nextMonth')} title={t('hours.nextMonth')} onClick={() => setMonth((value) => shiftMonthKey(value, 1))}>›</button>
        {month !== currentMonthKey() ? <button type="button" className="emdesk-btn emdesk-btn-small" onClick={() => setMonth(currentMonthKey())}>{t('hours.backThisMonth')}</button> : null}
        <span className="emdesk-hours-count">{t('hours.count').replace('{n}', String(monthEntries.length))}</span>
      </div>
      {notice ? <p className="emdesk-hours-notice" role="status">{notice}</p> : null}
      {error ? (
        <div className="emdesk-banner emdesk-banner-danger" role="alert">
          <i className="emdesk-dot emdesk-dot-danger" aria-hidden="true" />
          <span>{t('hours.loadError') + error}</span>
          <button type="button" className="emdesk-btn emdesk-btn-small" onClick={() => { void load() }}>{t('hours.retry')}</button>
        </div>
      ) : null}
      {form ? (
        <form className="emdesk-hours-form" onSubmit={(event) => { event.preventDefault(); void saveForm() }}>
          <div className="emdesk-hours-form-head">
            <strong>{form.id ? t('hours.formEdit') : t('hours.formNew')}</strong>
            <button type="button" className="emdesk-iconbtn emdesk-iconbtn-xs" aria-label={t('hours.cancel')} title={t('hours.cancel')} onClick={() => setForm(null)}>×</button>
          </div>
          <label className="emdesk-hours-field">
            <span>{t('hours.fieldDate')}</span>
            <input className="emdesk-hours-input" type="date" value={form.date} onChange={(event) => setForm({ ...form, date: event.target.value })} required />
          </label>
          <label className="emdesk-hours-field">
            <span>{t('hours.fieldRequester')}</span>
            <input className="emdesk-hours-input" type="text" maxLength={100} value={form.requester} placeholder={t('hours.requesterPlaceholder')} onChange={(event) => setForm({ ...form, requester: event.target.value })} />
          </label>
          <label className="emdesk-hours-field">
            <span>{t('hours.fieldSummary')}</span>
            <textarea className="emdesk-hours-input" rows={3} maxLength={1000} value={form.summary} placeholder={t('hours.summaryPlaceholder')} onChange={(event) => setForm({ ...form, summary: event.target.value })} />
          </label>
          <label className="emdesk-hours-field">
            <span>{t('hours.fieldHours')}</span>
            <input className="emdesk-hours-input" type="number" inputMode="decimal" step="0.1" min="0.1" max="9999.9" value={form.hours} placeholder={t('hours.hoursPlaceholder')} onChange={(event) => setForm({ ...form, hours: event.target.value })} />
          </label>
          <p className="emdesk-flow-hint">{t('hours.formHint')}</p>
          {formError ? <div className="emdesk-item-error" role="alert">{formError}</div> : null}
          <div className="emdesk-hours-form-actions">
            <button type="button" className="emdesk-btn emdesk-btn-small" disabled={saving} onClick={() => setForm(null)}>{t('hours.cancel')}</button>
            <button type="submit" className="emdesk-btn emdesk-btn-primary emdesk-btn-small" disabled={saving}>{saving ? t('hours.saving') : t('hours.save')}</button>
          </div>
        </form>
      ) : null}
      {!loaded && !error ? <p className="emdesk-search-state" role="status"><span className="emdesk-spinner" aria-hidden="true" />{t('hours.loading')}</p> : null}
      {loaded && !error && monthEntries.length === 0 ? <p className="emdesk-empty">{t('hours.empty')}</p> : null}
      {groups.map((group) => (
        <section className="emdesk-hours-day" key={group.date}>
          <div className="emdesk-hours-day-head">
            <span className="emdesk-hours-day-date">{group.date}</span>
            <span className="emdesk-hours-day-total">{t('hours.dayTotal').replace('{n}', formatHoursValue(sumHoursTenths(group.entries) / 10))}</span>
          </div>
          {group.entries.map((entry) => (
            <article className="emdesk-hours-entry" key={entry.id}>
              <div className="emdesk-hours-entry-top">
                <span className="emdesk-hours-requester">{entry.requester || '—'}</span>
                <span className="emdesk-hours-hours">{formatHoursValue(entry.hours)} {t('hours.unit')}</span>
                <span className="emdesk-hours-actions">
                  <button type="button" className="emdesk-btn emdesk-btn-small" disabled={saving || deletingId === entry.id} onClick={() => openEdit(entry)}>{t('hours.edit')}</button>
                  <button type="button" className="emdesk-btn emdesk-btn-small" disabled={saving || deletingId === entry.id} onClick={() => setConfirmId(entry.id)}>{t('hours.delete')}</button>
                </span>
              </div>
              <p className="emdesk-hours-summary-text">{entry.summary}</p>
              {confirmId === entry.id ? (
                <div className="emdesk-recallbar" role="alert">
                  <span>{t('hours.confirmDelete')}</span>
                  <button type="button" className="emdesk-btn emdesk-btn-small" onClick={() => setConfirmId(null)}>{t('hours.cancel')}</button>
                  <button type="button" className="emdesk-btn emdesk-btn-small emdesk-btn-primary" disabled={deletingId === entry.id} onClick={() => { void deleteEntry(entry.id) }}>{t('hours.confirmDeleteAction')}</button>
                </div>
              ) : null}
            </article>
          ))}
        </section>
      ))}
    </div>
  )
}

function HoursPage(props) {
  const t = typeof props.t === 'function' ? props.t : props.hoursT
  if (typeof t !== 'function') return null
  return <div className="emdesk-hours-page"><HoursView t={t} mode="page" /></div>
}

function HoursSidebarIcon({ size }) {
  return <ClockIcon size={typeof size === 'number' ? size : 16} />
}

/* ------------------------------ sidebar panel ----------------------------- */

function FlowsView({ t, refreshToken }) {
  const [kind, setKind] = useState('todo')
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(1)
  const [nonce, setNonce] = useState(0)
  const [state, setState] = useState({ loading: true, rows: [], total: 0, hasMore: false, error: '' })
  const [detail, setDetail] = useState(null)
  const [detailState, setDetailState] = useState({ loading: false, error: '' })
  const reqRef = useRef(0)
  const detailReqRef = useRef(0)

  useEffect(() => {
    let alive = true
    const req = ++reqRef.current
    const timer = setTimeout(() => {
      void (async () => {
        setState((prev) => ({ ...prev, loading: true, error: '' }))
        try {
          const data = await apiGet('/flows?kind=' + encodeURIComponent(kind) + '&page=' + page + '&limit=20' + (query.trim() ? '&keyword=' + encodeURIComponent(query.trim()) : ''))
          if (!alive || req !== reqRef.current) return
          setState({ loading: false, rows: data.rows || [], total: data.total || 0, hasMore: data.hasMore === true, error: '' })
        } catch (err) {
          if (!alive || req !== reqRef.current) return
          setState({ loading: false, rows: [], total: 0, hasMore: false, error: String(err && err.message ? err.message : err) })
        }
      })()
    }, query.trim() ? 350 : 0)
    return () => { alive = false; clearTimeout(timer) }
  }, [kind, page, query, nonce, refreshToken])

  const openFlow = async (row) => {
    const req = ++detailReqRef.current
    setDetail({ row })
    setDetailState({ loading: true, error: '' })
    try {
      const data = await apiGet('/flow?requestId=' + encodeURIComponent(row.requestId))
      if (req !== detailReqRef.current) return
      setDetail({ row, info: data.flow })
      setDetailState({ loading: false, error: '' })
    } catch (err) {
      if (req !== detailReqRef.current) return
      setDetailState({ loading: false, error: String(err && err.message ? err.message : err) })
    }
  }

  const openInBrowser = (url) => {
    if (!url) return
    try { window.open(url, '_blank', 'noopener,noreferrer') } catch (error) { /* ignore */ }
  }

  if (detail) {
    const info = detail.info
    const creatorLine = info ? [info.creator, info.creatorJob, [info.creatorDept, info.creatorCompany].filter(Boolean).join(' · ')].filter(Boolean).join(' · ') : ''
    return (
      <div className="emdesk-flows">
        <div className="emdesk-flow-tools">
          <div className="emdesk-flow-kinds">
            <button type="button" className="emdesk-btn emdesk-btn-small" onClick={() => { setDetail(null); setDetailState({ loading: false, error: '' }) }}>← {t('flows.back')}</button>
          </div>
        </div>
        <div className="emdesk-flow-detail">
          <div className="emdesk-flow-detailcard">
            <div className="emdesk-flow-title-lg">{(info && info.title) || detail.row.title}</div>
            {detailState.loading ? <p className="emdesk-search-state" role="status"><span className="emdesk-spinner" aria-hidden="true" />{t('flows.detailLoading')}</p> : null}
            {detailState.error ? <div className="emdesk-banner emdesk-banner-danger" role="alert"><i className="emdesk-dot emdesk-dot-danger" aria-hidden="true" /><span>{t('flows.detailError') + detailState.error}</span></div> : null}
            {info ? (
              <>
                <div className="emdesk-kv"><span className="emdesk-kv-key">{t('flows.status')}</span><span className="emdesk-kv-val">{info.status || '—'}</span></div>
                <div className="emdesk-kv"><span className="emdesk-kv-key">{t('flows.currentNode')}</span><span className="emdesk-kv-val">{info.currentNode || '—'}</span></div>
                <div className="emdesk-kv"><span className="emdesk-kv-key">{t('flows.creator')}</span><span className="emdesk-kv-val">{creatorLine || '—'}</span></div>
                {info.submittedAt ? <div className="emdesk-kv"><span className="emdesk-kv-key">{t('flows.submittedAt')}</span><span className="emdesk-kv-val">{info.submittedAt}</span></div> : null}
                {info.template ? <div className="emdesk-kv"><span className="emdesk-kv-key">{t('flows.template')}</span><span className="emdesk-kv-val">{info.template}{info.type ? ' · ' + info.type : ''}</span></div> : null}
                <div className="emdesk-flow-actions">
                  <button type="button" className="emdesk-btn emdesk-btn-primary emdesk-btn-small" disabled={!info.url} onClick={() => openInBrowser(info.url)}>{t('flows.openBrowser')}</button>
                </div>
              </>
            ) : null}
            <p className="emdesk-flow-hint">{t('flows.readonly')}</p>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="emdesk-flows">
      <div className="emdesk-flow-tools">
        <div className="emdesk-flow-kinds" role="group" aria-label={t('flows.kindsLabel')}>
          {['todo', 'done', 'mine', 'all'].map((id) => (
            <button key={id} type="button" className={'emdesk-filter' + (kind === id ? ' is-active' : '')} aria-pressed={kind === id} onClick={() => { setKind(id); setPage(1) }}>
              {t('flows.kind.' + id)}
            </button>
          ))}
        </div>
        <div className="emdesk-searchwrap">
          <SearchIcon size={14} />
          <input
            className="emdesk-search"
            value={query}
            onChange={(event) => { setQuery(event.target.value); setPage(1) }}
            placeholder={t('flows.search')}
            aria-label={t('flows.search')}
            spellCheck={false}
          />
        </div>
      </div>
      {state.loading && state.rows.length === 0 ? <div className="emdesk-panel-state" role="status"><span className="emdesk-spinner" aria-hidden="true" /><span>{t('flows.loading')}</span></div> : null}
      {state.error ? (
        <div className="emdesk-banner emdesk-banner-danger" role="alert">
          <i className="emdesk-dot emdesk-dot-danger" aria-hidden="true" />
          <span>{t('flows.error') + state.error}</span>
          <button type="button" className="emdesk-btn emdesk-btn-small" onClick={() => setNonce((value) => value + 1)}>{t('flows.retry')}</button>
        </div>
      ) : null}
      {!state.error && (state.total > 0 || state.rows.length > 0) ? <p className="emdesk-flow-hint">{t('flows.count').replace('{n}', String(state.total))}</p> : null}
      {!state.loading && !state.error && state.rows.length === 0 ? <p className="emdesk-empty">{t('flows.empty')}</p> : null}
      {state.rows.length > 0 ? (
        <ul className="emdesk-flow-list">
          {state.rows.map((row) => (
            <li key={row.requestId}>
              <button type="button" className="emdesk-flow-row" onClick={() => { void openFlow(row) }}>
                <span className="emdesk-flow-title">{row.title}</span>
                <span className="emdesk-flow-meta">
                  {row.node ? <span className="emdesk-flow-node">{row.node}</span> : null}
                  {row.overdue ? <span className="emdesk-flow-overdue">{t('flows.overdue')}</span> : null}
                  {row.creator ? <span>{row.creator}</span> : null}
                  {row.time ? <span>{row.time}</span> : null}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {(state.hasMore || page > 1) ? (
        <div className="emdesk-flow-pager">
          <button type="button" className="emdesk-btn emdesk-btn-small" disabled={page <= 1 || state.loading} onClick={() => setPage((value) => Math.max(1, value - 1))}>← {t('flows.prev')}</button>
          <span className="emdesk-flow-hint">{page}</span>
          <button type="button" className="emdesk-btn emdesk-btn-small" disabled={!state.hasMore || state.loading} onClick={() => setPage((value) => value + 1)}>{t('flows.next')} →</button>
        </div>
      ) : null}
    </div>
  )
}

function DeskPanel(props) {
  const { t, aiApi } = props
  const [view, setView] = useState('messages')
  const [refreshToken, setRefreshToken] = useState(0)
  const [openChatRequest, setOpenChatRequest] = useState(null)
  const [notify, setNotify] = useState({ enabled: true, polling: false, pollSec: 20, lastPollAt: 0, lastError: '', desktop: true, unreadCount: 0, alerts: [] })
  const [notifyOpen, setNotifyOpen] = useState(false)
  const [notifyBusy, setNotifyBusy] = useState('')
  const [notifyPerm, setNotifyPerm] = useState(() => (typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'))
  const [notifyNote, setNotifyNote] = useState('')
  const notifySeenRef = useRef(null)
  const notifyMountedRef = useRef(Date.now())
  const tRef = useRef(t)
  tRef.current = t
  const openChatRef = useRef(null)
  const { snap, error, refresh } = useDeskState()
  const openChat = (key, msgid = null) => { setOpenChatRequest({ key, msgid: msgid || null, nonce: Date.now() }); setView('messages') }
  openChatRef.current = (key) => { setOpenChatRequest({ key, msgid: null, nonce: Date.now() }); setView('messages'); setNotifyOpen(false) }

  const showDesktopNotification = (alert) => {
    try {
      if (typeof Notification === 'undefined') return
      if (Notification.permission === 'denied' || Notification.permission === 'default') return
      const messages = Array.isArray(alert.messages) ? alert.messages : []
      const body = messages.slice(-3).map((message) => (message.sender ? message.sender + '：' : '') + String(message.content || '').slice(0, 120)).join('\n').slice(0, 400)
      const title = (alert.mention ? tRef.current('notify.desktopMentionTitle') : tRef.current('notify.desktopTitle')) + ' · ' + (alert.session_name || alert.session_key || '')
      const notice = new Notification(title, { body, tag: alert.id })
      notice.onclick = () => {
        try { window.focus() } catch (err) { /* ignore */ }
        try { notice.close() } catch (err) { /* ignore */ }
        if (openChatRef.current) openChatRef.current(alert.session_key)
      }
    } catch (err) { /* notifications are best-effort */ }
  }

  const applyNotify = (data) => {
    setNotify(data)
    const alerts = Array.isArray(data.alerts) ? data.alerts : []
    if (notifySeenRef.current === null) {
      notifySeenRef.current = new Set(alerts.filter((alert) => (Number(alert.receivedAt) || 0) < notifyMountedRef.current - 2000).map((alert) => alert.id))
    }
    const seen = notifySeenRef.current
    const fresh = alerts.filter((alert) => !seen.has(alert.id) && (Number(alert.receivedAt) || 0) >= notifyMountedRef.current - 2000)
    for (const alert of alerts) seen.add(alert.id)
    if (fresh.length && data.desktop !== false) {
      for (const alert of fresh.slice().reverse()) showDesktopNotification(alert)
    }
  }

  useEffect(() => {
    let alive = true
    const load = async () => {
      try {
        const data = await apiGet('/notify')
        if (alive) applyNotify(data)
      } catch (err) { /* notify polling is silent */ }
    }
    void load()
    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
      void load()
    }, 6000)
    const onFocus = () => { void load() }
    window.addEventListener('focus', onFocus)
    return () => { alive = false; clearInterval(timer); window.removeEventListener('focus', onFocus) }
  }, [])

  const ackAlerts = async (ids) => {
    try {
      setNotifyBusy('ack')
      const data = await apiPost('/notify/ack', ids ? { ids } : {})
      setNotify(data)
    } catch (err) { /* ignore */ } finally { setNotifyBusy('') }
  }
  const toggleDesktop = async () => {
    const next = notify.desktop === false
    if (next && typeof Notification !== 'undefined' && Notification.permission === 'default') {
      try { const permission = await Notification.requestPermission(); setNotifyPerm(permission) } catch (err) { /* ignore */ }
    }
    try {
      const data = await apiPost('/notify/settings', { desktop: next })
      setNotify(data)
    } catch (err) { /* ignore */ }
  }
  const checkNow = async () => {
    try {
      setNotifyBusy('poll')
      const data = await apiPost('/notify/poll', {})
      applyNotify(data)
    } catch (err) { /* ignore */ } finally { setNotifyBusy('') }
  }
  const openAlert = (alert) => {
    if (alert.read !== true) void ackAlerts([alert.id])
    if (openChatRef.current) openChatRef.current(alert.session_key)
  }
  const askAgentAbout = async (alert) => {
    if (!aiApi || typeof aiApi.send !== 'function') return
    setNotifyNote('')
    setNotifyBusy('agent:' + alert.id)
    try {
      const prompt = tRef.current('notify.agentPrompt')
        .replace('{name}', alert.session_name || alert.session_key || '')
        .replace('{key}', alert.session_key || '')
      await aiApi.send(prompt)
      setNotifyNote(tRef.current('notify.agentSent'))
      if (alert.read !== true) void ackAlerts([alert.id])
    } catch (error) {
      setNotifyNote(tRef.current('notify.agentError') + String(error && error.message ? error.message : error))
    } finally {
      setNotifyBusy('')
    }
  }
  const onRefresh = () => {
    void refresh().catch(() => {})
    setRefreshToken((value) => value + 1)
  }
  return (
    <div className="emdesk-panel" data-emdesk-panel="1">
      <div className="emdesk-panel-head">
        <span className="emdesk-tile emdesk-tile-lg"><DeskIcon size={18} /></span>
        <div className="emdesk-panel-titles">
          <h2 className="emdesk-h2">{t('panel.title')}</h2>
          <p className="emdesk-sub">{t('panel.sub')}</p>
        </div>
        <button type="button" className="emdesk-iconbtn emdesk-bell" aria-label={t('notify.aria') + (notify.unreadCount > 0 ? ' (' + notify.unreadCount + ')' : '')} title={t('notify.title')} aria-expanded={notifyOpen} onClick={() => { setNotifyNote(''); setNotifyOpen((value) => !value) }}>
          <BellIcon size={15} />
          {notify.unreadCount > 0 ? <span className="emdesk-bell-badge">{notify.unreadCount > 99 ? '99+' : notify.unreadCount}</span> : null}
        </button>
        <button type="button" className="emdesk-iconbtn" aria-label={t('panel.refresh')} title={t('panel.refresh')} onClick={onRefresh}>
          <RefreshIcon size={15} />
        </button>
        {notifyOpen ? (
          <div className="emdesk-notify-panel" role="dialog" aria-label={t('notify.title')}>
            <div className="emdesk-notify-head">
              <span>{t('notify.title')}</span>
              <button type="button" className="emdesk-iconbtn emdesk-iconbtn-xs" aria-label={t('im.close')} title={t('im.close')} onClick={() => setNotifyOpen(false)}>×</button>
            </div>
            <div className="emdesk-notify-row">
              <button type="button" className="emdesk-btn emdesk-btn-small" role="switch" aria-checked={notify.desktop !== false} onClick={() => { void toggleDesktop() }}>
                {t('notify.desktop')} · {notify.desktop !== false ? t('notify.on') : t('notify.off')}
              </button>
              <button type="button" className="emdesk-btn emdesk-btn-small" disabled={notifyBusy === 'poll' || notify.polling === true || notify.enabled === false} onClick={() => { void checkNow() }}>
                {notifyBusy === 'poll' || notify.polling === true ? t('notify.checking') : t('notify.checkNow')}
              </button>
            </div>
            {notifyPerm === 'denied' ? <p className="emdesk-flow-hint">{t('notify.desktopDenied')}</p> : null}
            {notify.enabled === false ? <p className="emdesk-flow-hint">{t('notify.disabled')}</p> : null}
            <p className="emdesk-flow-hint">
              {t('notify.pollInfo').replace('{n}', String(notify.pollSec || 20))}
              {' · '}{t('notify.lastCheck')}{notify.lastPollAt ? formatSessionTime(Math.floor(notify.lastPollAt / 1000), t) : t('notify.never')}
            </p>
            {notify.lastError ? <div className="emdesk-banner emdesk-banner-danger" role="alert"><i className="emdesk-dot emdesk-dot-danger" aria-hidden="true" /><span>{t('notify.error') + notify.lastError}</span></div> : null}
            {notifyNote ? <p className="emdesk-flow-hint" role="status">{notifyNote}</p> : null}
            <div className="emdesk-notify-actions">
              <button type="button" className="emdesk-btn emdesk-btn-small" disabled={notify.unreadCount === 0 || notifyBusy === 'ack'} onClick={() => { void ackAlerts() }}>{t('notify.ackAll')}</button>
            </div>
            <ul className="emdesk-notify-list">
              {(notify.alerts || []).slice(0, 20).map((alert) => {
                const messages = Array.isArray(alert.messages) ? alert.messages : []
                const last = messages[messages.length - 1]
                return (
                  <li key={alert.id}>
                    <div className={'emdesk-notify-itemrow' + (alert.read === true ? '' : ' is-unread')}>
                      <button type="button" className="emdesk-notify-item" onClick={() => openAlert(alert)}>
                        <span className="emdesk-notify-item-top">
                          <span className="emdesk-notify-name">{alert.session_name || alert.session_key}</span>
                          {alert.mention ? <span className="emdesk-notify-mention">{t('notify.mention')}</span> : null}
                          <span className="emdesk-notify-time">{formatSessionTime(Math.floor((Number(alert.ts) || Number(alert.receivedAt) || 0) / 1000), t)}</span>
                        </span>
                        <span className="emdesk-notify-preview">{last ? ((last.sender ? last.sender + '：' : '') + String(last.content || '').slice(0, 80)) : ''}</span>
                      </button>
                      {aiApi ? (
                        <button type="button" className="emdesk-notify-agent" disabled={notifyBusy === 'agent:' + alert.id} aria-label={t('notify.askAgent')} title={t('notify.askAgent')} onClick={() => { void askAgentAbout(alert) }}>
                          <SparkIcon size={13} />
                        </button>
                      ) : null}
                    </div>
                  </li>
                )
              })}
              {(notify.alerts || []).length === 0 ? <li><p className="emdesk-empty">{t('notify.empty')}</p></li> : null}
            </ul>
          </div>
        ) : null}
      </div>
      <div className="emdesk-tabs" role="tablist" aria-label={t('tab.listLabel')}>
        <button type="button" role="tab" aria-selected={view === 'messages'} className={'emdesk-tab' + (view === 'messages' ? ' is-active' : '')} onClick={() => setView('messages')}>{t('tab.messages')}</button>
        <button type="button" role="tab" aria-selected={view === 'follow'} className={'emdesk-tab' + (view === 'follow' ? ' is-active' : '')} onClick={() => setView('follow')}>{t('tab.follow')}</button>
        <button type="button" role="tab" aria-selected={view === 'flows'} className={'emdesk-tab' + (view === 'flows' ? ' is-active' : '')} onClick={() => setView('flows')}>{t('tab.flows')}</button>
        <button type="button" role="tab" aria-selected={view === 'hours'} className={'emdesk-tab' + (view === 'hours' ? ' is-active' : '')} onClick={() => setView('hours')}>{t('hours.tab')}</button>
      </div>
      <div className="emdesk-body">
        {view === 'messages'
          ? <ImView t={t} refreshToken={refreshToken} aiApi={aiApi} openChatRequest={openChatRequest} />
          : view === 'follow'
            ? <FollowView t={t} snap={snap} error={error} refresh={refresh} onOpenChat={openChat} />
            : view === 'flows'
              ? <FlowsView t={t} refreshToken={refreshToken} />
              : <HoursView t={t} mode="panel" refreshToken={refreshToken} />}
      </div>
    </div>
  )
}

function DeskGuideEntry(props) {
  const { openDesk, t } = props
  return (
    <button type="button" className="emdesk-guide-entry" onClick={() => { openDesk() }}>
      <span className="emdesk-guide-icon"><DeskIcon size={18} /></span>
      <span className="emdesk-guide-text">
        <span className="emdesk-guide-title">{t('guide.title')}</span>
        <span className="emdesk-guide-desc">{t('guide.description')}</span>
      </span>
    </button>
  )
}

export default {
  inject: ['slots', 'locale', 'sidebarRight', 'sidebarRightTabs', 'sessions'],
  apply(ctx) {
    const t = ctx.locale.bind(NS)
    const aiApi = {
      listSessions() {
        const sidebar = ctx.sidebarRight
        const currentId = sidebar && sidebar.mounted && typeof sidebar.mounted.getSnapshot === 'function' ? sidebar.mounted.getSnapshot() : undefined
        let snap = { byId: {} }
        try {
          if (ctx.sessions && ctx.sessions.list && typeof ctx.sessions.list.getSnapshot === 'function') snap = ctx.sessions.list.getSnapshot() || { byId: {} }
        } catch (error) { /* list unavailable */ }
        const rows = Object.values(snap.byId || {}).filter((row) => row && row.id && row.origin !== 'subagent' && (row.id === currentId || row.blank !== true))
        const list = rows.map((row) => ({
          id: row.id,
          title: String(row.title || row.displayTitle || row.id),
          running: row.running === true,
          updatedAt: Number(row.updatedAt) || 0,
          current: row.id === currentId,
          mainView: Number(row.retainedBy && row.retainedBy.mainView) > 0,
        }))
        list.sort((a, b) => (Number(b.current || b.mainView) - Number(a.current || a.mainView)) || (b.updatedAt - a.updatedAt))
        const current = list.find((session) => session.id === currentId)
        return { currentId: currentId === undefined ? null : currentId, currentTitle: current ? current.title : '', sessions: list.slice(0, 60) }
      },
      async send(text, options = {}) {
        const sessions = ctx.sessions
        if (!sessions || typeof sessions.retain !== 'function') throw new Error('会话服务不可用')
        let sessionId = options && options.sessionId ? String(options.sessionId) : undefined
        if (!sessionId) {
          const sidebar = ctx.sidebarRight
          sessionId = sidebar && sidebar.mounted && typeof sidebar.mounted.getSnapshot === 'function' ? sidebar.mounted.getSnapshot() : undefined
        }
        if (sessionId === undefined || sessionId === null || sessionId === '') throw new Error('当前没有打开的会话')
        const reference = sessions.retain(sessionId, { source: 'dshEmobileDeskAi' })
        try {
          const ready = await reference.ready
          const result = await ready.session.prompt([{ type: 'text', text }], 'queue')
          if (result && result.ok === false) {
            const reason = result.error && result.error.message ? result.error.message : '主对话拒绝了请求'
            throw new Error(reason)
          }
        } finally {
          try { reference.release() } catch (error) { /* already released */ }
        }
      },
    }
    ctx.effect(() => ctx.locale.register(NS, { zh, en, ja: en, es: en, fr: en, de: en, ru: en, pt: en }), 'dsh-emobile-desk: dictionaries')
    ctx.effect(injectStyle, 'dsh-emobile-desk: styles')

    ctx.slots.inject('tool.call.toolview', () => ctx.slots.register({
      name: 'tool.call.toolview',
      key: TOOL_NAME,
      locale: NS,
    }, ReplyToolRow))

    ctx.slots.inject('conversation.chat.turnTail', () => ctx.slots.register({
      name: 'conversation.chat.turnTail',
      id: 'dsh-emobile-desk/reply-card',
      order: 25,
      locale: NS,
      inject: (sessionId) => ({ sessionId }),
    }, DeskTurnTailCard))

    ctx.effect(() => ctx.sidebarRightTabs.register({
      id: PANEL_ID,
      kind: PANEL_KIND,
      title: () => t('panel.title'),
      guide: [{
        id: 'panel',
        order: 45,
        title: () => t('guide.title'),
        description: () => t('guide.description'),
        icon: DeskIcon,
      }],
    }), 'dsh-emobile-desk: panel tab')

    const openDesk = () => ctx.sidebarRight.openTab(PANEL_KIND)

    ctx.effect(() => ctx.slots.inject('sidebar.right.tab.guide.entry', () => ctx.slots.register({
      name: 'sidebar.right.tab.guide.entry',
      key: PANEL_ID,
      locale: NS,
      inject: () => ({ openDesk }),
    }, DeskGuideEntry)), 'dsh-emobile-desk: guide entry')

    ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
      name: 'sidebar.right.pane.tab',
      key: PANEL_ID,
      locale: NS,
      inject: () => ({ aiApi }),
    }, DeskPanel)), 'dsh-emobile-desk: panel body')

    ctx.effect(() => ctx.slots.inject('main', () => ctx.slots.register({
      name: 'main',
      key: 'issue-hours',
      locale: NS,
      inject: () => ({ hoursT: t }),
    }, HoursPage)), 'dsh-emobile-desk: hours page')

    ctx.effect(() => ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
      name: 'sidebar.panellist',
      id: 'issue-hours',
      order: 20,
      locale: NS,
      label: () => t('hours.globalLabel'),
    }, HoursSidebarIcon)), 'dsh-emobile-desk: hours sidebar entry')

    ctx.effect(() => () => {
      listeners.clear()
      stopPolling()
    }, 'dsh-emobile-desk: client state')
  },
}
