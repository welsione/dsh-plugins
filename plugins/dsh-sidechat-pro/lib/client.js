window.__ModuleLoader__.load({
  id: 'dsh-side-chat-pro',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useState } = React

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
      'guide.description': '在右侧栏打开旁侧对话，读取主对话上下文',
      'tab.title': '旁侧对话',
      'loading': '正在打开旁侧对话…',
      'error.open': '无法打开旁侧对话，请关闭此标签后重试。',
      'error.missing': '旁侧对话会话信息缺失，请关闭此标签后重试。',
      'action.send': '发送到主对话',
      'action.sending': '发送中…',
      'action.done': '已发送',
      'action.failed': '发送失败',
      'action.aria': '把这条回答直接发送到主对话并唤醒主 Agent',
    }
    const en = {
      'guide.title': 'Side chat',
      'guide.description': 'Open a side chat in the right sidebar with the main conversation as live context',
      'tab.title': 'Side chat',
      'loading': 'Opening side chat…',
      'error.open': 'Could not open the side chat. Close this tab and try again.',
      'error.missing': 'The side-chat session information is missing. Close this tab and try again.',
      'action.send': 'Send to main chat',
      'action.sending': 'Sending…',
      'action.done': 'Sent',
      'action.failed': 'Send failed',
      'action.aria': 'Send this reply directly to the main conversation and wake the main agent',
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

    function SideChatTab({ useTabInfo, SessionProvider, renderSlot, sideChatApi, t }) {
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
      return h('div', { className: 'dsh-sidechat-pro-root', 'data-dsh-sidechat-pro': '' },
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
@media (prefers-reduced-motion: reduce) {
  .dsh-sidechat-pro-spinner { animation: none; }
}
`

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

    const inject = ['sessions', 'slots', 'locale', 'sidebarRight', 'sidebarRightTabs', 'uiWorkspace']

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

      const sendToMain = async (sideSessionId, messageId) => {
        const summary = ctx.sessions.list.getSnapshot().byId[sideSessionId]
        const mainSessionId = (summary && summary.parentId) || parentOfSide.get(sideSessionId)
        if (typeof mainSessionId !== 'string' || mainSessionId === '') throw new Error('main session is unknown')
        const text = await readAssistantText(ctx, sideSessionId, messageId)
        if (typeof text !== 'string' || text.trim() === '') throw new Error('assistant reply text is empty')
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

      const sideChatApi = {
        sessions: ctx.sessions,
        sendToMain,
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
        inject: () => ({ sideChatApi }),
        children: {
          'dsh-sidechat-pro.conversation': { kind: 'single', scope: 'session', inject: chatInjected },
        },
      }, SideChatTab)), 'dsh-sidechat-pro: right-sidebar tab body')

      ctx.effect(() => ctx.slots.inject('dsh-sidechat-pro.conversation', () => ctx.slots.register({
        name: 'dsh-sidechat-pro.conversation',
      }, ConversationSlotPanel)), 'dsh-sidechat-pro: embedded Conversation')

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
