'use strict';

// The boot hook. Item 6 of the M1 work order asks index.mjs for "a boot hook that
// assigns and provisions". The loader's lifecycle contract is `onInit`, which runs
// after every provide callback has fired, so this is where assignment belongs.
//
// THE RULE THIS HOLDS: never report an identity the bot does not actually have. No
// homes root means host install, and host install is reported as host — not as a
// failure, and not as a pretend account. No privilege to create the home is reported
// with the exact reason, not swallowed.

import { allocateUid, PoolExhaustedError, HomeConflictError } from '../lib/uid-pool.mjs';
import { provisionHome } from '../lib/home-provision.mjs';

export const BOT_ID_ENV = 'KIKX_BOT_ID';
export const FALLBACK_BOT_ID_ENV = 'KIKX_AGENT_ID';

function botIDFrom({ env = process.env, botID } = {}) {
  const raw = botID || env[BOT_ID_ENV] || env[FALLBACK_BOT_ID_ENV] || '';
  return typeof raw === 'string' ? raw.trim() : '';
}

/**
 * Assign this bot's uid and provision its home.
 *
 * Returns a plain result object in every path. It never throws for a condition the
 * operator can fix (no pool, no bot ID, exhausted pool, conflicting home) — a plugin
 * that crashes the host on boot because a quota pool is full is worse than one that
 * reports the problem. Programming errors (bad option types) still throw.
 */
export async function bootstrapIdentity({ mode, env = process.env, botID, hosts = [], dependencies = {} } = {}) {
  const { allocateUidImpl = allocateUid, provisionHomeImpl = provisionHome } = dependencies;

  if (!mode || mode.mode !== 'container')
    return {
      ok: true,
      assigned: false,
      mode: mode?.mode || 'host',
      note:
        mode?.reason ||
        'host install: bots run as the install user, so there is no per-bot account or home to assign',
    };

  const id = botIDFrom({ env, botID });
  if (!id)
    return {
      ok: false,
      assigned: false,
      mode: mode.mode,
      reason: `no bot ID in the environment (${BOT_ID_ENV} or ${FALLBACK_BOT_ID_ENV}); nothing to assign`,
    };

  let allocation;
  try {
    allocation = await allocateUidImpl({
      root: mode.homesRoot,
      botID: id,
      base: mode.uidBase,
      size: mode.uidCount,
    });
  } catch (error) {
    if (error instanceof PoolExhaustedError)
      return { ok: false, assigned: false, mode: mode.mode, reason: 'uid pool exhausted', detail: error.message };
    if (error instanceof HomeConflictError)
      return { ok: false, assigned: false, mode: mode.mode, reason: 'home belongs to another bot', detail: error.message };
    throw error;
  }

  try {
    const provisioned = await provisionHomeImpl({
      home: allocation.home,
      botID: id,
      uid: allocation.uid,
      hosts,
    });
    return {
      ok: true,
      assigned: true,
      mode: mode.mode,
      botID: id,
      accountName: allocation.name,
      uid: allocation.uid,
      home: allocation.home,
      existing: allocation.existing === true,
      provisioned: true,
      hosts: provisioned?.hosts ?? hosts.length,
      lines: [
        `Identity: account ${allocation.name}, uid ${allocation.uid}, home ${allocation.home}` +
          (allocation.existing ? ' (already assigned; not moved).' : ' (newly assigned).'),
      ],
    };
  } catch (error) {
    if (error instanceof HomeConflictError)
      return { ok: false, assigned: false, mode: mode.mode, reason: 'home belongs to another bot', detail: error.message };
    // No privilege to create the home is the expected unprivileged case, and it is
    // reported as a degraded result rather than a boot failure.
    return {
      ok: false,
      assigned: true,
      provisioned: false,
      mode: mode.mode,
      botID: id,
      accountName: allocation.name,
      uid: allocation.uid,
      home: allocation.home,
      reason: 'home could not be provisioned',
      detail: error.message,
      code: error.code || null,
    };
  }
}
