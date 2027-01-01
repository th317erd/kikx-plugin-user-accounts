'use strict';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accountNameFor, isAccountName } from '../lib/account-name.mjs';

test('account name is deterministic for a bot ID', () => {
  assert.equal(accountNameFor('abc-123'), accountNameFor('abc-123'));
});

test('account name fits the 32-character useradd limit and starts with a letter', () => {
  const name = accountNameFor('39026d4e-0000-4000-8000-000000000000');
  assert.ok(name.length <= 16, name);
  assert.match(name, /^[a-z]/);
  assert.ok(isAccountName(name));
});

test('different bot IDs give different account names', () => {
  const ids = ['miri', 'sans', 'squeak', 'auri', 'veem', 'kikx'];
  const names = new Set(ids.map(accountNameFor));
  assert.equal(names.size, ids.length);
});

test('an empty or non-string bot ID is refused rather than hashed', () => {
  assert.throws(() => accountNameFor(''), TypeError);
  assert.throws(() => accountNameFor(null), TypeError);
});
