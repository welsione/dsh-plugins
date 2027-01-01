window.__ModuleLoader__.load({
  id: 'dsh-sidechat-pro',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } = React
    const useSafeLayoutEffect = typeof document !== 'undefined' ? useLayoutEffect : useEffect

    const SIDE_KIND = 'dsh-side-chat-pro'
    const SIDE_ID = 'dsh-side-chat-pro'
    const SIDE_SESSION_PREFIX = 'sidechatpro-'
    const ADDRESS_PREFIX = 'dsh-resource://dsh-sidechat-pro/session/'
    const ADDRESS_PATTERN = 'dsh-resource://dsh-sidechat-pro/**'
    const CHANNEL = '/dsh-side-chat-pro'
    const NS = 'dshSideChatPro'
    const STYLE_ATTR = 'data-dsh-sidechat-pro-style'

    const zh = {
      'guide.title': '旁侧对话',
      'guide.description': '原生侧聊窗口；输入 @ 调用子 Agent 或主会话，$ 选择文件',
      'tab.title': '旁侧对话',
      'loading': '正在打开旁侧对话…',
      'error.open': '无法打开旁侧对话，请关闭此标签后重试。',
      'error.missing': '旁侧对话会话信息缺失，请关闭此标签后重试。',
      'action.send': '发送到主对话',
      'action.sending': '发送中…',
      'action.done': '已发送',
      'action.failed': '发送失败',
      'action.aria': '把这条回答直接发送到主对话并唤醒主 Agent',
      'group.title': 'Agent 群聊',
      'group.remove.member': '移除',
      'group.include.context': '附带主对话上下文（只读快照）',
      'group.missing': '缺少主会话信息，请关闭此标签后重试。',
      'group.load.error': '无法加载群聊，请稍后重试。',
      'unified.mode.single': '单聊',
      'unified.mode.group': '群聊',
      'unified.single.hint': '输入 @ 选择子 Agent/主会话，$ 选择文件；未 @ 时消息发给旁侧助手。',
      'unified.group.hint': 'ACP 成员仅在被 @ 时运行；$ 选择文件；未 @ 时消息发给直连成员或旁侧助手。',
      'mention.main.name': '主会话',
      'mention.main.label': '主会话',
      'mention.main.description': '让主会话的 Agent 也在本窗口回复',
      'mention.provider.add': '未加入 · 选择后添加并 @',
      'composer.label': '侧聊消息',
      'composer.placeholder': '输入消息…',
      'composer.hint': '@ Agent · $ 文件',
      'composer.send': '发送',
      'composer.sending': '发送中…',
      'composer.stop': '停止',
      'composer.loading': '正在搜索…',
      'composer.noMatches': '没有匹配项',
      'composer.loadFailed': '无法加载候选',
      'composer.filesUnavailable': '文件候选暂不可用',
      'composer.file': '文件',
      'composer.directory': '目录',
      'composer.mentionMenu': '选择 Agent 或主会话',
      'composer.fileMenu': '选择文件',
    }
    const en = {
      'guide.title': 'Side chat',
      'guide.description': 'One native side-chat window; type @ to call a subagent or the main session, $ to pick a file',
      'tab.title': 'Side chat',
      'loading': 'Opening side chat…',
      'error.open': 'Could not open the side chat. Close this tab and try again.',
      'error.missing': 'The side-chat session information is missing. Close this tab and try again.',
      'action.send': 'Send to main chat',
      'action.sending': 'Sending…',
      'action.done': 'Sent',
      'action.failed': 'Send failed',
      'action.aria': 'Send this reply directly to the main conversation and wake the main agent',
      'group.title': 'Agent group',
      'group.remove.member': 'Remove',
      'group.include.context': 'Include main conversation context (read-only snapshot)',
      'group.missing': 'The main-session information is missing. Close this tab and try again.',
      'group.load.error': 'Could not load the group chat. Try again later.',
      'unified.mode.single': 'Direct',
      'unified.mode.group': 'Group',
      'unified.single.hint': 'Type @ for an agent or main session, $ for a file; without @ messages go to the side assistant.',
      'unified.group.hint': 'ACP members run only when @-mentioned; $ picks a file; no @ goes to direct members or the side assistant.',
      'mention.main.name': 'main',
      'mention.main.label': 'Main session',
      'mention.main.description': 'Have the main agent reply in this window too',
      'mention.provider.add': 'not added — select to add and @',
      'composer.label': 'Side chat message',
      'composer.placeholder': 'Message…',
      'composer.hint': '@ Agent · $ File',
      'composer.send': 'Send',
      'composer.sending': 'Sending…',
      'composer.stop': 'Stop',
      'composer.loading': 'Searching…',
      'composer.noMatches': 'No matches',
      'composer.loadFailed': 'Could not load suggestions',
      'composer.filesUnavailable': 'File suggestions are unavailable',
      'composer.file': 'File',
      'composer.directory': 'Folder',
      'composer.mentionMenu': 'Choose an agent or the main session',
      'composer.fileMenu': 'Choose a file',
    }

    let rpcCounter = 0
    /** side Session id -> main Session id learned from the opening resource address. */
    const parentOfSide = new Map()

    function isSideSession(sessionId) {
      return typeof sessionId === 'string' && sessionId.startsWith(SIDE_SESSION_PREFIX)
    }

    function sideChatAddress(sideSessionId, mainSessionId) {
      const query = new URLSearchParams()
      if (typeof mainSessionId === 'string' && mainSessionId !== '') query.set('parent', mainSessionId)
      const search = query.toString()
      return ADDRESS_PREFIX + encodeURIComponent(sideSessionId) + (search === '' ? '' : '?' + search)
    }

    function parseSideChatAddress(value) {
      let url
      try { url = new URL(value) } catch { return undefined }
      if (url.protocol !== 'dsh-resource:' || url.hostname.toLowerCase() !== 'dsh-sidechat-pro') return undefined
      const parts = url.pathname.split('/').filter(Boolean)
      if (parts.length !== 2 || parts[0] !== 'session') return undefined
      let sideSessionId
      try { sideSessionId = decodeURIComponent(parts[1]) } catch { return undefined }
      if (!isSideSession(sideSessionId)) return undefined
      const parent = url.searchParams.get('parent')
      return { sideSessionId, mainSessionId: parent === null || parent === '' ? undefined : parent }
    }

    async function callHost(method, payload, options) {
      const timeoutMs = options && options.timeoutMs ? options.timeoutMs : 30000
      const rpcId = 'dsh-side-chat-pro-' + (++rpcCounter)
      let response
      const controller = typeof AbortController === 'function' ? new AbortController() : undefined
      const timer = controller === undefined ? undefined : setTimeout(() => controller.abort(), timeoutMs)
      try {
        response = await fetch(CHANNEL + '/' + method, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ type: 'client-request', rpcId, method, payload }),
          ...(controller === undefined ? {} : { signal: controller.signal }),
        })
      } catch (error) {
        if (controller && controller.signal.aborted) throw new Error('Host request "' + method + '" timed out')
        throw new Error(error instanceof Error ? error.message : String(error))
      } finally {
        if (timer !== undefined) clearTimeout(timer)
      }
      if (!response.ok) throw new Error('Host returned HTTP ' + response.status)
      let envelope
      try { envelope = await response.json() } catch { throw new Error('Host returned a non-JSON response') }
      if (!envelope || envelope.type !== 'server-response' || envelope.rpcId !== rpcId) {
        throw new Error('Host returned an unexpected response envelope')
      }
      if (!envelope.result || envelope.result.ok !== true) {
        throw new Error(envelope.result && envelope.result.error && envelope.result.error.message ? envelope.result.error.message : 'The Host refused the request')
      }
      return envelope.result.value
    }

    function extractAssistantText(entries, messageId) {
      if (!Array.isArray(entries)) return ''
      for (let index = entries.length - 1; index >= 0; index -= 1) {
        const entry = entries[index]
        const event = entry && entry.event
        if (!event || event.type !== 'assistant/message') continue
        const message = event.data && event.data.message
        if (!message || String(message.id) !== String(messageId)) continue
        const parts = []
        const content = message.content
        if (Array.isArray(content)) {
          for (const block of content) {
            if (block && block.type === 'text' && typeof block.text === 'string' && block.text.trim() !== '') parts.push(block.text)
          }
        }
        return parts.join('\n\n')
      }
      return ''
    }

    async function readAssistantText(ctx, sessionId, messageId) {
      const binding = typeof ctx.sessions.binding === 'function' ? ctx.sessions.binding(sessionId) : undefined
      const session = binding && binding.session
      if (session) {
        const snapshot = session.eventSource.getSnapshot()
        return extractAssistantText(snapshot && snapshot.entries ? snapshot.entries : [], messageId)
      }
      const reference = ctx.sessions.retain(sessionId, { source: 'dshSideChatProSend' })
      try {
        const ready = await reference.ready
        const snapshot = ready.session.eventSource.getSnapshot()
        return extractAssistantText(snapshot && snapshot.entries ? snapshot.entries : [], messageId)
      } finally {
        reference.release()
      }
    }

    function SideChatGuideIcon({ size = 22, className }) {
      return h('svg', {
        viewBox: '0 0 36 36', width: size, height: size, fill: 'none', 'aria-hidden': true, className,
      },
        h('path', {
          d: 'M7 9.5h22a4 4 0 0 1 4 4v9a4 4 0 0 1-4 4H17l-5.5 4.5V26.5H7a4 4 0 0 1-4-4v-9a4 4 0 0 1 4-4Z',
          stroke: '#708FF8', strokeWidth: 2, strokeLinejoin: 'round',
        }),
        h('path', { d: 'M12 15.5h12M12 20h8', stroke: '#708FF8', strokeWidth: 2, strokeLinecap: 'round' }))
    }

    function PiAgentIcon({ size = 16, className }) {
      return h('svg', { viewBox: '0 0 800 800', width: size, height: size, className, 'aria-hidden': true, focusable: 'false' },
        h('path', { fill: '#F09082', d: 'M165.29 165.29H517.36V400H400V282.65H165.29Z' }),
        h('path', { fill: '#4D9ABF', d: 'M165.29 282.65H282.65V400H400V517.36H282.65V634.72H165.29Z' }),
        h('path', { fill: '#F1BE58', d: 'M517.36 400H634.72V634.72H517.36Z' }))
    }

    // Official ChatGPT monochrome template icon from ChatGPT.app/Contents/Resources/chatgptTemplate@2x.png.
    const CHATGPT_ICON_SRC = "data:image/png;base64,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"

    function ChatGptMonoIcon({ size = 16, className }) {
      const mask = 'url("' + CHATGPT_ICON_SRC + '")'
      return h('span', {
        className,
        'aria-hidden': true,
        style: {
          display: 'inline-block',
          flex: 'none',
          width: size,
          height: size,
          backgroundColor: 'currentColor',
          WebkitMaskImage: mask,
          maskImage: mask,
          WebkitMaskRepeat: 'no-repeat',
          maskRepeat: 'no-repeat',
          WebkitMaskPosition: 'center',
          maskPosition: 'center',
          WebkitMaskSize: 'contain',
          maskSize: 'contain',
        },
      })
    }

    // Official ZCode icon (embedded PNG from dsh-subagent-router/assets/provider-zcode.svg).
    const ZCODE_ICON_SRC = "data:image/png;base64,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"

    function ZcodeAgentIcon({ size = 16, className }) {
      return h('img', {
        src: ZCODE_ICON_SRC, width: size, height: size, className, alt: '', 'aria-hidden': true, draggable: false,
      })
    }

    // Official Google Antigravity icon from dsh-subagent-antigravity/icon.svg.
    const AGY_ICON_SRC = "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIzNiIgaGVpZ2h0PSIzNiIgdmlld0JveD0iMCAwIDEzNiAxMzYiIHJvbGU9ImltZyIgYXJpYS1sYWJlbD0iR29vZ2xlIEFudGlncmF2aXR5Ij4KICA8ZyB0cmFuc2Zvcm09InRyYW5zbGF0ZSgxMiAxMCkiPgogICAgPHBhdGggZD0iTTg5LjY5OTIgOTMuNjk1Qzk0LjM2NTkgOTcuMTk1IDEwMS4zNjYgOTQuODYxNyA5NC45NDkyIDg4LjQ0NUM3NS42OTkyIDY5Ljc3ODMgNzkuNzgyNSAxOC40NDUgNTUuODY1OSAxOC40NDVDMzEuOTQ5MiAxOC40NDUgMzYuMDMyNSA2OS43NzgzIDE2Ljc4MjUgODguNDQ1QzkuNzgyNTEgOTUuNDQ1IDE3LjM2NTggOTcuMTk1IDIyLjAzMjUgOTMuNjk1QzQwLjExNTkgODEuNDQ1IDM4Ljk0OTIgNTkuODYxNyA1NS44NjU5IDU5Ljg2MTdDNzIuNzgyNSA1OS44NjE3IDcxLjYxNTkgODEuNDQ1IDg5LjY5OTIgOTMuNjk1WiIgZmlsbD0iIzMxODZGRiIvPgogICAgPG1hc2sgaWQ9ImFnX2Zhdl9tIiBzdHlsZT0ibWFzay10eXBlOmFscGhhIiBtYXNrVW5pdHM9InVzZXJTcGFjZU9uVXNlIiB4PSIxMyIgeT0iMTgiIHdpZHRoPSI4NSIgaGVpZ2h0PSI3OCI+CiAgICAgIDxwYXRoIGQ9Ik04OS42OTkyIDkzLjY5NUM5NC4zNjU5IDk3LjE5NSAxMDEuMzY2IDk0Ljg2MTcgOTQuOTQ5MiA4OC40NDVDNzUuNjk5MiA2OS43NzgzIDc5Ljc4MjUgMTguNDQ1IDU1Ljg2NTkgMTguNDQ1QzMxLjk0OTIgMTguNDQ1IDM2LjAzMjUgNjkuNzc4MyAxNi43ODI1IDg4LjQ0NUM5Ljc4MjUxIDk1LjQ0NSAxNy4zNjU4IDk3LjE5NSAyMi4wMzI1IDkzLjY5NUM0MC4xMTU5IDgxLjQ0NSAzOC45NDkyIDU5Ljg2MTcgNTUuODY1OSA1OS44NjE3QzcyLjc4MjUgNTkuODYxNyA3MS42MTU5IDgxLjQ0NSA4OS42OTkyIDkzLjY5NVoiIGZpbGw9IndoaXRlIi8+CiAgICA8L21hc2s+CiAgICA8ZyBtYXNrPSJ1cmwoI2FnX2Zhdl9tKSI+CiAgICAgIDxnIGZpbHRlcj0idXJsKCNhZ19mYXZfZjApIj48ZWxsaXBzZSBjeD0iMjIuNzg3MyIgY3k9IjI2LjgwOTgiIHJ4PSIyMi43ODczIiByeT0iMjYuODA5OCIgdHJhbnNmb3JtPSJtYXRyaXgoLTAuMTEyNzg0IDAuOTkzNjIgLTAuOTkzNjIgLTAuMTEyNzgxIDY2LjI0NzMgLTE1LjUzNDQpIiBmaWxsPSIjRkZFNDMyIi8+PC9nPgogICAgICA8ZyBmaWx0ZXI9InVybCgjYWdfZmF2X2YxKSI+PGVsbGlwc2UgY3g9Ijk2LjQ5MSIgY3k9IjM1LjEyMzEiIHJ4PSIyOS41MDA3IiByeT0iMzAuMTQ5MiIgdHJhbnNmb3JtPSJyb3RhdGUoNzYuOTI0MyA5Ni40OTEgMzUuMTIzMSkiIGZpbGw9IiNGQzQxM0QiLz48L2c+CiAgICAgIDxnIGZpbHRlcj0idXJsKCNhZ19mYXZfZjIpIj48ZWxsaXBzZSBjeD0iOS4wMjk4OCIgY3k9IjQxLjY2NDciIHJ4PSIzMC44MzIiIHJ5PSIzOS45NDE3IiB0cmFuc2Zvcm09InJvdGF0ZSg3NC4xMjU3IDkuMDI5ODggNDEuNjY0NykiIGZpbGw9IiMwMEI5NUMiLz48L2c+CiAgICAgIDxnIGZpbHRlcj0idXJsKCNhZ19mYXZfZjMpIj48ZWxsaXBzZSBjeD0iMTEuMjIxMiIgY3k9IjQyLjg5MTUiIHJ4PSIzMC4yMiIgcnk9IjMzLjI2OTUiIHRyYW5zZm9ybT0icm90YXRlKDQ1LjYwNjUgMTEuMjIxMiA0Mi44OTE1KSIgZmlsbD0iIzAwQjk1QyIvPjwvZz4KICAgICAgPGcgZmlsdGVyPSJ1cmwoI2FnX2Zhdl9mNCkiPjxlbGxpcHNlIGN4PSI3NS43NTQ2IiBjeT0iMTA0LjgyMiIgcng9IjI5LjAxNzciIHJ5PSIyNy45NDMiIHRyYW5zZm9ybT0icm90YXRlKDc2LjkyNDMgNzUuNzU0NiAxMDQuODIyKSIgZmlsbD0iIzMxODZGRiIvPjwvZz4KICAgICAgPGcgZmlsdGVyPSJ1cmwoI2FnX2Zhdl9mNSkiPjxlbGxpcHNlIGN4PSIzMy41NjYxIiBjeT0iMzUuNDA0MyIgcng9IjMzLjU2NjEiIHJ5PSIzNS40MDQzIiB0cmFuc2Zvcm09Im1hdHJpeCgtMC40MDk1MzkgMC45MTIyOTMgLTAuOTEyMjk0IC0wLjQwOTUzNyAxMDEuMjUgLTE1LjE2NzQpIiBmaWxsPSIjRkJCQzA0Ii8+PC9nPgogICAgICA8ZyBmaWx0ZXI9InVybCgjYWdfZmF2X2Y2KSI+PHBhdGggZD0iTTIuNTY4MDIgMTQ5LjY5NUMtMTUuODExNiAxNDIuNDggMTUuNTk4NyA4My4xMTYzIDIzLjQwOTMgNjMuMjIwM0MzMS4yMiA0My4zMjQ0IDUyLjQ1MTQgMzMuMDQ0NyA3MC44MzEgNDAuMjZDODkuMjEwNyA0Ny40NzUzIDExMC45OTYgODcuMjE2MiAxMDMuMTg1IDEwNy4xMTJDOTUuMzc0MiAxMjcuMDA4IDIwLjk0NzcgMTU2LjkxIDIuNTY4MDIgMTQ5LjY5NVoiIGZpbGw9IiMzMTg2RkYiLz48L2c+CiAgICAgIDxnIGZpbHRlcj0idXJsKCNhZ19mYXZfZjcpIj48cGF0aCBkPSJNMTEzLjkzNCA3NS44MDc5QzEwOS4wMTMgODEuNTUwOSA5Ni4xNzI0IDc4LjYyMjQgODUuMjUzIDY5LjI2NjdDNzQuMzMzNSA1OS45MTEgNjkuNDcwNCA0Ny42NzExIDc0LjM5MSA0MS45MjhDNzkuMzExNiAzNi4xODUgOTIuMTUyNSAzOS4xMTM2IDEwMy4wNzIgNDguNDY5MkMxMTMuOTkxIDU3LjgyNDkgMTE4Ljg1NSA3MC4wNjQ4IDExMy45MzQgNzUuODA3OVoiIGZpbGw9IiM3NDlCRkYiLz48L2c+CiAgICAgIDxnIGZpbHRlcj0idXJsKCNhZ19mYXZfZjgpIj48ZWxsaXBzZSBjeD0iOTIuNjExIiBjeT0iMjMuNzk2MiIgcng9IjQ0LjI0MTEiIHJ5PSIyNy41MDE2IiB0cmFuc2Zvcm09InJvdGF0ZSgzNC4wNzYzIDkyLjYxMSAyMy43OTYyKSIgZmlsbD0iI0ZDNDEzRCIvPjwvZz4KICAgICAgPGcgZmlsdGVyPSJ1cmwoI2FnX2Zhdl9mOSkiPjxlbGxpcHNlIGN4PSIyMy40OTQ5IiBjeT0iMjkuNTg4NyIgcng9IjIzLjcwNzEiIHJ5PSIxMy43ODY5IiB0cmFuc2Zvcm09InJvdGF0ZSgxMTIuNTE2IDIzLjQ5NDkgMjkuNTg4NykiIGZpbGw9IiNGRkVFNDgiLz48L2c+CiAgICA8L2c+CiAgPC9nPgogIDxkZWZzPgogICAgPGZpbHRlciBpZD0iYWdfZmF2X2YwIiB4PSIyLjQ5MzQ4IiB5PSItMjYuNTQyMyIgd2lkdGg9IjY5LjA4OTkiIGhlaWdodD0iNjEuMjUyNSIgZmlsdGVyVW5pdHM9InVzZXJTcGFjZU9uVXNlIiBjb2xvci1pbnRlcnBvbGF0aW9uLWZpbHRlcnM9InNSR0IiPjxmZUdhdXNzaWFuQmx1ciBzdGREZXZpYXRpb249IjMuODkwMzQiLz48L2ZpbHRlcj4KICAgIDxmaWx0ZXIgaWQ9ImFnX2Zhdl9mMSIgeD0iMjguNzUyNCIgeT0iLTMyLjAzMzMiIHdpZHRoPSIxMzUuNDc3IiBoZWlnaHQ9IjEzNC4zMTMiIGZpbHRlclVuaXRzPSJ1c2VyU3BhY2VPblVzZSIgY29sb3ItaW50ZXJwb2xhdGlvbi1maWx0ZXJzPSJzUkdCIj48ZmVHYXVzc2lhbkJsdXIgc3RkRGV2aWF0aW9uPSIxOC44MDc4Ii8+PC9maWx0ZXI+CiAgICA8ZmlsdGVyIGlkPSJhZ19mYXZfZjIiIHg9Ii02Mi4yODg0IiB5PSItMjEuOTI1MyIgd2lkdGg9IjE0Mi42MzciIGhlaWdodD0iMTI3LjE4IiBmaWx0ZXJVbml0cz0idXNlclNwYWNlT25Vc2UiIGNvbG9yLWludGVycG9sYXRpb24tZmlsdGVycz0ic1JHQiI+PGZlR2F1c3NpYW5CbHVyIHN0ZERldmlhdGlvbj0iMTUuOTg4NCIvPjwvZmlsdGVyPgogICAgPGZpbHRlciBpZD0iYWdfZmF2X2YzIiB4PSItNTIuNTY5NyIgeT0iLTIwLjgzNDYiIHdpZHRoPSIxMjcuNTgyIiBoZWlnaHQ9IjEyNy40NTIiIGZpbHRlclVuaXRzPSJ1c2VyU3BhY2VPblVzZSIgY29sb3ItaW50ZXJwb2xhdGlvbi1maWx0ZXJzPSJzUkdCIj48ZmVHYXVzc2lhbkJsdXIgc3RkRGV2aWF0aW9uPSIxNS45ODg0Ii8+PC9maWx0ZXI+CiAgICA8ZmlsdGVyIGlkPSJhZ19mYXZfZjQiIHg9IjE3LjM2MTkiIHk9IjQ1LjQ2NDYiIHdpZHRoPSIxMTYuNzg2IiBoZWlnaHQ9IjExOC43MTUiIGZpbHRlclVuaXRzPSJ1c2VyU3BhY2VPblVzZSIgY29sb3ItaW50ZXJwb2xhdGlvbi1maWx0ZXJzPSJzUkdCIj48ZmVHYXVzc2lhbkJsdXIgc3RkRGV2aWF0aW9uPSIxNS4xOTM3Ii8+PC9maWx0ZXI+CiAgICA8ZmlsdGVyIGlkPSJhZ19mYXZfZjUiIHg9Ii03LjQ0NzY1IiB5PSItNjAuNDczNyIgd2lkdGg9IjEyNS4zMDMiIGhlaWdodD0iMTIyLjg1OCIgZmlsdGVyVW5pdHM9InVzZXJTcGFjZU9uVXNlIiBjb2xvci1pbnRlcnBvbGF0aW9uLWZpbHRlcnM9InNSR0IiPjxmZUdhdXNzaWFuQmx1ciBzdGREZXZpYXRpb249IjEzLjc2OTgiLz48L2ZpbHRlcj4KICAgIDxmaWx0ZXIgaWQ9ImFnX2Zhdl9mNiIgeD0iLTI3LjcwODYiIHk9IjEzLjM1OTciIHdpZHRoPSIxNTcuMTE5IiBoZWlnaHQ9IjE2Mi4wMjkiIGZpbHRlclVuaXRzPSJ1c2VyU3BhY2VPblVzZSIgY29sb3ItaW50ZXJwb2xhdGlvbi1maWx0ZXJzPSJzUkdCIj48ZmVHYXVzc2lhbkJsdXIgc3RkRGV2aWF0aW9uPSIxMi4yOTciLz48L2ZpbHRlcj4KICAgIDxmaWx0ZXIgaWQ9ImFnX2Zhdl9mNyIgeD0iNTAuNDYzOCIgeT0iMTYuOTgxIiB3aWR0aD0iODcuMzk3MyIgaGVpZ2h0PSI4My43NzM4IiBmaWx0ZXJVbml0cz0idXNlclNwYWNlT25Vc2UiIGNvbG9yLWludGVycG9sYXRpb24tZmlsdGVycz0ic1JHQiI+PGZlR2F1c3NpYW5CbHVyIHN0ZERldmlhdGlvbj0iMTEuMDAzNiIvPjwvZmlsdGVyPgogICAgPGZpbHRlciBpZD0iYWdfZmF2X2Y4IiB4PSIzNC4yNjA0IiB5PSItMjguNDU3IiB3aWR0aD0iMTE2LjcwMSIgaGVpZ2h0PSIxMDQuNTA2IiBmaWx0ZXJVbml0cz0idXNlclNwYWNlT25Vc2UiIGNvbG9yLWludGVycG9sYXRpb24tZmlsdGVycz0ic1JHQiI+PGZlR2F1c3NpYW5CbHVyIHN0ZERldmlhdGlvbj0iOS4yOTM4NSIvPjwvZmlsdGVyPgogICAgPGZpbHRlciBpZD0iYWdfZmF2X2Y5IiB4PSItMTUuMTUyMiIgeT0iLTE1Ljk0OTMiIHdpZHRoPSI3Ny4yOTQxIiBoZWlnaHQ9IjkxLjA3NiIgZmlsdGVyVW5pdHM9InVzZXJTcGFjZU9uVXNlIiBjb2xvci1pbnRlcnBvbGF0aW9uLWZpbHRlcnM9InNSR0IiPjxmZUdhdXNzaWFuQmx1ciBzdGREZXZpYXRpb249IjExLjUwMjciLz48L2ZpbHRlcj4KICA8L2RlZnM+Cjwvc3ZnPgo="

    function AgyAgentIcon({ size = 16, className }) {
      return h('img', {
        src: AGY_ICON_SRC, width: size, height: size, className, alt: '', 'aria-hidden': true, draggable: false,
      })
    }

    function GenericAgentIcon({ size = 16, className }) {
      return h('svg', { viewBox: '0 0 36 36', width: size, height: size, className, 'aria-hidden': true, focusable: 'false' },
        h('rect', { x: '4', y: '4', width: '28', height: '28', rx: '9', fill: 'none', stroke: 'currentColor', strokeOpacity: '0.55', strokeWidth: '2' }),
        h('circle', { cx: '18', cy: '18', r: '4', fill: 'currentColor', fillOpacity: '0.65' }))
    }

    function agentIconFor(...values) {
      const keys = values.filter(value => typeof value === 'string' && value !== '').map(value => value.toLowerCase())
      const has = (...names) => keys.some(key => names.some(name => key === name || key === 'acp:' + name || key.startsWith(name + '-')))
      if (has('pi')) return PiAgentIcon
      if (has('codex')) return ChatGptMonoIcon
      if (has('zcode')) return ZcodeAgentIcon
      if (has('agy') || has('antigravity')) return AgyAgentIcon
      return GenericAgentIcon
    }

    const COMPOSER_TRIGGER_PUNCTUATION = "([{<'\x60，。！？；：、（）【】《》“”‘’"
    const DOUBLE_QUOTE = String.fromCharCode(34)

    function isComposerTriggerBoundary(text, index) {
      if (index <= 0) return true
      const previous = text.charAt(index - 1)
      return previous.trim() === '' || COMPOSER_TRIGGER_PUNCTUATION.includes(previous)
    }

    /** Active @agent or $file trigger ending at the caret, or undefined. */
    function composerTriggerAt(text, caret) {
      if (typeof text !== 'string' || typeof caret !== 'number') return undefined
      const position = Math.max(0, Math.min(caret, text.length))
      const before = text.slice(0, position)
      let best
      const quoteToken = '$' + DOUBLE_QUOTE
      const quoteStart = before.lastIndexOf(quoteToken)
      if (quoteStart >= 0 && isComposerTriggerBoundary(text, quoteStart)) {
        const query = before.slice(quoteStart + 2)
        if (!query.includes(DOUBLE_QUOTE) && query.indexOf('\n') < 0 && query.indexOf('\r') < 0) {
          best = { kind: '$', start: quoteStart, end: position, query, quoted: true }
        }
      }
      let index = position - 1
      while (index >= 0) {
        const ch = text.charAt(index)
        if (ch.trim() === '') break
        if (ch === '@' || ch === '$') {
          if (isComposerTriggerBoundary(text, index)) {
            const query = text.slice(index + 1, position)
            if (!(ch === '$' && query.startsWith(DOUBLE_QUOTE))) {
              const candidate = { kind: ch, start: index, end: position, query, quoted: false }
              if (best === undefined || candidate.start > best.start) best = candidate
            }
          }
          break
        }
        index -= 1
      }
      return best
    }

    /** Text inserted for one file/directory candidate. Directories stay open for drill-down. */
    function fileMentionText(path, kind, quoted) {
      if (typeof path !== 'string' || path === '') return ''
      const directory = kind === 'directory' || path.endsWith('/')
      const body = directory && !path.endsWith('/') ? path + '/' : path
      const whitespace = body.indexOf(' ') >= 0 || body.indexOf('\t') >= 0
      if (quoted === true || whitespace || body.includes(DOUBLE_QUOTE)) {
        const escaped = body.split(DOUBLE_QUOTE).join(String.fromCharCode(92) + DOUBLE_QUOTE)
        return '$' + DOUBLE_QUOTE + escaped + (directory ? '' : DOUBLE_QUOTE + ' ')
      }
      return '$' + body + (directory ? '' : ' ')
    }

    function ComposerCandidateIcon({ icon, size = 16 }) {
      if (typeof icon === 'function') return h(icon, { size })
      if (icon === 'session') return h(SideChatGuideIcon, { size })
      return h('span', { className: 'dsh-sidechat-pro-composer-option-fallback', 'aria-hidden': true }, '@')
    }

    function ComposerFileIcon({ kind, size = 16 }) {
      const directory = kind === 'directory'
      return h('svg', {
        viewBox: '0 0 24 24', width: size, height: size, fill: 'none',
        'aria-hidden': true, focusable: 'false',
      },
        h('path', {
          d: directory
            ? 'M3.5 7.5a2 2 0 0 1 2-2H9l2 2h7.5a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2Z'
            : 'M7 3.5h6l4.5 4.5v12.5H7Z M13 3.5V8h4.5',
          stroke: 'currentColor', strokeWidth: '1.6', strokeLinejoin: 'round', strokeLinecap: 'round',
        }))
    }

    function GuideEntry({ sessionId, title, description, useTabInfo, openFromGuide, t }) {
      const info = useTabInfo()
      const { tab } = info
      const [busy, setBusy] = useState(false)
      const onPick = useCallback(() => {
        if (busy) return
        setBusy(true)
        Promise.resolve(openFromGuide(sessionId, tab.id)).then(() => {}, (error) => {
          console.warn('[dsh-side-chat-pro] guide open failed:', error)
          setBusy(false)
        })
      }, [busy, openFromGuide, sessionId, tab.id])
      return h('button', {
        type: 'button',
        className: 'dsh-sidechat-pro-guide-entry',
        'data-dsh-sidechat-pro-guide': '',
        disabled: busy,
        onClick: onPick,
      },
        h('span', { className: 'dsh-sidechat-pro-guide-icon', 'aria-hidden': true }, h(SideChatGuideIcon, { size: description === undefined ? 22 : 26 })),
        h('span', { className: 'dsh-sidechat-pro-guide-text' },
          h('span', { className: 'dsh-sidechat-pro-guide-title' }, title === undefined ? t('guide.title') : title),
          description === undefined ? null : h('span', { className: 'dsh-sidechat-pro-guide-description' }, description)))
    }

    function SideChatPane({ useTabInfo, SessionProvider, renderSlot, sideChatApi, t }) {
      const info = useTabInfo()
      const { tab } = info
      const parsed = parseSideChatAddress(tab.contentId) || parseSideChatAddress(tab.navigation && tab.navigation.address)
      const sideSessionId = parsed === undefined ? undefined : parsed.sideSessionId
      if (parsed !== undefined && parsed.mainSessionId !== undefined) parentOfSide.set(parsed.sideSessionId, parsed.mainSessionId)
      const [reference, setReference] = useState(null)
      const [error, setError] = useState(null)

      useEffect(() => {
        if (sideSessionId === undefined) return undefined
        let active = true
        let ref
        try {
          ref = sideChatApi.sessions.retain(sideSessionId, {
            source: 'dshSideChatPro',
            facets: { conversation: true },
            signal: tab.signal,
          })
        } catch (cause) {
          console.warn('[dsh-side-chat-pro] side-session retain failed:', cause)
          setError('open')
          return undefined
        }
        ref.ready.then(() => {
          if (!active) return
          setReference(ref)
          setError(null)
        }, (cause) => {
          if (!active) return
          console.warn('[dsh-side-chat-pro] side-session open failed:', cause)
          setError('open')
          try { ref.release() } catch { /* already released */ }
        })
        return () => {
          active = false
          try { ref.release() } catch { /* already released */ }
        }
      }, [sideSessionId, tab.signal, sideChatApi])

      if (sideSessionId === undefined) {
        return h('div', { className: 'dsh-sidechat-pro-state', role: 'alert' }, t('error.missing'))
      }
      if (error === 'open') {
        return h('div', { className: 'dsh-sidechat-pro-state', role: 'alert' }, t('error.open'))
      }
      if (reference === null) {
        return h('div', { className: 'dsh-sidechat-pro-state', role: 'status' },
          h('span', { className: 'dsh-sidechat-pro-spinner', 'aria-hidden': true }),
          h('span', null, t('loading')))
      }
      return h('div', { className: 'dsh-sidechat-pro-side-pane', 'data-dsh-sidechat-pro-side': '' },
        h(SessionProvider, { session: reference }, renderSlot('dsh-sidechat-pro.conversation', {})))
    }

    function FixedChatConversationView(props) {
      return h(React.Fragment, null, props.renderSlot('conversation.session', { view: 'chat' }))
    }

    function ConversationSlotPanel({ useSession, renderFactorySlot, openWorkspace }) {
      const session = useSession((snapshot) => snapshot)
      const phase = session.openState === 'loading' ? 'settling' : 'active'
      return renderFactorySlot('conversation.content', {
        variant: 'embedded',
        phase,
        hero: false,
        onWorkspaceSelected: openWorkspace,
      }, {
        slots: { views: FixedChatConversationView },
      })
    }

    function SendToMainAction({ sessionId, messageId, useSessions, sendToMain, t }) {
      const summary = useSessions((state) => state.byId[sessionId])
      const [phase, setPhase] = useState('idle')
      const mainSessionId = (summary && summary.parentId) || parentOfSide.get(sessionId)
      if (!isSideSession(sessionId) || mainSessionId === undefined || mainSessionId === '') return null
      const busy = phase !== 'idle'
      const onClick = () => {
        if (busy) return
        setPhase('sending')
        Promise.resolve(sendToMain(messageId)).then(() => {
          setPhase('done')
          setTimeout(() => { setPhase('idle') }, 1600)
        }, (error) => {
          console.warn('[dsh-side-chat-pro] send to main failed:', error)
          setPhase('failed')
          setTimeout(() => { setPhase('idle') }, 2500)
        })
      }
      const label = phase === 'sending' ? t('action.sending')
        : phase === 'done' ? t('action.done')
          : phase === 'failed' ? t('action.failed')
            : t('action.send')
      return h('button', {
        type: 'button',
        className: 'dsh-sidechat-pro-action',
        title: t('action.aria'),
        'aria-label': t('action.aria'),
        'data-dsh-sidechat-pro-action': '',
        disabled: busy,
        onClick,
      }, label)
    }

    const cssText = `
.dsh-sidechat-pro-root {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
}
.dsh-sidechat-pro-root > * {
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
}
.dsh-sidechat-pro-side-pane {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
}
.dsh-sidechat-pro-side-pane > * {
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
}
.dsh-sidechat-pro-state {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  box-sizing: border-box;
  width: 100%;
  height: 100%;
  min-height: 160px;
  padding: 20px;
  color: var(--dsw-alias-label-tertiary);
  font: var(--dsw-font-xs-13, 13px/1.5 system-ui, sans-serif);
  text-align: center;
}
.dsh-sidechat-pro-spinner {
  width: 14px;
  height: 14px;
  flex: none;
  border: 2px solid var(--dsw-alias-border-l2);
  border-top-color: var(--dsw-alias-label-secondary);
  border-radius: 999px;
  animation: dsh-sidechat-pro-spin 0.8s linear infinite;
}
@keyframes dsh-sidechat-pro-spin { to { transform: rotate(360deg); } }
.dsh-sidechat-pro-guide-entry {
  display: flex;
  gap: 14px;
  align-items: center;
  box-sizing: border-box;
  width: 100%;
  min-height: 56px;
  padding: 14px 20px;
  color: var(--dsw-alias-label-primary);
  font: inherit;
  text-align: left;
  background: var(--dsw-alias-bg-layer-1);
  border: 0.5px solid var(--dsw-alias-border-l3);
  border-radius: var(--dsl-guide-entry-radius, var(--dsw-radius-xl));
  cursor: pointer;
}
@media (hover: hover) {
  .dsh-sidechat-pro-guide-entry:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); }
}
.dsh-sidechat-pro-guide-entry:disabled { opacity: 0.6; cursor: default; }
.dsh-sidechat-pro-guide-icon {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
}
.dsh-sidechat-pro-guide-text {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}
.dsh-sidechat-pro-guide-title {
  overflow: hidden;
  font-size: 14px;
  line-height: 1.4;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.dsh-sidechat-pro-guide-description {
  overflow: hidden;
  color: var(--dsw-alias-label-tertiary);
  font-size: 11px;
  line-height: 1.4;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.dsh-sidechat-pro-action {
  padding: 3px 7px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  font: var(--dsw-font-xs-13, 12px/1.4 system-ui, sans-serif);
  white-space: nowrap;
  cursor: pointer;
}
.dsh-sidechat-pro-action:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); }
@media (hover: hover) {
  .dsh-sidechat-pro-action:hover:not(:disabled) {
    background: var(--dsw-alias-button-floating-hover, var(--dsw-alias-interactive-bg-hover));
    color: var(--dsw-alias-label-primary);
  }
}
.dsh-sidechat-pro-action:disabled { opacity: 0.65; cursor: default; }
.dsh-sidechat-pro-group-header { flex: none; display: flex; flex-direction: column; gap: 8px; padding: 10px 12px; border-bottom: 1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.22)); }
.dsh-sidechat-pro-group-title { font-size: 13px; font-weight: 600; }
.dsh-sidechat-pro-unified-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.dsh-sidechat-pro-unified-title-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.dsh-sidechat-pro-unified-badge { padding: 1px 7px; border-radius: 999px; background: var(--dsw-alias-bg-layer-3, rgba(127,127,127,.1)); color: var(--dsw-alias-label-secondary, inherit); font-size: 11px; line-height: 1.5; }
.dsh-sidechat-pro-unified-badge.is-group { color: var(--dsw-alias-brand-primary, #4d6bfe); }
.dsh-sidechat-pro-unified-hint { color: var(--dsw-alias-label-tertiary, rgba(127,127,127,.8)); font-size: 11px; line-height: 1.4; }
.dsh-sidechat-pro-unified-alert { flex: none; padding: 6px 12px; border-bottom: 1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.22)); background: var(--dsw-alias-bg-layer-3, rgba(127,127,127,.1)); color: var(--dsw-alias-state-error-primary, #e5484d); font-size: 12px; white-space: pre-wrap; }
.dsh-sidechat-pro-group-members { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.dsh-sidechat-pro-member-chip { display: inline-flex; align-items: center; gap: 2px; border: 1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.25)); border-radius: 8px; background: transparent; overflow: hidden; }
.dsh-sidechat-pro-member-icon { display: inline-flex; flex: none; align-items: center; justify-content: center; width: 14px; height: 14px; margin-left: 5px; color: var(--dsw-alias-label-secondary, inherit); }
.dsh-sidechat-pro-member-name { max-width: 180px; padding: 4px 6px; overflow: hidden; color: var(--dsw-alias-label-secondary, inherit); font: var(--dsw-font-xs-13, 12px/1.4 system-ui, sans-serif); white-space: nowrap; text-overflow: ellipsis; }
.dsh-sidechat-pro-member-remove { border: 0; background: transparent; color: var(--dsw-alias-label-tertiary, rgba(127,127,127,.8)); font: var(--dsw-font-xs-13, 12px/1.4 system-ui, sans-serif); cursor: pointer; padding: 4px 6px 4px 2px; }
.dsh-sidechat-pro-member-remove:hover { color: var(--dsw-alias-state-error-primary, #e5484d); }
.dsh-sidechat-pro-group-context { display: inline-flex; align-items: center; gap: 4px; color: var(--dsw-alias-label-secondary, inherit); font-size: 11px; cursor: pointer; }

.dsh-sidechat-pro-visually-hidden {
  position: absolute !important;
  width: 1px !important;
  height: 1px !important;
  margin: -1px !important;
  padding: 0 !important;
  overflow: hidden !important;
  clip-path: inset(50%) !important;
  border: 0 !important;
  white-space: nowrap !important;
}
.dsh-sidechat-pro-composer {
  box-sizing: border-box;
  display: flex;
  flex: none;
  flex-direction: column;
  align-items: center;
  width: 100%;
  padding: 0 var(--dsh-composer-side-clearance, 12px) 4px;
}
.dsh-sidechat-pro-composer-card {
  position: relative;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 6px;
  width: 100%;
  max-width: var(--dsh-composer-card-max-width, 760px);
  padding: 8px 8px 8px 14px;
  border: 0;
  --dsw-elevation-stroke-color: var(--dsw-alias-border-l2);
  border-radius: var(--dsw-radius-panel, 16px);
  background: var(--dsw-specific-input-major, var(--dsw-alias-bg-layer-1));
  box-shadow: var(--dsw-elevation-soft, 0 1px 3px rgba(0, 0, 0, 0.12));
  color: var(--dsw-alias-label-primary);
  font-size: var(--dsh-content-font-size, 14px);
  line-height: calc(24px + var(--dsh-content-font-delta, 0px));
}
.dsh-sidechat-pro-composer-card:focus-within {
  outline: 2px solid var(--dsw-alias-state-business-primary, #4d6bfe);
  outline-offset: -2px;
}
.dsh-sidechat-pro-composer-input {
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  min-block-size: calc(24px + var(--dsh-content-font-delta, 0px));
  max-block-size: min(var(--dsh-composer-text-max-height, 336px), 12lh);
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--dsw-alias-label-primary);
  font: inherit;
  line-height: inherit;
  resize: none;
  field-sizing: content;
  overflow-y: auto;
  outline: none;
  caret-color: var(--dsw-alias-state-business-primary, #4d6bfe);
}
.dsh-sidechat-pro-composer-input::placeholder {
  color: var(--dsw-alias-label-tertiary);
  opacity: 1;
}
.dsh-sidechat-pro-composer-input:disabled {
  cursor: default;
  opacity: 0.7;
}
.dsh-sidechat-pro-composer-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
  min-height: 28px;
}
.dsh-sidechat-pro-composer-hint {
  min-width: 0;
  overflow: hidden;
  color: var(--dsw-alias-label-tertiary);
  font: var(--dsw-font-xs-13, 11px/1.4 system-ui, sans-serif);
  white-space: nowrap;
  text-overflow: ellipsis;
}
.dsh-sidechat-pro-composer-actions {
  display: flex;
  flex: none;
  align-items: center;
  gap: 6px;
}
.dsh-sidechat-pro-composer-btn {
  box-sizing: border-box;
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  min-width: 28px;
  min-height: 28px;
  padding: 0;
  border-radius: 999px;
  font: inherit;
  cursor: pointer;
}
.dsh-sidechat-pro-composer-btn:focus-visible {
  outline: 2px solid var(--dsw-alias-state-business-primary, #4d6bfe);
  outline-offset: 2px;
}
.dsh-sidechat-pro-composer-btn:disabled {
  cursor: default;
  opacity: 0.4;
}
.dsh-sidechat-pro-composer-btn.is-send {
  border: 0;
  background: var(--dsw-alias-state-business-primary, #4d6bfe);
  color: #fff;
}
.dsh-sidechat-pro-composer-btn.is-stop {
  border: 1px solid var(--dsw-alias-border-l2, rgba(127, 127, 127, 0.25));
  background: var(--dsw-alias-bg-layer-3, rgba(127, 127, 127, 0.12));
  color: var(--dsw-alias-label-primary);
}
@media (hover: hover) {
  .dsh-sidechat-pro-composer-btn.is-send:hover:not(:disabled) { filter: brightness(1.06); }
  .dsh-sidechat-pro-composer-btn.is-stop:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); }
}
.dsh-sidechat-pro-composer-btn.is-send .dsh-sidechat-pro-spinner {
  border-color: rgba(255, 255, 255, 0.45);
  border-top-color: #fff;
}
.dsh-sidechat-pro-composer-error {
  color: var(--dsw-alias-state-error-primary, #e5484d);
  font-size: 11px;
  line-height: 1.4;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.dsh-sidechat-pro-composer-menu {
  position: absolute;
  right: 0;
  bottom: calc(100% + 6px);
  left: 0;
  z-index: 30;
  box-sizing: border-box;
  max-height: min(260px, 45vh);
  padding: 4px;
  overflow-y: auto;
  border: 1px solid var(--dsw-alias-border-l2, rgba(127, 127, 127, 0.25));
  border-radius: var(--dsw-radius-panel, 12px);
  background: var(--dsw-alias-bg-layer-2, var(--dsw-specific-input-major, #fff));
  box-shadow: var(--dsw-elevation-soft, 0 4px 16px rgba(0, 0, 0, 0.15));
  color: var(--dsw-alias-label-primary);
  font-size: 13px;
  line-height: 1.4;
}
.dsh-sidechat-pro-composer-menu-status {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px;
  color: var(--dsw-alias-label-tertiary);
  font-size: 12px;
}
.dsh-sidechat-pro-composer-menu-status.is-error {
  color: var(--dsw-alias-state-error-primary, #e5484d);
}
.dsh-sidechat-pro-composer-option {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 32px;
  padding: 6px 8px;
  border-radius: 8px;
  color: inherit;
  cursor: pointer;
}
.dsh-sidechat-pro-composer-option.is-selected,
.dsh-sidechat-pro-composer-option[aria-selected="true"] {
  background: var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, 0.1));
}
.dsh-sidechat-pro-composer-option-icon {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  color: var(--dsw-alias-label-secondary);
}
.dsh-sidechat-pro-composer-option-fallback {
  font-size: 13px;
  font-weight: 600;
}
.dsh-sidechat-pro-composer-option-text {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}
.dsh-sidechat-pro-composer-option-name {
  overflow: hidden;
  color: var(--dsw-alias-label-primary);
  white-space: nowrap;
  text-overflow: ellipsis;
}
.dsh-sidechat-pro-composer-option-description {
  overflow: hidden;
  color: var(--dsw-alias-label-tertiary);
  font-size: 11px;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.dsh-sidechat-pro-spinner-small {
  width: 12px;
  height: 12px;
  border-width: 1.5px;
}

@media (prefers-reduced-motion: reduce) {
  .dsh-sidechat-pro-spinner { animation: none; }
}
`

    function UnifiedChatTab({ useTabInfo, SessionProvider, renderSlot, sideChatApi, groupApi, t }) {
      const info = useTabInfo()
      const tab = info && info.tab ? info.tab : {}
      const parsed = parseSideChatAddress(tab.contentId) || parseSideChatAddress(tab.navigation && tab.navigation.address)
      const mainSessionId = parsed === undefined ? undefined : parsed.mainSessionId
      const [room, setRoom] = useState(null)
      const [error, setError] = useState('')
      const [notice, setNotice] = useState('')
      const [updatingContext, setUpdatingContext] = useState(false)

      useEffect(() => {
        let active = true
        if (mainSessionId === undefined || mainSessionId === '') {
          setError(t('group.missing'))
          return undefined
        }
        const load = () => {
          groupApi.getRoom(mainSessionId).then((value) => {
            if (!active) return
            if (value && value.room) setRoom(value.room)
            setError('')
          }, (cause) => {
            if (!active) return
            setError(cause && cause.message ? cause.message : t('group.load.error'))
          })
        }
        load()
        const timer = setInterval(load, 2000)
        return () => { active = false; clearInterval(timer) }
      }, [mainSessionId, groupApi, t])

      const applyRoom = (value) => {
        if (value && value.room) setRoom(value.room)
      }

      const members = room ? room.members : []
      const groupMode = members.length > 0

      const removeMember = async (memberId) => {
        if (!mainSessionId) return
        setNotice('')
        try {
          applyRoom(await groupApi.removeMember(mainSessionId, memberId))
        } catch (cause) {
          setNotice(cause && cause.message ? cause.message : String(cause))
        }
      }

      const setIncludeContext = async (checked) => {
        if (!mainSessionId || updatingContext) return
        setNotice('')
        setUpdatingContext(true)
        try {
          applyRoom(await groupApi.setIncludeContext(mainSessionId, checked))
        } catch (cause) {
          setNotice(cause && cause.message ? cause.message : String(cause))
        } finally {
          setUpdatingContext(false)
        }
      }

      const headerTitle = groupMode ? t('group.title') : t('guide.title')
      const modeLabel = groupMode ? t('unified.mode.group') : t('unified.mode.single')
      const modeHint = groupMode ? t('unified.group.hint') : t('unified.single.hint')
      const alertText = notice !== '' ? notice : error

      return h('div', {
        className: 'dsh-sidechat-pro-root',
        'data-dsh-sidechat-pro': '',
        'data-mode': groupMode ? 'group' : 'single',
      },
        h('div', { className: 'dsh-sidechat-pro-group-header dsh-sidechat-pro-unified-header' },
          h('div', { className: 'dsh-sidechat-pro-unified-top' },
            h('div', { className: 'dsh-sidechat-pro-unified-title-row' },
              h('span', { className: 'dsh-sidechat-pro-group-title' }, headerTitle),
              h('span', { className: 'dsh-sidechat-pro-unified-badge' + (groupMode ? ' is-group' : '') }, modeLabel)),
            h('span', { className: 'dsh-sidechat-pro-unified-hint' }, modeHint)),
          groupMode
            ? h('div', { className: 'dsh-sidechat-pro-group-members' },
              members.map(member => {
                const Icon = agentIconFor(member.providerName, member.alias)
                return h('span', { key: member.id, className: 'dsh-sidechat-pro-member-chip' },
                  h('span', { className: 'dsh-sidechat-pro-member-icon', 'aria-hidden': true }, h(Icon, { size: 14 })),
                  h('span', { className: 'dsh-sidechat-pro-member-name', title: member.providerName || member.alias }, member.alias),
                  h('button', {
                    type: 'button',
                    className: 'dsh-sidechat-pro-member-remove',
                    title: t('group.remove.member'),
                    'aria-label': t('group.remove.member'),
                    onClick: () => removeMember(member.id),
                  }, '×'))
              }))
            : null,
          groupMode
            ? h('label', { className: 'dsh-sidechat-pro-group-context' },
              h('input', {
                type: 'checkbox',
                checked: room !== null && room.includeMainContext === true,
                disabled: updatingContext || room === null,
                onChange: (event) => setIncludeContext(event.target.checked),
              }),
              t('group.include.context'))
            : null,
          ),
        alertText !== ''
          ? h('div', { className: 'dsh-sidechat-pro-unified-alert', role: 'alert' }, alertText)
          : null,
        h(SideChatPane, { useTabInfo, SessionProvider, renderSlot, sideChatApi, t }))
    }

    function injectStyle() {
      if (typeof document === 'undefined') return () => {}
      const existing = document.querySelector('style[' + STYLE_ATTR + ']')
      if (existing !== null) existing.remove()
      const style = document.createElement('style')
      style.setAttribute(STYLE_ATTR, '')
      style.textContent = cssText
      document.head.appendChild(style)
      return () => { style.remove() }
    }

    const inject = ['sessions', 'slots', 'locale', 'inputTriggers', 'sidebarRight', 'sidebarRightTabs', 'uiWorkspace']

    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, {
        zh, en, ja: en, es: en, fr: en, de: en, ru: en, pt: en,
      }), 'dsh-sidechat-pro: dictionaries')
      ctx.effect(injectStyle, 'dsh-sidechat-pro: styles')
      const t = ctx.locale.bind(NS)

      const openFromGuide = async (mainSessionId, tabId) => {
        if (typeof mainSessionId !== 'string' || mainSessionId === '') throw new Error('no main session')
        const value = await callHost('open', { mainSessionId })
        const sideSessionId = value && value.sideSessionId
        if (typeof sideSessionId !== 'string' || sideSessionId === '') throw new Error('Host did not return a side session')
        const address = sideChatAddress(sideSessionId, mainSessionId)
        ctx.sidebarRight.openResource(address, {
          kind: SIDE_KIND,
          ...(typeof tabId === 'string' ? { replaceTab: tabId } : {}),
        })
      }

      const sendTextToMain = async (mainSessionId, text) => {
        if (typeof mainSessionId !== 'string' || mainSessionId === '') throw new Error('main session is unknown')
        if (typeof text !== 'string' || text.trim() === '') throw new Error('reply text is empty')
        const reference = ctx.sessions.retain(mainSessionId, { source: 'dshSideChatProSend' })
        try {
          const ready = await reference.ready
          const result = await ready.session.prompt([{ type: 'text', text }], 'queue')
          if (!result || result.ok !== true) {
            const reason = result && result.error ? (result.error.message || result.error.code || String(result.error)) : 'main session refused the prompt'
            throw new Error(reason)
          }
        } finally {
          reference.release()
        }
      }

      const sendToMain = async (sideSessionId, messageId) => {
        const summary = ctx.sessions.list.getSnapshot().byId[sideSessionId]
        const mainSessionId = (summary && summary.parentId) || parentOfSide.get(sideSessionId)
        if (typeof mainSessionId !== 'string' || mainSessionId === '') throw new Error('main session is unknown')
        const text = await readAssistantText(ctx, sideSessionId, messageId)
        if (typeof text !== 'string' || text.trim() === '') throw new Error('assistant reply text is empty')
        await sendTextToMain(mainSessionId, text)
      }

      let fileReferenceRemote
      ctx.inject(['remote', 'remote:fileReferences'], (scope) => {
        fileReferenceRemote = scope.remote && scope.remote.fileReferences
      })
      const listFiles = async (sideSessionId, query, signal) => {
        if (typeof sideSessionId !== 'string' || !isSideSession(sideSessionId)) return []
        if (!fileReferenceRemote || typeof fileReferenceRemote.list !== 'function') {
          throw new Error('file references are unavailable')
        }
        const result = await fileReferenceRemote.list(sideSessionId, query, signal)
        if (!result || result.ok !== true) {
          const error = result && result.error
          const reason = error && (error.message || error.code) ? (error.message || error.code) : 'file reference lookup failed'
          throw new Error(String(reason))
        }
        const list = Array.isArray(result.value) ? result.value : []
        return list.filter(item => item && typeof item.path === 'string' && item.path !== '').slice(0, 100)
      }
      const stopSession = async (sideSessionId) => {
        if (typeof sideSessionId !== 'string' || !isSideSession(sideSessionId)) return
        const scoped = ctx.sessions.scope(sideSessionId)
        const conversation = scoped && scoped.get('conversation')
        if (!conversation || typeof conversation.cancel !== 'function') throw new Error('session cancel is unavailable')
        await conversation.cancel()
      }

      const sideChatApi = {
        sessions: ctx.sessions,
        sendToMain,
        listFiles,
        stopSession,
        composer: {
          triggerAt: composerTriggerAt,
          fileMentionText,
        },
      }
      const mainSessionIdOfSide = (sideSessionId) => {
        if (typeof sideSessionId !== 'string' || !isSideSession(sideSessionId)) return undefined
        let mainSessionId = parentOfSide.get(sideSessionId)
        if ((typeof mainSessionId !== 'string' || mainSessionId === '') && ctx.sessions && ctx.sessions.list) {
          try {
            const summary = ctx.sessions.list.getSnapshot().byId[sideSessionId]
            if (summary && typeof summary.parentId === 'string') mainSessionId = summary.parentId
          } catch { /* ignore */ }
        }
        return typeof mainSessionId === 'string' && mainSessionId !== '' ? mainSessionId : undefined
      }
      const roomCache = new Map()
      const availableCache = new Map()
      const rememberValue = (mainSessionId, value) => {
        if (!value) return
        if (value.room && typeof value.room.mainSessionId === 'string') roomCache.set(value.room.mainSessionId, value.room)
        if (Array.isArray(value.availableProviders)) availableCache.set(mainSessionId, value.availableProviders)
      }
      const getRoom = async (mainSessionId) => {
        const value = await callHost('group-room', { mainSessionId })
        rememberValue(mainSessionId, value)
        return value
      }
      const groupApi = {
        getRoom,
        addMember: async (mainSessionId, providerName) => {
          const value = await callHost('group-add-member', { mainSessionId, providerName })
          rememberValue(mainSessionId, value)
          return value
        },
        removeMember: async (mainSessionId, memberId) => {
          const value = await callHost('group-remove-member', { mainSessionId, memberId })
          rememberValue(mainSessionId, value)
          return value
        },
        setIncludeContext: async (mainSessionId, includeMainContext) => {
          const value = await callHost('group-set-context', { mainSessionId, includeMainContext })
          rememberValue(mainSessionId, value)
          return value
        },
      }
      const mentionSource = {
        trigger: '@',
        name: 'dsh-sidechat-pro',
        order: -10,
        showGroupTitle: false,
        async candidates(session, req) {
          const mainSessionId = mainSessionIdOfSide(session && session.sessionId)
          if (mainSessionId === undefined) return []
          const query = req && typeof req.query === 'string' ? req.query.trim().toLowerCase() : ''
          let room = roomCache.get(mainSessionId)
          let available = availableCache.get(mainSessionId)
          if (room === undefined || available === undefined) {
            try {
              await getRoom(mainSessionId)
              room = roomCache.get(mainSessionId)
              available = availableCache.get(mainSessionId)
            } catch {
              room = roomCache.get(mainSessionId)
              available = availableCache.get(mainSessionId)
            }
          }
          const rows = []
          const members = room && Array.isArray(room.members) ? room.members : []
          const memberProviders = new Set(members.map(member => member.providerName))
          for (const member of members) {
            const alias = typeof member.alias === 'string' && member.alias !== '' ? member.alias : member.providerName
            if (typeof alias !== 'string' || alias === '') continue
            const haystack = (alias + ' ' + (member.providerName || '')).toLowerCase()
            if (query !== '' && !haystack.includes(query)) continue
            rows.push({
              name: alias,
              label: alias,
              description: (member.acp ? 'ACP · ' : '') + (member.providerName || ''),
              icon: agentIconFor(member.providerName, alias),
              value: 'member:' + member.id,
            })
          }
          const candidates = Array.isArray(available) ? available : []
          for (const provider of candidates) {
            if (!provider || provider.compatible !== true || typeof provider.name !== 'string' || provider.name === '') continue
            const canonical = typeof provider.providerName === 'string' && provider.providerName !== '' ? provider.providerName : provider.name
            if (memberProviders.has(canonical)) continue
            const aliases = Array.isArray(provider.aliases) ? provider.aliases : []
            const haystack = [provider.name, canonical, ...aliases].filter(value => typeof value === 'string').join(' ').toLowerCase()
            if (query !== '' && !haystack.includes(query)) continue
            rows.push({
              name: provider.name,
              description: (provider.acp === true ? 'ACP · ' : '') + t('mention.provider.add'),
              icon: agentIconFor(provider.name, canonical, ...aliases),
              value: 'provider:' + canonical,
            })
          }
          const mainName = t('mention.main.name')
          const mainHaystack = [mainName, t('mention.main.label'), 'main', '主会话', 'main session'].join(' ').toLowerCase()
          if (query === '' || mainHaystack.includes(query)) {
            rows.push({
              name: mainName,
              label: t('mention.main.label'),
              description: t('mention.main.description'),
              icon: 'session',
              value: 'main',
            })
          }
          return rows
        },
        onPick(pick) {
          if (!pick || !pick.candidate || typeof pick.candidate.name !== 'string') return undefined
          if (pick.action !== undefined && pick.action !== 'pick') return undefined
          const value = pick.candidate.value
          if (typeof value === 'string' && value.startsWith('provider:')) {
            const providerName = value.slice('provider:'.length)
            const mainSessionId = mainSessionIdOfSide(pick.session && pick.session.sessionId)
            if (mainSessionId !== undefined && providerName !== '') {
              void groupApi.addMember(mainSessionId, providerName).catch(() => {})
            }
          }
          return { text: '@' + pick.candidate.name + ' ' }
        },
      }

      ctx.effect(() => ctx.inputTriggers.registerSource(mentionSource), 'dsh-sidechat-pro: @ mentions')

      const SideChatComposer = (props) => {
        const sessionId = props.sessionId
        const tr = typeof props.t === 'function' ? props.t : t
        const input = props.useInput(state => state)
        const session = props.useSession(state => state)
        const running = session !== null && session !== undefined && session.running === true
        const removed = session !== null && session !== undefined && session.removed === true
        const live = session !== null && session !== undefined && session.openState === 'open'
        const promptError = session !== null && session !== undefined ? session.promptError : null
        const promptDenied = props.useAccess('session/prompt') === false
        const cancelDenied = props.useAccess('session/cancel') === false
        const inputActions = props.inputActions
        const draft = input && typeof input.draft === 'string' ? input.draft : ''
        const phase = input && typeof input.phase === 'string' ? input.phase : 'plain'
        const busy = phase === 'adjudicating' || phase === 'submitting' || phase === 'sending'
        const actionsAvailable = Boolean(inputActions
          && typeof inputActions.setDraft === 'function'
          && typeof inputActions.submit === 'function')
        const disabled = removed || !live || promptDenied || busy || !actionsAvailable
        const canStop = running && !cancelDenied
        const uid = 'dsh-sidechat-pro-composer-' + String(sessionId || 'unknown')
        const labelId = uid + '-label'
        const inputId = uid + '-input'
        const hintId = uid + '-hint'
        const listboxId = uid + '-listbox'
        const textareaRef = useRef(null)
        const pendingSelectionRef = useRef(null)
        const [focused, setFocused] = useState(false)
        const [caret, setCaret] = useState(null)
        const [composing, setComposing] = useState(false)
        const [dismissedKey, setDismissedKey] = useState(null)
        const [candidates, setCandidates] = useState([])
        const [loading, setLoading] = useState(false)
        const [loadError, setLoadError] = useState('')
        const [loadedKey, setLoadedKey] = useState('')
        const [selected, setSelected] = useState(0)

        const safeCaret = caret === null ? null : Math.min(caret, draft.length)
        const trigger = useMemo(
          () => (focused && safeCaret !== null && !composing ? composerTriggerAt(draft, safeCaret) : undefined),
          [draft, safeCaret, focused, composing],
        )
        const triggerKey = trigger === undefined
          ? ''
          : [trigger.kind, trigger.start, trigger.end, trigger.quoted ? 'q' : 'u', trigger.query].join(':')
        const activeTrigger = !disabled && trigger !== undefined && dismissedKey !== triggerKey ? trigger : undefined
        const activeKey = activeTrigger === undefined
          ? ''
          : [activeTrigger.kind, activeTrigger.start, activeTrigger.end, activeTrigger.quoted ? 'q' : 'u', activeTrigger.query].join(':')
        const menuOpen = activeTrigger !== undefined
        const visibleCandidates = loadedKey === activeKey ? candidates : []
        const showLoading = menuOpen && (loading || loadedKey !== activeKey)
        const selectedIndex = visibleCandidates.length === 0 ? 0 : Math.min(Math.max(selected, 0), visibleCandidates.length - 1)
        const menuOptionId = index => uid + '-option-' + index

        useEffect(() => {
          setCaret(null)
          setComposing(false)
          setDismissedKey(null)
          setCandidates([])
          setLoading(false)
          setLoadError('')
          setLoadedKey('')
          setSelected(0)
          pendingSelectionRef.current = null
        }, [sessionId])

        useSafeLayoutEffect(() => {
          const position = pendingSelectionRef.current
          if (position === null) return
          const element = textareaRef.current
          if (!element) return
          pendingSelectionRef.current = null
          const bounded = Math.max(0, Math.min(position, element.value.length))
          if (typeof element.focus === 'function') element.focus()
          if (typeof element.setSelectionRange === 'function') element.setSelectionRange(bounded, bounded)
          setCaret(bounded)
          setFocused(true)
        }, [draft])

        useEffect(() => {
          if (!inputActions || typeof inputActions.persistDraft !== 'function') return undefined
          const timer = setTimeout(() => { inputActions.persistDraft() }, 300)
          return () => clearTimeout(timer)
        }, [draft, sessionId, inputActions])

        useEffect(() => {
          if (activeKey === '' || activeTrigger === undefined) {
            setCandidates([])
            setLoading(false)
            setLoadError('')
            setLoadedKey('')
            setSelected(0)
            return undefined
          }
          const controller = new AbortController()
          let active = true
          const kind = activeTrigger.kind
          const query = activeTrigger.query
          setCandidates([])
          setLoading(true)
          setLoadError('')
          setLoadedKey('')
          setSelected(0)
          const load = async () => {
            try {
              const rows = kind === '@'
                ? await mentionSource.candidates({ sessionId }, { query, signal: controller.signal })
                : await sideChatApi.listFiles(sessionId, query, controller.signal)
              if (!active || controller.signal.aborted) return
              setCandidates(Array.isArray(rows) ? rows : [])
              setLoadedKey(activeKey)
              setLoading(false)
            } catch (cause) {
              if (!active || controller.signal.aborted) return
              if (!cause || cause.name !== 'AbortError') {
                console.warn('[dsh-side-chat-pro] composer candidates failed:', cause)
              }
              setCandidates([])
              setLoadError(kind === '$' ? tr('composer.filesUnavailable') : tr('composer.loadFailed'))
              setLoadedKey(activeKey)
              setLoading(false)
            }
          }
          const timer = setTimeout(() => { void load() }, 80)
          return () => {
            active = false
            clearTimeout(timer)
            controller.abort()
          }
        }, [activeKey, sessionId])

        useEffect(() => {
          if (!menuOpen || visibleCandidates.length === 0) return
          if (typeof document === 'undefined') return
          const element = document.getElementById(menuOptionId(selectedIndex))
          if (element && typeof element.scrollIntoView === 'function') {
            element.scrollIntoView({ block: 'nearest' })
          }
        }, [menuOpen, selectedIndex, activeKey, loadedKey])

        const updateCaret = (element) => {
          if (!element) return
          if (element.selectionStart === element.selectionEnd) setCaret(element.selectionStart)
          else setCaret(null)
        }

        const handleChange = (event) => {
          if (disabled || !actionsAvailable) return
          const value = event.target.value
          inputActions.setDraft(value)
          updateCaret(event.target)
        }

        const handleSelect = (event) => {
          updateCaret(event.currentTarget)
        }

        const handleFocus = (event) => {
          setFocused(true)
          updateCaret(event.currentTarget)
        }

        const handleBlur = () => {
          setFocused(false)
          if (inputActions && typeof inputActions.persistDraft === 'function') inputActions.persistDraft()
        }

        const handleCompositionStart = () => {
          setComposing(true)
        }

        const handleCompositionEnd = (event) => {
          setComposing(false)
          updateCaret(event.currentTarget)
        }

        const dismissMenu = () => {
          if (trigger !== undefined) setDismissedKey(triggerKey)
        }

        const selectCandidate = (index) => {
          if (activeTrigger === undefined) return
          const row = visibleCandidates[index]
          if (!row) return
          let inserted
          if (activeTrigger.kind === '@') {
            const pick = mentionSource.onPick({ action: 'pick', session: { sessionId }, candidate: row })
            inserted = pick && typeof pick.text === 'string' ? pick.text : '@' + String(row.name || '') + ' '
          } else {
            inserted = fileMentionText(row.path, row.kind, activeTrigger.quoted)
          }
          if (typeof inserted !== 'string' || inserted === '') return
          const start = activeTrigger.start
          const end = activeTrigger.end
          const next = draft.slice(0, start) + inserted + draft.slice(end)
          const position = start + inserted.length
          setDismissedKey(null)
          if (next === draft) {
            const element = textareaRef.current
            if (element) {
              if (typeof element.focus === 'function') element.focus()
              if (typeof element.setSelectionRange === 'function') element.setSelectionRange(position, position)
            }
            setCaret(position)
            setFocused(true)
            return
          }
          pendingSelectionRef.current = position
          inputActions.setDraft(next)
          if (typeof inputActions.persistDraft === 'function') inputActions.persistDraft()
        }

        const submitDraft = () => {
          if (disabled || !actionsAvailable || draft.trim() === '') return
          setDismissedKey(triggerKey !== '' ? triggerKey : null)
          if (typeof inputActions.persistDraft === 'function') inputActions.persistDraft()
          inputActions.submit()
        }

        const stopRun = () => {
          if (cancelDenied) return
          Promise.resolve(sideChatApi.stopSession(sessionId)).catch((cause) => {
            console.warn('[dsh-side-chat-pro] stop failed:', cause)
          })
        }

        const handleKeyDown = (event) => {
          const native = event.nativeEvent || event
          if (native.isComposing === true || native.keyCode === 229 || event.keyCode === 229) return
          if (menuOpen && event.key === 'Escape') {
            event.preventDefault()
            dismissMenu()
            return
          }
          if (menuOpen) {
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault()
              if (visibleCandidates.length > 0) {
                const delta = event.key === 'ArrowDown' ? 1 : -1
                setSelected((selectedIndex + delta + visibleCandidates.length) % visibleCandidates.length)
              }
              return
            }
            if (event.key === 'Tab') {
              event.preventDefault()
              if (visibleCandidates.length > 0) selectCandidate(selectedIndex)
              else if (!showLoading) dismissMenu()
              return
            }
            if (event.key === 'Enter' && !event.shiftKey) {
              if (visibleCandidates.length > 0) {
                event.preventDefault()
                selectCandidate(selectedIndex)
                return
              }
              if (showLoading) {
                event.preventDefault()
                return
              }
            }
          }
          if (event.key === 'Enter' && !event.shiftKey && !event.altKey) {
            event.preventDefault()
            submitDraft()
          }
        }

        const handleFormSubmit = (event) => {
          event.preventDefault()
          submitDraft()
        }

        const menuOptionMouseDown = (event) => {
          event.preventDefault()
        }

        const promptErrorText = promptError && promptError.error
          ? String(promptError.error.message || promptError.error.code || promptError.error)
          : null

        const optionDescription = (row) => {
          if (activeTrigger === undefined) return ''
          if (activeTrigger.kind === '@') return typeof row.description === 'string' ? row.description : ''
          return tr(row.kind === 'directory' ? 'composer.directory' : 'composer.file')
        }

        const optionName = (row) => {
          if (activeTrigger === undefined) return ''
          if (activeTrigger.kind === '@') return String(row.label || row.name || '')
          return String(row.path || '')
        }

        const optionIcon = (row) => {
          if (activeTrigger === undefined) return null
          return activeTrigger.kind === '@'
            ? h(ComposerCandidateIcon, { icon: row.icon, size: 16 })
            : h(ComposerFileIcon, { kind: row.kind, size: 16 })
        }

        let menu = null
        if (menuOpen) {
          const hasOptions = visibleCandidates.length > 0
          menu = h('div', {
            className: 'dsh-sidechat-pro-composer-menu',
            id: listboxId,
            role: hasOptions ? 'listbox' : undefined,
            'aria-label': hasOptions
              ? (activeTrigger.kind === '@' ? tr('composer.mentionMenu') : tr('composer.fileMenu'))
              : undefined,
            'aria-busy': showLoading ? 'true' : undefined,
          },
            showLoading
              ? h('div', { className: 'dsh-sidechat-pro-composer-menu-status', role: 'status' },
                  h('span', { className: 'dsh-sidechat-pro-spinner dsh-sidechat-pro-spinner-small', 'aria-hidden': true }),
                  h('span', null, tr('composer.loading')))
              : loadError !== ''
                ? h('div', { className: 'dsh-sidechat-pro-composer-menu-status is-error', role: 'alert' }, loadError)
                : !hasOptions
                  ? h('div', { className: 'dsh-sidechat-pro-composer-menu-status', role: 'status' }, tr('composer.noMatches'))
                  : visibleCandidates.map((row, index) => h('div', {
                      key: String(row.value || row.path || row.name || '') + ':' + index,
                      id: menuOptionId(index),
                      role: 'option',
                      'aria-selected': index === selectedIndex ? 'true' : 'false',
                      className: 'dsh-sidechat-pro-composer-option' + (index === selectedIndex ? ' is-selected' : ''),
                      onMouseDown: menuOptionMouseDown,
                      onMouseEnter: () => setSelected(index),
                      onClick: () => selectCandidate(index),
                    },
                      h('span', { className: 'dsh-sidechat-pro-composer-option-icon', 'aria-hidden': true }, optionIcon(row)),
                      h('span', { className: 'dsh-sidechat-pro-composer-option-text' },
                        h('span', { className: 'dsh-sidechat-pro-composer-option-name' }, optionName(row)),
                        optionDescription(row) !== ''
                          ? h('span', { className: 'dsh-sidechat-pro-composer-option-description' }, optionDescription(row))
                          : null))))
        }

        return h('form', {
          className: 'dsh-sidechat-pro-composer',
          onSubmit: handleFormSubmit,
          'data-dsh-sidechat-pro-composer': '',
          'data-composer-session': sessionId || '',
        },
          h('div', { className: 'dsh-sidechat-pro-composer-card' + (disabled ? ' is-disabled' : ''), 'data-composer-card': '' },
            menu,
            h('label', { className: 'dsh-sidechat-pro-visually-hidden', htmlFor: inputId, id: labelId }, tr('composer.label')),
            h('textarea', {
              ref: textareaRef,
              id: inputId,
              className: 'dsh-sidechat-pro-composer-input',
              value: draft,
              rows: 1,
              disabled,
              placeholder: tr('composer.placeholder'),
              'aria-labelledby': labelId,
              'aria-describedby': hintId,
              'aria-autocomplete': 'list',
              'aria-haspopup': 'listbox',
              'aria-expanded': menuOpen ? 'true' : 'false',
              'aria-controls': menuOpen ? listboxId : undefined,
              'aria-activedescendant': menuOpen && visibleCandidates.length > 0 ? menuOptionId(selectedIndex) : undefined,
              'aria-busy': busy ? 'true' : undefined,
              onChange: handleChange,
              onKeyDown: handleKeyDown,
              onSelect: handleSelect,
              onFocus: handleFocus,
              onBlur: handleBlur,
              onCompositionStart: handleCompositionStart,
              onCompositionEnd: handleCompositionEnd,
              spellCheck: false,
              autoCapitalize: 'off',
              autoCorrect: 'off',
            }),
            promptErrorText !== null
              ? h('div', { className: 'dsh-sidechat-pro-composer-error', role: 'alert' }, promptErrorText)
              : null,
            h('div', { className: 'dsh-sidechat-pro-composer-footer' },
              h('span', { id: hintId, className: 'dsh-sidechat-pro-composer-hint' }, tr('composer.hint')),
              h('div', { className: 'dsh-sidechat-pro-composer-actions' },
                canStop
                  ? h('button', {
                      type: 'button',
                      className: 'dsh-sidechat-pro-composer-btn is-stop',
                      'aria-label': tr('composer.stop'),
                      title: tr('composer.stop'),
                      onClick: stopRun,
                    },
                      h('svg', { viewBox: '0 0 16 16', width: 12, height: 12, fill: 'none', 'aria-hidden': true, focusable: 'false' },
                        h('rect', { x: '4', y: '4', width: '8', height: '8', rx: '1.5', fill: 'currentColor' })))
                  : null,
                h('button', {
                  type: 'submit',
                  className: 'dsh-sidechat-pro-composer-btn is-send',
                  'aria-label': phase === 'sending' ? tr('composer.sending') : tr('composer.send'),
                  title: tr('composer.send'),
                  disabled: disabled || draft.trim() === '',
                  'aria-busy': phase === 'sending' ? 'true' : undefined,
                },
                  phase === 'sending'
                    ? h('span', { className: 'dsh-sidechat-pro-spinner dsh-sidechat-pro-spinner-small', 'aria-hidden': true })
                    : h('svg', { viewBox: '0 0 16 16', width: 14, height: 14, fill: 'none', 'aria-hidden': true, focusable: 'false' },
                        h('path', { d: 'M8 13V3m0 0L4 7m4-4 4 4', stroke: 'currentColor', strokeWidth: '1.8', strokeLinecap: 'round', strokeLinejoin: 'round' })))))
          ))
      }


      const chatInjected = {
        openWorkspace: (workspaceId, adopt) => ctx.uiWorkspace.openWorkspace(workspaceId, adopt),
      }

      ctx.effect(() => ctx.sidebarRightTabs.register({
        id: SIDE_ID,
        kind: SIDE_KIND,
        patterns: [ADDRESS_PATTERN],
        priority: 'extension',
        canOpen: (address) => parseSideChatAddress(address) !== undefined,
        title: () => t('tab.title'),
        guide: [{
          id: 'new',
          order: 40,
          title: () => t('guide.title'),
          description: () => t('guide.description'),
          icon: SideChatGuideIcon,
        }],
      }), 'dsh-sidechat-pro: right-sidebar tab type')

      ctx.effect(() => ctx.slots.inject('sidebar.right.tab.guide.entry', () => ctx.slots.register({
        name: 'sidebar.right.tab.guide.entry',
        key: SIDE_ID,
        locale: NS,
        inject: () => ({ openFromGuide }),
      }, GuideEntry)), 'dsh-sidechat-pro: Start page entry')

      ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
        name: 'sidebar.right.pane.tab',
        key: SIDE_ID,
        locale: NS,
        inject: () => ({ sideChatApi, groupApi }),
        children: {
          'dsh-sidechat-pro.conversation': { kind: 'single', scope: 'session', inject: chatInjected },
        },
      }, UnifiedChatTab)), 'dsh-sidechat-pro: right-sidebar tab body')

      ctx.effect(() => ctx.slots.inject('dsh-sidechat-pro.conversation', () => ctx.slots.register({
        name: 'dsh-sidechat-pro.conversation',
      }, ConversationSlotPanel)), 'dsh-sidechat-pro: embedded Conversation')

      ctx.effect(() => ctx.slots.inject('conversation.composer', () => ctx.slots.register({
        name: 'conversation.composer',
        priority: 2,
        locale: NS,
        select: (owner) => {
          if (!owner || owner.pendingInteraction !== undefined && owner.pendingInteraction !== null) return null
          if (!isSideSession(owner.sessionId)) return null
          return { sessionId: owner.sessionId }
        },
      }, SideChatComposer)), 'dsh-sidechat-pro: sidechat composer')

      ctx.effect(() => ctx.slots.inject('conversation.chat.assistant-actions', () => ctx.slots.register({
        name: 'conversation.chat.assistant-actions',
        id: 'dsh-sidechat-pro.send',
        order: 30,
        locale: NS,
        inject: (sessionId) => ({
          sendToMain: (messageId) => sideChatApi.sendToMain(sessionId, messageId),
        }),
      }, SendToMainAction)), 'dsh-sidechat-pro: send to main action')

      ctx.effect(() => () => { parentOfSide.clear() }, 'dsh-sidechat-pro: client state')
    }

    return { inject, apply }
  },
})
