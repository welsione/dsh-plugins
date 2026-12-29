import React, { useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  App as AntApp, ConfigProvider, Tabs, Table, Select, Button, Switch, Typography,
  Tag, Badge, Flex, Space, Input, Drawer, Descriptions, Timeline, Collapse, Steps,
  Progress, theme, Empty, Tooltip
} from 'antd';
import {
  DownloadOutlined, CopyOutlined, SearchOutlined, WarningOutlined
} from '@ant-design/icons';
import zhCN from 'antd/locale/zh_CN';
import codexIcon from '../assets/codex.svg';
import agyIcon from '../assets/agy.svg';
import piIcon from '../assets/pi.svg';
import zcodeIcon from '../assets/zcode.svg';

const { Title, Text, Paragraph, Link } = Typography;

const PROVIDERS = {
  codex: { name: 'Codex', icon: codexIcon, model: 'GPT-6.3 Astra · 超高' },
  antigravity: { name: 'Antigravity', icon: agyIcon, model: 'Gemini Neon · 高' },
  pi: { name: 'Pi', icon: piIcon, model: '本地 · Splash', local: true },
  zcode: { name: 'ZCode', icon: zcodeIcon, model: '由 zcode 自身选择' }
};
const PROVIDER_ORDER = ['codex', 'antigravity', 'pi', 'zcode'];
const TYPE_LABEL = {
  plan: '规划', review: '评审', hard_debug: '疑难排查',
  second_opinion: '第二意见', summarize: '摘要', extract: '提取', boilerplate: '样板'
};
const RULES_INITIAL = [
  { id: 'plan', name: '规划与架构', desc: '方案、架构与复杂拆解', primary: 'codex', backup: 'antigravity', enabled: true },
  { id: 'review', name: '代码评审', desc: '代码评审与风险检查', primary: 'codex', backup: 'antigravity', enabled: true },
  { id: 'hard_debug', name: '疑难排查', desc: '疑难问题定位', primary: 'codex', backup: 'antigravity', enabled: true },
  { id: 'second_opinion', name: '第二意见', desc: '交叉验证与独立意见', primary: 'antigravity', backup: 'codex', enabled: true },
  { id: 'local', name: '摘要、提取与样板', desc: '摘要、日志提取与重复样板', primary: 'pi', backup: 'none', enabled: true }
];
const MODEL_ROWS_INITIAL = [
  {
    key: 'codex', name: 'Codex', sub: '订阅 · 高级',
    options: [
      { value: 'gpt-6.3-astra-xhigh', label: 'GPT-6.3 Astra · 超高' },
      { value: 'gpt-6.3-astra-high', label: 'GPT-6.3 Astra · 高' },
      { value: 'gpt-6.2-astra', label: 'GPT-6.2 Astra · 高' }
    ],
    value: 'gpt-6.3-astra-xhigh',
    quotaSub: '更新 13:18 · Orca 额度源',
    usage: '3 次 · 79,375 tokens', usageSub: '平均 44.4s'
  },
  {
    key: 'antigravity', name: 'Antigravity', sub: '订阅 · 高级',
    options: [
      { value: 'gemini-4-neon-high', label: 'Gemini Neon · 高' },
      { value: 'cli-default', label: 'CLI 默认' }
    ],
    value: 'gemini-4-neon-high',
    warn: true,
    quotaSub: 'Gemini 5h 99% · 周 100% · 更新 13:18',
    usage: '2 次 · 55,624 tokens', usageSub: '平均 66.9s'
  },
  {
    key: 'pi', name: 'Pi', sub: '本地',
    options: [
      { value: 'studio/splash/local', label: '本地 · Splash' },
      { value: 'opencode-go/deepseek-v4.1-flash', label: '云端 · DeepSeek V4.1 Flash' }
    ],
    value: 'studio/splash/local',
    quotaSub: '由本机算力执行',
    usage: '3 次 · 20,640 tokens', usageSub: '平均 9.1s'
  },
  {
    key: 'zcode', name: 'ZCode', sub: '已安装',
    modelText: '由 zcode 自身选择',
    quotaSub: '由 zcode 账号管理',
    usage: '—', usageSub: '尚未用于路由'
  }
];
const PROVIDER_DETAILS = {
  codex: {
    account: 'ChatGPT Plus', subagentId: 'subagent_codex',
    quotaSource: 'Orca 额度源 · 13:18 更新（account/rateLimits）',
    buckets: [
      { label: '5 小时窗口', remaining: 97, note: '已用 3% · 17:47 重置' },
      { label: '7 天窗口', remaining: 100, note: '已用 0% · 周二 12:47 重置' }
    ],
    usage: '近 7 天 3 次 · 79,375 tokens · 平均 44.4s'
  },
  antigravity: {
    account: 'Google 账号（由 agy 管理）', subagentId: 'subagent_antigravity',
    quotaSource: 'Orca 额度源 · 13:18 更新（antigravity buckets）',
    buckets: [
      { label: 'Gemini 模型 · 5 小时', remaining: 99, note: '已用 1%' },
      { label: 'Gemini 模型 · 周', remaining: 100, note: '已用 0%' },
      { label: 'Claude & GPT 模型 · 周', remaining: 6, note: '已用 94%，即将耗尽', warn: true }
    ],
    usage: '近 7 天 2 次 · 55,624 tokens · 平均 66.9s',
    note: 'agy CLI 自身不提供额度接口，当前读取本机 Orca 的只读快照。'
  },
  pi: {
    account: '本机', subagentId: 'subagent_pi', buckets: [],
    usage: '近 7 天 3 次 · 20,640 tokens · 平均 9.1s',
    note: '本地推理，不消耗订阅额度；已固定到 subagent-pi。'
  },
  zcode: {
    account: 'zcode 账号', subagentId: 'subagent_zcode', buckets: [],
    usage: '尚未用于路由',
    note: '已安装，可在路由规则中选择。额度未上报，由 zcode 账号管理。'
  }
};
const STATUS = {
  success: { label: '成功', status: 'success' },
  fallback: { label: '已用备选', status: 'warning' },
  failed: { label: '失败', status: 'error' }
};
const TASK_STATUS = {
  running: { label: '运行中', status: 'processing' },
  done: { label: '已完成', status: 'success' },
  failed: { label: '失败', status: 'error' },
  pending: { label: '待开始', status: 'default' }
};
const TASKS_INITIAL = [
  { id: 'T-004', title: '接口契约检查', short: '接口契约检查', type: 'review', status: 'done', deps: [], provider: 'antigravity', attempts: 2, tokens: 31204, duration: 71.3, recordId: 'rec-04',
    summary: '首选 Codex 启动失败，备选 Antigravity 完成。' },
  { id: 'T-009', title: '第二轮评审：委派路由方案', short: '第二轮评审', type: 'review', status: 'running', deps: ['T-005'], provider: 'codex', backend: 'orca', attempts: 1, tokens: null, duration: null,
    summary: 'Orca 托管 worker 运行中（约 00:42）。' },
  { id: 'T-005', title: '方案拆解：插件设置页', short: '方案拆解', type: 'plan', status: 'done', deps: [], provider: 'codex', attempts: 1, tokens: 12440, duration: 9.2, recordId: 'rec-05',
    summary: 'Codex 完成方案拆解与验收清单。' },
  { id: 'T-006', title: '重复样板生成', short: '样板生成', type: 'boilerplate', status: 'done', deps: ['T-005'], provider: 'pi', attempts: 1, tokens: 4180, duration: 6.75, recordId: 'rec-06',
    summary: 'Pi 本地按模板生成配置片段。' },
  { id: 'T-007', title: '疑难根因：会话恢复超时', short: '根因排查', type: 'hard_debug', status: 'done', deps: [], provider: 'codex', attempts: 1, tokens: 52930, duration: 118.4, recordId: 'rec-07',
    summary: 'Codex 定位根因并给出验证步骤。' },
  { id: 'T-008', title: '长日志摘要', short: '日志摘要', type: 'summarize', status: 'failed', deps: [], provider: 'pi', attempts: 1, tokens: 9640, duration: 12.3, recordId: 'rec-08',
    summary: '本地 Pi 结束但无有效返回；本地无备选，不自动改用云端。' },
  { id: 'T-010', title: '按评审意见修改并补测试', short: '修改与补测试', type: 'review', status: 'pending', deps: ['T-009'], provider: null, attempts: 0, tokens: null, duration: null,
    summary: '等待第二轮评审完成后由主 Agent 处理或再次委派。' }
];
const RECORDS = [
  { id: 'rec-01', task: 'T-001', at: '12-29 12:41', title: '评审主动委派方案', type: 'plan', provider: 'codex', chain: 'Codex', child: 'codex-3f2a9c1d', model: 'gpt-6.3-astra-xhigh',
    total: 14005, input: 13993, cached: 11520, output: 12, reasoning: 0, context: 258400, duration: 5.74, status: 'success',
    quota: 'ChatGPT Plus · 5h 已用 1% · 7d 已用 0%',
    prompt: '目标：评审「主 Agent 主动委派子 Agent」的方案。约束：不改 DSH 核心，只做插件 / 配置级改动。交付：推荐方案、关键实现要点、风险清单。' },
  { id: 'rec-02', task: 'T-002', at: '12-29 12:40', title: '独立评审主动委派方案', type: 'second_opinion', provider: 'antigravity', chain: 'Antigravity', child: 'advisor-agy', model: 'gemini-4-neon-high',
    total: 24420, input: 16953, cached: 0, output: 7467, reasoning: 6252, context: 0, duration: 62.54, status: 'success', quota: '未上报',
    prompt: '目标：以独立视角评审「主 Agent 主动委派」方案。请给出与 Codex 不同的视角、优先级与风险判断。' },
  { id: 'rec-03', task: 'T-003', at: '12-29 11:18', title: '日志错误归类', type: 'extract', provider: 'pi', chain: 'Pi · 本地', child: 'pi-7c1e04a2', model: 'studio/splash/local',
    total: 6820, input: 5110, cached: 0, output: 1710, reasoning: 0, context: 131072, duration: 8.1, status: 'success', quota: '本地 · 无订阅额度',
    prompt: '把 42KB 网关日志按错误类型分组，输出 JSON：{ type, count, sample }，不要遗漏 5xx。' },
  { id: 'rec-04', task: 'T-004', at: '12-29 10:52', title: '接口契约检查', type: 'review', provider: 'antigravity', chain: '首选 Codex 不可用 · 备选 Agy', child: 'agy-9b2e77f1', model: 'gemini-4-neon-high',
    total: 31204, input: 22100, cached: 0, output: 9104, reasoning: 4321, context: 0, duration: 71.3, status: 'fallback', quota: '未上报',
    prompt: '按已给 OpenAPI diff 检查向后兼容性，并给出建议的版本策略。',
    note: 'Codex 启动失败（product-error），已启用备选 Antigravity。' },
  { id: 'rec-05', task: 'T-005', at: '12-28 22:05', title: '方案拆解：插件设置页', type: 'plan', provider: 'codex', chain: 'Codex', child: 'codex-818232f8', model: 'gpt-6.3-astra-xhigh',
    total: 12440, input: 12100, cached: 9600, output: 340, reasoning: 0, context: 258400, duration: 9.2, status: 'success',
    quota: 'ChatGPT Plus · 5h 已用 1% · 7d 已用 0%',
    prompt: '把「插件设置页」需求拆成可实现模块、数据接口与验收清单，指出风险和需要拍板的决策。' },
  { id: 'rec-06', task: 'T-006', at: '12-28 18:44', title: '重复样板生成', type: 'boilerplate', provider: 'pi', chain: 'Pi · 本地', child: 'pi-a40d9921', model: 'studio/splash/local',
    total: 4180, input: 3060, cached: 0, output: 1120, reasoning: 0, context: 131072, duration: 6.75, status: 'success', quota: '本地 · 无订阅额度',
    prompt: '按模板生成 5 个路由行的配置片段，保持字段顺序、默认值与注释风格一致。' },
  { id: 'rec-07', task: 'T-007', at: '12-28 16:02', title: '疑难根因：会话恢复超时', type: 'hard_debug', provider: 'codex', chain: 'Codex', child: 'codex-5d1c0a77', model: 'gpt-6.3-astra-xhigh',
    total: 52930, input: 41220, cached: 31104, output: 1890, reasoning: 1024, context: 258400, duration: 118.4, status: 'success',
    quota: 'ChatGPT Plus · 5h 已用 1% · 7d 已用 0%',
    prompt: '会话恢复偶发超时 30s；附 trace、最近改动与相关代码片段，请判断根因并给出验证步骤。' },
  { id: 'rec-08', task: 'T-008', at: '12-28 14:30', title: '长日志摘要', type: 'summarize', provider: 'pi', chain: 'Pi · 本地', child: 'pi-26bf78cc', model: 'studio/splash/local',
    total: 9640, input: 8710, cached: 0, output: 930, reasoning: 0, context: 131072, duration: 12.3, status: 'failed', quota: '本地 · 无订阅额度',
    prompt: '把 120KB 构建日志压缩成 10 条要点，不要遗漏 warning 及其来源文件。',
    note: '子代理结束但没有返回文本（invalid-result）。本地失败不会转为云端重试。' }
];

