import React, { useEffect, useState } from 'react';
import { Button, Card, Space, Tag, Typography } from 'antd';

const { Text } = Typography;

const STATUS_COLOR = {
  suite: 'blue',
  external: 'purple',
  none: 'default',
};

function stateLabel(provider) {
  if (!provider.enabled) return provider.registered ? '外部已注册' : '未启用';
  if (provider.issue) return provider.issue;
  if (!provider.registered) return '未注册';
  if (!provider.compatible) return '不兼容';
  return '可用';
}

export function ProviderHealthPanel() {
  const [state, setState] = useState(null);
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let active = true;
    const load = () => {
      fetch('/api/subagent-suite/state', { headers: { accept: 'application/json' } })
        .then((response) => response.ok ? response.json() : Promise.reject(new Error('HTTP ' + response.status)))
        .then((value) => { if (!active) return; setState(value); setError(''); })
        .catch((cause) => { if (!active) return; setError(cause && cause.message ? cause.message : String(cause)); });
    };
    load();
    const timer = setInterval(load, 5000);
    return () => { active = false; clearInterval(timer); };
  }, [tick]);

  const providers = state && Array.isArray(state.providers) ? state.providers : [];

  return (
    <Card
      size="small"
      title="Agent Suite · Provider 状态"
      extra={<Button size="small" onClick={() => setTick((value) => value + 1)}>刷新</Button>}
      style={{ marginBottom: 16 }}
    >
      {error !== '' ? <Text type="danger">无法读取 Suite 状态：{error}</Text> : null}
      {state ? (
        <Space direction="vertical" size={6} style={{ width: '100%' }}>
          {providers.map((provider) => (
            <Space key={provider.id} wrap size={8}>
              <Text strong>{provider.label}</Text>
              <Tag color={provider.enabled ? 'processing' : 'default'}>{provider.enabled ? '已启用' : '未启用'}</Tag>
              <Tag color={provider.compatible ? 'success' : 'default'}>{provider.compatible ? '兼容' : '不可调用'}</Tag>
              <Tag color={STATUS_COLOR[provider.source] || 'default'}>{provider.source === 'suite' ? 'Suite 管理' : provider.source === 'external' ? '外部 Provider' : '未注册'}</Tag>
              <Text type="secondary">providerName: {provider.providerName}</Text>
              <Text type="secondary">{stateLabel(provider)}</Text>
            </Space>
          ))}
          <Text type="secondary">
            Router: {state.router && state.router.active ? 'Suite 管理（delegate 可用）' : '未激活'} · 模式 {state.router && state.router.mode}
            {state.router && state.router.issue ? ' · ' + state.router.issue : ''}
          </Text>
          <Text type="secondary">Provider 默认关闭；请在 profile 的 cordis.patch.yml 中为 subagent-suite 行配置 providers[id].enabled: true 后重启。</Text>
        </Space>
      ) : (error === '' ? <Text type="secondary">正在加载状态…</Text> : null)}
    </Card>
  );
}
