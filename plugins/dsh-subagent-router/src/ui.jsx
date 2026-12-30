import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  App as AntApp, ConfigProvider, Divider, Table, Select, Button, Switch, Typography, Badge, Flex,
  Space, Input, Drawer, Descriptions, Timeline, Collapse, Progress, theme, Empty, Tooltip, Skeleton,
  Result, InputNumber, Tag, Popconfirm, Alert, Avatar, Modal,
} from 'antd';
import {
  DownloadOutlined, CopyOutlined, SearchOutlined, PlusOutlined,
  EditOutlined, DeleteOutlined, ReloadOutlined,
} from '@ant-design/icons';
import zhCN from 'antd/locale/zh_CN';
import codexIcon from '../assets/codex-mark.svg';
import agyIcon from '../assets/antigravity-symbol-full-color.svg';
import piIcon from '../assets/pi-logo.svg';
import zcodeIcon from '../assets/zcode-app-icon.png';

const { Title, Text, Paragraph } = Typography;
const NL = String.fromCharCode(10);
const LEGACY_ICONS = { codex: codexIcon, antigravity: agyIcon, pi: piIcon, zcode: zcodeIcon };
const LEGACY_LABELS = { codex: 'Codex', antigravity: 'Antigravity', pi: 'Pi', zcode: 'ZCode' };
const BUILTIN_TASK_IDS = ['plan', 'review', 'hard_debug', 'second_opinion', 'summarize', 'extract', 'boilerplate'];
const TASK_ID_PATTERN = /^[a-z][a-z0-9_]{0,47}$/;
const TAB_KEYS = ['agents', 'routing', 'tasks', 'usage'];
const TAB_HASH = { agents: '#agents', routing: '#routing', tasks: '#tasks', usage: '#usage' };
const STATUS_MAP = {
  success: { label: '成功', status: 'success' },
  fallback: { label: '已用备选', status: 'warning' },
  failed: { label: '失败', status: 'error' },
};
const TASK_STATUS_MAP = {
  running: { label: '运行中', status: 'processing' },
  done: { label: '已完成', status: 'success' },
  failed: { label: '失败', status: 'error' },
  interrupted: { label: '已中断', status: 'default' },
};
const ATTEMPT_STATUS_MAP = {
  starting: { label: '启动中', status: 'processing' },
  running: { label: '运行中', status: 'processing' },
  success: { label: '完成', status: 'success' },
  failed: { label: '失败', status: 'error' },
  interrupted: { label: '已中断', status: 'default' },
  unknown: { label: '结果未知', status: 'default' },
};

