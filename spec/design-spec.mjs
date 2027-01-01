'use strict';

// Specs for the design's invariants. They exist now, before the implementation,
// so the first commit cannot quietly contradict the agreed design.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const design = await readFile(new URL('../docs/design.md', import.meta.url), 'utf8');

test('design forbids re-introducing FUSE or CAP_SYS_ADMIN for sshfs', () => {
  assert.match(design, /Do not add `\/dev\/fuse` or `CAP_SYS_ADMIN`/);
  assert.match(design, /sshfs.*(removed|dropped)/is);
});

test('design keeps host access as ordinary SSH with no target argument', () => {
  assert.match(design, /no `target` argument/is);
  assert.match(design, /ssh <alias>|ssh host/);
});

test('design states that a host install is unchanged', () => {
  assert.match(design, /Kikx itself must behave the same in host mode/is);
});

test('design names the only core dependency: an identity field', () => {
  assert.match(design, /identity: \{ uid, gid \}/);
});

test('image additions are exactly openssh-client and rsync', () => {
  assert.match(design, /exactly two packages/i);
  assert.match(design, /`openssh-client`/);
  assert.match(design, /`rsync`/);
});

test('design carries a decision record with the reasoning behind each choice', () => {
  assert.match(design, /## Decision record/);
  // The owner's own words are the alignment material for implementers.
  assert.match(design, /masters of the world/);
  assert.match(design, /SSH command necessary/);
  assert.match(design, /rootless user namespace/);
});

test('design gives implementers a tie-breaker for gaps', () => {
  assert.match(design, /The test for a close call/);
  assert.match(design, /Does it require the host to change\?/);
  assert.match(design, /present an identity/);
});

test('disk guidance stays guidance: no hijacked df, no hard wall', () => {
  assert.match(design, /## Disk guidance/);
  assert.match(design, /Not a hijacked `df` binary/);
  assert.match(design, /never a hard wall/);
});

test('prompt section is bounded by cost: no per-turn du, protected cache', () => {
  assert.match(design, /Do not `du` on every turn/);
  assert.match(design, /Protect the prompt cache/);
});

test('disk numbers must not be reported as a quota when they are a share', () => {
  assert.match(design, /must say which kind of number it is/);
});

test('the storage decision is closed, not left as options', () => {
  assert.match(design, /### Decided/);
  assert.match(design, /XFS project\s+quotas/);
  assert.match(design, /ZFS `userquota@<uid>`/);
  assert.match(design, /All bots: 34GB of 100GB pool used/);
  // never claim a limit that is only a share
  assert.match(design, /no number presented as a limit unless it is one/);
});

test('the review findings are recorded and the dangerous ones are not lost', () => {
  assert.match(design, /## Review findings/);
  assert.match(design, /does not set `HOME`/);
  assert.match(design, /birthday arithmetic/);
  assert.match(design, /BatchMode yes/);
  assert.match(design, /Reassignment can inherit credentials/i);
});

test('isolation is stated as between bots, not against Kikx', () => {
  assert.match(design, /Kikx itself can read every home/);
});
