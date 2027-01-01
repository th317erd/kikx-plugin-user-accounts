'use strict';

// uid allocation. The owner's first instinct was to derive the uid from the bot ID
// with a hash; that is wrong for a fixed pool — with 64 slots, birthday arithmetic
// gives a 50% collision probability by the ninth bot (design finding R2). So the
// NAME is hashed and the UID is ALLOCATED: scan the homes, take the next free one.
//
// The mapping still needs no database, because each home records both its bot ID and
// its uid. `deriveAssignments()` reads them back.

import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { accountNameFor } from './account-name.mjs';

export const BOT_ID_FILE = 'bot-id';
export const UID_FILE = 'uid';
// A GECOS field is the FIFTH colon-separated field of /etc/passwd, so the bot ID
// cannot be encoded with a colon in front of it: `bot:x` would split the line and
// turn the ID into a password field. `kikx-bot=` is safe and greppable.
export const GECOS_PREFIX = 'kikx-bot=';

export class PoolExhaustedError extends Error {
  constructor({ base, size, used }) {
    super(
      `uid pool exhausted: all ${size} uids from ${base} are assigned (${used} in use). ` +
        `Free a bot, or raise the pool in the image and rebuild.`
    );
    this.name = 'PoolExhaustedError';
    this.code = 'uid-pool-exhausted';
  }
}

export class HomeConflictError extends Error {
  constructor({ home, recordedBotID, wantedBotID }) {
    super(
      `home ${home} is recorded for bot ${recordedBotID}, refusing to hand it to bot ${wantedBotID}. ` +
        `Archive or remove the old home first: it still holds that bot's SSH keys.`
    );
    this.name = 'HomeConflictError';
    this.code = 'home-bot-mismatch';
  }
}

export function encodeGecos(botID) {
  if (typeof botID !== 'string' || botID.trim() === '')
    throw new TypeError('encodeGecos needs a non-empty bot ID');
  return GECOS_PREFIX + botID;
}

export function decodeGecos(gecos) {
  if (typeof gecos !== 'string' || !gecos.startsWith(GECOS_PREFIX)) return null;
  const botID = gecos.slice(GECOS_PREFIX.length).trim();
  return botID === '' ? null : botID;
}

/** Parse /etc/passwd text into [{ name, uid, gecos, botID }]. */
export function parsePasswd(text) {
  let accounts = [];
  for (let line of String(text).split('\n')) {
    if (!line || line.startsWith('#')) continue;
    const fields = line.split(':');
    if (fields.length < 7) continue;
    const uid = Number(fields[2]);
    if (!Number.isInteger(uid)) continue;
    accounts.push({ name: fields[0], uid, gecos: fields[4], botID: decodeGecos(fields[4]) });
  }
  return accounts;
}

/** Read every home under `root` that records a bot ID and a uid. */
export async function readAssignments(root) {
  let entries;
  try {
    entries = await readdir(root, { withFileTypes: true });
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
  let assignments = [];
  for (let entry of entries) {
    if (!entry.isDirectory()) continue;
    const home = join(root, entry.name);
    let botID, uid;
    try {
      botID = (await readFile(join(home, BOT_ID_FILE), 'utf8')).trim();
      uid = Number((await readFile(join(home, UID_FILE), 'utf8')).trim());
    } catch {
      continue; // a directory without records is not an assignment
    }
    if (!botID || !Number.isInteger(uid)) continue;
    assignments.push({ home, name: entry.name, botID, uid });
  }
  return assignments.sort((a, b) => a.uid - b.uid);
}

/**
 * Choose a uid for a bot.
 * Returns { uid, home, name, existing: true } when the bot is already assigned, so a
 * restart never moves a bot; throws HomeConflictError when the home it would land in
 * belongs to another bot (finding R5), and PoolExhaustedError when the pool is full.
 */
export async function allocateUid({ root, botID, base = 2001, size = 64 }) {
  if (!Number.isInteger(base) || !Number.isInteger(size) || size <= 0)
    throw new TypeError('allocateUid needs an integer base and a positive size');
  const assignments = await readAssignments(root);
  const mine = assignments.find((entry) => entry.botID === botID);
  if (mine) return { ...mine, existing: true };

  const used = new Set(assignments.map((entry) => entry.uid));
  for (let uid = base; uid < base + size; uid++) {
    if (used.has(uid)) continue;
    const name = accountNameFor(botID);
    const home = join(root, name);
    const occupant = assignments.find((entry) => entry.home === home);
    if (occupant && occupant.botID !== botID)
      throw new HomeConflictError({ home, recordedBotID: occupant.botID, wantedBotID: botID });
    return { uid, home, name, existing: false };
  }
  throw new PoolExhaustedError({ base, size, used: used.size });
}