function num(n) { return typeof n === 'number' && isFinite(n) ? Math.round(n).toLocaleString('en-US') : '—'; }
function clock(d) { return typeof d === 'number' && d > 0 ? (d < 10 ? d.toFixed(2) : d.toFixed(1)) + 's' : '—'; }
function formatClock(ms) {
  if (typeof ms !== 'number' || !isFinite(ms)) return '—';
  const d = new Date(ms);
  const pad = (v) => String(v).padStart(2, '0');
  return pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
}
function Meta({ children, style }) {
  const { token } = theme.useToken();
  return <span style={{ fontSize: 12, lineHeight: 1.45, color: token.colorTextSecondary, ...style }}>{children}</span>;
}
function normalizedRoute(route) {
  return { primary: route?.primary || null, backup: route?.backup || 'none', enabled: route?.enabled === true };
}
function routeForSelect(route) {
  const value = normalizedRoute(route);
  return { ...value, primary: value.primary || '' };
}
function routesEqual(left, right) {
  const keys = new Set([...Object.keys(left || {}), ...Object.keys(right || {})]);
  for (const key of keys) {
    const a = normalizedRoute(left?.[key]);
    const b = normalizedRoute(right?.[key]);
    if (a.primary !== b.primary || a.backup !== b.backup || a.enabled !== b.enabled) return false;
  }
  return true;
}
function cloneJson(value) { return JSON.parse(JSON.stringify(value == null ? null : value)); }
function cloneRoutes(routes) { return cloneJson(routes || {}); }
function normalizedTaskType(type) {
  return { id: type?.id || '', label: type?.label || '', description: type?.description || '', promptHint: type?.promptHint || '', keywords: Array.isArray(type?.keywords) ? type.keywords.map((keyword) => String(keyword)) : [], groupId: type?.groupId || '', order: typeof type?.order === 'number' ? type.order : 0 };
}
function taskTypesEqual(left, right) {
  const normalize = (list) => (Array.isArray(list) ? list : []).map(normalizedTaskType).sort((a, b) => a.id.localeCompare(b.id));
  return JSON.stringify(normalize(left)) === JSON.stringify(normalize(right));
}
function statusBadge(status, map) {
  const m = (map || STATUS_MAP)[status] || { label: status || '未知', status: 'default' };
  return <Badge status={m.status} text={m.label} />;
}
function CopyText({ text, label }) {
  const { message } = AntApp.useApp();
  const value = String(text == null || text === '' ? '—' : text);
  function doCopy() {
    const ok = () => message.success('已复制');
    const fail = () => message.error('复制失败，请手动选择文本复制');
    const fallback = () => {
      try {
        const area = document.createElement('textarea');
        area.value = value; area.style.position = 'fixed'; area.style.opacity = '0';
        document.body.appendChild(area); area.select();
        const done = document.execCommand('copy'); document.body.removeChild(area);
        if (done) ok(); else fail();
      } catch (e) { fail(); }
    };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(value).then(ok, fallback);
    else fallback();
  }
  return (
    <Space size={4}>
      <Text code style={{ fontSize: 12 }}>{value}</Text>
      <Tooltip title={label}><Button type="text" size="small" icon={<CopyOutlined />} aria-label={label} onClick={doCopy} /></Tooltip>
    </Space>
  );
}
function PromptBox({ children }) {
  const { token } = theme.useToken();
  return <div style={{ padding: '8px 10px', border: '1px solid ' + token.colorBorderSecondary, borderRadius: token.borderRadiusSM, background: token.colorFillAlter, color: token.colorTextSecondary, fontSize: 13, lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>{children}</div>;
}
function AgentAvatar({ agentId, name, size = 18 }) {
  const icon = LEGACY_ICONS[agentId];
  if (icon) return <img src={icon} width={size} height={size} alt="" draggable={false} style={{ display: 'block', flex: 'none' }} />;
  const letter = String(name || agentId || '?').trim().slice(0, 1).toUpperCase();
  return <Avatar size={size} style={{ flex: 'none', fontSize: Math.max(10, size - 8), background: 'rgba(128,128,128,.18)' }}>{letter}</Avatar>;
}
function AgentCell({ agentId, fallbackName, meta }) {
  const label = fallbackName || LEGACY_LABELS[agentId] || agentId || '—';
  return (
    <Flex align="center" gap={8}>
      <AgentAvatar agentId={agentId} name={label} size={18} />
      <div style={{ minWidth: 0 }}>
        <Text strong style={{ fontWeight: 500 }}>{label}</Text>
        {meta ? <div><Meta>{meta}</Meta></div> : null}
      </div>
    </Flex>
  );
}
function routePromptSummary(route, viewsById) {
  const normalized = normalizedRoute(route);
  const primary = normalized.primary === null ? undefined : viewsById.get(normalized.primary);
  const backup = normalized.backup === 'none' ? undefined : viewsById.get(normalized.backup);
  if (primary?.routable === true) return '首选 ' + normalized.primary + (backup?.routable === true ? '，备选 ' + normalized.backup : '，不设备选');
  if (backup?.routable === true) return '首选 ' + (normalized.primary === null ? '未配置' : normalized.primary) + ' 当前不可用，备选 ' + normalized.backup;
  return '';
}
function buildPromptPreview(taskTypes, routes, agents) {
  const viewsById = new Map((agents || []).map((agent) => [agent.id, agent]));
  const lines = [
    '## 子代理委派',
    '当请求符合下列任务类型时，如果对应路由已启用且至少有一个可路由实例，请先调用 delegate 工具让子代理参与，不要自己先完成整个任务。',
    '按任务类型选择子代理（task_type 使用括号前的任务 ID 或查看 delegation_router_get）：',
  ];
  let any = false;
  const sorted = [...(taskTypes || [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || String(a.id).localeCompare(String(b.id)));
  for (const type of sorted) {
    const route = routes?.[type.id];
    if (!route || route.enabled !== true) continue;
    const summary = routePromptSummary(route, viewsById);
    if (summary === '') continue;
    const hint = [type.description, type.promptHint].filter((part) => typeof part === 'string' && part.trim() !== '').join('；');
    lines.push('- ' + type.label + ' [' + type.id + ']' + (hint === '' ? '' : '（' + hint + '）：') + summary);
    any = true;
  }
  if (!any) return '';
  lines.push('先读必要上下文，再把目标、约束、验收标准写进 task；同一任务只派一次。');
  lines.push('只有 Router 在调用 startActivation 前的确定性预检失败时才会自动启用备选；一旦开始启动，任何失败都不得自动回退或自动重试，也不能由上层模型在同一轮自动补试；结果可能未知并可能已有副作用，需用户明确发起新请求。');
  lines.push('调用 delegate 后结束本轮并等待完成通知。简单明确的单点修改、补测试、改文档、格式化和小问答由主模型直接处理，无需委派；但涉及下一步规划、路线或优先级建议的请求属于规划类，不要当作简单小问答跳过。');
  return lines.join(NL);
}
function tabFromHash() {
  try {
    const key = window.location.hash.replace(/^#/, '');
    if (key === 'models') return 'agents';
    return TAB_KEYS.includes(key) ? key : null;
  } catch (e) { return null; }
}
function RouterPage({ embedded = false }) {
  const { token } = theme.useToken();
  const { message, modal } = AntApp.useApp();
  const [state, setState] = useState(null);
  const stateRef = useRef(null);
  const [loadError, setLoadError] = useState('');
  const [draftRoutes, setDraftRoutes] = useState({});
  const [draftTaskTypes, setDraftTaskTypes] = useState([]);
  const [draftGroups, setDraftGroups] = useState([]);
  const [draftPrompt, setDraftPrompt] = useState(true);
  const [draftReminder, setDraftReminder] = useState(true);
  const [taskTypeDraft, setTaskTypeDraft] = useState(null);
  const [saving, setSaving] = useState(false);
  const [agentBusy, setAgentBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [activeTab, setActiveTab] = useState(() => tabFromHash());
  const [drawer, setDrawer] = useState(null);
  const [bindDraft, setBindDraft] = useState({ displayName: '', providerName: '', enabled: true, allowMainAgentRouting: false });
  const [renameValue, setRenameValue] = useState('');
  const [usageQuery, setUsageQuery] = useState('');
  const [usageStatus, setUsageStatus] = useState('all');
  const [usageTarget, setUsageTarget] = useState('all');
  const [contentWidth, setContentWidth] = useState(0);
  const [draftPromptOpen, setDraftPromptOpen] = useState(false);
  const draftResolver = useRef(null);
  const [conflictOpen, setConflictOpen] = useState(false);
  const [conflictChoices, setConflictChoices] = useState({});
  const contentRef = useRef(null);

  function errorText(error) { return (error && error.code ? error.code + '：' : '') + (error instanceof Error ? error.message : String(error)); }

  useLayoutEffect(() => {
    const el = contentRef.current;
    if (!el) return undefined;
    const update = () => setContentWidth(el.getBoundingClientRect().width);
    update();
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(update);
      observer.observe(el);
      return () => observer.disconnect();
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('resize', update);
      return () => window.removeEventListener('resize', update);
    }
    return undefined;
  }, []);

  const dirty = useMemo(() => {
    if (!state) return false;
    if (!routesEqual(draftRoutes, state.settings?.routes || {})) return true;
    if (!taskTypesEqual(draftTaskTypes, state.settings?.taskTypes || [])) return true;
    if (draftPrompt !== (state.settings?.triggers?.systemPrompt !== false)) return true;
    return draftReminder !== (state.settings?.triggers?.reminder !== false);
  }, [state, draftRoutes, draftTaskTypes, draftPrompt, draftReminder]);

  function applyDraftFromSettings(settings) {
    setDraftRoutes(cloneRoutes(settings?.routes));
    setDraftTaskTypes(cloneJson(settings?.taskTypes || []));
    setDraftGroups(cloneJson(settings?.groups || []));
    setDraftPrompt(settings?.triggers?.systemPrompt !== false);
    setDraftReminder(settings?.triggers?.reminder !== false);
  }

  async function fetchState() {
    const res = await fetch('/api/delegation-router/state', { credentials: 'same-origin', headers: { accept: 'application/json' } });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    if (!data || typeof data !== 'object' || !data.settings || !Array.isArray(data.agents)) throw new Error('响应格式无效');
    return data;
  }

  function commitFetchedState(data, forceDrafts) {
    stateRef.current = data;
    setState(data);
    if (forceDrafts) applyDraftFromSettings(data.settings);
    if (activeTab === null) setActiveTab(data.agents?.some((agent) => agent.routable) ? 'routing' : 'agents');
  }

  async function loadInitial() {
    setLoadError('');
    try {
      const data = await fetchState();
      commitFetchedState(data, true);
      setSaveError('');
    } catch (error) { setLoadError(errorText(error)); }
  }

  async function refreshState(forceDrafts = false) {
    if (refreshing) return stateRef.current;
    setRefreshing(true);
    try {
      const data = await fetchState();
      commitFetchedState(data, forceDrafts || !dirty);
      return data;
    } finally { setRefreshing(false); }
  }

  useEffect(() => { void loadInitial(); }, []);

  useEffect(() => {
    function onHashChange() {
      const tab = tabFromHash();
      if (tab !== null) setActiveTab(tab);
      if (window.location.hash === '#models') {
        try { window.history.replaceState(null, '', window.location.pathname + window.location.search + '#agents'); } catch (e) {}
        setActiveTab('agents');
      }
    }
    if (window.location.hash === '#models') {
      try { window.history.replaceState(null, '', window.location.pathname + window.location.search + '#agents'); } catch (e) {}
    }
    window.addEventListener('hashchange', onHashChange);
    return () => {
      window.removeEventListener('hashchange', onHashChange);
      if (embedded) {
        try {
          const current = window.location.hash.replace(/^#/, '');
          if (current === 'models' || TAB_KEYS.includes(current)) window.history.replaceState(null, '', window.location.pathname + window.location.search);
        } catch (e) {}
      }
    };
  }, [embedded]);

  function changeTab(key) {
    setActiveTab(key);
    try { window.history.replaceState(null, '', window.location.pathname + window.location.search + TAB_HASH[key]); } catch (e) {}
  }

  async function apiRequest(path, options = {}) {
    const method = options.method || 'GET';
    const headers = { accept: 'application/json' };
    if (options.body !== undefined) headers['content-type'] = 'application/json';
    if (options.csrf !== false && stateRef.current?.csrfToken) headers['x-dsh-router-csrf'] = stateRef.current.csrfToken;
    const res = await fetch(path, { method, credentials: 'same-origin', headers, body: options.body === undefined ? undefined : JSON.stringify(options.body) });
    let data = null;
    try { data = await res.json(); } catch (e) {}
    if (!res.ok || (data && data.ok === false)) {
      const error = new Error(data?.error || ('HTTP ' + res.status));
      error.code = data?.code;
      throw error;
    }
    return data;
  }

  function askDraft() { return new Promise((resolve) => { draftResolver.current = resolve; setDraftPromptOpen(true); }); }
  function answerDraft(choice) { setDraftPromptOpen(false); const resolve = draftResolver.current; draftResolver.current = null; if (resolve) resolve(choice); }

  async function withDraftGuard(action) {
    if (saving || agentBusy) return false;
    if (dirty) {
      const choice = await askDraft();
      if (choice === 'cancel' || choice == null) return false;
      if (choice === 'save') { const saved = await saveSettings(); if (!saved) return false; }
      else if (choice === 'discard') applyDraftFromSettings(stateRef.current.settings);
    }
    setAgentBusy(true);
    try { await action(); await refreshState(true); return true; }
    catch (error) { message.error(errorText(error)); return false; }
    finally { setAgentBusy(false); }
  }

  function buildSettingsOperations() {
    const beforeSettings = stateRef.current?.settings || {};
    const beforeTypes = new Map((beforeSettings.taskTypes || []).map((type) => [type.id, type]));
    const draftTypes = new Map(draftTaskTypes.map((type) => [type.id, type]));
    const operations = [];
    for (const type of draftTaskTypes) {
      const route = normalizedRoute(draftRoutes[type.id]);
      if (!beforeTypes.has(type.id)) operations.push({ op: 'create_task_type', id: type.id, label: type.label, description: type.description || '', promptHint: type.promptHint || '', keywords: Array.isArray(type.keywords) ? type.keywords : [], groupId: type.groupId, order: type.order, primary: route.primary, backup: route.backup, enabled: route.enabled && route.primary !== null });
    }
    for (const type of draftTaskTypes) {
      const before = beforeTypes.get(type.id);
      if (!before) continue;
      const patch = {}; let changed = false;
      for (const key of ['label', 'description', 'promptHint', 'groupId', 'order']) { if ((type[key] ?? '') !== (before[key] ?? '')) { patch[key] = type[key]; changed = true; } }
      if (JSON.stringify(type.keywords || []) !== JSON.stringify(before.keywords || [])) { patch.keywords = type.keywords || []; changed = true; }
      if (changed) operations.push({ op: 'update_task_type', id: type.id, patch });
    }
    for (const type of draftTaskTypes) {
      if (!beforeTypes.has(type.id)) continue;
      const before = normalizedRoute(beforeSettings.routes?.[type.id]);
      const after = normalizedRoute(draftRoutes[type.id]);
      if (before.primary !== after.primary || before.backup !== after.backup || before.enabled !== after.enabled) operations.push({ op: 'set_route', task_type: type.id, primary: after.primary, backup: after.backup, enabled: after.enabled });
    }
    for (const type of beforeSettings.taskTypes || []) if (!draftTypes.has(type.id)) operations.push({ op: 'delete_task_type', id: type.id });
    const triggerPatch = {};
    if (draftPrompt !== (beforeSettings.triggers?.systemPrompt !== false)) triggerPatch.systemPrompt = draftPrompt;
    if (draftReminder !== (beforeSettings.triggers?.reminder !== false)) triggerPatch.reminder = draftReminder;
    if (Object.keys(triggerPatch).length > 0) operations.push({ op: 'set_triggers', ...triggerPatch });
    return operations;
  }

  async function saveSettings() {
    if (saving) return false;
    setSaving(true); setSaveError('');
    try {
      const operations = buildSettingsOperations();
      if (operations.length === 0) { message.info('没有需要保存的更改'); return true; }
      await apiRequest('/api/delegation-router/settings', { method: 'POST', body: { expectedRevision: stateRef.current.revision, operations } });
      const fresh = await fetchState();
      stateRef.current = fresh; setState(fresh); applyDraftFromSettings(fresh.settings);
      message.success('已保存');
      return true;
    } catch (error) { setSaveError(errorText(error)); return false; }
    finally { setSaving(false); }
  }

  function updateRoute(typeId, patch) {
    setSaveError('');
    setDraftRoutes((prev) => {
      const current = normalizedRoute(prev[typeId]);
      const merged = { ...current, ...patch };
      if (merged.backup === merged.primary) merged.backup = 'none';
      if (!merged.primary) merged.enabled = false;
      return { ...prev, [typeId]: merged };
    });
  }
  function updateSystemPrompt(checked) { setDraftPrompt(checked); setSaveError(''); }
  function updateReminder(checked) { setDraftReminder(checked); setSaveError(''); }
  function cancelDraft() { if (!stateRef.current || saving) return; applyDraftFromSettings(stateRef.current.settings); setSaveError(''); }

  function openCreateTaskType() {
    const maxOrder = draftTaskTypes.reduce((max, type) => Math.max(max, typeof type.order === 'number' ? type.order : 0), 0);
    const fallbackGroup = draftGroups.find((group) => group.id === 'general')?.id || draftGroups[0]?.id || 'general';
    setTaskTypeDraft({ mode: 'create', id: '', label: '', description: '', promptHint: '', keywords: [], groupId: fallbackGroup, order: maxOrder + 10 });
    setDrawer({ type: 'taskType' });
  }
  function openEditTaskType(type) {
    setTaskTypeDraft({ mode: 'edit', originalId: type.id, id: type.id, label: type.label || '', description: type.description || '', promptHint: type.promptHint || '', keywords: Array.isArray(type.keywords) ? [...type.keywords] : [], groupId: type.groupId || 'general', order: typeof type.order === 'number' ? type.order : 100 });
    setDrawer({ type: 'taskType' });
  }
  function commitTaskType() {
    if (!taskTypeDraft) return;
    const label = taskTypeDraft.label.trim();
    if (label === '') { message.error('任务类型名称不能为空'); return; }
    const keywords = (taskTypeDraft.keywords || []).map((keyword) => String(keyword).trim()).filter((keyword) => keyword !== '');
    const order = typeof taskTypeDraft.order === 'number' && Number.isFinite(taskTypeDraft.order) ? taskTypeDraft.order : 100;
    if (taskTypeDraft.mode === 'create') {
      const id = taskTypeDraft.id.trim();
      if (!TASK_ID_PATTERN.test(id)) { message.error('任务类型 ID 需以小写字母开头，仅含小写字母、数字和下划线，最长 48 个字符'); return; }
      if (BUILTIN_TASK_IDS.includes(id) || draftTaskTypes.some((type) => type.id === id)) { message.error('任务类型 ID 已存在'); return; }
      setDraftTaskTypes((prev) => [...prev, { id, label, description: taskTypeDraft.description.trim(), promptHint: taskTypeDraft.promptHint.trim(), keywords, groupId: taskTypeDraft.groupId, order }]);
      setDraftRoutes((prev) => ({ ...prev, [id]: { primary: null, backup: 'none', enabled: false } }));
    } else {
      setDraftTaskTypes((prev) => prev.map((type) => type.id === taskTypeDraft.originalId ? { ...type, label, description: taskTypeDraft.description.trim(), promptHint: taskTypeDraft.promptHint.trim(), keywords, groupId: taskTypeDraft.groupId, order } : type));
    }
    setDrawer(null); setTaskTypeDraft(null); setSaveError('');
  }
  function removeTaskType(type) {
    if (BUILTIN_TASK_IDS.includes(type.id)) { message.warning('内置任务类型不能删除，只能停用'); return; }
    setDraftTaskTypes((prev) => prev.filter((entry) => entry.id !== type.id));
    setDraftRoutes((prev) => { const next = { ...prev }; delete next[type.id]; return next; });
    setSaveError('');
  }

  async function submitBind() {
    const providerName = bindDraft.providerName.trim();
    if (providerName === '') { message.error('Provider 标识不能为空'); return; }
    const ok = await withDraftGuard(async () => {
      await apiRequest('/api/delegation-router/agents/update', { method: 'POST', body: { expectedRevision: stateRef.current.revision, operation: { type: 'bind', displayName: bindDraft.displayName.trim(), providerName, enabled: bindDraft.enabled, allowMainAgentRouting: bindDraft.allowMainAgentRouting } } });
      message.success('已接入子智能体');
    });
    if (ok) setDrawer(null);
  }
  async function submitRename() {
    const displayName = renameValue.trim();
    if (displayName === '') { message.error('显示名称不能为空'); return; }
    const id = drawer?.id;
    const ok = await withDraftGuard(async () => {
      await apiRequest('/api/delegation-router/agents/update', { method: 'POST', body: { expectedRevision: stateRef.current.revision, operation: { type: 'rename', id, displayName } } });
      message.success('已重命名');
    });
    if (ok) setDrawer({ type: 'agent', id });
  }
  async function setAgentEnabled(agent, enabled) {
    if (!enabled) {
      const refs = agent.usedByRoutes || [];
      modal.confirm({
        title: '停用子智能体「' + agent.name + '」？',
        content: (<div>{refs.length > 0 ? <Paragraph>将影响 {refs.length} 条路由引用：{refs.join('、')}</Paragraph> : <Paragraph>该实例当前未被路由引用。</Paragraph>}<Paragraph type="secondary">只影响 Router 的路由和快捷命令；进行中的任务不会中止，Provider 插件不会卸载，独立原生 subagent_* 工具仍由对应插件管理。</Paragraph></div>),
        okText: '停用',
        onOk: () => withDraftGuard(async () => {
          await apiRequest('/api/delegation-router/agents/update', { method: 'POST', body: { expectedRevision: stateRef.current.revision, operation: { type: 'disable', id: agent.id } } });
          message.success('已停用（仅 Router 路由与快捷命令）');
        }),
      });
      return;
    }
    await withDraftGuard(async () => {
      await apiRequest('/api/delegation-router/agents/update', { method: 'POST', body: { expectedRevision: stateRef.current.revision, operation: { type: 'enable', id: agent.id } } });
      message.success('已启用');
    });
  }
  async function setAllowRouting(agent, allowed) {
    await withDraftGuard(async () => {
      await apiRequest('/api/delegation-router/agents/update', { method: 'POST', body: { expectedRevision: stateRef.current.revision, operation: { type: 'setMainAgentRouting', id: agent.id, allowed } } });
      message.success(allowed ? '已允许主 Agent 自主选择此子智能体' : '已禁止主 Agent 自主选择此子智能体');
    });
  }
  async function recheckAgent(agent) {
    if (agentBusy) return;
    setAgentBusy(true);
    try {
      const result = await apiRequest('/api/delegation-router/agents/check', { method: 'POST', body: { providerName: agent.providerName }, csrf: false });
      await refreshState(false);
      if (result.registered && result.compatible) message.success('已恢复注册且兼容');
      else if (result.registered) message.warning('已注册，但当前不兼容一次性委派');
      else message.warning('仍未检测到 Provider 注册');
    } catch (error) { message.error(errorText(error)); }
    finally { setAgentBusy(false); }
  }
  function removeAgent(agent) {
    if ((agent.usedByRoutes || []).length > 0) {
      modal.warning({
        title: '无法移除：仍被路由引用',
        content: <Paragraph>子智能体「{agent.name}」仍被 {agent.usedByRoutes.length} 条路由引用：{agent.usedByRoutes.join('、')}。请先在「路由」页移除引用。</Paragraph>,
        okText: '前往路由',
        onOk: () => changeTab('routing'),
      });
      return;
    }
    modal.confirm({
      title: '移除子智能体「' + agent.name + '」？',
      content: <Paragraph>只移除 Router 绑定。历史任务与用量保留；Provider 插件不会卸载，独立原生 subagent_* 工具仍由对应插件管理。</Paragraph>,
      okText: '移除', okButtonProps: { danger: true },
      onOk: async () => {
        const ok = await withDraftGuard(async () => {
          await apiRequest('/api/delegation-router/agents/update', { method: 'POST', body: { expectedRevision: stateRef.current.revision, operation: { type: 'remove', id: agent.id } } });
          message.success('已移除');
        });
        if (ok) setDrawer(null);
      },
    });
  }

  function openConflictModal(storeInfo = stateRef.current?.store) {
    const conflicts = storeInfo?.migrationConflicts || [];
    const choices = {};
    for (const group of conflicts) choices[group.providerName] = group.keys[0];
    setConflictChoices(choices); setConflictOpen(true);
  }
  async function resolveConflicts() {
    const conflicts = stateRef.current?.store?.migrationConflicts || [];
    const choices = {};
    for (const group of conflicts) {
      const canonical = conflictChoices[group.providerName] || group.keys[0];
      for (const key of group.keys) if (key !== canonical) choices[key] = canonical;
    }
    setAgentBusy(true);
    try {
      await apiRequest('/api/delegation-router/migrate', { method: 'POST', body: { action: 'resolveConflicts', expectedRevision: stateRef.current.revision, choices } });
      setConflictOpen(false); message.success('已解决迁移冲突'); await refreshState(true);
    } catch (error) { message.error(errorText(error)); }
    finally { setAgentBusy(false); }
  }
  function importLegacy() {
    modal.confirm({
      title: '导入旧共享状态',
      content: <Paragraph>仅导入当前 profile，旧共享源文件保留。导入会按旧语义迁移为 State v3，并保留任务历史。</Paragraph>,
      okText: '导入到当前 profile',
      onOk: async () => {
        setAgentBusy(true);
        try {
          await apiRequest('/api/delegation-router/migrate', { method: 'POST', body: { action: 'importLegacy' } });
          message.success('已导入旧状态'); await refreshState(true);
        } catch (error) {
          if (error.code === 'MIGRATION_CONFLICT') {
            message.warning('导入后发现旧配置冲突，需要选择规范映射');
            const data = await fetchState(); stateRef.current = data; setState(data); setActiveTab('agents'); openConflictModal(data.store);
          } else message.error(errorText(error));
        } finally { setAgentBusy(false); }
      },
    });
  }

  const agents = state?.agents || [];
  const records = state?.records || [];
  const tasks = state?.tasks || [];
  const taskTypes = state?.taskTypes || {};
  const readOnly = state?.store?.writable === false;
  const busy = saving || agentBusy;
  const agentById = useMemo(() => Object.fromEntries(agents.map((agent) => [agent.id, agent])), [agents]);
  const agentLabel = (id, fallback) => agentById[id]?.name || LEGACY_LABELS[id] || fallback || id || '未归属';
  const typeLabel = (type, fallback) => type === 'command' ? '命令' : (taskTypes[type] || fallback || type || '委派');
  const groupLabel = (groupId) => (draftGroups.find((group) => group.id === groupId)?.label) || (state?.settings?.groups || []).find((group) => group.id === groupId)?.label || groupId || '—';
  const agentOptions = agents.map((agent) => ({ value: agent.id, label: <Flex align="center" gap={8}><AgentAvatar agentId={agent.id} name={agent.name} size={16} /><span>{agent.name}</span></Flex> }));

  function optionsForRoute(current, includeNone) {
    const options = includeNone ? [{ value: 'none', label: '不设置' }] : [{ value: '', label: '未配置' }];
    for (const option of agentOptions) options.push(option);
    if (current && current !== 'none' && current !== '' && !agentById[current]) options.push({ value: current, label: (LEGACY_LABELS[current] || current) + '（已删除/不存在）', disabled: true });
    return options;
  }
  function renderRouteOption(option) {
    if (option.value === 'none') return <span>不设置</span>;
    if (option.value === '') return <span>未配置</span>;
    const agent = agentById[option.value];
    if (!agent) return <span>{option.label || option.value}</span>;
    return (<Flex align="center" gap={8} style={{ minWidth: 0 }}><AgentAvatar agentId={agent.id} name={agent.name} size={18} /><Flex vertical gap={0} style={{ minWidth: 0 }}><Text style={{ lineHeight: 1.35 }}>{agent.name}</Text><Meta>{agent.statusLabel}{agent.routable ? ' · ' + (agent.model || '模型未上报') : ''}</Meta></Flex></Flex>);
  }
  const narrow = contentWidth > 0 && contentWidth < 600;
  const tiny = contentWidth > 0 && contentWidth < 420;
  const routeRows = [...draftTaskTypes].sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || String(a.id).localeCompare(String(b.id))).map((type) => ({ ...type, builtin: BUILTIN_TASK_IDS.includes(type.id), route: routeForSelect(draftRoutes[type.id]) }));
  function primarySelect(row, style) {
    return <Select value={row.route.primary} onChange={(value) => updateRoute(row.id, { primary: value === '' ? null : value })} options={optionsForRoute(row.route.primary, false)} optionRender={renderRouteOption} labelRender={(option) => renderRouteOption(option)} style={style} disabled={busy || readOnly} popupMatchSelectWidth={false} aria-label={row.label + ' 首选子智能体'} />;
  }
  function backupSelect(row, style) {
    return <Select value={row.route.backup} onChange={(value) => updateRoute(row.id, { backup: value === row.route.primary ? 'none' : value })} options={optionsForRoute(row.route.backup, true).filter((option) => option.value === 'none' || option.value !== row.route.primary)} optionRender={renderRouteOption} labelRender={(option) => renderRouteOption(option)} style={style} disabled={busy || readOnly} popupMatchSelectWidth={false} aria-label={row.label + ' 备选子智能体'} />;
  }
  function enabledSwitch(row) {
    return <Switch checked={row.route.enabled === true} onChange={(checked) => { if (checked && !row.route.primary) { message.warning('请先选择首选子智能体，再启用路由'); return; } updateRoute(row.id, { enabled: checked }); }} disabled={busy || readOnly || !row.route.primary} aria-label={'启用' + row.label + '规则'} />;
  }
  function rowActions(row) {
    return (<Space size={4}><Button type="link" size="small" style={{ padding: 0 }} icon={<EditOutlined />} onClick={() => openEditTaskType(row)} disabled={readOnly} aria-label={'编辑' + row.label}>编辑</Button>{row.builtin ? null : (<Popconfirm title={'删除任务类型「' + row.label + '」？'} description="历史任务记录会保留，但新委派将无法使用该类型。" okText="删除" cancelText="取消" onConfirm={() => removeTaskType(row)} disabled={readOnly}><Button type="link" size="small" danger style={{ padding: 0 }} icon={<DeleteOutlined />} disabled={readOnly} aria-label={'删除' + row.label}>删除</Button></Popconfirm>)}</Space>);
  }
  function builtinTag(row) { return row.builtin ? <Tag bordered={false}>内置</Tag> : <Tag bordered={false} color="blue">自定义</Tag>; }

  const routeEditor = narrow ? (
    <div>{routeRows.map((row, index) => (<div key={row.id} style={{ padding: '10px 0', borderBottom: index === routeRows.length - 1 ? 'none' : '1px solid ' + token.colorBorderSecondary }}><Flex justify="space-between" align="center" gap={12}><Flex vertical gap={2} style={{ minWidth: 0 }}><Space size={6} wrap><Tooltip title={row.description || row.id}><Text strong style={{ fontWeight: 500 }}>{row.label}</Text></Tooltip>{builtinTag(row)}</Space><Meta>{row.id + ' · ' + groupLabel(row.groupId)}</Meta></Flex><Flex align="center" gap={8}>{rowActions(row)}{enabledSwitch(row)}</Flex></Flex><div style={{ display: 'grid', gridTemplateColumns: tiny ? '1fr' : '1fr 1fr', gap: 8, marginTop: 8 }}><div><Meta style={{ display: 'block', marginBottom: 4 }}>首选</Meta>{primarySelect(row, { width: '100%' })}</div><div><Meta style={{ display: 'block', marginBottom: 4 }}>备选</Meta>{backupSelect(row, { width: '100%' })}</div></div></div>))}</div>
  ) : (
    <Table rowKey="id" pagination={false} size="middle" scroll={{ x: 760 }} dataSource={routeRows} columns={[
      { title: '任务类型', key: 'type', width: 260, render: (_, row) => (<Flex vertical gap={2}><Space size={6} wrap><Tooltip title={row.description || row.id}><Text strong style={{ fontWeight: 500 }}>{row.label}</Text></Tooltip>{builtinTag(row)}</Space><Meta>{row.id + (row.description ? ' · ' + row.description : '')}</Meta></Flex>) },
      { title: '首选', key: 'primary', width: 170, render: (_, row) => primarySelect(row, { width: '100%' }) },
      { title: '备选', key: 'backup', width: 170, render: (_, row) => backupSelect(row, { width: '100%' }) },
      { title: '启用', key: 'enabled', width: 64, align: 'center', render: (_, row) => enabledSwitch(row) },
      { title: '操作', key: 'actions', width: 120, align: 'right', render: (_, row) => rowActions(row) },
    ]} />
  );

  const promptPreview = useMemo(() => buildPromptPreview(draftTaskTypes, draftRoutes, agents), [draftTaskTypes, draftRoutes, agents]);

  const routingPanel = (
    <Flex vertical gap={16}>
      <div>
        <Flex justify="space-between" align="center" gap={12} wrap style={{ marginBottom: 10 }}>
          {embedded ? <Text style={{ color: token.colorTextSecondary, fontSize: 13 }}>为不同类型的任务指定首选和备选子智能体，也可以新增自定义任务类型。</Text> : <span />}
          <Button type="primary" icon={<PlusOutlined />} onClick={openCreateTaskType} disabled={busy || readOnly}>新增任务类型</Button>
        </Flex>
        {!agents.some((agent) => agent.routable) ? (<Alert style={{ marginBottom: 12 }} type="info" showIcon message="尚未接入可参与路由的子智能体" description="先完成接入，再为本页任务类型选择首选与备选。" action={<Button size="small" onClick={() => changeTab('agents')}>前往接入</Button>} />) : null}
        {routeEditor}
        <Meta style={{ display: 'block', marginTop: 8 }}>仅 Router 在调用启动前的确定性预检失败时才自动启用备选；已开始启动后的失败不会自动切换或重试。</Meta>
      </div>
      <div>
        <Divider style={{ margin: '0 0 12px' }} />
        <Flex vertical gap={12}>
          <Flex justify="space-between" align="center" gap={24} wrap><div><Text strong style={{ fontWeight: 500, display: 'block' }}>在系统提示中加入路由规则</Text><Meta>帮助主智能体了解哪些任务可以委派，以及应交给谁。</Meta></div><Switch checked={draftPrompt} onChange={updateSystemPrompt} disabled={busy || readOnly} aria-label="在系统提示中加入路由规则" /></Flex>
          <Flex justify="space-between" align="center" gap={24} wrap><div><Text strong style={{ fontWeight: 500, display: 'block' }}>规划与评审提醒（实验）</Text><Meta>命中内置规则或自定义触发词的请求时，注入一条委派提醒；不会自动启动子智能体。</Meta></div><Switch checked={draftReminder} onChange={updateReminder} disabled={busy || readOnly} aria-label="规划与评审提醒" /></Flex>
        </Flex>
        <Collapse ghost style={{ marginTop: 4 }} items={[{ key: 'prompt', label: <Space size={8}>预览系统提示{dirty ? <Meta>草稿预览</Meta> : null}</Space>, children: <pre style={{ margin: 0, padding: '10px 12px', border: 'none', borderRadius: token.borderRadius, background: token.colorFillAlter, color: token.colorTextSecondary, fontSize: 12, lineHeight: 1.65, whiteSpace: 'pre-wrap', fontFamily: token.fontFamilyCode }}>{(!draftPrompt ? '系统提示规则已关闭，以下内容不会加入系统提示。' + NL + NL : '') + (promptPreview || '（没有启用的路由规则）')}</pre> }]} />
      </div>
      {dirty ? (<div style={{ position: 'sticky', bottom: 12, zIndex: 4, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', padding: '12px 16px', borderRadius: token.borderRadiusLG, background: token.colorBgContainer, border: '1px solid ' + token.colorBorderSecondary, boxShadow: token.boxShadowSecondary }}><div><Text strong style={{ fontWeight: 500, display: 'block' }}>有未保存的更改</Text>{saveError ? <Meta style={{ color: token.colorError }}>{'保存失败：' + saveError}</Meta> : <Meta>保存后更新路由规则和系统提示。</Meta>}</div><Space>{saveError ? <Button onClick={() => { void loadInitial(); }} disabled={saving}>重新加载</Button> : null}<Button onClick={cancelDraft} disabled={saving}>取消</Button><Button type="primary" loading={saving} onClick={() => { void saveSettings(); }} disabled={readOnly}>保存更改</Button></Space></div>) : null}
    </Flex>
  );

  const summary = {
    total: agents.length,
    routable: agents.filter((agent) => agent.routable).length,
    unregistered: agents.filter((agent) => agent.status === 'unregistered').length,
    unverified: agents.filter((agent) => agent.status === 'unverified').length,
    needAction: agents.filter((agent) => ['not_ready', 'incompatible', 'unknown', 'action_required'].includes(agent.status)).length,
    disabled: agents.filter((agent) => agent.status === 'disabled').length,
  };
  function usageTextFor(agent) {
    const usage = agent.usage7 || { count: 0, tokens: 0, reportedCount: 0, unreportedCount: 0 };
    if (!usage.count) return '尚无运行';
    if (usage.reportedCount === 0) return usage.count + ' 次 · 用量未上报';
    return usage.count + ' 次 · ' + num(usage.tokens) + ' tokens' + (usage.unreportedCount > 0 ? '（' + usage.unreportedCount + ' 次未上报）' : '');
  }
  function openBindDrawer() { setBindDraft({ displayName: '', providerName: '', enabled: true, allowMainAgentRouting: false }); setDrawer({ type: 'bind' }); }
  function openAgentDrawer(agent) { setDrawer({ type: 'agent', id: agent.id }); }
  function openRenameDrawer(agent) { setRenameValue(agent.name); setDrawer({ type: 'rename', id: agent.id }); }

  const agentsPanel = (
    <Flex vertical gap={14}>
      <Flex justify="space-between" align="center" gap={12} wrap>
        <div><Text strong style={{ fontWeight: 600 }}>接入子智能体</Text><div><Meta>已接入 {summary.total} · 可路由 {summary.routable} · 待验证 {summary.unverified} · 未注册 {summary.unregistered} · 需处理 {summary.needAction} · 已停用 {summary.disabled}</Meta></div></div>
        <Space wrap><Button icon={<ReloadOutlined />} loading={refreshing} onClick={() => { void refreshState(false).catch((error) => message.error(errorText(error))); }}>刷新状态</Button><Button type="primary" icon={<PlusOutlined />} onClick={openBindDrawer} disabled={busy || readOnly}>接入子智能体</Button></Space>
      </Flex>
      {agents.length === 0 ? (<Empty description="还没有接入子智能体"><Paragraph type="secondary" style={{ maxWidth: 560, margin: '0 auto 12px' }}>先在 DSH 插件管理中安装并启用一个提供 DSH Provider 的子智能体插件，然后在此手动填写 Provider 标识完成绑定。只有 CLI、没有 Provider 插件的工具不会出现在这里，也不能由 Router 直接启动。</Paragraph><Button type="primary" icon={<PlusOutlined />} onClick={openBindDrawer} disabled={busy || readOnly}>接入子智能体</Button></Empty>) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 330px), 1fr))', gap: 12 }}>
          {agents.map((agent) => (
            <div key={agent.id} style={{ border: '1px solid ' + token.colorBorderSecondary, borderRadius: token.borderRadiusLG, background: token.colorBgContainer, padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
              <Flex justify="space-between" align="flex-start" gap={10}><Flex align="center" gap={10} style={{ minWidth: 0 }}><AgentAvatar agentId={agent.id} name={agent.name} size={32} /><Flex vertical gap={2} style={{ minWidth: 0 }}><Flex align="center" gap={6} wrap><Text strong style={{ fontSize: 15 }}>{agent.name}</Text><Tag bordered={false}>{agent.origin === 'legacy' ? '迁移预设' : '手动接入'}</Tag></Flex><Space size={6} wrap><Badge status={agent.statusBadge} text={agent.statusLabel} /><Meta>引用 {(agent.usedByRoutes || []).length} 条路由</Meta></Space></Flex></Flex><Switch checked={agent.enabled} onChange={(checked) => { void setAgentEnabled(agent, checked); }} disabled={busy || readOnly} aria-label={'启用或停用' + agent.name} /></Flex>
              <div style={{ display: 'grid', gridTemplateColumns: tiny ? '1fr' : 'repeat(3, minmax(0, 1fr))', gap: 8 }}><div><Meta style={{ display: 'block' }}>模型</Meta><Text style={{ wordBreak: 'break-word' }}>{agent.model || '未上报'}</Text></div><div><Meta style={{ display: 'block' }}>额度</Meta><Text style={{ wordBreak: 'break-word' }}>{agent.quota?.staleNotice || agent.quota?.summary || '未上报'}</Text></div><div><Meta style={{ display: 'block' }}>近 7 天</Meta><Text>{usageTextFor(agent)}</Text></div></div>
              {!agent.enabled ? <Meta>已停用 · 原生工具仍可用</Meta> : null}
              {agent.status === 'unregistered' ? <Meta>尚未检测到 Provider 注册；请确认插件已安装并启用。</Meta> : null}
              <Flex justify="flex-end" gap={6}><Button size="small" icon={<ReloadOutlined />} loading={agentBusy} onClick={() => { void recheckAgent(agent); }} disabled={busy}>重新检查</Button><Button size="small" onClick={() => openAgentDrawer(agent)}>详情</Button></Flex>
            </div>
          ))}
        </div>
      )}
    </Flex>
  );

  function taskUsage(task) {
    let tokens = 0; let hasTokens = false; let duration;
    for (const attempt of task.attempts || []) {
      if (typeof attempt.total === 'number') { tokens += attempt.total; hasTokens = true; }
      if (typeof attempt.durationSeconds === 'number') duration = attempt.durationSeconds;
    }
    return { tokens: hasTokens ? tokens : undefined, duration };
  }
  function taskTarget(task) {
    const attempts = Array.isArray(task.attempts) ? task.attempts : [];
    const last = [...attempts].reverse().find((attempt) => attempt.status === 'running' || attempt.status === 'starting') || attempts[attempts.length - 1];
    const id = last?.agentId || last?.provider || task.agentId || task.provider;
    const fallback = last?.agentDisplayName || LEGACY_LABELS[id] || last?.providerName || id;
    let meta = attempts.length > 0 ? attempts.length + ' 次尝试' : '未派发';
    if (attempts.some((attempt) => attempt.slot === 'backup')) meta += ' · 已启用备选';
    if (attempts.some((attempt) => attempt.slot === 'command')) meta = '命令委派';
    return { id, label: agentLabel(id, fallback), meta };
  }
  const taskColumns = [
    { title: '任务', key: 'task', render: (_, task) => (<Flex vertical gap={2}><Button type="link" size="small" style={{ padding: 0, height: 'auto', justifyContent: 'flex-start', fontWeight: 500 }} onClick={() => setDrawer({ type: 'task', id: task.id })}>{task.title}</Button><Meta>{typeLabel(task.type, task.typeLabel)}</Meta></Flex>) },
    { title: '状态', key: 'status', width: 110, render: (_, task) => statusBadge(task.status, TASK_STATUS_MAP) },
    { title: '执行方', key: 'provider', width: 220, render: (_, task) => { const target = taskTarget(task); return <AgentCell agentId={target.id} fallbackName={target.label} meta={target.meta} />; } },
    { title: '用量', key: 'usage', align: 'right', width: 110, render: (_, task) => { const usage = taskUsage(task); if (usage.tokens === undefined) return <Meta>{task.attempts?.length ? '未上报' : '—'}</Meta>; return <Flex vertical align="flex-end"><Text>{num(usage.tokens)}</Text><Meta>{clock(usage.duration)}</Meta></Flex>; } },
  ];
  const usageColumns = [
    { title: '时间', key: 'at', width: 120, render: (_, record) => <Text style={{ whiteSpace: 'nowrap' }}>{formatClock(record.at)}</Text> },
    { title: '任务', key: 'task', render: (_, record) => (<Flex vertical gap={2}><Button type="link" size="small" style={{ padding: 0, height: 'auto', justifyContent: 'flex-start', fontWeight: 500 }} onClick={() => setDrawer({ type: 'record', id: record.id })}>{record.title}</Button><Meta>{typeLabel(record.type, record.typeLabel)}</Meta></Flex>) },
    { title: '执行方', key: 'provider', width: 170, render: (_, record) => <AgentCell agentId={record.agentId} fallbackName={record.agentLabel} meta={record.source === 'native' ? '原生工具' : record.source === 'legacy' ? '历史旧标识' : record.source === 'unassigned' ? '未归属' : ''} /> },
    { title: '模型', key: 'model', width: 170, render: (_, record) => <Text>{record.model || '未上报'}</Text> },
    { title: 'Tokens', key: 'total', align: 'right', width: 90, render: (_, record) => <Text>{num(record.total)}</Text> },
    { title: '耗时', key: 'duration', align: 'right', width: 80, render: (_, record) => <Text>{clock(record.duration)}</Text> },
    { title: '状态', key: 'status', width: 100, render: (_, record) => statusBadge(record.status) },
  ];

  const filteredRecords = useMemo(() => {
    const q = usageQuery.trim().toLowerCase();
    return records.filter((record) => {
      if (usageStatus !== 'all' && record.status !== usageStatus) return false;
      if (usageTarget !== 'all') {
        if (usageTarget.startsWith('agent:') && record.agentId !== usageTarget.slice(6)) return false;
        if (usageTarget.startsWith('source:') && record.source !== usageTarget.slice(7)) return false;
      }
      if (q !== '') { const hay = (record.title + ' ' + typeLabel(record.type, record.typeLabel) + ' ' + (record.agentLabel || '')).toLowerCase(); if (hay.indexOf(q) === -1) return false; }
      return true;
    });
  }, [records, usageQuery, usageStatus, usageTarget, taskTypes]);
  const usageMetaText = useMemo(() => {
    if (filteredRecords.length === records.length) {
      if (records.length === 0) return '';
      const counts = { success: 0, fallback: 0, failed: 0 }; let tokens = 0;
      records.forEach((record) => { if (counts[record.status] !== undefined) counts[record.status] += 1; tokens += typeof record.total === 'number' ? record.total : 0; });
      return records.length + ' 条 · ' + counts.success + ' 成功 · ' + counts.fallback + ' 已用备选 · ' + counts.failed + ' 失败 · ' + num(tokens) + ' tokens';
    }
    return '筛选后 ' + filteredRecords.length + ' 条 · 共 ' + records.length + ' 条';
  }, [filteredRecords, records]);
  const runMetaText = useMemo(() => {
    if (tasks.length === 0) return '';
    const counts = { running: 0, done: 0, failed: 0, interrupted: 0 };
    tasks.forEach((task) => { if (counts[task.status] !== undefined) counts[task.status] += 1; });
    const parts = [tasks.length + ' 个任务']; if (counts.done) parts.push(counts.done + ' 已完成'); if (counts.running) parts.push(counts.running + ' 运行中'); if (counts.failed) parts.push(counts.failed + ' 失败'); if (counts.interrupted) parts.push(counts.interrupted + ' 已中断');
    return parts.join(' · ');
  }, [tasks]);
  const usageTargetOptions = useMemo(() => {
    const current = agents.map((agent) => ({ value: 'agent:' + agent.id, label: agent.name }));
    const currentIds = new Set(agents.map((agent) => agent.id));
    const historical = [...new Set(records.filter((record) => record.agentId && !currentIds.has(record.agentId)).map((record) => record.agentId))].map((id) => ({ value: 'agent:' + id, label: (agentLabel(id) || id) + '（已删除）' }));
    const groups = [];
    if (current.length) groups.push({ label: '当前已接入', options: current });
    if (historical.length) groups.push({ label: '历史已删除', options: historical });
    groups.push({ label: '来源', options: [{ value: 'source:router', label: '路由委派' }, { value: 'source:native', label: '原生工具运行' }, { value: 'source:unassigned', label: '未归属记录' }, { value: 'source:legacy', label: '历史旧记录' }] });
    return [{ value: 'all', label: '全部执行方' }, ...groups];
  }, [agents, records]);

  function exportCsv() {
    if (filteredRecords.length === 0) { message.warning('没有可导出的记录'); return; }
    const csvCell = (value) => { let text = String(value == null ? '' : value); if (text !== '' && '=+-@'.includes(text[0])) text = "'" + text; return '"' + text.split('"').join('""') + '"'; };
    const lines = [['时间', '任务', '用途', '执行方', '模型', 'Tokens', '耗时', '状态'].map(csvCell).join(',')];
    filteredRecords.forEach((record) => { lines.push([formatClock(record.at), record.title, typeLabel(record.type, record.typeLabel), record.agentLabel || agentLabel(record.agentId, record.providerLabel), record.model || '未上报', record.total ?? '', clock(record.duration), (STATUS_MAP[record.status] || { label: record.status }).label].map(csvCell).join(',')); });
    const blob = new Blob(['﻿' + lines.join(NL) + NL], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = '委派记录.csv'; document.body.appendChild(a); a.click(); document.body.removeChild(a); URL.revokeObjectURL(url);
    message.success('已导出 ' + filteredRecords.length + ' 条记录');
  }
  function dSection(title, inner) { return <section style={{ display: 'flex', flexDirection: 'column', gap: 6 }}><Title level={5} style={{ margin: 0 }}>{title}</Title>{inner}</section>; }
  function quotaProgress(w) { const warn = w.warn === true || w.remaining <= 20; return <div key={w.key || w.label} style={{ marginTop: 8 }}><Flex justify="space-between"><Text type="secondary">{w.label}</Text><Text strong>剩余 {w.remaining}%</Text></Flex><Progress percent={w.remaining} showInfo={false} size="small" strokeColor={warn ? token.colorWarning : token.colorPrimary} /><Meta>{w.note || ''}</Meta></div>; }

  const tasksPanel = (<div><Flex justify="space-between" align="center" gap={12} wrap style={{ marginBottom: 8 }}><Meta>{runMetaText}</Meta><Button type="link" size="small" style={{ padding: 0 }} loading={refreshing} onClick={() => { void refreshState(false).catch((error) => message.error(errorText(error))); }}>刷新</Button></Flex><Table rowKey="id" pagination={{ pageSize: 20, hideOnSinglePage: true, showSizeChanger: false }} size="middle" scroll={{ x: 'max-content' }} dataSource={tasks} columns={taskColumns} locale={{ emptyText: <Empty description="还没有委派任务" /> }} /></div>);
  const usagePanel = (<div><Flex justify="space-between" align="center" gap={12} wrap style={{ marginBottom: 8 }}><Meta>{usageMetaText}</Meta><Button type="link" size="small" style={{ padding: 0 }} loading={refreshing} onClick={() => { void refreshState(false).catch((error) => message.error(errorText(error))); }}>刷新</Button></Flex><Flex gap={8} wrap align="center" style={{ marginBottom: 10 }}><Input prefix={<SearchOutlined />} allowClear placeholder="搜索任务" aria-label="搜索任务" value={usageQuery} onChange={(e) => setUsageQuery(e.target.value)} style={{ width: tiny ? '100%' : 220 }} /><Select value={usageStatus} onChange={setUsageStatus} style={{ width: tiny ? '100%' : 130 }} aria-label="按状态筛选" options={[{ value: 'all', label: '全部状态' }, { value: 'success', label: '成功' }, { value: 'fallback', label: '已用备选' }, { value: 'failed', label: '失败' }]} /><Select value={usageTarget} onChange={setUsageTarget} style={{ width: tiny ? '100%' : 240 }} aria-label="按执行方筛选" options={usageTargetOptions} /><div style={{ flex: 1 }} /><Button icon={<DownloadOutlined />} onClick={exportCsv}>导出</Button></Flex><Table rowKey="id" pagination={{ pageSize: 20, hideOnSinglePage: true, showSizeChanger: false }} size="middle" scroll={{ x: 'max-content' }} dataSource={filteredRecords} columns={usageColumns} locale={{ emptyText: records.length === 0 ? <Empty description="还没有委派记录" /> : <Empty description="没有符合条件的记录"><Button size="small" onClick={() => { setUsageQuery(''); setUsageStatus('all'); setUsageTarget('all'); }}>清除筛选</Button></Empty> }} /></div>);

  let drawerTitle = ''; let drawerBody = null;
  if (drawer?.type === 'bind') {
    drawerTitle = '接入子智能体';
    drawerBody = (<Flex vertical gap={14}>
      <div><Meta style={{ display: 'block', marginBottom: 4 }}>显示名称</Meta><Input value={bindDraft.displayName} maxLength={80} onChange={(e) => setBindDraft((prev) => ({ ...prev, displayName: e.target.value }))} placeholder="例如：Acme Agent；留空时使用 Provider 标识" aria-label="显示名称" /></div>
      <div><Meta style={{ display: 'block', marginBottom: 4 }}>Provider 标识</Meta><Input value={bindDraft.providerName} maxLength={128} onChange={(e) => setBindDraft((prev) => ({ ...prev, providerName: e.target.value }))} placeholder="例如：acme-agent" aria-label="Provider 标识" /><Meta style={{ display: 'block', marginTop: 4 }}>精确、区分大小写；从对应插件文档获取。保存时会向 DSH 查询是否已注册且兼容。</Meta></div>
      <Flex justify="space-between" align="center"><div><Text strong>启用</Text><div><Meta>接入后允许参与 Router 路由。</Meta></div></div><Switch checked={bindDraft.enabled} onChange={(checked) => setBindDraft((prev) => ({ ...prev, enabled: checked }))} aria-label="启用子智能体" /></Flex>
      <Flex justify="space-between" align="center" gap={16}><div><Text strong>允许主 Agent 自主选择此子智能体</Text><div><Meta>默认关闭。开启后，普通主 Agent 可通过路由管理选择它，或在当前路由中显式指定它。</Meta></div></div><Switch checked={bindDraft.allowMainAgentRouting} onChange={(checked) => setBindDraft((prev) => ({ ...prev, allowMainAgentRouting: checked }))} aria-label="允许主 Agent 自主选择" /></Flex>
      <Alert type="info" showIcon message="Router 不会启动或扫描未知 CLI" description="只有已经实现 DSH Provider 并完成注册的插件才能被绑定。仅本机存在 CLI 但没有 Provider 插件时，需要先安装或开发对应适配插件。" />
      <Collapse ghost items={[{ key: 'help', label: '如何找到 Provider 标识？', children: <div><Meta>1. 在 DSH 插件管理中确认对应子智能体插件已安装并启用。</Meta><div><Meta>2. 查看该插件的 README 或其 cordis.patch.yml 中注册的 provider 名称。</Meta></div><div><Meta>3. 使用准确标识绑定；无需修改本插件代码。</Meta></div></div> }]} />
      <Space><Button type="primary" loading={agentBusy} disabled={readOnly || saving} onClick={() => { void submitBind(); }}>接入</Button><Button onClick={() => setDrawer(null)} disabled={agentBusy}>取消</Button></Space>
      <Meta>任务内容会发送给所选 Provider。接入不修改外部 CLI 配置、不保存密钥。</Meta>
    </Flex>);
  } else if (drawer?.type === 'rename') {
    const agent = agentById[drawer.id];
    if (agent) {
      drawerTitle = '重命名子智能体';
      drawerBody = (<Flex vertical gap={14}><div><Meta style={{ display: 'block', marginBottom: 4 }}>显示名称</Meta><Input value={renameValue} maxLength={80} onChange={(e) => setRenameValue(e.target.value)} aria-label="显示名称" /></div><Space><Button type="primary" loading={agentBusy} disabled={readOnly || saving} onClick={() => { void submitRename(); }}>保存</Button><Button onClick={() => setDrawer({ type: 'agent', id: agent.id })} disabled={agentBusy}>取消</Button></Space></Flex>);
    }
  } else if (drawer?.type === 'agent') {
    const agent = agentById[drawer.id];
    if (agent) {
      const quota = agent.quota || { windows: [], summary: '未上报', detail: '' };
      drawerTitle = agent.name + ' · 详情';
      drawerBody = (<Flex vertical gap={16}>
        <Descriptions size="small" column={1} bordered items={[
          { key: 'status', label: '状态', children: <Badge status={agent.statusBadge} text={agent.statusLabel} /> },
          { key: 'providerId', label: 'Provider 标识', children: <CopyText text={agent.providerName} label="复制 Provider 标识" /> },
          { key: 'origin', label: '来源', children: agent.origin === 'legacy' ? '迁移预设' : '手动接入' },
          { key: 'model', label: '模型', children: agent.model || '未上报' },
          { key: 'auth', label: '认证', children: agent.auth?.label || '未上报' },
          { key: 'routes', label: '被路由引用', children: (agent.usedByRoutes || []).length > 0 ? agent.usedByRoutes.join('、') : '无' },
          { key: 'epoch', label: '绑定代次', children: String(agent.bindingEpoch) },
        ]} />
        <Flex justify="space-between" align="center" gap={16}><div><Text strong>允许主 Agent 自主选择此子智能体</Text><div><Meta>关闭时普通主 Agent 不能显式指定或通过路由管理选择它；Owner 仍可在此设置路由。</Meta></div></div><Switch checked={agent.allowMainAgentRouting === true} onChange={(checked) => { void setAllowRouting(agent, checked); }} disabled={busy || readOnly} aria-label="允许主 Agent 自主选择" /></Flex>
        {dSection('额度', <div>{Array.isArray(quota.windows) && quota.windows.length > 0 ? quota.windows.map(quotaProgress) : <PromptBox>{(quota.summary || '未上报') + (quota.detail ? NL + quota.detail : '')}</PromptBox>}{quota.staleNotice ? <Meta style={{ display: 'block', marginTop: 6, color: token.colorWarning }}>{quota.staleNotice}</Meta> : null}</div>)}
        {dSection('近 7 天用量', <Meta>{(agent.usage7?.count || 0) + ' 次 · ' + num(agent.usage7?.tokens) + ' tokens' + ((agent.usage7?.unreportedCount || 0) > 0 ? ' · ' + agent.usage7.unreportedCount + ' 次未上报' : '')}</Meta>)}
        <Alert type="info" showIcon message="停用与移除边界" description="只影响 Router 的路由和快捷命令；进行中的任务不会中止，Provider 插件不会被卸载，独立原生 subagent_* 工具仍由对应插件管理。" />
        <Space wrap><Button icon={<ReloadOutlined />} loading={agentBusy} onClick={() => { void recheckAgent(agent); }} disabled={busy}>重新检查</Button><Button icon={<EditOutlined />} onClick={() => openRenameDrawer(agent)} disabled={busy || readOnly}>重命名</Button><Button danger icon={<DeleteOutlined />} onClick={() => removeAgent(agent)} disabled={busy || readOnly}>移除</Button></Space>
        <Meta>重新检查只查询注册、兼容性与已有历史，不执行真实任务、不探测登录态或额度。</Meta>
      </Flex>);
    }
  } else if (drawer?.type === 'task') {
    const task = tasks.find((item) => item.id === drawer.id);
    if (task) {
      const attempts = Array.isArray(task.attempts) ? task.attempts : [];
      const target = taskTarget(task);
      const usage = taskUsage(task);
      const slotLabel = (slot) => slot === 'backup' ? '备选' : slot === 'command' ? '命令' : '首选';
      const attemptItems = attempts.map((attempt, index) => {
        const map = ATTEMPT_STATUS_MAP[attempt.status] || { label: attempt.status, status: 'default' };
        const color = map.status === 'error' ? 'red' : map.status === 'success' ? 'green' : map.status === 'processing' ? 'blue' : 'gray';
        const id = attempt.agentId || attempt.provider || '';
        const label = attempt.agentDisplayName || agentLabel(id, attempt.providerName || id);
        const parts = []; if (attempt.model) parts.push(attempt.model); if (attempt.error) parts.push(attempt.error); if (typeof attempt.total === 'number') parts.push(num(attempt.total) + ' tokens'); if (typeof attempt.durationSeconds === 'number') parts.push(clock(attempt.durationSeconds));
        return { key: attempt.id || index, color, children: <Flex vertical gap={2}><Text>{'第 ' + (index + 1) + ' 次尝试 · ' + slotLabel(attempt.slot) + ' ' + label + ' ' + map.label}</Text><Meta>{parts.length > 0 ? parts.join(' · ') : attempt.childId ? '已完成生命周期关联' : '等待关联'}</Meta></Flex> };
      });
      const record = records.find((item) => item.task === task.id);
      drawerTitle = task.title;
      drawerBody = (<Flex vertical gap={18}>
        <Descriptions size="small" column={1} bordered items={[
          { key: 'status', label: '状态', children: statusBadge(task.status, TASK_STATUS_MAP) },
          { key: 'type', label: '类型', children: typeLabel(task.type, task.typeLabel) },
          { key: 'provider', label: '执行方', children: target.label },
          { key: 'attempts', label: '尝试次数', children: String(attempts.length) },
          { key: 'usage', label: '用量', children: usage.tokens !== undefined ? num(usage.tokens) + ' tokens · ' + clock(usage.duration) : '未上报' },
          { key: 'created', label: '创建时间', children: formatClock(task.createdAt) },
          { key: 'id', label: '任务 ID', children: <CopyText text={task.id} label="复制任务 ID" /> },
        ]} />
        {dSection('尝试记录', attemptItems.length > 0 ? <Timeline items={attemptItems} /> : <Meta>尚无尝试记录</Meta>)}
        {dSection('任务说明', <PromptBox>{task.prompt || task.title}</PromptBox>)}
        {record ? <Space wrap><Button onClick={() => { setDrawer({ type: 'record', id: record.id }); changeTab('usage'); }}>查看用量记录</Button></Space> : null}
      </Flex>);
    }
  } else if (drawer?.type === 'record') {
    const record = records.find((item) => item.id === drawer.id);
    if (record) {
      const task = tasks.find((item) => item.id === record.task);
      const label = record.agentLabel || agentLabel(record.agentId, record.providerLabel);
      const items = [];
      if (record.fallbackUsed) items.push({ color: 'orange', children: <Text>{'首选启动前预检不可用，启用备选 ' + label}</Text> });
      if (record.status === 'failed') items.push({ color: 'red', children: <Flex vertical gap={2}><Text>子智能体完成但未成功</Text><Meta>{record.stopReason || 'failed'}</Meta></Flex> });
      else items.push({ color: 'green', children: <Flex vertical gap={2}><Text>{'子智能体完成（' + label + '）'}</Text><Meta>{clock(record.duration) + ' · ' + (record.total === undefined ? '用量未上报' : num(record.total) + ' tokens')}</Meta></Flex> });
      drawerTitle = record.title;
      drawerBody = (<Flex vertical gap={18}>
        <Descriptions size="small" column={1} bordered items={[
          { key: 'task', label: '任务', children: record.title },
          { key: 'type', label: '类型', children: typeLabel(record.type, record.typeLabel) },
          { key: 'agent', label: '执行方', children: label },
          { key: 'source', label: '来源', children: record.source === 'native' ? '原生工具运行' : record.source === 'router' ? '路由委派' : record.source === 'legacy' ? '历史旧记录' : '未归属' },
          ...(record.agentId ? [{ key: 'agentId', label: '子智能体 ID', children: <CopyText text={record.agentId} label="复制子智能体 ID" /> }] : []),
          ...(record.providerName ? [{ key: 'providerId', label: 'Provider 标识', children: <CopyText text={record.providerName} label="复制 Provider 标识" /> }] : []),
          { key: 'model', label: '模型', children: record.model || '未上报' },
          { key: 'chain', label: '路由', children: record.chain || '—' },
          { key: 'status', label: '状态', children: statusBadge(record.status) },
          ...(record.task ? [{ key: 'taskId', label: '任务 ID', children: <CopyText text={record.task} label="复制任务 ID" /> }] : []),
          { key: 'recordId', label: '记录 ID', children: <CopyText text={record.id} label="复制记录 ID" /> },
          ...(record.child ? [{ key: 'child', label: '子代理标识', children: <CopyText text={record.child} label="复制子代理标识" /> }] : []),
        ]} />
        {dSection('用量', <Descriptions size="small" column={1} bordered items={[
          { key: 'total', label: '总 tokens', children: record.total === undefined ? '未上报' : num(record.total) },
          { key: 'input', label: '输入', children: num(record.input) },
          { key: 'cached', label: '缓存读取', children: num(record.cached) },
          { key: 'output', label: '输出', children: num(record.output) },
          { key: 'reasoning', label: '推理 / 思考', children: record.reasoning !== undefined ? num(record.reasoning) : '—' },
          { key: 'context', label: '上下文窗口', children: record.context !== undefined ? num(record.context) : '—' },
        ]} />)}
        {dSection('额度快照（运行时）', <PromptBox>{record.quota || '未上报'}</PromptBox>)}
        {dSection('流程', <Timeline items={items} />)}
        {record.prompt ? dSection('任务说明', <PromptBox>{record.prompt}</PromptBox>) : null}
        {task ? <Space wrap><Button onClick={() => { setDrawer({ type: 'task', id: task.id }); changeTab('tasks'); }}>查看所属任务</Button></Space> : null}
      </Flex>);
    }
  } else if (drawer?.type === 'taskType' && taskTypeDraft) {
    const isCreate = taskTypeDraft.mode === 'create';
    const patchDraft = (patch) => setTaskTypeDraft((prev) => (prev ? { ...prev, ...patch } : prev));
    drawerTitle = isCreate ? '新增任务类型' : '编辑任务类型';
    drawerBody = (<Flex vertical gap={14}>
      <div><Meta style={{ display: 'block', marginBottom: 4 }}>名称</Meta><Input value={taskTypeDraft.label} maxLength={40} onChange={(e) => patchDraft({ label: e.target.value })} placeholder="例如：文档翻译" aria-label="任务类型名称" /></div>
      <div><Meta style={{ display: 'block', marginBottom: 4 }}>任务 ID</Meta><Input value={taskTypeDraft.id} disabled={!isCreate} onChange={(e) => patchDraft({ id: e.target.value })} placeholder="例如：translate" aria-label="任务类型 ID" /></div>
      <div><Meta style={{ display: 'block', marginBottom: 4 }}>适用场景</Meta><Input.TextArea rows={2} maxLength={300} value={taskTypeDraft.description} onChange={(e) => patchDraft({ description: e.target.value })} aria-label="任务类型适用场景" /></div>
      <div><Meta style={{ display: 'block', marginBottom: 4 }}>委派提示</Meta><Input.TextArea rows={2} maxLength={500} value={taskTypeDraft.promptHint} onChange={(e) => patchDraft({ promptHint: e.target.value })} aria-label="任务类型委派提示" /></div>
      <div><Meta style={{ display: 'block', marginBottom: 4 }}>触发词（可选）</Meta><Select mode="tags" value={taskTypeDraft.keywords} onChange={(value) => patchDraft({ keywords: value })} tokenSeparators={[',', '，']} style={{ width: '100%' }} aria-label="任务类型触发词" /></div>
      <Flex gap={12} wrap><div style={{ flex: 1, minWidth: 160 }}><Meta style={{ display: 'block', marginBottom: 4 }}>分组</Meta><Select value={taskTypeDraft.groupId} onChange={(value) => patchDraft({ groupId: value })} options={draftGroups.map((group) => ({ value: group.id, label: group.label }))} style={{ width: '100%' }} aria-label="任务类型分组" /></div><div style={{ width: 130 }}><Meta style={{ display: 'block', marginBottom: 4 }}>排序</Meta><InputNumber value={taskTypeDraft.order} onChange={(value) => patchDraft({ order: typeof value === 'number' ? value : 0 })} style={{ width: '100%' }} aria-label="任务类型排序" /></div></Flex>
      <Space><Button type="primary" onClick={commitTaskType} disabled={readOnly}>{isCreate ? '添加到草稿' : '保存修改'}</Button><Button onClick={() => { setDrawer(null); setTaskTypeDraft(null); }}>取消</Button></Space>
      <Meta>新增或编辑后，在路由表中设置首选 / 备选与启用状态，点击「保存更改」后生效。</Meta>
    </Flex>);
  }

  const header = embedded ? null : (<div style={{ marginBottom: 16 }}><Title level={4} style={{ margin: 0, fontSize: 18, fontWeight: 600 }}>子智能体委派</Title><Text style={{ display: 'block', marginTop: 4, fontSize: 13, color: token.colorTextSecondary }}>接入并管理可用于委派的子智能体，配置路由与状态。</Text></div>);
  const nav = (<Flex wrap gap={4} role="tablist" aria-label="子智能体委派设置">{[["agents", "接入 Agent"], ["routing", "路由"], ["tasks", "任务"], ["usage", "用量记录"]].map(([key, label]) => (<Button key={key} type={activeTab === key ? "primary" : "text"} onClick={() => changeTab(key)} aria-pressed={activeTab === key}>{key === "routing" && dirty ? <Badge status="warning" /> : null}{" " + label}</Button>))}</Flex>);
  const shell = (children) => (<div style={{ color: token.colorText, minHeight: embedded ? undefined : "100%" }}><div ref={contentRef} style={embedded ? undefined : { maxWidth: 960, margin: "0 auto", padding: "8px 0 32px" }}>{header}{children}</div></div>);

  const draftModal = (<Modal open={draftPromptOpen} title="路由页有未保存修改" onCancel={() => answerDraft('cancel')} maskClosable={false} footer={[<Button key="cancel" onClick={() => answerDraft('cancel')}>取消</Button>, <Button key="discard" danger onClick={() => answerDraft('discard')}>放弃路由草稿并继续</Button>, <Button key="save" type="primary" onClick={() => answerDraft('save')}>保存路由草稿并继续</Button>]}><Paragraph>接入页操作会修改当前配置 revision。请先处理路由页的草稿，避免覆盖未保存的路由修改。</Paragraph></Modal>);
  const conflictModal = (<Modal open={conflictOpen} title="解决旧配置迁移冲突" onCancel={() => setConflictOpen(false)} footer={[<Button key="cancel" onClick={() => setConflictOpen(false)} disabled={agentBusy}>取消</Button>, <Button key="resolve" type="primary" loading={agentBusy} onClick={() => { void resolveConflicts(); }}>确认规范映射</Button>]}><Flex vertical gap={12}><Paragraph>多个旧 Provider 配置指向了同一个真实 Provider。请为每个冲突组选择一个规范实例；其余旧引用会统一重映射到它，历史记录保持原样。</Paragraph>{(state?.store?.migrationConflicts || []).map((group) => (<div key={group.providerName}><Text strong>{group.providerName}</Text><Select style={{ width: '100%', marginTop: 4 }} value={conflictChoices[group.providerName] || group.keys[0]} onChange={(value) => setConflictChoices((prev) => ({ ...prev, [group.providerName]: value }))} options={group.keys.map((key) => ({ value: key, label: key + '（' + (LEGACY_LABELS[key] || key) + '）' }))} /></div>))}</Flex></Modal>);

  if (!state) { return shell(loadError ? <Result status="warning" title="无法读取子智能体状态" subTitle={loadError} extra={<Button onClick={() => { void loadInitial(); }}>重试</Button>} /> : <div style={{ marginTop: embedded ? 0 : 16 }}><Skeleton active paragraph={{ rows: 6 }} /></div>); }

  const storeNotices = (<Flex vertical gap={8} style={{ marginBottom: 12 }}>{readOnly ? (<Alert type={state.store?.state === 'migration_conflict' ? 'warning' : 'error'} showIcon message={state.store?.state === 'migration_conflict' ? '需要解决旧配置迁移冲突' : state.store?.state === 'unsupported' ? '状态文件版本过高，已进入只读' : state.store?.state === 'unscoped' ? '无法确定当前 profile 归属，已进入只读' : '状态文件不可用，已进入只读'} description={state.store?.error || '所有持久化修改已禁用；已有任务和历史仍可只读查看。'} action={state.store?.state === 'migration_conflict' ? <Button size="small" onClick={() => openConflictModal(state.store)}>解决冲突</Button> : undefined} />) : null}{state.store?.legacyImportAvailable ? (<Alert type="info" showIcon message="发现未归属的旧共享状态" description="请由 Owner 显式导入当前 profile；源文件会保留，不会把共享文件自动当成本 profile 的权威配置。" action={<Button size="small" loading={agentBusy} disabled={readOnly} onClick={importLegacy}>导入旧状态</Button>} />) : null}</Flex>);

  return shell(<> {nav} <div style={{ marginTop: 12 }}>{storeNotices}{activeTab === 'agents' ? agentsPanel : activeTab === 'routing' ? routingPanel : activeTab === 'tasks' ? tasksPanel : usagePanel}</div> <Drawer open={!!drawer} onClose={() => setDrawer(null)} width="min(480px, 100vw)" title={<div style={{ fontSize: 16, fontWeight: 600 }}>{drawerTitle}</div>}>{drawerBody}</Drawer> {draftModal} {conflictModal} </>);
}

function cssVariable(name) { try { return getComputedStyle(document.body || document.documentElement).getPropertyValue(name).trim(); } catch (e) { return ''; } }
function detectDark() {
  try { const body = document.body; if (body) { if (body.hasAttribute('data-ds-dark-theme')) return true; const bodyTheme = body.getAttribute('data-theme'); if (bodyTheme === 'dark') return true; if (bodyTheme === 'light') return false; const bodyStyle = getComputedStyle(body); if (bodyStyle.getPropertyValue('--dsw-alias-bg-base').trim() !== '') return document.documentElement.getAttribute('data-theme') === 'dark'; if (bodyStyle.colorScheme?.includes('dark') && !bodyStyle.colorScheme.includes('light')) return true; } const root = document.documentElement; const attr = root.getAttribute('data-theme'); if (attr === 'dark') return true; if (attr === 'light') return false; const scheme = getComputedStyle(root).colorScheme; if (scheme && scheme.includes('dark') && !scheme.includes('light')) return true; } catch (e) {}
  try { return !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches); } catch (e) { return false; }
}
function readHostTheme() {
  const dark = detectDark(); const pick = (name, fallback) => cssVariable(name) || fallback;
  return { dark, colors: {
    primary: pick('--dsw-alias-brand-primary', dark ? 'rgb(249, 250, 251)' : 'rgb(15, 17, 21)'),
    link: pick('--dsw-alias-link', dark ? 'rgb(122, 170, 255)' : 'rgb(65, 118, 230)'),
    text: pick('--dsw-alias-label-primary', dark ? 'rgb(249, 250, 251)' : 'rgb(15, 17, 21)'),
    textSecondary: pick('--dsw-alias-label-secondary', dark ? 'rgb(207, 211, 214)' : 'rgb(97, 102, 107)'),
    bgBase: pick('--dsw-alias-bg-base', dark ? 'rgb(21, 21, 23)' : 'rgb(255, 255, 255)'),
    bgContainer: pick('--dsw-alias-bg-layer-1', dark ? 'rgb(35, 35, 36)' : 'rgb(255, 255, 255)'),
    bgElevated: pick('--dsw-alias-bg-layer-3', dark ? 'rgb(53, 54, 56)' : 'rgb(255, 255, 255)'),
    fillAlter: pick('--dsw-alias-bg-module-platform', dark ? 'rgb(53, 54, 56)' : 'rgb(245, 246, 247)'),
    border: pick('--dsw-alias-border-l3', dark ? 'rgba(255, 255, 255, 0.16)' : 'rgba(0, 0, 0, 0.12)'),
    borderSecondary: pick('--dsw-alias-border-l2', dark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(0, 0, 0, 0.1)'),
  } };
}
function useHostTheme() {
  const [hostTheme, setHostTheme] = useState(readHostTheme);
  useEffect(() => {
    const update = () => setHostTheme(readHostTheme());
    let observer;
    if (typeof MutationObserver !== 'undefined' && typeof document !== 'undefined') { observer = new MutationObserver(update); const options = { attributes: true, attributeFilter: ['data-theme', 'data-ds-dark-theme', 'class', 'style'] }; observer.observe(document.documentElement, options); if (document.body) observer.observe(document.body, options); }
    let media; try { media = window.matchMedia('(prefers-color-scheme: dark)'); media.addEventListener?.('change', update); } catch (e) {}
    return () => { observer?.disconnect(); try { media?.removeEventListener?.('change', update); } catch (e) {} };
  }, []);
  return hostTheme;
}
export function RouterSettingsRoot({ embedded = false } = {}) {
  const hostTheme = useHostTheme();
  const themeConfig = useMemo(() => ({
    algorithm: hostTheme.dark ? theme.darkAlgorithm : theme.defaultAlgorithm,
    token: { colorPrimary: hostTheme.colors.primary, colorLink: hostTheme.colors.link, colorText: hostTheme.colors.text, colorTextSecondary: hostTheme.colors.textSecondary, colorTextDescription: hostTheme.colors.textSecondary, colorBgBase: hostTheme.colors.bgBase, colorBgContainer: hostTheme.colors.bgContainer, colorBgElevated: hostTheme.colors.bgElevated, colorFillAlter: hostTheme.colors.fillAlter, colorBorder: hostTheme.colors.border, colorBorderSecondary: hostTheme.colors.borderSecondary, fontSize: 14, borderRadius: 8, controlHeight: 32, fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Helvetica Neue", Arial, sans-serif' },
    components: { Table: { cellPaddingBlockMD: 8, cellPaddingInlineMD: 8, headerBg: 'transparent', headerSplitColor: 'transparent', rowHoverBg: hostTheme.colors.fillAlter, borderColor: hostTheme.colors.borderSecondary }, Button: { primaryColor: hostTheme.dark ? hostTheme.colors.bgBase : '#ffffff', primaryShadow: 'none' }, Switch: { handleBg: hostTheme.colors.bgBase } },
  }), [hostTheme]);
  return (<ConfigProvider locale={zhCN} theme={themeConfig}><AntApp><RouterPage embedded={embedded} /></AntApp></ConfigProvider>);
}
export function BundleSettingsRoot() { return <RouterSettingsRoot embedded />; }
export default RouterSettingsRoot;