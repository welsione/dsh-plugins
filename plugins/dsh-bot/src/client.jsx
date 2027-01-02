import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'

const NS = 'dshBot'
const PANEL_ID = 'dsh-bot-panel'
const PANEL_KIND = 'dsh-bot'
const API = '/api/dsh-bot'
const STYLE_ATTR = 'data-dsh-bot-style'

const zh = {
  'guide.title': 'Bot 总机',
  'guide.description': 'Root 与工作区 Bot、文本对话、委派与安全确认',
  'panel.title': 'Bot 总机',
  'root': '总机',
  'returnRoot': '回到总机',
  'create': '新建 Bot',
  'configure': '配置',
  'send': '发送',
  'placeholder': '输入消息，或 /bot help',
  'empty': '向当前 Bot 发送一条文本消息。',
  'approve': '批准',
  'reject': '拒绝',
  'confirmTitle': '需要确认',
  'tasks': '委派',
  'save': '保存',
  'cancel': '取消',
  'name': '名称',
  'id': 'ID',
  'workspace': '工作区路径',
  'aliases': '别名（逗号分隔）',
  'theme': '主题色',
  'voice': 'Voice ID',
  'avatar': 'Avatar ID',
  'safety': '安全确认',
  'safety.strict': '严格',
  'safety.standard': '标准',
  'safety.open': '宽松',
  'prompt': '系统提示',
  'sync': '结束后同步摘要到 Root',
  'enabled': '启用',
  'disable': '停用',
  'delete': '删除',
  'loading': '正在读取 Bot 总机…',
  'error': '无法连接 dsh-bot，请确认插件已启用。',
  'settings': '设置',
  'switchboard': '总机',
}

const en = {
  'guide.title': 'Bot switchboard',
  'guide.description': 'Root and workspace Bots, text chat, delegation, and safety confirmation',
  'panel.title': 'Bot switchboard',
  'root': 'Root',
  'returnRoot': 'Return to root',
  'create': 'New Bot',
  'configure': 'Configure',
  'send': 'Send',
  'placeholder': 'Message the active Bot, or /bot help',
  'empty': 'Send a text message to the active Bot.',
  'approve': 'Approve',
  'reject': 'Reject',
  'confirmTitle': 'Confirmation required',
  'tasks': 'Delegations',
  'save': 'Save',
  'cancel': 'Cancel',
  'name': 'Name',
  'id': 'ID',
  'workspace': 'Workspace path',
  'aliases': 'Aliases (comma separated)',
  'theme': 'Theme color',
  'voice': 'Voice ID',
  'avatar': 'Avatar ID',
  'safety': 'Safety gate',
  'safety.strict': 'Strict',
  'safety.standard': 'Standard',
  'safety.open': 'Open',
  'prompt': 'System prompt',
  'sync': 'Sync summary to Root when done',
  'enabled': 'Enabled',
  'disable': 'Disable',
  'delete': 'Delete',
  'loading': 'Loading Bot switchboard…',
  'error': 'Cannot reach dsh-bot. Confirm the plugin is enabled.',
  'settings': 'Settings',
  'switchboard': 'Switchboard',
}

