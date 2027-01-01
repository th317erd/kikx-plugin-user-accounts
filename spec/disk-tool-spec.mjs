'use strict';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DiskUsageTool } from '../tools/disk-tool.mjs';

const NOW = Date.parse('2027-01-01T20:10:00Z');
const statusText = ['2001 9663676416 10737418240 2027-01-01T20:09:00Z', '2002 1073741824 10737418240 2027-01-01T20:09:00Z'].join('\n');

function tool({ text = statusText, env = {}, context = {} } = {}) {
  return new DiskUsageTool({
    env: { KIKX_USER_ACCOUNTS_STATUS_FILE: '/tmp/usage', ...env },
    readFile: async () => text,
    now: () => NOW,
    ...context,
  });
}

test('an enforced quota is labelled enforced and rendered in the agreed shape', async () => {
  const result = await tool().usage({ uid: 2001 });
  assert.equal(result.label, 'enforced');
  assert.equal(result.lines[0], 'Disk: 9G of 10G allocated space used (90%).');
  assert.match(result.lines[1], /^All bots: /);
  assert.match(result.lines[2], /enforced by user quota/);
});

test('without a quota the tool says advisory and never invents a limit', async () => {
  const result = await tool({ text: '2001 1048576 0 2027-01-01T20:09:00Z' }).usage({ uid: 2001 });
  assert.equal(result.label, 'advisory');
  assert.equal(result.usage.quotaBytes, null);
  assert.ok(!result.lines[0].includes('of'), result.lines[0]);
});

test('a missing status file is reported, not treated as zero usage', async () => {
  const result = await new DiskUsageTool({
    env: { KIKX_USER_ACCOUNTS_STATUS_FILE: '/tmp/absent' },
    readFile: async () => {
      const error = new Error('missing');
      error.code = 'ENOENT';
      throw error;
    },
    now: () => NOW,
  }).usage({ uid: 2001 });
  assert.equal(result.available, false);
  assert.equal(result.advisory, true);
});

test('no configured source means unknown, not assumed', async () => {
  const result = await new DiskUsageTool({ env: {} }).usage({ uid: 2001 });
  assert.equal(result.available, false);
  assert.match(result.note, /no usage source configured/);
});

test('an unknown uid is refused instead of guessed', async () => {
  const result = await new DiskUsageTool({
    env: { KIKX_USER_ACCOUNTS_STATUS_FILE: '/tmp/usage' },
    readFile: async () => statusText,
    now: () => NOW,
  }).usage();
  assert.equal(result.ok, false);
  assert.match(result.reason, /no uid/);
});
