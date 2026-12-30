import React, { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';

/** Session panel activity id and the keyed icon slot key. */
export const RUNS_ACTIVITY_ID = 'dsh-subagent-router.runs';

const DONE_TTL_MS = 8000;
const FAILED_TTL_MS = 20000;

/** Compact elapsed clock: mm:ss under one hour, otherwise h:mm:ss. */
export function formatElapsed(ms) {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) return '00:00';
  const total = Math.floor(ms / 1000);
  const seconds = total % 60;
  const minutes = Math.floor(total / 60) % 60;
  const hours = Math.floor(total / 3600);
  const pad = (value) => String(value).padStart(2, '0');
  return hours > 0 ? hours + ':' + pad(minutes) + ':' + pad(seconds) : pad(minutes) + ':' + pad(seconds);
}

/** Runs visible in the composer dock: live runs plus briefly retained outcomes. */
export function selectDockRuns(runs, now) {
  if (!Array.isArray(runs)) return [];
  const visible = [];
  for (const run of runs) {
    if (run === null || typeof run !== 'object' || typeof run.id !== 'string') continue;
    if (run.status === 'running') { visible.push(run); continue; }
    const ended = typeof run.endedAt === 'number' ? run.endedAt : run.startedAt;
    const ttl = run.status === 'done' ? DONE_TTL_MS : FAILED_TTL_MS;
    if (typeof ended === 'number' && now - ended <= ttl) visible.push(run);
  }
  visible.sort((left, right) => {
    const leftRunning = left.status === 'running';
    const rightRunning = right.status === 'running';
    if (leftRunning !== rightRunning) return leftRunning ? -1 : 1;
    return (right.startedAt ?? 0) - (left.startedAt ?? 0);
  });
  return visible;
}

function statusLabel(status, stale, t) {
  if (stale && status === 'running') return t('runs.stale');
  if (status === 'running') return t('runs.running');
  if (status === 'done') return t('runs.done');
  if (status === 'canceled') return t('runs.canceled');
  if (status === 'failed') return t('runs.failed');
  return t('runs.genericTask');
}

function statusColor(status, stale) {
  if (stale && status === 'running') return 'var(--dsw-alias-label-secondary, rgba(128,128,128,0.9))';
  if (status === 'running') return 'var(--dsw-alias-brand-primary, #4f7cff)';
  if (status === 'failed') return 'var(--dsw-alias-label-primary, currentColor)';
  return 'var(--dsw-alias-label-secondary, rgba(128,128,128,0.9))';
}

