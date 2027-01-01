'use strict';

// Account names are DERIVED from the bot ID, never stored (owner 2027-01-01).
//
// Two constraints shaped this:
//   - `useradd` truncates or rejects names longer than 32 characters, and a UUID is
//     36, so the name cannot be the bot ID itself;
//   - a name starting with a digit is legal on Linux but confusing and rejected by
//     some tooling, so it always starts with a lowercase letter.
//
// A letter plus 15 hex digits is 60 bits of SHA-256: collisions are not a practical
// concern at any plausible bot count (2^30 bots for a 50% chance), and the mapping
// needs no table anywhere.

import { createHash } from 'node:crypto';

const LEAD_LETTERS = 'bkmnprstz';
const ACCOUNT_NAME_PATTERN = /^[a-z][0-9a-f]{15}$/;

export function accountNameFor(botID) {
  if (typeof botID !== 'string' || botID.trim() === '')
    throw new TypeError('accountNameFor needs a non-empty bot ID');
  const digest = createHash('sha256').update(botID, 'utf8').digest('hex');
  const letter = LEAD_LETTERS[parseInt(digest[0], 16) % LEAD_LETTERS.length];
  return letter + digest.slice(1, 16);
}

export function isAccountName(value) {
  return typeof value === 'string' && ACCOUNT_NAME_PATTERN.test(value);
}
