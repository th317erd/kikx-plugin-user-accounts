'use strict';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BotIdentityStatusTool } from '../tools/status-tool.mjs';

const CONTAINER = { mode: 'container', homesRoot: '/home/bots', uidBase: 2001, uidCount: 4, perBotIdentity: true };
const HOST = { mode: 'host', reason: 'KIKX_USER_ACCOUNTS_HOMES_ROOT is unset, so this is a host install', perBotIdentity: false };

test('host mode reports host mode and no identity rather than inventing one', async () => {
  const tool = new BotIdentityStatusTool({ mode: HOST, env: {} });
  const result = await tool._execute();
  assert.equal(result.ok, true);
  assert.equal(result.mode, 'host');
  assert.equal(result.perBotIdentity, false);
  assert.equal(result.accountName, null);
  assert.equal(result.uid, null);
  assert.match(result.note, /host install/);
});

test('container mode with no bot ID says unknown, never guesses a uid', async () => {
  const tool = new BotIdentityStatusTool({ mode: CONTAINER, env: {} });
  const result = await tool._execute();
  assert.equal(result.ok, false);
  assert.equal(result.perBotIdentity, true);
  assert.equal(result.uid, null);
  assert.match(result.reason, /no bot ID/);
});

test('an unassigned bot reports its derived name with no uid, not a fabricated one', async () => {
  const tool = new BotIdentityStatusTool({
    mode: CONTAINER,
    env: { KIKX_BOT_ID: 'bot-a' },
    dependencies: { readAssignments: async () => [] },
  });
  const result = await tool._execute();
  assert.equal(result.ok, true);
  assert.equal(result.assigned, false);
  assert.equal(result.uid, null);
  assert.equal(typeof result.accountName, 'string');
  assert.equal(result.home, null);
});

test('an assigned bot reports uid, home and healthy modes', async () => {
  const tool = new BotIdentityStatusTool({
    mode: CONTAINER,
    env: { KIKX_BOT_ID: 'bot-a' },
    dependencies: {
      accountNameFor: () => 'babc123',
      readAssignments: async () => [{ botID: 'bot-a', name: 'babc123', uid: 2001, home: '/home/bots/babc123' }],
      checkHomeModes: async () => [],
    },
  });
  const result = await tool._execute();
  assert.equal(result.ok, true);
  assert.equal(result.assigned, true);
  assert.equal(result.uid, 2001);
  assert.equal(result.accountName, 'babc123');
  assert.equal(result.home, '/home/bots/babc123');
  assert.equal(result.healthy, true);
  assert.deepEqual(result.problems, []);
  assert.match(result.lines[0], /uid 2001/);
});

test('loosened home modes are reported as problems, not passed quietly', async () => {
  const tool = new BotIdentityStatusTool({
    mode: CONTAINER,
    env: { KIKX_BOT_ID: 'bot-a' },
    dependencies: {
      accountNameFor: () => 'babc123',
      readAssignments: async () => [{ botID: 'bot-a', name: 'babc123', uid: 2001, home: '/home/bots/babc123' }],
      checkHomeModes: async () => ['/home/bots/babc123 is 0777, expected 0700'],
    },
  });
  const result = await tool._execute();
  assert.equal(result.healthy, false);
  assert.equal(result.problems.length, 1);
  assert.match(result.lines[1], /1 problem/);
});

test('the status tool is riskLevel none: it only reads', () => {
  assert.equal(BotIdentityStatusTool.riskLevel, 'none');
  assert.deepEqual(BotIdentityStatusTool.inputSchema.properties, {});
});