const CSS = `
.dsh-bot-panel { display:flex; flex-direction:column; height:100%; min-height:0; color:var(--dsw-alias-label-primary); background:var(--dsw-alias-bg-layer-1, #fff); font-family:inherit; }
.dsh-bot-top { display:flex; align-items:center; gap:10px; padding:12px 14px 8px; }
.dsh-bot-top-copy { min-width:0; flex:1; }
.dsh-bot-kicker { font-size:11px; letter-spacing:.04em; text-transform:uppercase; color:var(--dsw-alias-label-tertiary); }
.dsh-bot-title { font-size:15px; font-weight:600; line-height:1.3; }
.dsh-bot-iconbtn, .dsh-bot-btn { border:0; cursor:pointer; font:inherit; color:inherit; background:transparent; }
.dsh-bot-btn { padding:6px 10px; border-radius:999px; background:var(--dsw-alias-interactive-bg-hover, #2631480f); font-size:12px; }
.dsh-bot-btn.is-primary { background:var(--dsw-alias-brand-primary, #4D6BFE); color:#fff; }
.dsh-bot-btn.is-danger { color:var(--dsw-alias-state-error-primary, #e5484d); }
.dsh-bot-stage { padding:4px 14px 10px; display:flex; flex-direction:column; gap:12px; overflow:auto; }
.dsh-bot-rootcard { display:flex; align-items:center; gap:12px; padding:10px 12px; border-radius:16px; background:color-mix(in srgb, var(--dsw-alias-label-primary) 4%, transparent); border:0.5px solid var(--dsw-alias-border-l3, #0000001f); cursor:pointer; }
.dsh-bot-rootcard.is-active { box-shadow:0 0 0 1.5px var(--bot-color, #4D6BFE); }
.dsh-bot-group { display:flex; flex-direction:column; gap:8px; }
.dsh-bot-group-label { font-size:11px; color:var(--dsw-alias-label-tertiary); padding:0 2px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.dsh-bot-row { display:flex; gap:10px; flex-wrap:wrap; }
.dsh-bot-chip { display:flex; flex-direction:column; align-items:center; gap:6px; width:72px; padding:6px 4px; border:0; background:transparent; cursor:pointer; color:inherit; }
.dsh-bot-chip-name { max-width:72px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-size:11px; color:var(--dsw-alias-label-secondary); }
.dsh-bot-orb { position:relative; width:var(--orb-size, 44px); height:var(--orb-size, 44px); border-radius:50%; flex:none; }
.dsh-bot-orb-core { position:absolute; inset:18%; border-radius:50%; background:radial-gradient(circle at 32% 28%, #fff 0%, var(--bot-color, #4D6BFE) 42%, color-mix(in srgb, var(--bot-color, #4D6BFE) 40%, #0b1220) 100%); box-shadow:0 0 16px color-mix(in srgb, var(--bot-color, #4D6BFE) 55%, transparent); }
.dsh-bot-orb-ring { position:absolute; inset:0; border-radius:50%; border:1.5px solid color-mix(in srgb, var(--bot-color, #4D6BFE) 70%, transparent); }
.dsh-bot-orb-aura { position:absolute; inset:-18%; border-radius:50%; background:radial-gradient(circle, color-mix(in srgb, var(--bot-color, #4D6BFE) 35%, transparent), transparent 70%); }
.dsh-bot-orb[data-state="idle"] .dsh-bot-orb-core { animation:dsh-bot-breathe 3.2s ease-in-out infinite; }
.dsh-bot-orb[data-state="listening"] .dsh-bot-orb-ring { animation:dsh-bot-listen 1.1s ease-in-out infinite; }
.dsh-bot-orb[data-state="thinking"] .dsh-bot-orb-ring, .dsh-bot-orb[data-state="working"] .dsh-bot-orb-ring { animation:dsh-bot-spin 1.4s linear infinite; border-style:dashed; }
.dsh-bot-orb[data-state="speaking"] .dsh-bot-orb-core { animation:dsh-bot-speak .7s ease-in-out infinite; }
.dsh-bot-orb[data-state="interrupted"] .dsh-bot-orb-core { animation:dsh-bot-interrupt .28s ease-in-out infinite; }
.dsh-bot-orb[data-state="ai_interrupting"] .dsh-bot-orb-ring { animation:dsh-bot-ai-interrupt .55s ease-in-out infinite; border-color:#67e8f9; }
.dsh-bot-orb[data-state="confirming"] .dsh-bot-orb-aura { background:radial-gradient(circle, rgba(245, 158, 11, .7), transparent 70%); animation:dsh-bot-alert 1s ease-in-out infinite; }
.dsh-bot-orb[data-state="confirming"] .dsh-bot-orb-ring { border-color:#f59e0b; box-shadow:0 0 12px rgba(245,158,11,.7); }
.dsh-bot-orb[data-state="confirming"] .dsh-bot-orb-core { background:radial-gradient(circle at 32% 28%, #fff 0%, #f59e0b 42%, #92400e 100%); box-shadow:0 0 18px rgba(245,158,11,.7); }
.dsh-bot-orb.is-active .dsh-bot-orb-ring { box-shadow:0 0 0 3px color-mix(in srgb, var(--bot-color, #4D6BFE) 28%, transparent); }
.dsh-bot-orb.is-disabled { filter:grayscale(.7); opacity:.55; }
.dsh-bot-tasks { display:flex; gap:8px; overflow:auto; padding:0 14px 8px; }
.dsh-bot-task { display:flex; align-items:center; gap:8px; min-width:140px; padding:6px 8px; border-radius:12px; background:color-mix(in srgb, var(--dsw-alias-label-primary) 5%, transparent); }
.dsh-bot-task-bar { flex:1; height:4px; border-radius:99px; background:color-mix(in srgb, var(--dsw-alias-label-primary) 10%, transparent); overflow:hidden; }
.dsh-bot-task-bar > i { display:block; height:100%; width:40%; background:var(--bot-color, #4D6BFE); animation:dsh-bot-progress 1.2s ease-in-out infinite; }
.dsh-bot-task[data-status="completed"] .dsh-bot-task-bar > i, .dsh-bot-task[data-status="failed"] .dsh-bot-task-bar > i, .dsh-bot-task[data-status="cancelled"] .dsh-bot-task-bar > i { width:100%; animation:none; }
.dsh-bot-confirm { margin:0 14px 8px; padding:10px 12px; border-radius:14px; background:color-mix(in srgb, #f59e0b 14%, transparent); border:0.5px solid color-mix(in srgb, #f59e0b 50%, transparent); display:flex; gap:10px; align-items:center; }
.dsh-bot-confirm-copy { flex:1; min-width:0; font-size:12px; line-height:1.4; }
.dsh-bot-chat { flex:1; min-height:0; display:flex; flex-direction:column; border-top:0.5px solid var(--dsw-alias-border-l2, rgba(127,127,127,.22)); }
.dsh-bot-log { flex:1; overflow:auto; padding:12px 14px; display:flex; flex-direction:column; gap:8px; }
.dsh-bot-msg { max-width:92%; padding:8px 10px; border-radius:12px; font-size:13px; line-height:1.45; white-space:pre-wrap; }
.dsh-bot-msg.is-user { align-self:flex-end; background:var(--dsw-alias-brand-primary, #4D6BFE); color:#fff; }
.dsh-bot-msg.is-assistant { align-self:flex-start; background:color-mix(in srgb, var(--dsw-alias-label-primary) 6%, transparent); }
.dsh-bot-empty { color:var(--dsw-alias-label-tertiary); font-size:12px; }
.dsh-bot-composer { display:flex; gap:8px; padding:10px 12px 12px; }
.dsh-bot-input { flex:1; min-height:38px; resize:none; border-radius:12px; border:0.5px solid var(--dsw-alias-border-l3, #0000001f); background:var(--dsw-alias-bg-layer-2, transparent); color:inherit; padding:8px 10px; font:inherit; }
.dsh-bot-drawer { position:absolute; inset:0; background:color-mix(in srgb, #000 28%, transparent); display:flex; justify-content:flex-end; }
.dsh-bot-sheet { width:min(320px, 100%); height:100%; background:var(--dsw-alias-bg-layer-1, #fff); padding:14px; overflow:auto; display:flex; flex-direction:column; gap:10px; }
.dsh-bot-field { display:flex; flex-direction:column; gap:4px; font-size:12px; color:var(--dsw-alias-label-secondary); }
.dsh-bot-field input, .dsh-bot-field textarea, .dsh-bot-field select { border-radius:10px; border:0.5px solid var(--dsw-alias-border-l3, #0000001f); background:transparent; color:var(--dsw-alias-label-primary); padding:7px 8px; font:inherit; }
.dsh-bot-swatches { display:flex; gap:8px; }
.dsh-bot-swatch { width:22px; height:22px; border-radius:50%; border:0; cursor:pointer; }
.dsh-bot-guide { display:flex; align-items:center; gap:12px; width:100%; min-height:56px; padding:12px 16px; text-align:left; font-family:inherit; cursor:pointer; color:var(--dsw-alias-label-primary); background:var(--dsw-alias-bg-layer-1, #fff); border:0.5px solid var(--dsw-alias-border-l3, #0000001f); border-radius:var(--dsw-radius-lg, 16px); }
.dsh-bot-error { padding:16px; color:var(--dsw-alias-state-error-primary, #e5484d); font-size:13px; }
.dsh-bot-tabs { display:flex; gap:6px; padding:0 14px 8px; }
.dsh-bot-tab { border:0; cursor:pointer; font:inherit; color:inherit; padding:6px 10px; border-radius:999px; background:transparent; font-size:12px; }
.dsh-bot-tab.is-on { background:var(--dsw-alias-interactive-bg-hover, #2631480f); }
.dsh-bot-settings { flex:1; min-height:0; overflow:auto; padding:0 14px 16px; display:flex; flex-direction:column; gap:12px; }
.dsh-bot-hero { display:flex; gap:14px; align-items:center; padding:12px; border-radius:18px; background:color-mix(in srgb, var(--dsw-alias-label-primary) 4%, transparent); }
.dsh-bot-cardgrid { display:grid; grid-template-columns:repeat(auto-fill, minmax(132px, 1fr)); gap:8px; }
.dsh-bot-model { border:0.5px solid var(--dsw-alias-border-l3, #0000001f); background:transparent; color:inherit; border-radius:14px; padding:10px; text-align:left; cursor:pointer; display:flex; flex-direction:column; gap:6px; }
.dsh-bot-model.is-on { box-shadow:0 0 0 1.5px var(--dsw-alias-brand-primary, #4D6BFE); }
.dsh-bot-dot { width:8px; height:8px; border-radius:50%; background:#22c55e; display:inline-block; }
.dsh-bot-meter { height:7px; border-radius:99px; background:color-mix(in srgb, var(--dsw-alias-label-primary) 10%, transparent); overflow:hidden; }
.dsh-bot-meter > i { display:block; height:100%; background:linear-gradient(90deg,#4D6BFE,#67e8f9); }
.dsh-bot-toggle { width:40px; height:22px; border:0; border-radius:99px; background:#94a3b8; position:relative; cursor:pointer; }
.dsh-bot-toggle.is-on { background:#4D6BFE; }
.dsh-bot-toggle::after { content:""; position:absolute; width:16px; height:16px; border-radius:50%; background:#fff; top:3px; left:3px; }
.dsh-bot-toggle.is-on::after { left:21px; }
.dsh-bot-section-label { font-size:11px; letter-spacing:.05em; text-transform:uppercase; color:var(--dsw-alias-label-tertiary); }
@keyframes dsh-bot-breathe { 0%,100%{ transform:scale(1); } 50%{ transform:scale(1.06); } }
@keyframes dsh-bot-listen { 0%,100%{ transform:scale(1); opacity:.9; } 50%{ transform:scale(.86); opacity:.5; } }
@keyframes dsh-bot-spin { to { transform:rotate(360deg); } }
@keyframes dsh-bot-speak { 0%,100%{ transform:scale(1); filter:brightness(1); } 50%{ transform:scale(1.08); filter:brightness(1.2); } }
@keyframes dsh-bot-interrupt { 0%,100%{ transform:scale(.9); filter:brightness(1.3); } 50%{ transform:scale(1.02); filter:brightness(.9); } }
@keyframes dsh-bot-ai-interrupt { 0%,100%{ transform:scale(1.05); opacity:.95; } 50%{ transform:scale(1.22); opacity:.45; } }
@keyframes dsh-bot-alert { 0%,100%{ opacity:.45; } 50%{ opacity:1; } }
@keyframes dsh-bot-progress { 0%{ transform:translateX(-40%); } 100%{ transform:translateX(180%); } }
@media (prefers-reduced-motion: reduce) {
  .dsh-bot-orb-core, .dsh-bot-orb-ring, .dsh-bot-orb-aura, .dsh-bot-task-bar > i { animation:none !important; }
}
`

