'use strict';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deploymentMode, setup } from '../index.mjs';

test('host mode is reported as host, not as a failure', () => {
  const mode = deploymentMode({ env: {} });
  assert.equal(mode.mode, 'host');
  assert.equal(mode.perBotIdentity, false);
  assert.match(mode.reason, /host install/);
});

test('container mode reads the pool configuration', () => {
  const mode = deploymentMode({ env: { KIKX_USER_ACCOUNTS_HOMES_ROOT: '/home/bots', KIKX_USER_ACCOUNTS_UID_BASE: '3000', KIKX_USER_ACCOUNTS_UID_COUNT: '8' } });
  assert.equal(mode.mode, 'container');
  assert.equal(mode.uidBase, 3000);
  assert.equal(mode.uidCount, 8);
});

test('setup registers the disk tool and declares the mode it found', async () => {
  const registered = [];
  const provide = (factory) => factory({ registry: { registerTool: (name) => registered.push(name) }, readConfig: async () => null });
  const result = await setup(provide);
  assert.deepEqual(registered, ['kikx:user-accounts-disk']);
  assert.equal(typeof result.mode, 'object');
});
