import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  App as AntApp, ConfigProvider, Segmented, Divider, Table, Select, Button, Switch, Typography,
  Badge, Flex, Space, Input, Drawer, Descriptions, Timeline, Collapse, Steps,
  Progress, theme, Empty, Tooltip, Skeleton, Result, InputNumber, Tag, Popconfirm,
} from 'antd';
import {
  DownloadOutlined, CopyOutlined, SearchOutlined, WarningOutlined,
  PlusOutlined, EditOutlined, DeleteOutlined,
} from '@ant-design/icons';
import zhCN from 'antd/locale/zh_CN';
import codexIcon from '../assets/codex-mark.svg';
import agyIcon from '../assets/antigravity-symbol-full-color.svg';
import piIcon from '../assets/pi-logo.svg';
import zcodeIcon from '../assets/zcode-app-icon.png';

const { Title, Text, Paragraph } = Typography;

const PROVIDER_ICONS = { codex: codexIcon, antigravity: agyIcon, pi: piIcon, zcode: zcodeIcon };
const BUILTIN_TASK_IDS = ['plan', 'review', 'hard_debug', 'second_opinion', 'summarize', 'extract', 'boilerplate'];
const TASK_ID_PATTERN = /^[a-z][a-z0-9_]{0,47}$/;
const STATUS_MAP = {
  success: { label: '成功', status: 'success' },
  fallback: { label: '已用备选', status: 'warning' },
  failed: { label: '失败', status: 'error' },
};
const TASK_STATUS_MAP = {
  running: { label: '运行中', status: 'processing' },
  done: { label: '已完成', status: 'success' },
  failed: { label: '失败', status: 'error' },
};

function num(n) { return typeof n === 'number' && isFinite(n) ? Math.round(n).toLocaleString('en-US') : '—'; }
function clock(d) { return typeof d === 'number' && d > 0 ? (d < 10 ? d.toFixed(2) : d.toFixed(1)) + 's' : '—'; }
function formatClock(ms) {
  if (typeof ms !== 'number' || !isFinite(ms)) return '—';
  const d = new Date(ms);
  const pad = (v) => String(v).padStart(2, '0');
  return pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
}
function formatTime(ms) {
  if (typeof ms !== 'number' || !isFinite(ms)) return '—';
  const d = new Date(ms);
  const pad = (v) => String(v).padStart(2, '0');
  return pad(d.getHours()) + ':' + pad(d.getMinutes());
}
function Meta({ children, style }) {
  const { token } = theme.useToken();
  return <span style={{ fontSize: 12, lineHeight: 1.45, color: token.colorTextSecondary, ...style }}>{children}</span>;
}

function cloneRoutes(routes) {
  return JSON.parse(JSON.stringify(routes || {}));
}

function normalizedRoute(route) {
  return {
    primary: route?.primary || '',
    backup: route?.backup || 'none',
    enabled: route?.enabled !== false,
  };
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
function cloneJson(value) {
  return JSON.parse(JSON.stringify(value == null ? null : value));
}
function normalizedTaskType(type) {
  return {
    id: type?.id || '',
    label: type?.label || '',
    description: type?.description || '',
    promptHint: type?.promptHint || '',
    keywords: Array.isArray(type?.keywords) ? type.keywords.map((keyword) => String(keyword)) : [],
    groupId: type?.groupId || '',
    order: typeof type?.order === 'number' ? type.order : 0,
  };
}
function taskTypesEqual(left, right) {
  const normalize = (list) => (Array.isArray(list) ? list : [])
    .map(normalizedTaskType)
    .sort((a, b) => a.id.localeCompare(b.id));
  return JSON.stringify(normalize(left)) === JSON.stringify(normalize(right));
}
function StatusBadge({ status, map }) {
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
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(value).then(ok, fallback);
    } else fallback();
  }
  return (
    <Space size={4}>
      <Text code style={{ fontSize: 12 }}>{value}</Text>
      <Tooltip title={label}>
        <Button type="text" size="small" icon={<CopyOutlined />} aria-label={label} onClick={doCopy} />
      </Tooltip>
    </Space>
  );
}
function PromptBox({ children }) {
  const { token } = theme.useToken();
  return (
    <div style={{
      padding: '8px 10px', border: '1px solid ' + token.colorBorderSecondary,
      borderRadius: token.borderRadiusSM, background: token.colorFillAlter,
      color: token.colorTextSecondary, fontSize: 13, lineHeight: 1.6, whiteSpace: 'pre-wrap',
    }}>{children}</div>
  );
}
function ProviderCell({ providerKey, fallbackName, meta }) {
  const icon = PROVIDER_ICONS[providerKey];
  const label = fallbackName || providerKey || '—';
  return (
    <Flex align="center" gap={8}>
      {icon ? <img src={icon} width={18} height={18} alt="" style={{ display: 'block', flex: 'none' }} /> : null}
      <div style={{ minWidth: 0 }}>
        <Text strong style={{ fontWeight: 500 }}>{label}</Text>
        {meta ? <div><Meta>{meta}</Meta></div> : null}
      </div>
    </Flex>
  );
}