function injectStyle() {
  if (typeof document === 'undefined') return () => {}
  const existing = document.querySelector('style[' + STYLE_ATTR + ']')
  if (existing) existing.remove()
  const style = document.createElement('style')
  style.setAttribute(STYLE_ATTR, '')
  style.textContent = CSS
  document.head.appendChild(style)
  return () => { style.remove() }
}

async function api(path, body) {
  const response = await fetch(API + path, body === undefined
    ? { method: 'GET', credentials: 'same-origin' }
    : { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const payload = await response.json()
  if (!payload.ok) throw new Error(payload.error?.message || 'request failed')
  return payload
}

function MiniOrb({ bot, state, active, size }) {
  const color = bot?.themeColor || '#4D6BFE'
  return (
    <span
      className={'dsh-bot-orb' + (active ? ' is-active' : '') + (bot?.enabled === false ? ' is-disabled' : '')}
      data-state={state || 'idle'}
      style={{ '--bot-color': color, '--orb-size': (size || 44) + 'px' }}
      aria-hidden="true"
    >
      <span className="dsh-bot-orb-aura" />
      <span className="dsh-bot-orb-ring" />
      <span className="dsh-bot-orb-core" />
    </span>
  )
}

function workspaceLabel(path) {
  if (!path) return ''
  const parts = String(path).split(/[/\\]/).filter(Boolean)
  return parts[parts.length - 1] || path
}

function safetyLevel(bot) {
  const patterns = bot?.capabilities?.confirmPatterns || []
  if (patterns.length >= 3) return 'strict'
  if (patterns.length === 0) return 'open'
  return 'standard'
}

function BotPanel({ t }) {
  const [status, setStatus] = useState(null)
  const [error, setError] = useState('')
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [drawer, setDrawer] = useState(null)
  const [view, setView] = useState(() => (typeof location !== 'undefined' && (location.hash === '#settings' || location.pathname.endsWith('/settings')) ? 'settings' : 'switchboard'))
  const [settings, setSettings] = useState(null)
  const [catalogState, setCatalog] = useState({ llm: [], asr: [], tts: [] })
  const logRef = useRef(null)

  const refresh = useCallback(async () => {
    try {
      const payload = await api('/status')
      setStatus(payload.status)
      if (payload.status?.settings) setSettings(payload.status.settings)
      setError('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('error'))
    }
  }, [t])

  useEffect(() => {
    void refresh()
    const timer = setInterval(() => { void refresh() }, 700)
    return () => clearInterval(timer)
  }, [refresh])

  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight
  }, [status?.activeTranscript?.length, status?.state])

  const run = async (path, body) => {
    setBusy(true)
    try {
      const payload = await api(path, body)
      setStatus(payload.status)
      setError('')
      return payload
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('error'))
      return undefined
    } finally {
      setBusy(false)
    }
  }

  const groups = useMemo(() => {
    const bots = status?.bots || []
    const map = new Map()
    for (const bot of bots.filter((item) => item.tier === 'workspace')) {
      const key = bot.workspace
      if (!map.has(key)) map.set(key, [])
      map.get(key).push(bot)
    }
    return [...map.entries()]
  }, [status])

  if (status === null && error === '') return <div className="dsh-bot-panel"><div className="dsh-bot-error">{t('loading')}</div></div>
  if (status === null) return <div className="dsh-bot-panel"><div className="dsh-bot-error">{error || t('error')}</div></div>

  const root = status.bots.find((bot) => bot.tier === 'root')
  const active = status.activeBot
  const liveState = status.state
  const pending = status.pendingConfirmations || []
  const tasks = (status.tasks || []).filter((task) => task.status === 'queued' || task.status === 'running' || task.status === 'confirming').concat((status.tasks || []).filter((task) => task.status !== 'queued' && task.status !== 'running' && task.status !== 'confirming').slice(-3))

  return (
    <div className="dsh-bot-panel" style={{ position: 'relative' }}>
      <div className="dsh-bot-top">
        <MiniOrb bot={active} state={liveState} active size={36} />
        <div className="dsh-bot-top-copy">
          <div className="dsh-bot-kicker">{t('panel.title')}</div>
          <div className="dsh-bot-title">{active?.name}</div>
        </div>
        {active?.tier !== 'root' ? <button type="button" className="dsh-bot-btn" onClick={() => run('/root', {})}>{t('returnRoot')}</button> : null}
        <button type="button" className="dsh-bot-btn is-primary" onClick={() => setDrawer({ mode: 'create' })}>{t('create')}</button>
      </div>
      <div className="dsh-bot-tabs">
        <button type="button" className={'dsh-bot-tab' + (view === 'switchboard' ? ' is-on' : '')} onClick={() => setView('switchboard')}>{t('switchboard')}</button>
        <button type="button" className={'dsh-bot-tab' + (view === 'settings' ? ' is-on' : '')} onClick={() => {
          setView('settings')
          void api('/settings').then((payload) => { setSettings(payload.settings); setCatalog(payload.catalog); setStatus(payload.status) }).catch(() => {})
        }}>{t('settings')}</button>
      </div>

      {view === 'settings' ? <SettingsPage t={t} status={status} settings={settings || status.settings} catalog={catalogState} onSave={async (patch) => {
        const payload = await api('/settings', { settings: { ...(settings || status.settings || {}), ...patch } })
        setSettings(payload.result.settings)
        setStatus(payload.status)
      }} onSwitch={async (layer, profile) => {
        const payload = await api('/voice/switch', { layer, profile })
        setSettings(payload.result.settings)
        setStatus(payload.status)
      }} onPreview={(botId) => api('/voice/preview', { botId })} onColor={async (color) => {
        await run('/update', { id: active.id, patch: { persona: { themeColor: color, voiceId: active.voiceId, avatarId: active.avatarId } } })
      }} /> : (
      <>
      <div className="dsh-bot-stage">
        {root ? (
          <button type="button" className={'dsh-bot-rootcard' + (active?.id === root.id ? ' is-active' : '')} style={{ '--bot-color': root.themeColor }} onClick={() => run('/switch', { target: root.id })}>
            <MiniOrb bot={root} state={active?.id === root.id ? liveState : 'idle'} active={active?.id === root.id} size={52} />
            <div>
              <div className="dsh-bot-title">{root.name}</div>
              <div className="dsh-bot-kicker">{t('root')}</div>
            </div>
            <span style={{ flex: 1 }} />
            <button type="button" className="dsh-bot-btn" onClick={(event) => { event.stopPropagation(); setDrawer({ mode: 'edit', bot: root }) }}>{t('configure')}</button>
          </button>
        ) : null}

        {groups.map(([workspace, bots]) => (
          <div className="dsh-bot-group" key={workspace}>
            <div className="dsh-bot-group-label">{workspaceLabel(workspace)}</div>
            <div className="dsh-bot-row">
              {bots.map((bot) => (
                <button type="button" className="dsh-bot-chip" key={bot.id} onClick={() => run('/switch', { target: bot.id })} onContextMenu={(event) => { event.preventDefault(); setDrawer({ mode: 'edit', bot }) }}>
                  <MiniOrb bot={bot} state={active?.id === bot.id ? liveState : 'idle'} active={active?.id === bot.id} />
                  <span className="dsh-bot-chip-name">{bot.name}</span>
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>

      {tasks.length > 0 ? (
        <div className="dsh-bot-tasks" aria-label={t('tasks')}>
          {tasks.map((task) => {
            const bot = status.bots.find((item) => item.id === task.toBotId)
            return (
              <div className="dsh-bot-task" key={task.id} data-status={task.status} style={{ '--bot-color': bot?.themeColor }}>
                <MiniOrb bot={bot} state={task.status === 'running' ? 'working' : task.status === 'confirming' ? 'confirming' : 'idle'} size={22} />
                <div className="dsh-bot-task-bar"><i /></div>
              </div>
            )
          })}
        </div>
      ) : null}

      {pending.map((item) => (
        <div className="dsh-bot-confirm" key={item.id}>
          <MiniOrb bot={status.bots.find((bot) => bot.id === item.botId)} state="confirming" size={28} />
          <div className="dsh-bot-confirm-copy">
            <strong>{t('confirmTitle')}</strong>
            <div>{item.action?.text}</div>
          </div>
          <button type="button" className="dsh-bot-btn is-primary" disabled={busy} onClick={() => run('/confirm', { id: item.id, decision: 'approve' })}>{t('approve')}</button>
          <button type="button" className="dsh-bot-btn is-danger" disabled={busy} onClick={() => run('/confirm', { id: item.id, decision: 'reject' })}>{t('reject')}</button>
        </div>
      ))}

      <div className="dsh-bot-chat">
        <div className="dsh-bot-log" ref={logRef}>
          {(status.activeTranscript || []).length === 0 ? <div className="dsh-bot-empty">{t('empty')}</div> : null}
          {(status.activeTranscript || []).map((message, index) => (
            <div key={index} className={'dsh-bot-msg ' + (message.role === 'user' ? 'is-user' : 'is-assistant')}>{message.text}</div>
          ))}
        </div>
        {error ? <div className="dsh-bot-error">{error}</div> : null}
        <form className="dsh-bot-composer" onSubmit={(event) => {
          event.preventDefault()
          const text = draft.trim()
          if (text === '' || busy) return
          setDraft('')
          void run('/chat', { text })
        }}>
          <textarea className="dsh-bot-input" value={draft} placeholder={t('placeholder')} onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey && event.nativeEvent.isComposing !== true && event.keyCode !== 229) {
              event.preventDefault()
              event.currentTarget.form?.requestSubmit()
            }
          }} />
          <button type="submit" className="dsh-bot-btn is-primary" disabled={busy || draft.trim() === ''}>{t('send')}</button>
        </form>
      </div>

      </>
      )}

      {drawer ? <BotDrawer t={t} drawer={drawer} busy={busy} onClose={() => setDrawer(null)} onSave={async (payload) => {
        if (drawer.mode === 'create') await run('/create', payload)
        else await run('/update', { id: drawer.bot.id, patch: payload })
        setDrawer(null)
      }} onDelete={drawer.mode === 'edit' && drawer.bot.tier !== 'root' ? async () => { await run('/delete', { id: drawer.bot.id }); setDrawer(null) } : undefined} onToggle={drawer.mode === 'edit' ? async () => { await run('/enable', { id: drawer.bot.id, enabled: drawer.bot.enabled === false }); setDrawer(null) } : undefined} /> : null}
    </div>
  )
}

function SettingsPage({ status, settings, catalog, onSave, onSwitch, onPreview, onColor }) {
  const bot = status.activeBot
  const live = settings || {}
  const states = ['idle', 'listening', 'thinking', 'working', 'speaking', 'confirming', 'interrupted', 'ai_interrupting']
  const swatches = ['#4D6BFE', '#22C55E', '#F59E0B', '#EF4444', '#A855F7', '#06B6D4']
  const models = (items, active, layer) => (
    <div className="dsh-bot-cardgrid">
      {(items || []).map((item) => (
        <button type="button" key={item.id} className={'dsh-bot-model' + (active === item.id ? ' is-on' : '')} onClick={() => onSwitch(layer, item.id)}>
          <span><i className="dsh-bot-dot" /> {item.id}</span>
          <span className="dsh-bot-kicker">{item.locality || 'local'}</span>
        </button>
      ))}
    </div>
  )
  return (
    <div className="dsh-bot-settings">
      <div className="dsh-bot-hero">
        <MiniOrb bot={bot} state={live.previewState || status.state} active size={72} />
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div className="dsh-bot-swatches">{swatches.map((color) => <button type="button" key={color} className="dsh-bot-swatch" style={{ background: color, outline: bot.themeColor === color ? '2px solid currentColor' : 'none' }} onClick={() => onColor(color)} />)}</div>
          <div className="dsh-bot-row">{states.map((state) => <button type="button" key={state} className="dsh-bot-btn" onClick={() => onSave({ previewState: state })}>{state}</button>)}</div>
          <div className="dsh-bot-meter"><i style={{ width: Math.round((status.voice?.inputLevel || 0) * 100) + '%' }} /></div>
          <div className="dsh-bot-meter"><i style={{ width: Math.round((status.voice?.outputLevel || 0) * 100) + '%' }} /></div>
        </div>
      </div>
      <div className="dsh-bot-section-label">Bots</div>
      <div className="dsh-bot-row">
        {(status.bots || []).map((item) => (
          <button type="button" key={item.id} className="dsh-bot-chip" onClick={() => onPreview(item.id)}>
            <MiniOrb bot={item} state={item.id === bot.id ? status.state : 'idle'} />
            <span className="dsh-bot-chip-name">{item.name}</span>
          </button>
        ))}
      </div>
      <div className="dsh-bot-section-label">Fast brain</div>
      {models(catalog.llm, live.fastBrainProfile, 'llm')}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span className="dsh-bot-kicker">Keep-alive</span>
        <button type="button" className={'dsh-bot-toggle' + (live.keepAlive !== false ? ' is-on' : '')} onClick={() => onSave({ keepAlive: live.keepAlive === false })} />
      </div>
      <div className="dsh-bot-section-label">ASR</div>
      {models(catalog.asr, live.asrAdapter, 'asr')}
      <div className="dsh-bot-section-label">TTS</div>
      {models(catalog.tts, live.ttsAdapter, 'tts')}
      <div className="dsh-bot-section-label">Duplex</div>
      <label className="dsh-bot-field">VAD<input type="range" min="0.02" max="0.4" step="0.01" value={live.vadThreshold ?? 0.12} onChange={(event) => onSave({ vadThreshold: Number(event.target.value) })} /></label>
      <label className="dsh-bot-field">Barge-in<input type="range" min="80" max="400" step="10" value={live.bargeInMinSpeechMs ?? 180} onChange={(event) => onSave({ bargeInMinSpeechMs: Number(event.target.value) })} /></label>
      <label className="dsh-bot-field">Wake words<input type="text" defaultValue={(live.wakeWords || ['圆球', '小D']).join(', ')} onBlur={(event) => onSave({ wakeWords: String(event.target.value).split(/[,，、;；]+/u).map((item) => item.trim()).filter(Boolean) })} /></label>
      <div style={{ display: 'flex', gap: 12 }}>
        <button type="button" className={'dsh-bot-toggle' + (live.interruptUrgent !== false ? ' is-on' : '')} onClick={() => onSave({ interruptUrgent: live.interruptUrgent === false })} />
        <button type="button" className={'dsh-bot-toggle' + (live.interruptSafety !== false ? ' is-on' : '')} onClick={() => onSave({ interruptSafety: live.interruptSafety === false })} />
        <button type="button" className={'dsh-bot-toggle' + (live.interruptBackchannel === true ? ' is-on' : '')} onClick={() => onSave({ interruptBackchannel: live.interruptBackchannel !== true })} />
      </div>
      <div className="dsh-bot-section-label">Safety</div>
      <div className="dsh-bot-row">
        {['strict', 'standard', 'open'].map((level) => <button type="button" key={level} className={'dsh-bot-btn' + (live.safetyLevel === level ? ' is-primary' : '')} onClick={() => onSave({ safetyLevel: level })}>{level}</button>)}
      </div>
      <div className="dsh-bot-kicker">{status.conversation?.available ? '● grouped' : '○ local'}</div>
    </div>
  )
}

function BotDrawer({ t, drawer, busy, onClose, onSave, onDelete, onToggle }) {
  const bot = drawer.bot
  const [form, setForm] = useState({
    id: bot?.id || '',
    name: bot?.name || '',
    workspace: bot?.workspace || '',
    aliases: (bot?.aliases || []).join(', '),
    themeColor: bot?.themeColor || '#4D6BFE',
    voiceId: bot?.voiceId || 'default',
    avatarId: bot?.avatarId || 'orb',
    systemPrompt: '',
    syncSummaryToRoot: bot?.syncSummaryToRoot !== false,
    safety: 'standard',
  })
  const swatches = ['#4D6BFE', '#22C55E', '#F59E0B', '#EF4444', '#A855F7', '#06B6D4']
  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }))
  return (
    <div className="dsh-bot-drawer" onClick={onClose}>
      <form className="dsh-bot-sheet" onClick={(event) => event.stopPropagation()} onSubmit={(event) => {
        event.preventDefault()
        const aliases = form.aliases.split(',').map((item) => item.trim()).filter(Boolean)
        const confirmPatterns = form.safety === 'open' ? [] : form.safety === 'strict' ? ['rm -rf', 'drop table', 'format disk', 'delete'] : ['rm -rf', 'drop table', 'format disk']
        void onSave({
          id: form.id,
          name: form.name,
          workspace: form.workspace,
          aliases,
          systemPrompt: form.systemPrompt,
          syncSummaryToRoot: form.syncSummaryToRoot,
          persona: { themeColor: form.themeColor, voiceId: form.voiceId, avatarId: form.avatarId },
          capabilities: { confirmPatterns, confirmTools: form.safety === 'open' ? [] : ['bash', 'write', 'edit', 'delete'] },
        })
      }}>
        <div className="dsh-bot-title">{drawer.mode === 'create' ? t('create') : t('configure')}</div>
        {drawer.mode === 'create' ? <label className="dsh-bot-field">{t('id')}<input value={form.id} onChange={(event) => set('id', event.target.value)} required /></label> : null}
        <label className="dsh-bot-field">{t('name')}<input value={form.name} onChange={(event) => set('name', event.target.value)} required /></label>
        {drawer.mode === 'create' || bot?.tier !== 'root' ? <label className="dsh-bot-field">{t('workspace')}<input value={form.workspace} onChange={(event) => set('workspace', event.target.value)} required /></label> : null}
        <label className="dsh-bot-field">{t('aliases')}<input value={form.aliases} onChange={(event) => set('aliases', event.target.value)} /></label>
        <div className="dsh-bot-field">{t('theme')}
          <div className="dsh-bot-swatches">
            {swatches.map((color) => <button type="button" key={color} className="dsh-bot-swatch" style={{ background: color, outline: form.themeColor === color ? '2px solid currentColor' : 'none' }} onClick={() => set('themeColor', color)} />)}
          </div>
        </div>
        <label className="dsh-bot-field">{t('voice')}<input value={form.voiceId} onChange={(event) => set('voiceId', event.target.value)} /></label>
        <label className="dsh-bot-field">{t('avatar')}<input value={form.avatarId} onChange={(event) => set('avatarId', event.target.value)} /></label>
        <label className="dsh-bot-field">{t('safety')}
          <select value={form.safety} onChange={(event) => set('safety', event.target.value)}>
            <option value="strict">{t('safety.strict')}</option>
            <option value="standard">{t('safety.standard')}</option>
            <option value="open">{t('safety.open')}</option>
          </select>
        </label>
        <label className="dsh-bot-field">{t('prompt')}<textarea rows={4} value={form.systemPrompt} onChange={(event) => set('systemPrompt', event.target.value)} /></label>
        <label className="dsh-bot-field" style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <input type="checkbox" checked={form.syncSummaryToRoot} onChange={(event) => set('syncSummaryToRoot', event.target.checked)} />
          {t('sync')}
        </label>
        <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
          <button type="submit" className="dsh-bot-btn is-primary" disabled={busy}>{t('save')}</button>
          <button type="button" className="dsh-bot-btn" onClick={onClose}>{t('cancel')}</button>
        </div>
        {onToggle ? <button type="button" className="dsh-bot-btn" onClick={() => onToggle()}>{bot.enabled === false ? t('enabled') : t('disable')}</button> : null}
        {onDelete ? <button type="button" className="dsh-bot-btn is-danger" onClick={() => onDelete()}>{t('delete')}</button> : null}
      </form>
    </div>
  )
}

