'use strict';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  allocateUid,
  decodeGecos,
  encodeGecos,
  parsePasswd,
  PoolExhaustedError,
  HomeConflictError,
  readAssignments,
} from '../lib/uid-pool.mjs';
import { provisionHome } from '../lib/home-provision.mjs';
import { accountNameFor } from '../lib/account-name.mjs';

async function scratchRoot() {
  return await mkdtemp(join(tmpdir(), 'uid-pool-'));
}

test('GECOS round-trips a bot ID', () => {
  assert.equal(decodeGecos(encodeGecos('bot-42')), 'bot-42');
  assert.equal(decodeGecos('unrelated comment'), null);
  assert.equal(decodeGecos('kikx-bot='), null);
  // A colon in the GECOS would split the passwd line, so the encoding must not use one.
  assert.ok(!encodeGecos('bot-42').includes(':'));
});

test('parsePasswd finds only accounts that carry a bot ID', () => {
  const text = [
    'root:x:0:0:root:/root:/bin/bash',
    'miri:x:2001:2001:kikx-bot=miri:/home/bots/x:/bin/bash',
    '# comment line',
  ].join('\n');
  const accounts = parsePasswd(text);
  // root has no bot ID; the comment line is not an account at all.
  assert.equal(accounts.length, 2);
  assert.deepEqual(accounts.map((entry) => entry.botID), [null, 'miri']);
  assert.equal(accounts[1].uid, 2001);
});

test('first allocation takes the base uid', async () => {
  const root = await scratchRoot();
  const allocation = await allocateUid({ root, botID: 'first', base: 2001, size: 4 });
  assert.equal(allocation.uid, 2001);
  assert.equal(allocation.existing, false);
});

test('a bot already assigned keeps its uid and its home', async () => {
  const root = await scratchRoot();
  const first = await allocateUid({ root, botID: 'steady', base: 2001, size: 4 });
  await provisionHome({ home: first.home, botID: 'steady', uid: first.uid });
  const again = await allocateUid({ root, botID: 'steady', base: 2001, size: 4 });
  assert.equal(again.uid, first.uid);
  assert.equal(again.existing, true);
});

test('allocation never returns a uid already in use', async () => {
  const root = await scratchRoot();
  const a = await allocateUid({ root, botID: 'a', base: 2001, size: 4 });
  await provisionHome({ home: a.home, botID: 'a', uid: a.uid });
  const b = await allocateUid({ root, botID: 'b', base: 2001, size: 4 });
  await provisionHome({ home: b.home, botID: 'b', uid: b.uid });
  assert.notEqual(a.uid, b.uid);
  const assignments = await readAssignments(root);
  assert.equal(assignments.length, 2);
  assert.equal(new Set(assignments.map((entry) => entry.uid)).size, 2);
});

test('an exhausted pool throws a named error instead of sharing a uid', async () => {
  const root = await scratchRoot();
  for (let index = 0; index < 2; index++) {
    const allocation = await allocateUid({ root, botID: `bot${index}`, base: 3000, size: 2 });
    await provisionHome({ home: allocation.home, botID: `bot${index}`, uid: allocation.uid });
  }
  await assert.rejects(() => allocateUid({ root, botID: 'late', base: 3000, size: 2 }), PoolExhaustedError);
});

test('a home recorded for another bot is refused, never adopted (R5)', async () => {
  const root = await scratchRoot();
  const name = accountNameFor('owner-bot');
  const home = join(root, name);
  await provisionHome({ home, botID: 'owner-bot', uid: 2001 });
  // The same account name cannot arise from another ID, so simulate the recycle the
  // finding describes: the bot ID inside the home disagrees with the one being placed.
  await mkdir(join(root, 'recycled'), { recursive: true });
  await writeFile(join(root, 'recycled', 'bot-id'), 'previous-bot\n');
  await writeFile(join(root, 'recycled', 'uid'), '2002\n');
  const assignments = await readAssignments(root);
  assert.equal(assignments.find((entry) => entry.name === 'recycled').botID, 'previous-bot');
  await assert.rejects(
    () => provisionHome({ home: join(root, 'recycled'), botID: 'new-bot', uid: 2002 }),
    HomeConflictError
  );
});
