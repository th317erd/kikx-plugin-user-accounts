'use strict';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deploymentMode, lifecycleHooks, lastBootResult, setup } from '../index.mjs';
import { HomeConflictError, PoolExhaustedError } from '../lib/uid-pool.mjs';

const CONTAINER = { mode: 'container', homesRoot: '/home/bots', uidBase: 2001, uidCount: 4, perBotIdentity: true };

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

test('setup registers BOTH the disk tool and the status tool', async () => {
  const registered = [];
  const provide = (factory) => factory({ registry: { registerTool: (name) => registered.push(name) }, readConfig: async () => null });
  const result = await setup(provide);
  assert.deepEqual(registered, ['kikx:user-accounts-disk', 'kikx:user-accounts-status']);
  assert.equal(typeof result.mode, 'object');
  assert.deepEqual(result.tools, ['kikx:user-accounts-disk', 'kikx:user-accounts-status']);
});

// --- the boot hook (work order item 6: "a boot hook that assigns and provisions") ---

test('the boot hook exists as onInit, the loader lifecycle name', () => {
  const hooks = lifecycleHooks({ mode: { mode: 'host', reason: 'test host install', perBotIdentity: false } });
  assert.equal(typeof hooks.onInit, 'function');
});

test('in host mode onInit assigns nothing and says so instead of inventing an account', async () => {
  const hooks = lifecycleHooks({ mode: { mode: 'host', reason: 'host install: nothing to do', perBotIdentity: false } });
  const result = await hooks.onInit();
  assert.equal(result.ok, true);
  assert.equal(result.assigned, false);
  assert.equal(result.mode, 'host');
  assert.match(result.note, /host install/);
  assert.equal(result.accountName, undefined);
});

test('in container mode onInit assigns a uid and provisions the home', async () => {
  const calls = [];
  const dependencies = {
    allocateUidImpl: async ({ root, botID, base, size }) => {
      calls.push({ step: 'allocate', root, botID, base, size });
      return { uid: 2001, name: 'babc123', home: `${root}/babc123`, existing: false };
    },
    provisionHomeImpl: async ({ home, botID, uid, hosts }) => {
      calls.push({ step: 'provision', home, botID, uid, hosts });
      return { home, botID, uid, hosts: hosts.length };
    },
  };
  const hooks = lifecycleHooks({ mode: CONTAINER, env: { KIKX_BOT_ID: 'bot-a' }, hosts: ['box'], dependencies });
  const result = await hooks.onInit();

  assert.equal(result.ok, true);
  assert.equal(result.assigned, true);
  assert.equal(result.uid, 2001);
  assert.equal(result.accountName, 'babc123');
  assert.equal(result.home, '/home/bots/babc123');
  assert.deepEqual(calls.map((c) => c.step), ['allocate', 'provision'], 'assign before provisioning');
  assert.equal(calls[0].root, '/home/bots');
  assert.equal(calls[0].base, 2001);
  assert.equal(calls[0].size, 4);
  assert.deepEqual(lastBootResult(), result, 'the last boot result is readable afterwards');
});

test('a second boot hook run does not move an already-assigned bot', async () => {
  const dependencies = {
    allocateUidImpl: async ({ root }) => ({ uid: 2003, name: 'bzzz', home: `${root}/bzzz`, existing: true }),
    provisionHomeImpl: async ({ home, botID, uid }) => ({ home, botID, uid, hosts: 0 }),
  };
  const result = await lifecycleHooks({ mode: CONTAINER, env: { KIKX_BOT_ID: 'bot-a' }, dependencies }).onInit();
  assert.equal(result.uid, 2003);
  assert.equal(result.existing, true);
});

test('no privilege to create the home degrades to a reported result, not a thrown boot', async () => {
  const dependencies = {
    allocateUidImpl: async ({ root }) => ({ uid: 2001, name: 'ba', home: `${root}/ba`, existing: false }),
    provisionHomeImpl: async () => {
      const error = new Error('EACCES: permission denied, mkdir');
      error.code = 'EACCES';
      throw error;
    },
  };
  const result = await lifecycleHooks({ mode: CONTAINER, env: { KIKX_BOT_ID: 'bot-a' }, dependencies }).onInit();
  assert.equal(result.ok, false);
  assert.equal(result.provisioned, false);
  assert.equal(result.code, 'EACCES');
  assert.equal(result.assigned, true, 'the assignment still stands even if provisioning failed');
});

test('a foreign home is refused rather than adopted at boot', async () => {
  const dependencies = {
    allocateUidImpl: async () => {
      throw new HomeConflictError({ home: '/home/bots/bx', recordedBotID: 'someone-else', wantedBotID: 'bot-a' });
    },
  };
  const result = await lifecycleHooks({ mode: CONTAINER, env: { KIKX_BOT_ID: 'bot-a' }, dependencies }).onInit();
  assert.equal(result.ok, false);
  assert.equal(result.assigned, false);
  assert.match(result.reason, /another bot/);
});

test('an exhausted pool at boot is reported, never silently shared', async () => {
  const dependencies = {
    allocateUidImpl: async () => {
      throw new PoolExhaustedError({ base: 2001, size: 1, used: 1 });
    },
  };
  const result = await lifecycleHooks({ mode: CONTAINER, env: { KIKX_BOT_ID: 'bot-a' }, dependencies }).onInit();
  assert.equal(result.ok, false);
  assert.match(result.reason, /pool exhausted/);
});

test('no bot ID at boot is reported as unknown, not guessed from nothing', async () => {
  const result = await lifecycleHooks({ mode: CONTAINER, env: {} }).onInit();
  assert.equal(result.ok, false);
  assert.match(result.reason, /no bot ID/);
  assert.equal(result.uid, undefined);
});