function GuideEntry({ t, openPanel }) {
  return (
    <button type="button" className="dsh-bot-guide" onClick={openPanel}>
      <MiniOrb bot={{ themeColor: '#4D6BFE', enabled: true }} state="idle" size={32} />
      <span>
        <div className="dsh-bot-title">{t('guide.title')}</div>
        <div className="dsh-bot-kicker">{t('guide.description')}</div>
      </span>
    </button>
  )
}

function GuideIcon() {
  return <MiniOrb bot={{ themeColor: '#4D6BFE', enabled: true }} state="idle" size={20} />
}

export default {
  inject: ['slots', 'locale', 'sidebarRight', 'sidebarRightTabs'],
  apply(ctx) {
    const t = ctx.locale.bind(NS)
    ctx.effect(() => ctx.locale.register(NS, { zh, en, ja: en, es: en, fr: en, de: en, ru: en, pt: en }), 'dsh-bot: dictionaries')
    ctx.effect(injectStyle, 'dsh-bot: styles')
    ctx.effect(() => ctx.sidebarRightTabs.register({
      id: PANEL_ID,
      kind: PANEL_KIND,
      title: () => t('panel.title'),
      guide: [{
        id: 'panel',
        order: 35,
        title: () => t('guide.title'),
        description: () => t('guide.description'),
        icon: GuideIcon,
      }],
    }), 'dsh-bot: panel tab')
    const openPanel = () => ctx.sidebarRight.openTab(PANEL_KIND)
    ctx.effect(() => ctx.slots.inject('sidebar.right.tab.guide.entry', () => ctx.slots.register({
      name: 'sidebar.right.tab.guide.entry',
      key: PANEL_ID,
      locale: NS,
      inject: () => ({ openPanel }),
    }, GuideEntry)), 'dsh-bot: guide entry')
    ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
      name: 'sidebar.right.pane.tab',
      key: PANEL_ID,
      locale: NS,
    }, BotPanel)), 'dsh-bot: panel body')
  },
}

export { BotPanel, MiniOrb, CSS }