function StatusGlyph({ status, stale }) {
  const color = statusColor(status, stale);
  if (status === 'running' && !stale) {
    return (
      <svg width="12" height="12" viewBox="0 0 16 16" aria-hidden="true" style={{ display: 'block', flex: 'none', color }}>
        <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeOpacity="0.3" strokeWidth="2" />
        <path d="M8 2a6 6 0 0 1 6 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <animateTransform attributeName="transform" type="rotate" from="0 8 8" to="360 8 8" dur="1s" repeatCount="indefinite" />
        </path>
      </svg>
    );
  }
  if (status === 'done') {
    return (
      <svg width="12" height="12" viewBox="0 0 16 16" aria-hidden="true" style={{ display: 'block', flex: 'none', color }}>
        <path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  if (status === 'failed' || status === 'canceled') {
    return (
      <svg width="12" height="12" viewBox="0 0 16 16" aria-hidden="true" style={{ display: 'block', flex: 'none', color }}>
        <circle cx="8" cy="8" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <path d="M8 5v3.6M8 10.9v.1" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg width="12" height="12" viewBox="0 0 16 16" aria-hidden="true" style={{ display: 'block', flex: 'none', color }}>
      <circle cx="8" cy="8" r="4" fill="currentColor" />
    </svg>
  );
}

function ProviderMark({ run, faces }) {
  const key = run.agentId || run.providerName || run.provider;
  const face = key === undefined || faces === undefined ? undefined : faces.get(key);
  if (face !== undefined && typeof face.icon === 'function') {
    const Icon = face.icon;
    return <Icon size={14} />;
  }
  const label = run.providerLabel || run.provider || '?';
  return (
    <span
      aria-hidden="true"
      style={{
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        width: 14, height: 14, borderRadius: 4, flex: 'none',
        fontSize: 9, fontWeight: 600,
        color: 'var(--dsw-alias-label-secondary, rgba(128,128,128,0.9))',
        background: 'var(--dsw-alias-bg-layer-1, rgba(128,128,128,0.12))',
      }}
    >{String(label).slice(0, 1).toUpperCase()}</span>
  );
}

function runTitle(run, t) {
  return typeof run.title === 'string' && run.title.trim() !== '' ? run.title : t('runs.genericTask');
}

function runDuration(run, now) {
  if (typeof run.startedAt !== 'number') return 0;
  const end = run.status === 'running' ? now : (typeof run.endedAt === 'number' ? run.endedAt : now);
  return Math.max(0, end - run.startedAt);
}

function RunRow({ run, t, faces, now, stale }) {
  const title = runTitle(run, t);
  const providerLabel = run.providerLabel || run.provider || '';
  const label = statusLabel(run.status, stale, t);
  const duration = formatElapsed(runDuration(run, now));
  return (
    <div role="listitem" aria-label={[providerLabel, title, label].filter(Boolean).join(' · ')} style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
      <span style={{ display: 'inline-flex', flex: 'none' }}><StatusGlyph status={run.status} stale={stale} /></span>
      <ProviderMark run={run} faces={faces} />
      <span style={{ flexShrink: 0, fontWeight: 500 }}>{providerLabel}</span>
      <span style={{ minWidth: 0, flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{title}</span>
      {run.status !== 'running' && (
        <span style={{ flexShrink: 0, color: 'var(--dsw-alias-label-secondary, rgba(128,128,128,0.9))' }}>{label}</span>
      )}
      <span aria-hidden="true" style={{ flexShrink: 0, fontVariantNumeric: 'tabular-nums', color: 'var(--dsw-alias-label-secondary, rgba(128,128,128,0.9))' }}>{duration}</span>
    </div>
  );
}

function useLocaleRevision(locale) {
  const subscribe = useCallback((listener) => {
    if (locale === undefined || typeof locale.subscribe !== 'function') return () => {};
    return locale.subscribe(listener);
  }, [locale]);
  const getSnapshot = useCallback(() => {
    if (locale === undefined || typeof locale.getSnapshot !== 'function') return 0;
    try { return locale.getSnapshot()?.revision ?? 0; } catch (error) { return 0; }
  }, [locale]);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/** Create the conversation.input.dock component reading the shared run store. */
export function createRunDock({ runStore, t, faces, locale }) {
  function RunDock(props) {
    const sessionId = props.sessionId;
    const translate = typeof props.t === 'function' ? props.t : t;
    useLocaleRevision(locale);
    const source = useMemo(() => runStore.observe(sessionId), [runStore, sessionId]);
    const snapshot = useSyncExternalStore(source.subscribe, source.getSnapshot, source.getSnapshot);
    const useProjection = typeof props.useProjection === 'function' ? props.useProjection : undefined;
    const catalog = useProjection === undefined ? undefined : useProjection('subagentCatalog');
    useEffect(() => { runStore.refreshNow(sessionId); }, [runStore, sessionId, catalog]);
    const [expanded, setExpanded] = useState(false);
    const [now, setNow] = useState(() => Date.now());
    const needsTick = snapshot.runs.some((run) => {
      if (run.status === 'running') return true;
      const ended = typeof run.endedAt === 'number' ? run.endedAt : run.startedAt;
      return typeof ended === 'number' && now - ended <= FAILED_TTL_MS;
    });
    useEffect(() => {
      if (!needsTick) return undefined;
      const timer = setInterval(() => { setNow(Date.now()); }, 1000);
      return () => { clearInterval(timer); };
    }, [needsTick]);
    useEffect(() => { setExpanded(false); }, [sessionId]);
    const visible = useMemo(() => selectDockRuns(snapshot.runs, now), [snapshot.runs, now]);
    if (visible.length === 0) return null;
    const running = visible.filter((run) => run.status === 'running');
    const stale = snapshot.stale === true;
    const multi = visible.length > 1;
    const summary = running.length > 0
      ? translate('runs.summaryRunning', { count: visible.length })
      : translate('runs.summarySettled', { count: visible.length });
    const maxElapsed = formatElapsed(visible.reduce((max, run) => Math.max(max, runDuration(run, now)), 0));
    const containerStyle = {
      display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0, boxSizing: 'border-box',
      padding: '6px 10px', marginBottom: 6,
      border: '1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.25))',
      borderRadius: 'var(--dsw-radius-md, 8px)',
      background: 'var(--dsw-alias-bg-layer-1, transparent)',
      color: 'var(--dsw-alias-label-primary, currentColor)',
      fontSize: 12, lineHeight: '18px',
    };
    const summaryStyle = {
      display: 'flex', alignItems: 'center', gap: 7, width: '100%', minWidth: 0,
      padding: 0, border: 0, background: 'transparent', color: 'inherit', font: 'inherit',
      cursor: 'pointer', textAlign: 'left',
    };
    const rows = expanded ? visible : visible.slice(0, 1);
    const showSummary = multi;
    return (
      <div style={containerStyle} data-subagent-router-runs="" role="status" aria-live="off">
        {showSummary ? (
          <button
            type="button"
            style={summaryStyle}
            aria-expanded={expanded}
            aria-label={expanded ? translate('runs.collapse') : translate('runs.expand')}
            onClick={() => { setExpanded((value) => !value); }}
          >
            <StatusGlyph status={running.length > 0 ? 'running' : visible[0].status} stale={stale} />
            <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 500 }}>{summary}</span>
            {stale && <span style={{ flexShrink: 0, color: 'var(--dsw-alias-label-secondary, rgba(128,128,128,0.9))' }}>{translate('runs.stale')}</span>}
            <span aria-hidden="true" style={{ flexShrink: 0, fontVariantNumeric: 'tabular-nums', color: 'var(--dsw-alias-label-secondary, rgba(128,128,128,0.9))' }}>{maxElapsed}</span>
            <svg width="12" height="12" viewBox="0 0 16 16" aria-hidden="true" style={{ flex: 'none', transform: expanded ? 'rotate(180deg)' : 'none', color: 'var(--dsw-alias-label-secondary, rgba(128,128,128,0.9))' }}>
              <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        ) : null}
        {(!showSummary || expanded) ? (
          <div role="list" aria-label={translate('runs.activityTitle')} style={{ display: 'flex', flexDirection: 'column', gap: 4, ...(expanded ? { maxHeight: 128, overflowY: 'auto' } : {}) }}>
            {rows.map((run) => (
              <RunRow key={run.id} run={run} t={translate} faces={faces} now={now} stale={stale} />
            ))}
          </div>
        ) : null}
      </div>
    );
  }
  RunDock.displayName = 'SubagentRouterRunDock';
  return RunDock;
}

function slotLabel(slot, t) {
  if (slot === 'command') return t('runs.slotCommand');
  if (slot === 'backup') return t('runs.slotBackup');
  if (slot === 'primary') return t('runs.slotPrimary');
  return '';
}

function toActivityItem(run, stale, t) {
  const running = run.status === 'running';
  const staleRunning = stale && running;
  const status = staleRunning ? 'inactive' : run.status;
  const providerLabel = run.providerLabel || run.provider || t('runs.genericTask');
  const title = runTitle(run, t);
  const label = statusLabel(run.status, stale, t);
  const description = [];
  if (typeof run.typeLabel === 'string' && run.typeLabel !== '') description.push(run.typeLabel);
  else if (typeof run.type === 'string' && run.type !== '' && run.type !== 'command') description.push(run.type);
  if (typeof run.model === 'string' && run.model !== '') description.push(t('runs.modelLine', { value: run.model }));
  if (typeof run.childName === 'string' && run.childName !== '') description.push(t('runs.childLine', { value: run.childName }));
  if (typeof run.slot === 'string' && run.slot !== '') {
    const slot = slotLabel(run.slot, t);
    if (slot !== '') description.push(slot);
  }
  if (run.origin === 'native') description.push(t('runs.native'));
  if (typeof run.stopReason === 'string' && run.stopReason !== '' && run.stopReason !== 'completed') {
    description.push(t('runs.reasonLine', { value: run.stopReason }));
  }
  if (staleRunning) description.push(t('runs.stale'));
  return {
    id: run.id,
    status,
    text: title,
    time: running ? (staleRunning ? null : run.startedAt) : (typeof run.endedAt === 'number' ? run.endedAt : run.startedAt),
    details: {
      title,
      statusText: providerLabel + ' · ' + label,
      ...(description.length > 0 ? { description } : {}),
      ...(typeof run.startedAt === 'number' && typeof run.endedAt === 'number'
        ? { usage: { durationMs: Math.max(0, run.endedAt - run.startedAt) } }
        : {}),
    },
  };
}

/** Build the session panel activity observer over the shared run store. */
export function createRunActivity({ runStore, t, locale }) {
  return {
    id: RUNS_ACTIVITY_ID,
    title: () => t('runs.activityTitle'),
    order: 210,
    showOnIsland: true,
    observe(sessionId) {
      const source = runStore.observe(sessionId);
      let cachedSource;
      let cachedRevision;
      let cached = [];
      const readRevision = () => {
        if (locale === undefined || typeof locale.getSnapshot !== 'function') return 0;
        try { return locale.getSnapshot()?.revision ?? 0; } catch (error) { return 0; }
      };
      const read = () => {
        const snapshot = source.getSnapshot();
        const revision = readRevision();
        if (snapshot === cachedSource && revision === cachedRevision) return cached;
        cachedSource = snapshot;
        cachedRevision = revision;
        cached = snapshot.runs.map((run) => toActivityItem(run, snapshot.stale === true, t));
        return cached;
      };
      return {
        getSnapshot: read,
        subscribe(listener) {
          const offs = [source.subscribe(listener)];
          if (locale !== undefined && typeof locale.subscribe === 'function') offs.push(locale.subscribe(listener));
          return () => {
            for (const off of offs) {
              try { if (typeof off === 'function') off(); } catch (error) { /* auxiliary */ }
            }
          };
        },
      };
    },
  };
}

/** Decorative 16px glyph for the session island's keyed icon slot. */
export function RunsActivityIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true" style={{ display: 'block' }}>
      <circle cx="3" cy="8" r="1.6" fill="currentColor" />
      <circle cx="8" cy="4" r="1.6" fill="currentColor" />
      <circle cx="8" cy="12" r="1.6" fill="currentColor" />
      <path d="M4.2 7.2l2.6-2.4M4.2 8.8l2.6 2.4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  );
}