function num(n) { return typeof n === 'number' && isFinite(n) ? Math.round(n).toLocaleString('en-US') : '—'; }
function clock(d) { return typeof d === 'number' && d > 0 ? (d < 10 ? d.toFixed(2) : d.toFixed(1)) + 's' : '—'; }
function Meta({ children, style }) {
  return <Text type="secondary" style={{ fontSize: 12, lineHeight: 1.45, ...style }}>{children}</Text>;
}
function StatusTag({ status, map }) {
  const m = (map || STATUS)[status] || { label: status, status: 'default' };
  return <Badge status={m.status} text={m.label} />;
}
function CopyText({ text, label }) {
  const { message } = AntApp.useApp();
  function doCopy() {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => message.success('已复制'), () => fallbackCopy());
    } else fallbackCopy();
  }
  function fallbackCopy() {
    try {
      const area = document.createElement('textarea');
      area.value = text; area.style.position = 'fixed'; area.style.opacity = '0';
      document.body.appendChild(area); area.select();
      const ok = document.execCommand('copy'); document.body.removeChild(area);
      if (ok) message.success('已复制'); else message.error('复制失败，请手动选择文本复制');
    } catch (e) { message.error('复制失败，请手动选择文本复制'); }
  }
  return (
    <Space size={4}>
      <Text code style={{ fontSize: 12 }}>{text}</Text>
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
      color: token.colorTextSecondary, fontSize: 13, lineHeight: 1.6, whiteSpace: 'pre-wrap'
    }}>{children}</div>
  );
}
function ProviderCell({ providerKey, meta }) {
  const p = PROVIDERS[providerKey] || { name: providerKey, icon: '' };
  return (
    <Flex align="center" gap={8}>
      <img src={p.icon} width={18} height={18} alt="" style={{ display: 'block', flex: 'none' }} />
      <div style={{ minWidth: 0 }}>
        <Text strong style={{ fontWeight: 500 }}>{p.name}</Text>
        {meta ? <div><Meta>{meta}</Meta></div> : null}
      </div>
    </Flex>
  );
}

