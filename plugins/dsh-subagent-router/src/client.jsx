import React from 'react';
import { BundleSettingsRoot } from './ui.jsx';
import codexMark from '../assets/codex-mark.svg';
import antigravitySymbol from '../assets/antigravity-symbol-full-color.svg';
import piLogo from '../assets/pi-logo.svg';
import zcodeAppIcon from '../assets/zcode-app-icon.png';
import { createRunStore } from './run-store.js';
import { RUN_LOCALES } from './run-locales.js';
import {
  RUNS_ACTIVITY_ID, RunsActivityIcon, createRunActivity, createRunDock,
} from './status.jsx';

const NS = 'subagent-router';
const LOCALES = {
  zh: {
    'codex.label': 'Codex 子代理',
    'codex.description': '显式把任务交给 Codex 子代理执行',
    'antigravity.label': 'Antigravity 子代理',
    'antigravity.description': '显式把任务交给 Antigravity 子代理执行',
    'zcode.label': 'ZCode 子代理',
    'zcode.description': '显式把任务交给 ZCode 子代理执行',
    'pi.label': 'Pi 子代理',
    'pi.description': '显式把任务交给 Pi 子代理执行',
    ...RUN_LOCALES.zh,
  },
  en: {
    'codex.label': 'Codex subagent',
    'codex.description': 'Explicitly start the Codex subagent with a task',
    'antigravity.label': 'Antigravity subagent',
    'antigravity.description': 'Explicitly start the Antigravity subagent with a task',
    'zcode.label': 'ZCode subagent',
    'zcode.description': 'Explicitly start the ZCode subagent with a task',
    'pi.label': 'Pi subagent',
    'pi.description': 'Explicitly start the Pi subagent with a task',
    ...RUN_LOCALES.en,
  },
};

function makeImageIcon(src, radius) {
  return function BrandIcon(props) {
    const size = props?.size ?? 14;
    return (
      <img
        src={src}
        width={size}
        height={size}
        alt=""
        draggable={false}
        style={{ display: 'block', borderRadius: radius }}
      />
    );
  };
}

const CodexIcon = makeImageIcon(codexMark, undefined);
const AntigravityIcon = makeImageIcon(antigravitySymbol, undefined);
const ZCodeIcon = makeImageIcon(zcodeAppIcon, '22%');
const PiIcon = makeImageIcon(piLogo, undefined);

const FACES = new Map([
  ['codex', { label: 'codex.label', description: 'codex.description', icon: CodexIcon }],
  ['antigravity', { label: 'antigravity.label', description: 'antigravity.description', icon: AntigravityIcon }],
  ['zcode', { label: 'zcode.label', description: 'zcode.description', icon: ZCodeIcon }],
  ['pi', { label: 'pi.label', description: 'pi.description', icon: PiIcon }],
]);

const STATE_KEY = '__dsh_subagent_commands_faces__';
function faceState() {
  let state = globalThis[STATE_KEY];
  if (state === undefined) {
    state = { commandUi: undefined, base: undefined, wrapper: undefined, installed: false, owner: undefined, faces: undefined, t: undefined };
    globalThis[STATE_KEY] = state;
  }
  return state;
}

function decorateRows(rows, state) {
  if (!Array.isArray(rows)) return rows;
  let changed = false;
  const decorated = rows.map((row) => {
    const face = row && state.faces.get(row.name);
    if (face === undefined) return row;
    changed = true;
    return { ...row, label: state.t(face.label), description: state.t(face.description), icon: face.icon };
  });
  return changed ? decorated : rows;
}

function installCommandFaces(ctx, t) {
  const commandUi = ctx.commandUi;
  if (commandUi === undefined || typeof commandUi.candidates !== 'function') return;
  const state = faceState();
  const token = {};
  const base = state.installed && state.commandUi === commandUi && state.wrapper !== undefined
    ? state.base
    : commandUi.candidates;
  state.commandUi = commandUi;
  state.base = base;
  state.owner = token;
  state.faces = FACES;
  state.t = t;
  if (!state.installed || commandUi.candidates !== state.wrapper) {
    const wrapped = async function candidates(session, request) {
      const rows = await state.base.call(this, session, request);
      return decorateRows(rows, state);
    };
    state.wrapper = wrapped;
    state.installed = true;
    commandUi.candidates = wrapped;
  }
  ctx.effect(() => () => {
    if (state.owner !== token) return;
    state.owner = undefined;
    if (state.commandUi === commandUi && commandUi.candidates === state.wrapper) {
      commandUi.candidates = state.base;
      state.installed = false;
      state.wrapper = undefined;
    }
  }, 'subagent-router: candidate faces');
}

export default {
  inject: ['commandUi', 'locale', 'slots'],
  apply(ctx) {
    let t = (key) => key;
    if (ctx.locale !== undefined && typeof ctx.locale.register === 'function') {
      ctx.effect(() => ctx.locale.register(NS, LOCALES), 'subagent-router: dictionaries');
      try {
        const bound = ctx.locale.bind(NS);
        if (typeof bound === 'function') t = bound;
      } catch (e) { /* keep key fallback */ }
    }
    const runStore = createRunStore();
    if (typeof ctx.effect === 'function') {
      ctx.effect(() => () => {
        try { runStore.dispose(); } catch (error) { /* auxiliary */ }
      }, 'subagent-router: run store');
    }
    if (ctx.slots !== undefined) {
      // 插件详情 →「设置」：只作为 bundle 自己的配置页提供，
      // 不再占用 DSH 全局设置导航。
      ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({
        name: 'plugins.bundle.config',
        key: 'dsh-subagent-router',
      }, BundleSettingsRoot));
      ctx.slots.inject('conversation.input.dock', () => ctx.slots.register({
        name: 'conversation.input.dock',
        id: RUNS_ACTIVITY_ID,
        order: 20,
        locale: NS,
      }, createRunDock({ runStore, t, faces: FACES, locale: ctx.locale })));
      ctx.slots.inject('conversation.session.panel.activity.icon', () => ctx.slots.register({
        name: 'conversation.session.panel.activity.icon',
        key: RUNS_ACTIVITY_ID,
      }, RunsActivityIcon));
    }
    if (typeof ctx.inject === 'function') {
      ctx.inject(['sessionPanelActivities'], (scope) => {
        if (scope?.sessionPanelActivities?.register === undefined) return;
        const activity = createRunActivity({ runStore, t, locale: ctx.locale });
        if (typeof scope.effect === 'function') {
          scope.effect(() => scope.sessionPanelActivities.register(activity), 'subagent-router: run activity');
        } else {
          scope.sessionPanelActivities.register(activity);
        }
      });
    }
    installCommandFaces(ctx, t);
  },
};