function RouterPage({ embedded = false }) {
  const { token } = theme.useToken();
  const { message } = AntApp.useApp();
  const [state, setState] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [draftRoutes, setDraftRoutes] = useState({});
  const [draftTaskTypes, setDraftTaskTypes] = useState([]);
  const [draftGroups, setDraftGroups] = useState([]);
  const [draftPrompt, setDraftPrompt] = useState(true);
  const [draftReminder, setDraftReminder] = useState(true);
  const [taskTypeDraft, setTaskTypeDraft] = useState(null);
  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [activeTab, setActiveTab] = useState(() => {
    const h = window.location.hash.replace('#', '');
    return ['routing', 'models', 'tasks', 'usage'].includes(h) ? h : 'routing';
  });
  const [drawer, setDrawer] = useState(null);
  const [usageQuery, setUsageQuery] = useState('');
  const [usageStatus, setUsageStatus] = useState('all');
  const [usageProvider, setUsageProvider] = useState('all');
  const contentRef = useRef(null);
  const [contentWidth, setContentWidth] = useState(0);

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

  const fetchState = useCallback(async () => {
    const res = await fetch('/api/delegation-router/state', {
      credentials: 'same-origin', headers: { accept: 'application/json' },
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    if (!data || typeof data !== 'object' || !data.settings || !data.settings.routes) throw new Error('响应格式无效');
    return data;
  }, []);

  function applyDraftFromSettings(settings) {
    setDraftRoutes(cloneRoutes(settings?.routes));
    setDraftTaskTypes(cloneJson(settings?.taskTypes || []));
    setDraftGroups(cloneJson(settings?.groups || []));
    setDraftPrompt(settings?.triggers?.systemPrompt !== false);
    setDraftReminder(settings?.triggers?.reminder !== false);
  }

  const loadState = useCallback(async () => {
    setLoadError('');
    try {
      const data = await fetchState();
      setState(data);
      applyDraftFromSettings(data.settings);
      setSaveError('');
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : String(e));
    }
  }, [fetchState]);

  const refreshState = useCallback(async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      const data = await fetchState();
      setState(data);
      if (!dirty) applyDraftFromSettings(data.settings);
    } catch (e) {
      message.error('刷新失败：' + (e instanceof Error ? e.message : String(e)));
    } finally {
      setRefreshing(false);
    }
  }, [fetchState, message, refreshing, dirty]);

  useEffect(() => { void loadState(); }, [loadState]);

  function changeTab(key) {
    setActiveTab(key);
    try { window.history.replaceState(null, '', window.location.pathname + window.location.search + '#' + key); } catch (e) {}
  }

  const providers = state?.providers || [];
  const records = state?.records || [];
  const tasks = state?.tasks || [];
  const taskTypes = state?.taskTypes || {};
  const providerByKey = useMemo(() => Object.fromEntries(providers.map((p) => [p.key, p])), [providers]);
  const providerLabel = (key, fallback) => providerByKey[key]?.name || fallback || key || '—';
  const typeLabel = (type, fallback) => type === 'command' ? '命令' : (taskTypes[type] || fallback || type || '委派');
  const groupLabel = (groupId) => (draftGroups.find((group) => group.id === groupId)?.label) || (state?.settings?.groups || []).find((group) => group.id === groupId)?.label || groupId || '—';

  const providerOptions = useMemo(() => providers.map((p) => ({
    value: p.key,
    disabled: !p.registered,
    label: (
      <Space size={6}>
        {PROVIDER_ICONS[p.key] ? <img src={PROVIDER_ICONS[p.key]} width={16} height={16} alt="" style={{ display: 'block' }} /> : null}
        <span>{p.name}</span>
      </Space>
    ),
  })), [providers]);

  function backupOptionsFor(route) {
    return [{ value: 'none', label: '不设置' }, ...providerOptions.filter((option) => option.value !== route.primary)];
  }

  function renderProviderOption(option) {
    if (option.value === 'none') return <span>{option.label}</span>;
    const p = providerByKey[option.value];
    if (!p) return <span>{option.label}</span>;
    return (
      <Flex align="center" gap={8} style={{ minWidth: 0 }}>
        {PROVIDER_ICONS[p.key] ? <img src={PROVIDER_ICONS[p.key]} width={18} height={18} alt="" style={{ display: 'block', flex: 'none' }} /> : null}
        <Flex vertical gap={0} style={{ minWidth: 0 }}>
          <Text style={{ lineHeight: 1.35 }}>{p.name}</Text>
          <Meta>{p.registered ? (p.model || '模型未上报') : '未注册'}</Meta>
        </Flex>
      </Flex>
    );
  }

  function updateRoute(typeId, patch) {
    setSaveError('');
    setDraftRoutes((prev) => {
      const current = prev[typeId] || { primary: 'codex', backup: 'none', enabled: true };
      const merged = { ...current, ...patch };
      if (merged.backup === merged.primary) merged.backup = 'none';
      return { ...prev, [typeId]: merged };
    });
  }
  function updateSystemPrompt(checked) {
    setDraftPrompt(checked);
    setSaveError('');
  }
  function updateReminder(checked) {
    setDraftReminder(checked);
    setSaveError('');
  }
  function cancelDraft() {
    if (!state || saving) return;
    applyDraftFromSettings(state.settings);
    setSaveError('');
  }

  function openCreateTaskType() {
    const maxOrder = draftTaskTypes.reduce((max, type) => Math.max(max, typeof type.order === 'number' ? type.order : 0), 0);
    const fallbackGroup = draftGroups.find((group) => group.id === 'general')?.id || draftGroups[0]?.id || 'general';
    setTaskTypeDraft({ mode: 'create', id: '', label: '', description: '', promptHint: '', keywords: [], groupId: fallbackGroup, order: maxOrder + 10 });
    setDrawer({ type: 'taskType' });
  }

  function openEditTaskType(type) {
    setTaskTypeDraft({
      mode: 'edit',
      originalId: type.id,
      id: type.id,
      label: type.label || '',
      description: type.description || '',
      promptHint: type.promptHint || '',
      keywords: Array.isArray(type.keywords) ? [...type.keywords] : [],
      groupId: type.groupId || 'general',
      order: typeof type.order === 'number' ? type.order : 100,
    });
    setDrawer({ type: 'taskType' });
  }

  function commitTaskType() {
    if (!taskTypeDraft) return;
    const label = taskTypeDraft.label.trim();
    if (label === '') { message.error('任务类型名称不能为空'); return; }
    const description = taskTypeDraft.description.trim();
    const promptHint = taskTypeDraft.promptHint.trim();
    const keywords = (taskTypeDraft.keywords || []).map((keyword) => String(keyword).trim()).filter((keyword) => keyword !== '');
    const order = typeof taskTypeDraft.order === 'number' && Number.isFinite(taskTypeDraft.order) ? taskTypeDraft.order : 100;
    if (taskTypeDraft.mode === 'create') {
      const id = taskTypeDraft.id.trim();
      if (!TASK_ID_PATTERN.test(id)) { message.error('任务类型 ID 需以小写字母开头，仅含小写字母、数字和下划线，最长 48 个字符'); return; }
      if (BUILTIN_TASK_IDS.includes(id) || draftTaskTypes.some((type) => type.id === id)) { message.error('任务类型 ID 已存在'); return; }
      const defaultProvider = (providerOptions.find((option) => !option.disabled)?.value) || draftRoutes.plan?.primary || 'codex';
      setDraftTaskTypes((prev) => [...prev, { id, label, description, promptHint, keywords, groupId: taskTypeDraft.groupId, order }]);
      setDraftRoutes((prev) => ({ ...prev, [id]: { primary: defaultProvider, backup: 'none', enabled: true } }));
    } else {
      setDraftTaskTypes((prev) => prev.map((type) => type.id === taskTypeDraft.originalId
        ? { ...type, label, description, promptHint, keywords, groupId: taskTypeDraft.groupId, order }
        : type));
    }
    setDrawer(null);
    setTaskTypeDraft(null);
    setSaveError('');
  }

  function removeTaskType(type) {
    if (BUILTIN_TASK_IDS.includes(type.id)) { message.warning('内置任务类型不能删除，只能停用'); return; }
    setDraftTaskTypes((prev) => prev.filter((entry) => entry.id !== type.id));
    setDraftRoutes((prev) => {
      const next = { ...prev };
      delete next[type.id];
      return next;
    });
    setSaveError('');
  }

  function buildSettingsOperations() {
    const beforeSettings = state?.settings || {};
    const beforeTypes = new Map((beforeSettings.taskTypes || []).map((type) => [type.id, type]));
    const draftTypes = new Map(draftTaskTypes.map((type) => [type.id, type]));
    const operations = [];
    for (const type of draftTaskTypes) {
      if (beforeTypes.has(type.id)) continue;
      const route = normalizedRoute(draftRoutes[type.id]);
      operations.push({
        op: 'create_task_type', id: type.id, label: type.label,
        description: type.description || '', promptHint: type.promptHint || '',
        keywords: Array.isArray(type.keywords) ? type.keywords : [],
        groupId: type.groupId, order: type.order,
        primary: route.primary, backup: route.backup, enabled: route.enabled,
      });
    }
    for (const type of draftTaskTypes) {
      const before = beforeTypes.get(type.id);
      if (!before) continue;
      const patch = {};
      let changed = false;
      for (const key of ['label', 'description', 'promptHint', 'groupId', 'order']) {
        if ((type[key] ?? '') !== (before[key] ?? '')) { patch[key] = type[key]; changed = true; }
      }
      if (JSON.stringify(type.keywords || []) !== JSON.stringify(before.keywords || [])) { patch.keywords = type.keywords || []; changed = true; }
      if (changed) operations.push({ op: 'update_task_type', id: type.id, patch });
    }
    for (const type of draftTaskTypes) {
      if (!beforeTypes.has(type.id)) continue;
      const before = normalizedRoute(beforeSettings.routes?.[type.id]);
      const after = normalizedRoute(draftRoutes[type.id]);
      if (before.primary !== after.primary || before.backup !== after.backup || before.enabled !== after.enabled) {
        operations.push({ op: 'set_route', task_type: type.id, primary: after.primary, backup: after.backup, enabled: after.enabled });
      }
    }
    for (const type of beforeSettings.taskTypes || []) {
      if (!draftTypes.has(type.id)) operations.push({ op: 'delete_task_type', id: type.id });
    }
    const triggerPatch = {};
    if (draftPrompt !== (beforeSettings.triggers?.systemPrompt !== false)) triggerPatch.systemPrompt = draftPrompt;
    if (draftReminder !== (beforeSettings.triggers?.reminder !== false)) triggerPatch.reminder = draftReminder;
    if (Object.keys(triggerPatch).length > 0) operations.push({ op: 'set_triggers', ...triggerPatch });
    return operations;
  }

  async function saveSettings() {
    if (!dirty || saving) return;
    setSaving(true);
    setSaveError('');
    try {
      const operations = buildSettingsOperations();
      if (operations.length === 0) { message.info('没有需要保存的更改'); return; }
      const res = await fetch('/api/delegation-router/settings', {
        method: 'POST', credentials: 'same-origin',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ revision: state?.revision, operations }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        const detail = data?.error || ('HTTP ' + res.status);
        throw new Error(data?.code ? data.code + '：' + detail : detail);
      }
      setState((prev) => prev ? {
        ...prev,
        settings: data.settings,
        revision: data.revision ?? prev.revision,
        promptPreview: data.promptPreview ?? prev.promptPreview,
        routeGroups: data.routeGroups ?? prev.routeGroups,
        taskTypes: data.taskTypes ?? prev.taskTypes,
        taskTypeList: data.taskTypeList ?? prev.taskTypeList,
        store: data.store ?? prev.store,
      } : prev);
      applyDraftFromSettings(data.settings);
      message.success('已保存');
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }

  const promptPreview = useMemo(() => {
    const sorted = [...draftTaskTypes].sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || String(a.id).localeCompare(String(b.id)));
    const lines = [
      '## 子代理委派',
      '当请求符合下列任务类型时，如果对应路由已启用，请先调用 delegate 工具让子代理参与，不要自己先完成整个任务。',
      '按任务类型选择子代理（task_type 使用括号前的任务 ID 或查看 delegation_router_get）：',
    ];
    let any = false;
    for (const type of sorted) {
      const route = draftRoutes[type.id];
      if (!route || route.enabled === false) continue;
      const p = providerByKey[route.primary];
      const b = route.backup && route.backup !== 'none' ? providerByKey[route.backup] : null;
      const hint = [type.description, type.promptHint].filter((part) => typeof part === 'string' && part.trim() !== '').join('；');
      lines.push('- ' + type.label + ' [' + type.id + ']' + (hint === '' ? '' : '（' + hint + '）：') + '首选 ' + (p ? p.name : route.primary) + (b ? '，不可用时启用备选 ' + b.name : '，不设备选'));
      any = true;
    }
    if (!any) return '';
    lines.push('先读必要上下文，再把目标、约束、验收标准写进 task；同一任务只派一次。');
    lines.push('调用 delegate 后结束本轮并等待完成通知。简单明确的单点修改、补测试、改文档、格式化和小问答由主模型直接处理，无需委派。');
    return lines.join('\n');
  }, [draftTaskTypes, draftRoutes, providerByKey]);

  const filteredRecords = useMemo(() => {
    const q = usageQuery.trim().toLowerCase();
    return records.filter((r) => {
      if (usageStatus !== 'all' && r.status !== usageStatus) return false;
      if (usageProvider !== 'all' && r.provider !== usageProvider) return false;
      if (q !== '') {
        const hay = (r.title + ' ' + typeLabel(r.type, r.typeLabel) + ' ' + providerLabel(r.provider, r.providerLabel)).toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });
  }, [records, usageQuery, usageStatus, usageProvider, providerByKey, taskTypes]);

  const usageMetaText = useMemo(() => {
    if (filteredRecords.length === records.length) {
      const counts = { success: 0, fallback: 0, failed: 0 };
      let tokens = 0;
      records.forEach((r) => { if (counts[r.status] !== undefined) counts[r.status] += 1; tokens += typeof r.total === 'number' ? r.total : 0; });
      if (records.length === 0) return '';
      return records.length + ' 次尝试 · ' + counts.success + ' 成功 · ' + counts.fallback + ' 已用备选 · ' + counts.failed + ' 失败 · ' + num(tokens) + ' tokens';
    }
    return '筛选后 ' + filteredRecords.length + ' 条 · 共 ' + records.length + ' 次尝试';
  }, [filteredRecords, records]);

  const runMetaText = useMemo(() => {
    if (tasks.length === 0) return '';
    const counts = { running: 0, done: 0, failed: 0 };
    tasks.forEach((t) => { if (counts[t.status] !== undefined) counts[t.status] += 1; });
    const parts = [tasks.length + ' 个任务'];
    if (counts.done) parts.push(counts.done + ' 已完成');
    if (counts.running) parts.push(counts.running + ' 运行中');
    if (counts.failed) parts.push(counts.failed + ' 失败');
    return parts.join(' · ');
  }, [tasks]);

  const providerFilterOptions = useMemo(() => {
    const seen = new Map();
    for (const p of providers) seen.set(p.key, p.name);
    for (const r of records) if (!seen.has(r.provider)) seen.set(r.provider, r.providerLabel || r.provider);
    return [{ value: 'all', label: '全部提供方' }, ...Array.from(seen.entries()).map(([value, label]) => ({ value, label }))];
  }, [providers, records]);

  function taskUsage(task) {
    const attempts = Array.isArray(task.attempts) ? task.attempts : [];
    let tokens = 0;
    let hasTokens = false;
    let duration;
    for (const attempt of attempts) {
      if (typeof attempt.total === 'number') { tokens += attempt.total; hasTokens = true; }
      if (typeof attempt.durationSeconds === 'number') duration = attempt.durationSeconds;
    }
    return { tokens: hasTokens ? tokens : undefined, duration };
  }
  function taskProviderSummary(task) {
    const attempts = Array.isArray(task.attempts) ? task.attempts : [];
    const running = [...attempts].reverse().find((a) => a.status === 'running');
    const last = running || attempts[attempts.length - 1];
    const providerKey = last?.provider || task.provider;
    let meta = attempts.length > 0 ? attempts.length + ' 次尝试' : '未派发';
    if (attempts.some((a) => a.slot === 'backup')) meta += ' · 已启用备选';
    if (attempts.some((a) => a.slot === 'command')) meta = '命令委派';
    return { providerKey, meta };
  }
  const taskColumns = [
    {
      title: '任务', key: 'task',
      render: (_, t) => (
        <Flex vertical gap={2}>
          <Button type="link" size="small" style={{ padding: 0, height: 'auto', justifyContent: 'flex-start', fontWeight: 500 }} onClick={() => setDrawer({ type: 'task', id: t.id })}>{t.title}</Button>
          <Meta>{typeLabel(t.type, t.typeLabel)}</Meta>
        </Flex>
      ),
    },
    { title: '状态', key: 'status', width: 110, render: (_, t) => <StatusBadge status={t.status} map={TASK_STATUS_MAP} /> },
    {
      title: '执行方', key: 'provider', width: 220,
      render: (_, t) => {
        const summary = taskProviderSummary(t);
        return <ProviderCell providerKey={summary.providerKey} fallbackName={providerLabel(summary.providerKey)} meta={summary.meta} />;
      },
    },
    {
      title: '用量', key: 'usage', align: 'right', width: 110,
      render: (_, t) => {
        const usage = taskUsage(t);
        if (usage.tokens === undefined) return <Meta>—</Meta>;
        return <Flex vertical align="flex-end"><Text>{num(usage.tokens)}</Text><Meta>{clock(usage.duration)}</Meta></Flex>;
      },
    },
  ];

  const usageColumns = [
    { title: '时间', key: 'at', width: 120, render: (_, r) => <Text style={{ whiteSpace: 'nowrap' }}>{formatClock(r.at)}</Text> },
    {
      title: '任务', key: 'task',
      render: (_, r) => (
        <Flex vertical gap={2}>
          <Button type="link" size="small" style={{ padding: 0, height: 'auto', justifyContent: 'flex-start', fontWeight: 500 }} onClick={() => setDrawer({ type: 'record', id: r.id })}>{r.title}</Button>
          <Meta>{typeLabel(r.type, r.typeLabel)}</Meta>
        </Flex>
      ),
    },
    {
      title: '执行方', key: 'provider', width: 150,
      render: (_, r) => <ProviderCell providerKey={r.provider} fallbackName={providerLabel(r.provider, r.providerLabel)} />,
    },
    {
      title: '模型', key: 'model', width: 180,
      render: (_, r) => <Text>{r.model || '未上报'}</Text>,
    },
    { title: 'Tokens', key: 'total', align: 'right', width: 90, render: (_, r) => <Text>{num(r.total)}</Text> },
    { title: '耗时', key: 'duration', align: 'right', width: 80, render: (_, r) => <Text>{clock(r.duration)}</Text> },
    { title: '状态', key: 'status', width: 100, render: (_, r) => <StatusBadge status={r.status} /> },
  ];

  function exportCsv() {
    if (filteredRecords.length === 0) { message.warning('没有可导出的记录'); return; }
    const csvCell = (value) => {
      let text = String(value == null ? '' : value);
      if (/^[=+\-@]/.test(text)) text = "'" + text;
      return '"' + text.replace(/"/g, '""') + '"';
    };
    const lines = [['时间', '任务', '用途', '执行方', '模型', 'Tokens', '耗时', '状态'].map(csvCell).join(',')];
    filteredRecords.forEach((r) => {
      lines.push([
        formatClock(r.at), r.title, typeLabel(r.type, r.typeLabel), providerLabel(r.provider, r.providerLabel),
        r.model || '未上报', r.total ?? '', clock(r.duration),
        (STATUS_MAP[r.status] || { label: r.status }).label,
      ].map(csvCell).join(','));
    });
    const blob = new Blob(['\ufeff' + lines.join('\n') + '\n'], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = '委派记录.csv';
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    URL.revokeObjectURL(url);
    message.success('已导出 ' + filteredRecords.length + ' 条记录');
  }

  function dSection(title, inner) {
    return <section style={{ display: 'flex', flexDirection: 'column', gap: 6 }}><Title level={5} style={{ margin: 0 }}>{title}</Title>{inner}</section>;
  }

  function quotaProgress(w) {
    const warn = w.warn === true || w.remaining <= 20;
    return (
      <div key={w.key || w.label} style={{ marginTop: 8 }}>
        <Flex justify="space-between"><Text type="secondary">{w.label}</Text><Text strong>剩余 {w.remaining}%</Text></Flex>
        <Progress percent={w.remaining} showInfo={false} size="small" strokeColor={warn ? token.colorWarning : token.colorPrimary} />
        <Meta>{w.note || ''}</Meta>
      </div>
    );
  }

  // ===== Drawer content =====
  let drawerTitle = '';
  let drawerBody = null;
  if (drawer?.type === 'provider') {
    const p = providers.find((item) => item.key === drawer.key);
    if (p) {
      drawerTitle = p.name + ' · 额度详情';
      const quota = p.quota || { windows: [], summary: '未上报', detail: '' };
      drawerBody = (
        <Flex vertical gap={18}>
          <Descriptions size="small" column={1} bordered items={[
            { key: 'provider', label: '提供方', children: p.name },
            { key: 'model', label: '当前模型', children: p.model || '—' },
            { key: 'providerId', label: '提供方标识', children: <CopyText text={p.providerName} label="复制提供方标识" /> },
            { key: 'account', label: '账号', children: p.account || '—' },
            { key: 'status', label: '状态', children: <Badge status={p.registered ? 'success' : 'default'} text={p.registered ? '已接入' : '未注册'} /> },
          ]} />
          {dSection('剩余订阅额度', (
            <div>
              {Array.isArray(quota.windows) && quota.windows.length > 0
                ? quota.windows.map(quotaProgress)
                : <PromptBox>{(quota.summary || '未上报') + (quota.detail ? '\n' + quota.detail : '')}</PromptBox>}
              {quota.detail ? <Meta style={{ display: 'block', marginTop: 8 }}>{quota.detail}</Meta> : null}
              {quota.note ? <Paragraph type="secondary" style={{ fontSize: 12, marginTop: 6, marginBottom: 0 }}>{quota.note}</Paragraph> : null}
            </div>
          ))}
          {dSection('近 7 天用量', (
            <Meta>
              {(p.usage7?.count || 0) + ' 次 · ' + num(p.usage7?.tokens) + ' tokens'
                + (typeof p.usage7?.avgDuration === 'number' ? ' · 平均 ' + clock(p.usage7.avgDuration) : '')}
            </Meta>
          ))}
        </Flex>
      );
    }
  } else if (drawer?.type === 'task') {
    const task = tasks.find((item) => item.id === drawer.id);
    if (task) {
      const attempts = Array.isArray(task.attempts) ? task.attempts : [];
      const summary = taskProviderSummary(task);
      const usage = taskUsage(task);
      const slotLabel = (slot) => slot === 'backup' ? '备选' : slot === 'command' ? '命令' : '首选';
      const attemptItems = attempts.map((attempt, i) => {
        const failed = attempt.status === 'failed';
        const color = failed ? 'red' : attempt.status === 'success' ? 'green' : 'blue';
        const statusText = failed ? '失败' : attempt.status === 'success' ? '完成' : '进行中';
        const providerName = providerLabel(attempt.provider);
        const descParts = [];
        if (attempt.model) descParts.push(attempt.model);
        if (attempt.error) descParts.push(attempt.error);
        if (typeof attempt.total === 'number') descParts.push(num(attempt.total) + ' tokens');
        if (typeof attempt.durationSeconds === 'number') descParts.push(clock(attempt.durationSeconds));
        return {
          key: attempt.id || i, color,
          children: (
            <Flex vertical gap={2}>
              <Text>{'第 ' + (i + 1) + ' 次尝试 · ' + slotLabel(attempt.slot) + ' ' + providerName + ' ' + statusText}</Text>
              <Meta>{descParts.length > 0 ? descParts.join(' · ') : '等待完成通知'}</Meta>
            </Flex>
          ),
        };
      });
      const record = records.find((item) => item.task === task.id);
      drawerTitle = task.title;
      drawerBody = (
        <Flex vertical gap={18}>
          <Descriptions size="small" column={1} bordered items={[
            { key: 'status', label: '状态', children: <StatusBadge status={task.status} map={TASK_STATUS_MAP} /> },
            { key: 'type', label: '类型', children: typeLabel(task.type, task.typeLabel) },
            { key: 'provider', label: '执行方', children: providerLabel(summary.providerKey) },
            { key: 'attempts', label: '尝试次数', children: String(attempts.length) },
            { key: 'usage', label: '用量', children: usage.tokens !== undefined ? num(usage.tokens) + ' tokens · ' + clock(usage.duration) : '—' },
            { key: 'created', label: '创建时间', children: formatClock(task.createdAt) },
            { key: 'id', label: '任务 ID', children: <CopyText text={task.id} label="复制任务 ID" /> },
          ]} />
          {dSection('尝试记录', attemptItems.length > 0
            ? <Timeline items={attemptItems} />
            : <Meta>尚无尝试记录</Meta>)}
          {dSection('任务说明', <PromptBox>{task.prompt || task.title}</PromptBox>)}
          <Space wrap>
            {record ? <Button onClick={() => { setDrawer({ type: 'record', id: record.id }); changeTab('usage'); }}>查看用量记录</Button> : null}
          </Space>
        </Flex>
      );
    }
  } else if (drawer?.type === 'record') {
    const r = records.find((item) => item.id === drawer.id);
    if (r) {
      const task = tasks.find((item) => item.id === r.task);
      const providerName = providerLabel(r.provider, r.providerLabel);
      const items = [];
      if (r.fallbackUsed) items.push({ color: 'orange', children: <Text>{'首选不可用，启用备选 ' + providerName}</Text> });
      if (r.status === 'failed') {
        items.push({ color: 'red', children: <Flex vertical gap={2}><Text>子代理完成但未成功</Text><Meta>{r.stopReason || 'failed'}</Meta></Flex> });
      } else {
        items.push({ color: 'green', children: <Flex vertical gap={2}><Text>{'子代理完成（' + providerName + '）'}</Text><Meta>{clock(r.duration) + ' · ' + num(r.total) + ' tokens'}</Meta></Flex> });
        items.push({ color: 'blue', children: <Flex vertical gap={2}><Text>完成通知回到父会话</Text><Meta>主 Agent 核实后整合；用量写入记录</Meta></Flex> });
      }
      drawerTitle = r.title;
      drawerBody = (
        <Flex vertical gap={18}>
          <Descriptions size="small" column={1} bordered items={[
            { key: 'task', label: '任务', children: r.title },
            { key: 'type', label: '类型', children: typeLabel(r.type, r.typeLabel) },
            { key: 'provider', label: '执行方', children: providerName },
            { key: 'model', label: '模型', children: r.model || '未上报' },
            { key: 'chain', label: '路由', children: r.chain || '—' },
            { key: 'status', label: '状态', children: <StatusBadge status={r.status} /> },
            ...(r.task ? [{ key: 'taskId', label: '任务 ID', children: <CopyText text={r.task} label="复制任务 ID" /> }] : []),
            { key: 'recordId', label: '记录 ID', children: <CopyText text={r.id} label="复制记录 ID" /> },
            { key: 'child', label: '子代理标识', children: <CopyText text={r.child} label="复制子代理标识" /> },
          ]} />
          {dSection('用量', (
            <Descriptions size="small" column={1} bordered items={[
              { key: 'total', label: '总 tokens', children: num(r.total) },
              { key: 'input', label: '输入', children: num(r.input) },
              { key: 'cached', label: '缓存读取', children: num(r.cached) },
              { key: 'output', label: '输出', children: num(r.output) },
              { key: 'reasoning', label: '推理 / 思考', children: r.reasoning !== undefined ? num(r.reasoning) : '—' },
              { key: 'context', label: '上下文窗口', children: r.context !== undefined ? num(r.context) : '—' },
            ]} />
          ))}
          {dSection('额度快照（运行时）', <PromptBox>{r.quota || '未上报'}</PromptBox>)}
          {dSection('流程', <Timeline items={items} />)}
          {r.prompt ? dSection('任务说明', <PromptBox>{r.prompt}</PromptBox>) : null}
          {task ? (
            <Space wrap>
              <Button onClick={() => { setDrawer({ type: 'task', id: task.id }); changeTab('tasks'); }}>查看所属任务</Button>
            </Space>
          ) : null}
        </Flex>
      );
    }
  } else if (drawer?.type === 'taskType' && taskTypeDraft) {
    const isCreate = taskTypeDraft.mode === 'create';
    const patchDraft = (patch) => setTaskTypeDraft((prev) => (prev ? { ...prev, ...patch } : prev));
    drawerTitle = isCreate ? '新增任务类型' : '编辑任务类型';
    drawerBody = (
      <Flex vertical gap={14}>
        <div>
          <Meta style={{ display: 'block', marginBottom: 4 }}>名称</Meta>
          <Input value={taskTypeDraft.label} maxLength={40} onChange={(e) => patchDraft({ label: e.target.value })} placeholder="例如：文档翻译" aria-label="任务类型名称" />
        </div>
        <div>
          <Meta style={{ display: 'block', marginBottom: 4 }}>任务 ID</Meta>
          <Input value={taskTypeDraft.id} disabled={!isCreate} onChange={(e) => patchDraft({ id: e.target.value })} placeholder="例如：translate" aria-label="任务类型 ID" />
          <Meta style={{ display: 'block', marginTop: 4 }}>用于 delegate 的 task_type，创建后不可修改；需以小写字母开头，仅含小写字母、数字和下划线。</Meta>
        </div>
        <div>
          <Meta style={{ display: 'block', marginBottom: 4 }}>适用场景</Meta>
          <Input.TextArea rows={2} maxLength={300} value={taskTypeDraft.description} onChange={(e) => patchDraft({ description: e.target.value })} placeholder="说明什么时候应该把任务交给这个类型" aria-label="任务类型适用场景" />
        </div>
        <div>
          <Meta style={{ display: 'block', marginBottom: 4 }}>委派提示</Meta>
          <Input.TextArea rows={2} maxLength={500} value={taskTypeDraft.promptHint} onChange={(e) => patchDraft({ promptHint: e.target.value })} placeholder="例如：保留代码、变量名和 Markdown 结构" aria-label="任务类型委派提示" />
          <Meta style={{ display: 'block', marginTop: 4 }}>会随任务类型出现在系统提示中，帮助主 Agent 判断何时委派。</Meta>
        </div>
        <div>
          <Meta style={{ display: 'block', marginBottom: 4 }}>触发词（可选）</Meta>
          <Select
            mode="tags"
            value={taskTypeDraft.keywords}
            onChange={(value) => patchDraft({ keywords: value })}
            tokenSeparators={[',', '，']}
            style={{ width: '100%' }}
            placeholder="输入后按回车，例如：翻译文档"
            aria-label="任务类型触发词"
          />
          <Meta style={{ display: 'block', marginTop: 4 }}>用于在用户输入中注入委派提醒；自定义类型默认按字面词匹配。</Meta>
        </div>
        <Flex gap={12} wrap>
          <div style={{ flex: 1, minWidth: 160 }}>
            <Meta style={{ display: 'block', marginBottom: 4 }}>分组</Meta>
            <Select
              value={taskTypeDraft.groupId}
              onChange={(value) => patchDraft({ groupId: value })}
              options={draftGroups.map((group) => ({ value: group.id, label: group.label }))}
              style={{ width: '100%' }}
              aria-label="任务类型分组"
            />
          </div>
          <div style={{ width: 130 }}>
            <Meta style={{ display: 'block', marginBottom: 4 }}>排序</Meta>
            <InputNumber value={taskTypeDraft.order} onChange={(value) => patchDraft({ order: typeof value === 'number' ? value : 0 })} style={{ width: '100%' }} aria-label="任务类型排序" />
          </div>
        </Flex>
        <Space>
          <Button type="primary" onClick={commitTaskType}>{isCreate ? '添加到草稿' : '保存修改'}</Button>
          <Button onClick={() => { setDrawer(null); setTaskTypeDraft(null); }}>取消</Button>
        </Space>
        <Meta>新增或编辑后，在路由表中设置首选 / 备选与启用状态，点击「保存更改」后生效。</Meta>
      </Flex>
    );
  } else if (drawer?.type === 'onboard') {
    drawerTitle = '接入更多子代理';
    drawerBody = (
      <Flex vertical gap={18}>
        <div>
          <Title level={5} style={{ margin: '0 0 8px' }}>安装子代理插件</Title>
          <Steps direction="vertical" size="small" current={-1} items={[
            { title: '在插件管理中安装并启用提供子代理的 DSH 插件' },
            { title: '插件注册提供方后，它会出现在规则的首选 / 备选选项中' },
            { title: '回到本页查看可用提供方与子智能体上报的额度' },
          ]} />
        </div>
      </Flex>
    );
  }

  const narrow = contentWidth > 0 && contentWidth < 600;
  const tiny = contentWidth > 0 && contentWidth < 420;
  const routeRows = [...draftTaskTypes]
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || String(a.id).localeCompare(String(b.id)))
    .map((type) => ({
      ...type,
      builtin: BUILTIN_TASK_IDS.includes(type.id),
      route: draftRoutes[type.id] || { primary: (providerOptions.find((option) => !option.disabled)?.value) || 'codex', backup: 'none', enabled: true },
    }));

  function primarySelect(row, style) {
    return (
      <Select
        value={row.route.primary}
        onChange={(value) => updateRoute(row.id, { primary: value })}
        options={providerOptions}
        optionRender={renderProviderOption}
        style={style}
        disabled={saving}
        popupMatchSelectWidth={false}
        aria-label={row.label + ' 首选子代理'}
      />
    );
  }
  function backupSelect(row, style) {
    return (
      <Select
        value={row.route.backup}
        onChange={(value) => updateRoute(row.id, { backup: value === row.route.primary ? 'none' : value })}
        options={backupOptionsFor(row.route)}
        optionRender={renderProviderOption}
        style={style}
        disabled={saving}
        popupMatchSelectWidth={false}
        aria-label={row.label + ' 备选子代理'}
      />
    );
  }
  function enabledSwitch(row) {
    return (
      <Switch
        checked={row.route.enabled !== false}
        onChange={(checked) => updateRoute(row.id, { enabled: checked })}
        disabled={saving}
        aria-label={'启用' + row.label + '规则'}
      />
    );
  }
  function rowActions(row) {
    return (
      <Space size={4}>
        <Button type="link" size="small" style={{ padding: 0 }} icon={<EditOutlined />} onClick={() => openEditTaskType(row)} aria-label={'编辑' + row.label}>编辑</Button>
        {row.builtin ? null : (
          <Popconfirm
            title={'删除任务类型「' + row.label + '」？'}
            description="历史任务记录会保留，但新委派将无法使用该类型。"
            okText="删除"
            cancelText="取消"
            onConfirm={() => removeTaskType(row)}
          >
            <Button type="link" size="small" danger style={{ padding: 0 }} icon={<DeleteOutlined />} aria-label={'删除' + row.label}>删除</Button>
          </Popconfirm>
        )}
      </Space>
    );
  }
  function builtinTag(row) {
    return row.builtin ? <Tag bordered={false}>内置</Tag> : <Tag bordered={false} color="blue">自定义</Tag>;
  }

  const routeEditor = narrow ? (
    <div>
      {routeRows.map((row, index) => (
        <div key={row.id} style={{ padding: '10px 0', borderBottom: index === routeRows.length - 1 ? 'none' : '1px solid ' + token.colorBorderSecondary }}>
          <Flex justify="space-between" align="center" gap={12}>
            <Flex vertical gap={2} style={{ minWidth: 0 }}>
              <Space size={6} wrap>
                <Tooltip title={row.description || row.id}><Text strong style={{ fontWeight: 500 }}>{row.label}</Text></Tooltip>
                {builtinTag(row)}
              </Space>
              <Meta>{row.id + ' · ' + groupLabel(row.groupId)}</Meta>
            </Flex>
            <Flex align="center" gap={8}>{rowActions(row)}{enabledSwitch(row)}</Flex>
          </Flex>
          <div style={{ display: 'grid', gridTemplateColumns: tiny ? '1fr' : '1fr 1fr', gap: 8, marginTop: 8 }}>
            <div>
              <Meta style={{ display: 'block', marginBottom: 4 }}>首选</Meta>
              {primarySelect(row, { width: '100%' })}
            </div>
            <div>
              <Meta style={{ display: 'block', marginBottom: 4 }}>备选</Meta>
              {backupSelect(row, { width: '100%' })}
            </div>
          </div>
        </div>
      ))}
    </div>
  ) : (
    <Table
      rowKey="id"
      pagination={false}
      size="middle"
      scroll={{ x: 760 }}
      dataSource={routeRows}
      columns={[
        {
          title: '任务类型', key: 'type', width: 260,
          render: (_, row) => (
            <Flex vertical gap={2}>
              <Space size={6} wrap>
                <Tooltip title={row.description || row.id}><Text strong style={{ fontWeight: 500 }}>{row.label}</Text></Tooltip>
                {builtinTag(row)}
              </Space>
              <Meta>{row.id + (row.description ? ' · ' + row.description : '')}</Meta>
            </Flex>
          ),
        },
        { title: '首选', key: 'primary', width: 160, render: (_, row) => primarySelect(row, { width: '100%' }) },
        { title: '备选', key: 'backup', width: 160, render: (_, row) => backupSelect(row, { width: '100%' }) },
        { title: '启用', key: 'enabled', width: 64, align: 'center', render: (_, row) => enabledSwitch(row) },
        { title: '操作', key: 'actions', width: 120, align: 'right', render: (_, row) => rowActions(row) },
      ]}
    />
  );

  const routingPanel = (
    <Flex vertical gap={16}>
      <div>
        <Flex justify="space-between" align="center" gap={12} wrap style={{ marginBottom: 10 }}>
          {embedded ? (
            <Text style={{ color: token.colorTextSecondary, fontSize: 13 }}>
              为不同类型的任务指定首选和备选子智能体，也可以新增自定义任务类型。
            </Text>
          ) : <span />}
          <Button type="primary" icon={<PlusOutlined />} onClick={openCreateTaskType} disabled={saving}>新增任务类型</Button>
        </Flex>
        {routeEditor}
        <Meta style={{ display: 'block', marginTop: 8 }}>
          首选无法启动时才会启用备选；未设置备选时，任务交回主智能体处理。任务开始执行后失败，不会自动切换。
        </Meta>
      </div>
      <div>
        <Divider style={{ margin: '0 0 12px' }} />
        <Flex vertical gap={12}>
          <Flex justify="space-between" align="center" gap={24} wrap>
            <div>
              <Text strong style={{ fontWeight: 500, display: 'block' }}>在系统提示中加入路由规则</Text>
              <Meta>帮助主智能体了解哪些任务可以委派，以及应交给谁。</Meta>
            </div>
            <Switch
              checked={draftPrompt}
              onChange={updateSystemPrompt}
              disabled={saving}
              aria-label="在系统提示中加入路由规则"
            />
          </Flex>
          <Flex justify="space-between" align="center" gap={24} wrap>
            <div>
              <Text strong style={{ fontWeight: 500, display: 'block' }}>规划与评审提醒（实验）</Text>
              <Meta>命中内置规则或自定义触发词的请求时，在会话里注入一条委派提醒；不会自动启动子代理。</Meta>
            </div>
            <Switch
              checked={draftReminder}
              onChange={updateReminder}
              disabled={saving}
              aria-label="规划与评审提醒"
            />
          </Flex>
        </Flex>
        <Collapse ghost style={{ marginTop: 4 }} items={[{
          key: 'prompt',
          label: <Space size={8}>预览系统提示{dirty ? <Meta>草稿预览</Meta> : null}</Space>,
          children: (
            <pre style={{ margin: 0, padding: '10px 12px', border: 'none', borderRadius: token.borderRadius, background: token.colorFillAlter, color: token.colorTextSecondary, fontSize: 12, lineHeight: 1.65, whiteSpace: 'pre-wrap', fontFamily: token.fontFamilyCode }}>
              {!draftPrompt ? '系统提示规则已关闭，以下内容不会加入系统提示。\n\n' + (promptPreview || '（没有启用的路由规则）') : (promptPreview || '（没有启用的路由规则）')}
            </pre>
          ),
        }]} />
      </div>
      {dirty ? (
        <div style={{ position: 'sticky', bottom: 12, zIndex: 4, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', padding: '12px 16px', borderRadius: token.borderRadiusLG, background: token.colorBgContainer, border: '1px solid ' + token.colorBorderSecondary, boxShadow: token.boxShadowSecondary }}>
          <div>
            <Text strong style={{ fontWeight: 500, display: 'block' }}>有未保存的更改</Text>
            {saveError ? <Meta style={{ color: token.colorError }}>{'保存失败：' + saveError}</Meta> : <Meta>保存后更新路由规则和系统提示。</Meta>}
          </div>
          <Space>
            {saveError ? <Button onClick={() => { void loadState(); }} disabled={saving}>重新加载</Button> : null}
            <Button onClick={cancelDraft} disabled={saving}>取消</Button>
            <Button type="primary" loading={saving} onClick={saveSettings}>保存更改</Button>
          </Space>
        </div>
      ) : null}
    </Flex>
  );

  const modelsPanel = (
    <div>
      {providers.some((p) => p.quota?.updatedAt) ? (
        <Flex justify="flex-end" style={{ marginBottom: 8 }}>
          <Meta>{'额度更新于 ' + formatTime(Math.max(...providers.map((p) => p.quota?.updatedAt || 0))) + ' · 来自提供方上报'}</Meta>
        </Flex>
      ) : null}
      <Table
        rowKey="key"
        pagination={false}
        size="middle"
        scroll={{ x: 'max-content' }}
        dataSource={providers}
        locale={{ emptyText: <Empty description="还没有可用的子代理提供方" /> }}
        columns={[
          {
            title: '提供方', key: 'provider', width: 150,
            render: (_, p) => (
              <Flex align="center" gap={8}>
                {PROVIDER_ICONS[p.key] ? <img src={PROVIDER_ICONS[p.key]} width={18} height={18} alt="" style={{ display: 'block', flex: 'none' }} /> : null}
                <div>
                  <Text strong style={{ fontWeight: 500 }}>{p.name}</Text>
                  <div><Meta>{p.sub}</Meta></div>
                </div>
              </Flex>
            ),
          },
          { title: '模型', key: 'model', width: 190, render: (_, p) => <Text style={{ wordBreak: 'break-word' }}>{p.model || '—'}</Text> },
          {
            title: '剩余订阅额度', key: 'quota', width: 360,
            render: (_, p) => {
              const quota = p.quota || { summary: '未上报', detail: '', warn: false, windows: [] };
              return (
                <div>
                  {quota.warn
                    ? <Text><WarningOutlined style={{ color: token.colorWarning, marginRight: 6 }} />{quota.summary}</Text>
                    : <Text>{quota.summary || '未上报'}</Text>}
                  {quota.detail ? <div><Meta>{quota.detail}</Meta></div> : null}
                </div>
              );
            },
          },
          {
            title: '近 7 天', key: 'usage', align: 'right', width: 160,
            render: (_, p) => {
              const usage = p.usage7 || { count: 0, tokens: 0 };
              return (
                <div>
                  <Text>{usage.count > 0 ? usage.count + ' 次 · ' + num(usage.tokens) + ' tokens' : '—'}</Text>
                  <div><Meta>{typeof usage.avgDuration === 'number' ? '平均 ' + clock(usage.avgDuration) : ''}</Meta></div>
                </div>
              );
            },
          },
          {
            title: <span className="sr-only">详情</span>, key: 'action', width: 64, align: 'right',
            render: (_, p) => <Button type="link" size="small" style={{ padding: 0 }} onClick={() => setDrawer({ type: 'provider', key: p.key })} aria-label={'查看' + p.name + '的额度详情'}>详情</Button>,
          },
        ]}
      />
      <Meta style={{ display: 'block', marginTop: 8 }}>额度来自子智能体完成通知中的 Usage 上报；未上报显示「未上报」。</Meta>
      <Flex justify="space-between" align="center" gap={12} wrap style={{ marginTop: 10 }}>
        <Meta>可通过子代理插件接入更多提供方</Meta>
        <Button type="link" size="small" style={{ padding: 0 }} onClick={() => setDrawer({ type: 'onboard' })}>查看接入方式</Button>
      </Flex>
    </div>
  );

  const tasksPanel = (
    <div>
      <Flex justify="space-between" align="center" gap={12} wrap style={{ marginBottom: 8 }}>
        <Meta>{runMetaText}</Meta>
        <Button type="link" size="small" style={{ padding: 0 }} loading={refreshing} onClick={() => { void refreshState(); }}>刷新</Button>
      </Flex>
      <Table
        rowKey="id"
        pagination={{ pageSize: 20, hideOnSinglePage: true, showSizeChanger: false }}
        size="middle"
        scroll={{ x: 'max-content' }}
        dataSource={tasks}
        columns={taskColumns}
        locale={{ emptyText: <Empty description="还没有委派任务" /> }}
      />
    </div>
  );

  const usagePanel = (
    <div>
      <Flex justify="space-between" align="center" gap={12} wrap style={{ marginBottom: 8 }}>
        <Meta>{usageMetaText}</Meta>
        <Button type="link" size="small" style={{ padding: 0 }} loading={refreshing} onClick={() => { void refreshState(); }}>刷新</Button>
      </Flex>
      <Flex gap={8} wrap align="center" style={{ marginBottom: 10 }}>
        <Input prefix={<SearchOutlined />} allowClear placeholder="搜索任务" aria-label="搜索任务" value={usageQuery} onChange={(e) => setUsageQuery(e.target.value)} style={{ width: 220 }} />
        <Select value={usageStatus} onChange={setUsageStatus} style={{ width: 130 }} aria-label="按状态筛选" options={[
          { value: 'all', label: '全部状态' }, { value: 'success', label: '成功' }, { value: 'fallback', label: '已用备选' }, { value: 'failed', label: '失败' },
        ]} />
        <Select value={usageProvider} onChange={setUsageProvider} style={{ width: 150 }} aria-label="按提供方筛选" options={providerFilterOptions} />
        <div style={{ flex: 1 }} />
        <Button icon={<DownloadOutlined />} onClick={exportCsv}>导出</Button>
      </Flex>
      <Table
        rowKey="id"
        pagination={{ pageSize: 20, hideOnSinglePage: true, showSizeChanger: false }}
        size="middle"
        scroll={{ x: 'max-content' }}
        dataSource={filteredRecords}
        columns={usageColumns}
        locale={{
          emptyText: records.length === 0
            ? <Empty description="还没有委派记录" />
            : (
              <Empty description="没有符合条件的记录">
                <Button size="small" onClick={() => { setUsageQuery(''); setUsageStatus('all'); setUsageProvider('all'); }}>清除筛选</Button>
              </Empty>
            ),
        }}
      />
    </div>
  );

  const header = embedded ? null : (
    <div style={{ marginBottom: 16 }}>
      <Title level={4} style={{ margin: 0, fontSize: 18, fontWeight: 600 }}>委派路由</Title>
      <Text style={{ display: 'block', marginTop: 4, fontSize: 13, color: token.colorTextSecondary }}>
        为不同类型的任务指定首选和备选子智能体。
      </Text>
    </div>
  );

  const navLabel = (text, showDirty) => (
    <Flex align="center" gap={6}>
      <span>{text}</span>
      {showDirty ? <Badge status="warning" /> : null}
    </Flex>
  );

  const nav = (
    <div style={{ maxWidth: '100%', overflowX: 'auto' }}>
      <Segmented
        value={activeTab}
        onChange={changeTab}
        options={[
          { value: 'routing', label: navLabel('路由', dirty) },
          { value: 'models', label: '模型与额度' },
          { value: 'tasks', label: '任务' },
          { value: 'usage', label: '用量记录' },
        ]}
      />
    </div>
  );

  const shell = (children) => (
    <div style={{ color: token.colorText, minHeight: embedded ? undefined : '100%' }}>
      <div ref={contentRef} style={embedded ? undefined : { maxWidth: 960, margin: '0 auto', padding: '8px 0 32px' }}>
        {header}
        {children}
      </div>
    </div>
  );

  if (!state) {
    return shell(
      loadError
        ? <Result status="warning" title="无法读取委派状态" subTitle={loadError} extra={<Button onClick={() => { void loadState(); }}>重试</Button>} />
        : <div style={{ marginTop: embedded ? 0 : 16 }}><Skeleton active paragraph={{ rows: 6 }} /></div>,
    );
  }

  return shell(
    <>
      {nav}
      <div style={{ marginTop: 12 }}>
        {activeTab === 'routing' ? routingPanel : activeTab === 'models' ? modelsPanel : activeTab === 'tasks' ? tasksPanel : usagePanel}
      </div>
      <Drawer
        open={!!drawer}
        onClose={() => setDrawer(null)}
        width="min(480px, 100vw)"
        title={<div style={{ fontSize: 16, fontWeight: 600 }}>{drawerTitle}</div>}
      >
        {drawerBody}
      </Drawer>
    </>
  );
}

function cssVariable(name) {
  try {
    const host = document.body || document.documentElement;
    return getComputedStyle(host).getPropertyValue(name).trim();
  } catch (e) { return ''; }
}

function detectDark() {
  try {
    const body = document.body;
    if (body) {
      if (body.hasAttribute('data-ds-dark-theme')) return true;
      const bodyTheme = body.getAttribute('data-theme');
      if (bodyTheme === 'dark') return true;
      if (bodyTheme === 'light') return false;
      const bodyStyle = getComputedStyle(body);
      const hasHostTokens = bodyStyle.getPropertyValue('--dsw-alias-bg-base').trim() !== '';
      if (hasHostTokens) return document.documentElement.getAttribute('data-theme') === 'dark';
      const bodyScheme = bodyStyle.colorScheme;
      if (bodyScheme && bodyScheme.includes('dark') && !bodyScheme.includes('light')) return true;
    }
    const root = document.documentElement;
    const attr = root.getAttribute('data-theme');
    if (attr === 'dark') return true;
    if (attr === 'light') return false;
    const scheme = getComputedStyle(root).colorScheme;
    if (scheme && scheme.includes('dark') && !scheme.includes('light')) return true;
  } catch (e) {}
  try { return !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches); } catch (e) { return false; }
}

function readHostTheme() {
  const dark = detectDark();
  const pick = (name, fallback) => cssVariable(name) || fallback;
  return {
    dark,
    colors: {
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
    },
  };
}

function useHostTheme() {
  const [hostTheme, setHostTheme] = useState(readHostTheme);
  useEffect(() => {
    const update = () => setHostTheme(readHostTheme());
    let observer;
    if (typeof MutationObserver !== 'undefined' && typeof document !== 'undefined') {
      observer = new MutationObserver(update);
      const options = { attributes: true, attributeFilter: ['data-theme', 'data-ds-dark-theme', 'class', 'style'] };
      observer.observe(document.documentElement, options);
      if (document.body) observer.observe(document.body, options);
    }
    let media;
    try {
      media = window.matchMedia('(prefers-color-scheme: dark)');
      media.addEventListener?.('change', update);
    } catch (e) {}
    return () => {
      observer?.disconnect();
      try { media?.removeEventListener?.('change', update); } catch (e) {}
    };
  }, []);
  return hostTheme;
}

export function RouterSettingsRoot({ embedded = false } = {}) {
  const hostTheme = useHostTheme();
  const themeConfig = useMemo(() => ({
    algorithm: hostTheme.dark ? theme.darkAlgorithm : theme.defaultAlgorithm,
    token: {
      colorPrimary: hostTheme.colors.primary,
      colorLink: hostTheme.colors.link,
      colorText: hostTheme.colors.text,
      colorTextSecondary: hostTheme.colors.textSecondary,
      colorTextDescription: hostTheme.colors.textSecondary,
      colorBgBase: hostTheme.colors.bgBase,
      colorBgContainer: hostTheme.colors.bgContainer,
      colorBgElevated: hostTheme.colors.bgElevated,
      colorFillAlter: hostTheme.colors.fillAlter,
      colorBorder: hostTheme.colors.border,
      colorBorderSecondary: hostTheme.colors.borderSecondary,
      fontSize: 14,
      borderRadius: 8,
      controlHeight: 32,
      fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Helvetica Neue", Arial, sans-serif',
    },
    components: {
      Table: {
        cellPaddingBlockMD: 8,
        cellPaddingInlineMD: 8,
        headerBg: 'transparent',
        headerSplitColor: 'transparent',
        rowHoverBg: hostTheme.colors.fillAlter,
        borderColor: hostTheme.colors.borderSecondary,
      },
      Segmented: {
        trackBg: hostTheme.dark ? 'rgba(255, 255, 255, 0.08)' : hostTheme.colors.fillAlter,
        itemSelectedBg: hostTheme.dark ? hostTheme.colors.fillAlter : hostTheme.colors.bgContainer,
        itemColor: hostTheme.colors.textSecondary,
        itemSelectedColor: hostTheme.colors.text,
      },
      Button: {
        primaryColor: hostTheme.dark ? hostTheme.colors.bgBase : '#ffffff',
        primaryShadow: 'none',
      },
      Switch: {
        handleBg: hostTheme.colors.bgBase,
      },
    },
  }), [hostTheme]);
  return (
    <ConfigProvider locale={zhCN} theme={themeConfig}>
      <AntApp>
        <RouterPage embedded={embedded} />
      </AntApp>
    </ConfigProvider>
  );
}

export function BundleSettingsRoot() {
  return <RouterSettingsRoot embedded />;
}

export default RouterSettingsRoot;