function Page() {
  const { token } = theme.useToken();
  const { message } = AntApp.useApp();
  const params = useMemo(() => new URLSearchParams(window.location.search), []);
  const initialTab = useMemo(() => {
    const h = window.location.hash.replace('#', '');
    return ['routing', 'models', 'tasks', 'usage'].includes(h) ? h : 'routing';
  }, []);
  const initialDrawer = useMemo(() => {
    const raw = params.get('drawer');
    if (!raw) return null;
    const parts = raw.split(':');
    if (parts[0] === 'provider' && parts[1]) return { type: 'provider', key: parts[1] };
    if (parts[0] === 'task' && parts[1]) return { type: 'task', id: parts[1] };
    if (parts[0] === 'record' && parts[1]) return { type: 'record', id: parts[1] };
    if (parts[0] === 'onboard') return { type: 'onboard' };
    return null;
  }, [params]);

  const [activeTab, setActiveTab] = useState(initialTab);
  const [rules, setRules] = useState(RULES_INITIAL);
  const [modelRows, setModelRows] = useState(MODEL_ROWS_INITIAL);
  const [tasks, setTasks] = useState(TASKS_INITIAL);
  const [triggerPrompt, setTriggerPrompt] = useState(true);
  const [triggerReminder, setTriggerReminder] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [drawer, setDrawer] = useState(initialDrawer);
  const [usageQuery, setUsageQuery] = useState('');
  const [usageStatus, setUsageStatus] = useState('all');
  const [usageProvider, setUsageProvider] = useState('all');

  const markDirty = () => { setDirty(true); setSaved(false); };
  function changeTab(key) {
    setActiveTab(key);
    try { window.history.replaceState(null, '', window.location.pathname + window.location.search + '#' + key); } catch (e) {}
  }
  function handleSave() {
    if (!dirty || saving) return;
    setSaving(true);
    window.setTimeout(() => { setSaving(false); setDirty(false); setSaved(true); }, 400);
  }
  function updateRule(id, slot, value) {
    setRules(prev => prev.map(r => {
      if (r.id !== id) return r;
      const next = { ...r, [slot]: value };
      if (slot === 'primary' && value !== 'none' && next.backup === value) next.backup = 'none';
      if (slot === 'backup' && value === next.primary) next.backup = 'none';
      return next;
    }));
    markDirty();
  }
  function toggleRule(id, checked) {
    setRules(prev => prev.map(r => r.id === id ? { ...r, enabled: checked } : r));
    markDirty();
  }
  function changeModel(key, value) {
    setModelRows(prev => prev.map(r => r.key === key ? { ...r, value } : r));
    markDirty();
  }
  function toggleTriggerPrompt(checked) { setTriggerPrompt(checked); markDirty(); }
  function toggleTriggerReminder(checked) { setTriggerReminder(checked); markDirty(); }
  const promptPreview = useMemo(() => {
    const lines = ['## 子代理委派', '你有 delegate 工具，按任务类型路由：'];
    rules.forEach(r => {
      const p = PROVIDERS[r.primary];
      const b = r.backup === 'none' ? null : PROVIDERS[r.backup];
      lines.push('- ' + r.name + '：首选 ' + p.name + (b ? '，不可用时启用备选 ' + b.name : '，不设备选'));
    });
    lines.push('先读必要上下文，再把目标、约束、验收标准写进任务；同一任务只派一次。');
    lines.push('日常编码、修改文件、测试与简单问答由主 Agent 完成；委派后结束本轮等待完成通知。');
    return lines.join('\n');
  }, [rules]);
  const providerSelectOptions = useMemo(() => PROVIDER_ORDER.map(k => {
    const p = PROVIDERS[k];
    return { value: k, label: <Space size={6}><img src={p.icon} width={16} height={16} alt="" style={{ display: 'block' }} /><span>{p.name + (p.local ? '（本地）' : '')}</span></Space> };
  }), []);
  const backupSelectOptions = useMemo(() => [{ value: 'none', label: '不设置' }, ...providerSelectOptions], [providerSelectOptions]);

  const modelLabelFor = (r) => {
    if (r.provider === 'codex') return 'GPT-6.3 Astra · 超高';
    if (r.provider === 'antigravity') return 'Gemini Neon · 高';
    if (r.provider === 'pi') return '本地 · Splash';
    return r.model || '—';
  };
  const filteredRecords = useMemo(() => {
    const q = usageQuery.trim().toLowerCase();
    return RECORDS.filter(r => {
      if (usageStatus !== 'all' && r.status !== usageStatus) return false;
      if (usageProvider !== 'all' && r.provider !== usageProvider) return false;
      if (q !== '') {
        const hay = (r.title + ' ' + (TYPE_LABEL[r.type] || '') + ' ' + PROVIDERS[r.provider].name + ' ' + modelLabelFor(r)).toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });
  }, [usageQuery, usageStatus, usageProvider]);
  const usageMetaText = useMemo(() => {
    if (filteredRecords.length === RECORDS.length) {
      const counts = { success: 0, fallback: 0, failed: 0 };
      let tokens = 0;
      RECORDS.forEach(r => { if (counts[r.status] !== undefined) counts[r.status] += 1; tokens += r.total || 0; });
      return '近 7 天 · ' + RECORDS.length + ' 次尝试 · ' + counts.success + ' 成功 · ' + counts.fallback + ' 已用备选 · ' + counts.failed + ' 失败 · ' + num(tokens) + ' tokens';
    }
    return '筛选后 ' + filteredRecords.length + ' 条 · 共 ' + RECORDS.length + ' 次尝试';
  }, [filteredRecords]);
  const runMetaText = useMemo(() => {
    const counts = { running: 0, done: 0, failed: 0, pending: 0 };
    tasks.forEach(t => { if (counts[t.status] !== undefined) counts[t.status] += 1; });
    const parts = [tasks.length + ' 个任务'];
    if (counts.done) parts.push(counts.done + ' 已完成');
    if (counts.running) parts.push(counts.running + ' 运行中');
    if (counts.pending) parts.push(counts.pending + ' 待开始');
    if (counts.failed) parts.push(counts.failed + ' 失败');
    return '委派路由插件设计 · ' + parts.join(' · ');
  }, [tasks]);
  function taskById(id) { return tasks.find(t => t.id === id); }

  function exportCsv() {
    if (filteredRecords.length === 0) { message.warning('没有可导出的记录'); return; }
    const csvCell = (value) => {
      let text = String(value == null ? '' : value);
      if (/^[=+\-@]/.test(text)) text = "'" + text;
      return '"' + text.replace(/"/g, '""') + '"';
    };
    const lines = [['时间', '任务', '用途', '执行方', '模型', 'Tokens', '耗时', '状态'].map(csvCell).join(',')];
    filteredRecords.forEach(r => {
      lines.push([r.at, r.title, TYPE_LABEL[r.type] || r.type, PROVIDERS[r.provider].name, modelLabelFor(r), r.total, clock(r.duration), STATUS[r.status].label].map(csvCell).join(','));
    });
    const blob = new Blob(['\ufeff' + lines.join('\n') + '\n'], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = '委派记录.csv';
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    URL.revokeObjectURL(url);
    message.success('已导出 ' + filteredRecords.length + ' 条记录');
  }

  // ===== Routing tab =====
  const ruleColumns = [
    {
      title: '任务类型', key: 'type', width: 220,
      render: (_, r) => (
        <Flex vertical gap={2}>
          <Text strong>{r.name}</Text>
          <Meta>{r.desc}</Meta>
        </Flex>
      )
    },
    {
      title: '首选', key: 'primary', width: 230,
      render: (_, r) => (
        <Flex vertical gap={2}>
          <Select value={r.primary} onChange={(v) => updateRule(r.id, 'primary', v)} options={providerSelectOptions} style={{ width: 184 }} aria-label={r.name + ' 首选子代理'} />
          <Meta>{PROVIDERS[r.primary] ? PROVIDERS[r.primary].model : ''}</Meta>
        </Flex>
      )
    },
    {
      title: '备选', key: 'backup', width: 230,
      render: (_, r) => (
        <Flex vertical gap={2}>
          <Select value={r.backup} onChange={(v) => updateRule(r.id, 'backup', v)} options={backupSelectOptions} style={{ width: 184 }} aria-label={r.name + ' 备选子代理'} />
          <Meta>{r.backup === 'none' ? '不设置' : PROVIDERS[r.backup].model}</Meta>
        </Flex>
      )
    },
    {
      title: '启用', key: 'enabled', width: 80,
      render: (_, r) => <Switch checked={r.enabled} onChange={(c) => toggleRule(r.id, c)} aria-label={'启用' + r.name + '规则'} />
    }
  ];
  const routingPanel = (
    <Flex vertical gap={24}>
      <div>
        <Title level={5} style={{ margin: '0 0 10px' }}>路由规则</Title>
        <Table rowKey="id" columns={ruleColumns} dataSource={rules} pagination={false} size="middle" scroll={{ x: 'max-content' }} />
        <Meta style={{ display: 'block', marginTop: 8 }}>备选仅在首选无法启动时启用；未设置备选时失败交回主 Agent。本地 Pi 任务不会自动改用云端。</Meta>
      </div>
      <div>
        <Title level={5} style={{ margin: '0 0 10px' }}>会话触发</Title>
        <Flex vertical style={{ border: '1px solid ' + token.colorBorderSecondary, borderRadius: token.borderRadiusLG, background: token.colorBgContainer }}>
          <Flex justify="space-between" align="center" gap={24} style={{ padding: '12px 14px' }}>
            <div>
              <Text strong style={{ fontWeight: 500, display: 'block' }}>系统提示路由表</Text>
              <Meta>让主 Agent 在会话里知道 delegate 的适用场景与首选 / 备选。</Meta>
            </div>
            <Switch checked={triggerPrompt} onChange={toggleTriggerPrompt} aria-label="系统提示路由表" />
          </Flex>
          <div style={{ height: 1, background: token.colorBorderSecondary }} />
          <Flex justify="space-between" align="center" gap={24} style={{ padding: '12px 14px' }}>
            <div>
              <Space size={6}>
                <Text strong style={{ fontWeight: 500 }}>规划与评审提醒</Text>
                <Tag style={{ marginInlineEnd: 0 }}>实验</Tag>
              </Space>
              <div><Meta>命中时提醒主 Agent 可以委派，不自动启动子代理。</Meta></div>
            </div>
            <Switch checked={triggerReminder} onChange={toggleTriggerReminder} aria-label="规划与评审提醒" />
          </Flex>
        </Flex>
        <Collapse ghost style={{ marginTop: 8 }} items={[{
          key: 'prompt', label: '查看系统提示预览',
          children: <pre style={{ margin: 0, padding: '10px 12px', border: '1px solid ' + token.colorBorderSecondary, borderRadius: token.borderRadiusSM, background: token.colorFillAlter, color: token.colorTextSecondary, fontSize: 12, lineHeight: 1.65, whiteSpace: 'pre-wrap', fontFamily: token.fontFamilyCode }}>{promptPreview}</pre>
        }]} />
      </div>
    </Flex>
  );

  // ===== Models tab =====
  function quotaMain(row) {
    if (row.key === 'codex') return <Text>5h 剩余 <Text strong>97%</Text> · 7d 剩余 <Text strong>100%</Text></Text>;
    if (row.key === 'antigravity') return <Text><WarningOutlined style={{ color: token.colorWarning, marginRight: 6 }} />{'Claude & GPT 周剩余 '}<Text strong>6%</Text></Text>;
    if (row.key === 'pi') return <Text>本地推理，不占订阅额度</Text>;
    return <Text>未上报</Text>;
  }
  const modelColumns = [
    {
      title: '提供方', key: 'provider', width: 170,
      render: (_, row) => (
        <Flex align="center" gap={8}>
          <img src={PROVIDERS[row.key].icon} width={18} height={18} alt="" style={{ display: 'block', flex: 'none' }} />
          <div>
            <Text strong style={{ fontWeight: 500 }}>{PROVIDERS[row.key].name}</Text>
            <div><Meta>{row.sub}</Meta></div>
          </div>
        </Flex>
      )
    },
    {
      title: '模型', key: 'model',
      render: (_, row) => row.options
        ? <Select value={row.value} onChange={(v) => changeModel(row.key, v)} options={row.options} style={{ width: 210 }} aria-label={PROVIDERS[row.key].name + ' 模型'} />
        : <Meta>{row.modelText}</Meta>
    },
    {
      title: '剩余订阅额度', key: 'quota',
      render: (_, row) => (
        <div>
          {quotaMain(row)}
          <div><Meta>{row.quotaSub}</Meta></div>
        </div>
      )
    },
    {
      title: '近 7 天', key: 'usage', align: 'right', width: 170,
      render: (_, row) => (
        <div>
          <Text>{row.usage}</Text>
          <div><Meta>{row.usageSub}</Meta></div>
        </div>
      )
    },
    {
      title: <span className="sr-only">详情</span>, key: 'action', width: 76, align: 'right',
      render: (_, row) => <Button type="link" size="small" style={{ padding: 0 }} onClick={() => setDrawer({ type: 'provider', key: row.key })} aria-label={'查看' + PROVIDERS[row.key].name + '的额度详情'}>详情</Button>
    }
  ];
  const modelsPanel = (
    <div>
      <Flex justify="space-between" align="baseline" gap={12} wrap style={{ marginBottom: 10 }}>
        <Title level={5} style={{ margin: 0 }}>模型与额度</Title>
        <Meta>额度更新于 13:18 · 来源 Orca</Meta>
      </Flex>
      <Table rowKey="key" columns={modelColumns} dataSource={modelRows} pagination={false} size="middle" scroll={{ x: 'max-content' }} />
      <Meta style={{ display: 'block', marginTop: 8 }}>额度优先取提供方上报；本机 Orca 运行时合并其只读账户快照，未上报显示「—」。</Meta>
      <Flex justify="space-between" align="center" gap={12} wrap style={{ marginTop: 10 }}>
        <Meta>可接入：Claude（未登录）、Grok（未登录）</Meta>
        <Button type="link" size="small" style={{ padding: 0 }} onClick={() => setDrawer({ type: 'onboard' })}>查看接入方式</Button>
      </Flex>
    </div>
  );

  // ===== Tasks tab =====
  function taskProviderCell(t) {
    if (!t.provider) return <Meta>—</Meta>;
    let meta = t.backend === 'orca' ? 'Orca 托管' : (t.attempts === 0 ? '未派发' : t.attempts + ' 次尝试');
    if (t.id === 'T-004') meta = '2 次尝试 · 已启用备选';
    return <ProviderCell providerKey={t.provider} meta={meta} />;
  }
  function taskDepsCell(t) {
    if (!t.deps.length) return <Meta>—</Meta>;
    return <Space size={4} wrap>{t.deps.map(id => { const dep = taskById(id); return <Tag key={id} style={{ marginInlineEnd: 0 }}>{dep ? (dep.short || dep.title) : id}</Tag>; })}</Space>;
  }
  function taskUsageCell(t) {
    if (t.tokens == null) return <Meta>—</Meta>;
    return <Flex vertical align="flex-end"><Text>{num(t.tokens)}</Text><Meta>{clock(t.duration)}</Meta></Flex>;
  }
  const taskColumns = [
    {
      title: '任务', key: 'task',
      render: (_, t) => (
        <Flex vertical gap={2}>
          <Link onClick={() => setDrawer({ type: 'task', id: t.id })} style={{ fontWeight: 500 }}>{t.title}</Link>
          <Meta>{TYPE_LABEL[t.type] || t.type}</Meta>
        </Flex>
      )
    },
    { title: '状态', key: 'status', width: 110, render: (_, t) => <StatusTag status={t.status} map={TASK_STATUS} /> },
    { title: '执行方', key: 'provider', width: 220, render: (_, t) => taskProviderCell(t) },
    { title: '依赖', key: 'deps', width: 150, render: (_, t) => taskDepsCell(t) },
    { title: '用量', key: 'usage', align: 'right', width: 110, render: (_, t) => taskUsageCell(t) }
  ];
  const tasksPanel = (
    <div>
      <Flex justify="space-between" align="baseline" gap={12} wrap style={{ marginBottom: 10 }}>
        <Title level={5} style={{ margin: 0 }}>委派任务</Title>
        <Meta>{runMetaText}</Meta>
      </Flex>
      <Table rowKey="id" columns={taskColumns} dataSource={tasks} pagination={false} size="middle" scroll={{ x: 'max-content' }} />
    </div>
  );

  // ===== Usage tab =====
  const usageColumns = [
    { title: '时间', dataIndex: 'at', key: 'at', width: 100, render: (v) => <Text style={{ whiteSpace: 'nowrap' }}>{v}</Text> },
    {
      title: '任务', key: 'task',
      render: (_, r) => (
        <Flex vertical gap={2}>
          <Link onClick={() => setDrawer({ type: 'record', id: r.id })} style={{ fontWeight: 500 }}>{r.title}</Link>
          <Meta>{TYPE_LABEL[r.type] || r.type}</Meta>
        </Flex>
      )
    },
    { title: '执行方', key: 'provider', width: 150, render: (_, r) => <ProviderCell providerKey={r.provider} /> },
    { title: '模型', key: 'model', width: 170, render: (_, r) => <Text>{modelLabelFor(r)}</Text> },
    { title: 'Tokens', key: 'tokens', align: 'right', width: 90, render: (_, r) => <Text>{num(r.total)}</Text> },
    { title: '耗时', key: 'duration', align: 'right', width: 80, render: (_, r) => <Text>{clock(r.duration)}</Text> },
    { title: '状态', key: 'status', width: 100, render: (_, r) => <StatusTag status={r.status} /> }
  ];
  const usagePanel = (
    <div>
      <Flex justify="space-between" align="baseline" gap={12} wrap style={{ marginBottom: 10 }}>
        <Title level={5} style={{ margin: 0 }}>用量记录</Title>
        <Meta>{usageMetaText}</Meta>
      </Flex>
      <Flex gap={8} wrap align="center" style={{ marginBottom: 10 }}>
        <Input prefix={<SearchOutlined />} allowClear placeholder="搜索任务" aria-label="搜索任务" value={usageQuery} onChange={e => setUsageQuery(e.target.value)} style={{ width: 220 }} />
        <Select value={usageStatus} onChange={setUsageStatus} style={{ width: 130 }} aria-label="按状态筛选" options={[
          { value: 'all', label: '全部状态' }, { value: 'success', label: '成功' }, { value: 'fallback', label: '已用备选' }, { value: 'failed', label: '失败' }
        ]} />
        <Select value={usageProvider} onChange={setUsageProvider} style={{ width: 130 }} aria-label="按提供方筛选" options={[
          { value: 'all', label: '全部提供方' }, { value: 'codex', label: 'Codex' }, { value: 'antigravity', label: 'Antigravity' }, { value: 'pi', label: 'Pi' }
        ]} />
        <div style={{ flex: 1 }} />
        <Button icon={<DownloadOutlined />} onClick={exportCsv}>导出</Button>
      </Flex>
      <Table rowKey="id" columns={usageColumns} dataSource={filteredRecords} pagination={false} size="middle" scroll={{ x: 'max-content' }}
        locale={{ emptyText: (
          <Empty description="没有符合条件的记录">
            <Button size="small" onClick={() => { setUsageQuery(''); setUsageStatus('all'); setUsageProvider('all'); }}>清除筛选</Button>
          </Empty>
        ) }} />
    </div>
  );

  // ===== Drawers =====
  function quotaProgress(b) {
    return (
      <div key={b.label} style={{ marginTop: 10 }}>
        <Flex justify="space-between"><Text type="secondary">{b.label}</Text><Text strong>剩余 {b.remaining}%</Text></Flex>
        <Progress percent={b.remaining} showInfo={false} size="small" strokeColor={b.warn ? token.colorWarning : token.colorPrimary} />
        <Meta>{b.note}</Meta>
      </div>
    );
  }
  function providerDrawerContent(key) {
    const row = modelRows.find(r => r.key === key);
    if (!row) return null;
    const p = PROVIDERS[key];
    const d = PROVIDER_DETAILS[key] || {};
    const label = row.options ? (row.options.find(o => o.value === row.value) || {}).label : row.modelText;
    const modelId = row.options ? <CopyText text={row.value} label="复制模型 ID" /> : <Meta>{row.modelText || '—'}</Meta>;
    return (
      <Flex vertical gap={18}>
        <Descriptions size="small" column={1} bordered items={[
          { key: 'provider', label: '提供方', children: p.name },
          { key: 'model', label: '当前模型', children: label },
          { key: 'modelId', label: '模型 ID', children: modelId },
          { key: 'subagent', label: '子代理', children: d.subagentId ? <CopyText text={d.subagentId} label="复制子代理标识" /> : '—' },
          { key: 'account', label: '账号', children: d.account || '—' }
        ]} />
        <div>
          <Title level={5} style={{ margin: '0 0 6px' }}>剩余订阅额度</Title>
          {d.buckets && d.buckets.length ? (
            <div>
              {d.buckets.map(quotaProgress)}
              {d.quotaSource ? <Meta style={{ display: 'block', marginTop: 8 }}>{d.quotaSource}</Meta> : null}
            </div>
          ) : <PromptBox>{d.note || '本地推理，不占用订阅额度。'}</PromptBox>}
        </div>
        <div>
          <Title level={5} style={{ margin: '0 0 6px' }}>近 7 天用量</Title>
          <Meta>{d.usage || '—'}</Meta>
          {d.note && d.buckets && d.buckets.length ? <Paragraph type="secondary" style={{ fontSize: 12, marginTop: 6, marginBottom: 0 }}>{d.note}</Paragraph> : null}
        </div>
      </Flex>
    );
  }
  function taskDrawerContent(id) {
    const t = taskById(id);
    if (!t) return null;
    const p = t.provider ? PROVIDERS[t.provider] : null;
    const attempts = [];
    if (t.id === 'T-004') {
      attempts.push({ color: 'red', title: '第 1 次尝试 · 首选 Codex 启动失败', desc: 'product-error · 3.1s' });
      attempts.push({ color: 'green', title: '第 2 次尝试 · 备选 Antigravity 完成', desc: '71.3s · 31,204 tokens' });
    } else if (t.status === 'running') {
      attempts.push({ color: 'blue', title: '第 1 次尝试 · Orca 托管 worker 运行中', desc: 'Codex · GPT-6.3 Astra · 超高 · 约 00:42' });
    } else if (t.status === 'pending') {
      attempts.push({ color: 'gray', title: '尚未派发', desc: '等待依赖完成后才可派发' });
    } else if (t.status === 'failed') {
      attempts.push({ color: 'red', title: '第 1 次尝试 · Pi 本地失败', desc: '12.3s · 9,640 tokens · 无有效返回（无备选，不转云）' });
    } else {
      attempts.push({ color: 'green', title: '第 1 次尝试 · ' + (p ? p.name : '子代理') + ' 完成', desc: clock(t.duration) + ' · ' + num(t.tokens) + ' tokens' });
    }
    return (
      <Flex vertical gap={18}>
        <Descriptions size="small" column={1} bordered items={[
          { key: 'status', label: '状态', children: <StatusTag status={t.status} map={TASK_STATUS} /> },
          { key: 'type', label: '类型', children: TYPE_LABEL[t.type] || t.type },
          { key: 'deps', label: '依赖', children: t.deps.length ? t.deps.map(depId => { const dep = taskById(depId); return dep ? dep.title : depId; }).join('、') : '无' },
          { key: 'provider', label: '执行方', children: p ? p.name + (t.backend === 'orca' ? '（Orca 托管）' : '') : '未派发' },
          { key: 'attempts', label: '尝试次数', children: String(t.attempts) },
          { key: 'usage', label: '用量', children: t.tokens != null ? num(t.tokens) + ' tokens · ' + clock(t.duration) : '—' },
          { key: 'id', label: '任务 ID', children: <CopyText text={t.id} label="复制任务 ID" /> }
        ]} />
        <div>
          <Title level={5} style={{ margin: '0 0 8px' }}>尝试记录</Title>
          <Timeline items={attempts.map((a, i) => ({ key: i, color: a.color, children: <Flex vertical gap={2}><Text>{a.title}</Text><Meta>{a.desc}</Meta></Flex> }))} />
        </div>
        <div>
          <Title level={5} style={{ margin: '0 0 6px' }}>说明</Title>
          <PromptBox>{t.summary}</PromptBox>
        </div>
        {t.recordId && (
          <Space wrap>
            <Button onClick={() => { setDrawer({ type: 'record', id: t.recordId }); changeTab('usage'); }}>查看用量记录</Button>
          </Space>
        )}
      </Flex>
    );
  }
  function recordDrawerContent(id) {
    const r = RECORDS.find(x => x.id === id);
    if (!r) return null;
    const p = PROVIDERS[r.provider];
    const attempts = [];
    if (r.status === 'fallback') {
      attempts.push({ color: 'red', title: '首选 Codex 启动失败', desc: 'product-error · 3.1s' });
      attempts.push({ color: 'orange', title: '启用备选 Antigravity', desc: '自动启动' });
    }
    if (r.status === 'failed') {
      attempts.push({ color: 'red', title: '子代理结束但没有有效返回', desc: r.note || 'invalid-result' });
    } else {
      attempts.push({ color: 'green', title: '子代理完成', desc: clock(r.duration) + ' · ' + num(r.total) + ' tokens' });
      attempts.push({ color: 'blue', title: '完成通知回到父会话', desc: '主 Agent 核实后整合；用量写入记录' });
    }
    const taskExists = tasks.some(t => t.id === r.task);
    return (
      <Flex vertical gap={18}>
        <Descriptions size="small" column={1} bordered items={[
          { key: 'task', label: '任务', children: r.title },
          { key: 'type', label: '类型', children: TYPE_LABEL[r.type] || r.type },
          { key: 'provider', label: '执行方', children: p.name },
          { key: 'model', label: '模型', children: modelLabelFor(r) },
          { key: 'chain', label: '路由', children: r.chain },
          { key: 'status', label: '状态', children: <StatusTag status={r.status} /> },
          { key: 'taskId', label: '任务 ID', children: <CopyText text={r.task} label="复制任务 ID" /> },
          { key: 'recordId', label: '记录 ID', children: <CopyText text={r.id} label="复制记录 ID" /> },
          { key: 'child', label: '子代理标识', children: <CopyText text={r.child} label="复制子代理标识" /> }
        ]} />
        <div>
          <Title level={5} style={{ margin: '0 0 6px' }}>用量</Title>
          <Descriptions size="small" column={1} bordered items={[
            { key: 'total', label: '总 tokens', children: num(r.total) },
            { key: 'input', label: '输入', children: num(r.input) },
            { key: 'cached', label: '缓存读取', children: num(r.cached) },
            { key: 'output', label: '输出', children: num(r.output) },
            { key: 'reasoning', label: '推理 / 思考', children: r.reasoning ? num(r.reasoning) : '—' },
            { key: 'context', label: '上下文窗口', children: r.context ? num(r.context) : '—' }
          ]} />
        </div>
        <div>
          <Title level={5} style={{ margin: '0 0 6px' }}>额度快照（运行时）</Title>
          <PromptBox>{r.quota}</PromptBox>
        </div>
        <div>
          <Title level={5} style={{ margin: '0 0 8px' }}>流程</Title>
          <Timeline items={attempts.map((a, i) => ({ key: i, color: a.color, children: <Flex vertical gap={2}><Text>{a.title}</Text><Meta>{a.desc}</Meta></Flex> }))} />
        </div>
        <div>
          <Title level={5} style={{ margin: '0 0 6px' }}>任务说明</Title>
          <PromptBox>{r.prompt}</PromptBox>
        </div>
        {taskExists && (
          <Space wrap>
            <Button onClick={() => { setDrawer({ type: 'task', id: r.task }); changeTab('tasks'); }}>查看所属任务</Button>
          </Space>
        )}
      </Flex>
    );
  }
  function onboardDrawerContent() {
    return (
      <Flex vertical gap={18}>
        <div>
          <Title level={5} style={{ margin: '0 0 6px' }}>已安装可用</Title>
          <Meta>ZCode 已安装，可在路由规则的首选 / 备选中直接选择。</Meta>
        </div>
        <div>
          <Title level={5} style={{ margin: '0 0 8px' }}>安装子代理插件</Title>
          <Steps direction="vertical" size="small" current={-1} items={[
            { title: '在插件管理中安装并启用提供子代理的 DSH 插件' },
            { title: '插件注册提供方后，它会出现在规则的首选 / 备选选项中' },
            { title: '回到本页配置模型与额度来源' }
          ]} />
        </div>
        <div>
          <Title level={5} style={{ margin: '0 0 6px' }}>接入 Orca 托管（可选）</Title>
          <Meta>可复用 Orca 已登录的账号与模型目录。当前 Orca 快照中 Claude 未登录（API key 计费）、Grok 未登录。</Meta>
        </div>
      </Flex>
    );
  }
  let drawerTitle = '';
  let drawerSub = '';
  let drawerBody = null;
  if (drawer) {
    if (drawer.type === 'provider') {
      const p = PROVIDERS[drawer.key];
      drawerTitle = (p ? p.name : drawer.key) + ' · 额度详情';
      drawerSub = '模型与剩余订阅额度';
      drawerBody = providerDrawerContent(drawer.key);
    } else if (drawer.type === 'task') {
      const t = taskById(drawer.id);
      drawerTitle = t ? t.title : '任务详情';
      drawerSub = t ? (TYPE_LABEL[t.type] || t.type) + (t.provider && PROVIDERS[t.provider] ? ' · ' + PROVIDERS[t.provider].name : '') : '';
      drawerBody = taskDrawerContent(drawer.id);
    } else if (drawer.type === 'record') {
      const r = RECORDS.find(x => x.id === drawer.id);
      drawerTitle = r ? r.title : '记录详情';
      drawerSub = r ? r.at + ' · ' + (STATUS[r.status] ? STATUS[r.status].label : r.status) : '';
      drawerBody = recordDrawerContent(drawer.id);
    } else if (drawer.type === 'onboard') {
      drawerTitle = '接入更多子代理';
      drawerSub = '可用方式与当前状态';
      drawerBody = onboardDrawerContent();
    }
  }

  const tabItems = [
    { key: 'routing', label: '路由', children: routingPanel },
    { key: 'models', label: '模型与额度', children: modelsPanel },
    { key: 'tasks', label: '任务', children: tasksPanel },
    { key: 'usage', label: '用量记录', children: usagePanel }
  ];

  return (
    <div style={{ minHeight: '100vh', background: token.colorBgLayout, color: token.colorText }}>
      <div style={{ maxWidth: 1080, margin: '0 auto', padding: '28px 32px 64px' }}>
        <Flex justify="space-between" align="flex-start" gap={16} wrap>
          <div>
            <Title level={4} style={{ margin: 0 }}>委派路由</Title>
            <Text type="secondary" style={{ display: 'block', marginTop: 4, fontSize: 13 }}>主 Agent 的 delegate 工具按任务类型选择子代理。</Text>
          </div>
          <Space align="center">
            <Text type="secondary" style={{ fontSize: 12 }}>{dirty ? '有未保存更改' : saved ? '已保存' : ''}</Text>
            <Button type="primary" disabled={!dirty} loading={saving} onClick={handleSave}>保存更改</Button>
          </Space>
        </Flex>
        <Tabs activeKey={activeTab} onChange={changeTab} items={tabItems} style={{ marginTop: 16 }} />
      </div>
      <Drawer
        open={!!drawer}
        onClose={() => setDrawer(null)}
        width={480}
        title={
          <Flex vertical gap={2}>
            <span style={{ fontSize: 16, fontWeight: 600 }}>{drawerTitle}</span>
            <Meta>{drawerSub}</Meta>
          </Flex>
        }
      >
        {drawerBody}
      </Drawer>
    </div>
  );
}

function Root() {
  const dark = useMemo(() => new URLSearchParams(window.location.search).get('theme') === 'dark', []);
  const themeConfig = useMemo(() => ({
    algorithm: dark ? theme.darkAlgorithm : theme.defaultAlgorithm,
    token: {
      colorPrimary: '#3449c9',
      colorLink: '#3449c9',
      colorSuccess: '#146c37',
      colorWarning: '#b45309',
      colorError: '#b42318',
      fontSize: 14,
      borderRadius: 6,
      controlHeight: 32,
      fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Helvetica Neue", Arial, sans-serif'
    },
    components: {
      Table: { cellPaddingBlock: 10, cellPaddingInline: 12 }
    }
  }), [dark]);
  return (
    <ConfigProvider locale={zhCN} theme={themeConfig}>
      <AntApp>
        <Page />
      </AntApp>
    </ConfigProvider>
  );
}

createRoot(document.getElementById('root')).render(<Root />);
