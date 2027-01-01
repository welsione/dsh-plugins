import React from 'react';
import { BundleSettingsRoot } from './ui.jsx';
import { ProviderHealthPanel } from './providers.jsx';

function SuiteSettingsRoot() {
  return (
    <>
      <ProviderHealthPanel />
      <BundleSettingsRoot />
    </>
  );
}

export default {
  inject: ['slots'],
  apply(ctx) {
    if (ctx.slots !== undefined) {
      ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({
        name: 'plugins.bundle.config',
        key: 'dsh-subagent-suite',
      }, SuiteSettingsRoot));
    }
  },
};
