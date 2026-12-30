import React from 'react';
import { BundleSettingsRoot } from './ui.jsx';
export default {
  inject: ['slots'],
  apply(ctx) {
    if (ctx.slots !== undefined) {
      ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({
        name: 'plugins.bundle.config',
        key: 'dsh-subagent-router',
      }, BundleSettingsRoot));
    }
  },
};
