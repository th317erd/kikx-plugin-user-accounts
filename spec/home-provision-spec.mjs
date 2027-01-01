'use strict';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { provisionHome, renderSshConfig, checkHomeModes } from '../lib/home-provision.mjs';
import { HomeConflictError } from '../lib/uid-pool.mjs';

async function scratchHome() {
  const root = await mkdtemp(join(tmpdir(), 'home-prov-'));
  return join(root, 'bot');
}

test('provisioning sets 0700 on the home and .ssh, 0600 on the config', async () => {
  const home = await scratchHome();
  await provisionHome({ home, botID: 'bot-a', uid: 2001 });
  assert.equal((await stat(home)).mode & 0o777, 0o700);
  assert.equal((await stat(join(home, '.ssh'))).mode & 0o777, 0o700);
  assert.equal((await stat(join(home, '.ssh', 'config'))).mode & 0o777, 0o600);
  assert.deepEqual(await checkHomeModes(home), []);
});

test('the home records its bot ID and uid so the map needs no database', async () => {
  const home = await scratchHome();
  await provisionHome({ home, botID: 'bot-b', uid: 2002 });
  assert.equal((await readFile(join(home, 'bot-id'), 'utf8')).trim(), 'bot-b');
  assert.equal((await readFile(join(home, 'uid'), 'utf8')).trim(), '2002');
});

test('the generated ssh config fails fast instead of prompting (R3)', async () => {
  const home = await scratchHome();
  await provisionHome({ home, botID: 'bot-c', uid: 2003, hosts: [{ alias: 'host', hostName: 'host.example', user: 'botc' }] });
  const config = await readFile(join(home, '.ssh', 'config'), 'utf8');
  assert.match(config, /BatchMode yes/);
  assert.match(config, /StrictHostKeyChecking accept-new/);
  assert.match(config, /ControlMaster auto/);
  assert.match(config, /Host host\b/);
  assert.match(config, /User botc/);
});

test('a colon-free, alias-named host block is rendered per host', () => {
  const config = renderSshConfig([
    { alias: 'atlas', hostName: 'atlas.example', user: 'sans', port: 2222 },
    { alias: 'desktop', hostName: 'desktop.example', user: 'squeak' },
  ]);
  assert.match(config, /Host atlas\n {4}HostName atlas\.example\n {4}User sans\n {4}IdentityFile .*\n {4}Port 2222/);
  assert.match(config, /Host desktop/);
});

test('a host entry missing its user is refused rather than silently broken', () => {
  assert.throws(() => renderSshConfig([{ alias: 'x', hostName: 'y.example' }]), TypeError);
});

test('provisioning twice is idempotent', async () => {
  const home = await scratchHome();
  await provisionHome({ home, botID: 'bot-d', uid: 2004 });
  const second = await provisionHome({ home, botID: 'bot-d', uid: 2004 });
  assert.equal(second.uid, 2004);
  assert.deepEqual(await checkHomeModes(home), []);
});

test('a home belonging to another bot is refused (R5)', async () => {
  const home = await scratchHome();
  await provisionHome({ home, botID: 'first-owner', uid: 2005 });
  await assert.rejects(() => provisionHome({ home, botID: 'second-owner', uid: 2005 }), HomeConflictError);
});

test('checkHomeModes reports a loosened mode instead of passing quietly', async () => {
  const home = await scratchHome();
  await provisionHome({ home, botID: 'bot-e', uid: 2006 });
  const { chmod } = await import('node:fs/promises');
  await chmod(join(home, '.ssh'), 0o755);
  const problems = await checkHomeModes(home);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /\.ssh is 755/);
});
