'use strict';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describeUsage, formatBytes, parseStatusFile, summarizePool } from '../lib/status-file.mjs';

const NOW = Date.parse('2027-01-01T20:10:00Z');
const FRESH = '2027-01-01T20:09:00Z';
const OLD = '2027-01-01T19:00:00Z';

test('parsing keeps good lines and counts bad ones', () => {
  const { entries, skipped } = parseStatusFile(
    ['# uid used quota updated', `2001 9663676416 10737418240 ${FRESH}`, 'nonsense', '2002 x 1 y'].join('\n')
  );
  assert.equal(entries.length, 1);
  assert.equal(skipped, 2);
});

test('a fresh line with a quota is enforced', () => {
  const { entries } = parseStatusFile(`2001 1000 2000 ${FRESH}`);
  const usage = describeUsage({ entries, uid: 2001, now: NOW, intervalMs: 60_000 });
  assert.equal(usage.enforced, true);
  assert.equal(usage.advisory, false);
  assert.equal(usage.percent, 50);
});

test('a fresh line without a quota is advisory, never a limit', () => {
  const { entries } = parseStatusFile(`2001 1000 0 ${FRESH}`);
  const usage = describeUsage({ entries, uid: 2001, now: NOW, intervalMs: 60_000 });
  assert.equal(usage.enforced, false);
  assert.equal(usage.advisory, true);
  assert.equal(usage.quotaBytes, null);
  assert.match(usage.note, /no quota/);
});

test('a stale line is advisory even when it carries a quota (R9)', () => {
  const { entries } = parseStatusFile(`2001 1000 2000 ${OLD}`);
  const usage = describeUsage({ entries, uid: 2001, now: NOW, intervalMs: 60_000 });
  assert.equal(usage.stale, true);
  assert.equal(usage.advisory, true);
  assert.match(usage.note, /old/);
});

test('an absent uid says it does not know rather than assuming zero', () => {
  const usage = describeUsage({ entries: [], uid: 9999, now: NOW });
  assert.equal(usage.found, false);
  assert.equal(usage.advisory, true);
  assert.match(usage.note, /unknown/);
});

test('pool totals sum what is there and report no quota when none is set', () => {
  const { entries } = parseStatusFile([`2001 100 0 ${FRESH}`, `2002 200 0 ${FRESH}`].join('\n'));
  assert.deepEqual(summarizePool(entries), { bots: 2, usedBytes: 300, quotaBytes: null });
});

test('byte formatting is readable and rounded honestly', () => {
  assert.equal(formatBytes(1024 ** 3), '1G');
  assert.equal(formatBytes(9.66 * 1024 ** 3), '9.7G');
  assert.equal(formatBytes(0), '0B');
  assert.equal(formatBytes(NaN), 'unknown');
});
