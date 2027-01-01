'use strict';

// One tool, one job: tell a bot what its own allocation looks like, and be honest
// about which kind of number it just handed over. A computed share of a shared volume
// presented as a limit would teach bots something untrue, so the label is part of the
// result rather than an afterthought.

import { readFile } from 'node:fs/promises';
import { describeUsage, formatBytes, summarizePool } from '../lib/status-file.mjs';

export const STATUS_FILE_ENV = 'KIKX_USER_ACCOUNTS_STATUS_FILE';

export class DiskUsageTool {
  static pluginID = 'internal:user-accounts';
  static featureName = 'disk-usage';
  static displayName = 'Bot disk allocation';
  static description =
    'Report the disk allocation for this bot: used, allocated, the pool total across all bots, and whether the figure is enforced by a filesystem quota or only advisory.';
  static version = '0.1.0';
  static riskLevel = 'none';
  static inputSchema = { type: 'object', properties: {}, additionalProperties: false };

  constructor(context = {}) {
    this.context = context;
    this.env = context.env || process.env;
    this.readFileImpl = context.readFile || readFile;
    this.now = context.now || (() => Date.now());
  }

  statusFilePath() {
    const configured = this.context.statusFile || this.env[STATUS_FILE_ENV];
    if (typeof configured !== 'string' || configured.trim() === '') return null;
    return configured.trim();
  }

  async usage({ uid, intervalMs } = {}) {
    const path = this.statusFilePath();
    if (!path)
      return {
        ok: true,
        available: false,
        enforced: false,
        advisory: true,
        note: `no usage source configured (${STATUS_FILE_ENV}); allocation unknown rather than assumed`,
      };

    let text;
    try {
      text = await this.readFileImpl(path, 'utf8');
    } catch (error) {
      if (error.code === 'ENOENT')
        return { ok: true, available: false, enforced: false, advisory: true, note: `usage file ${path} does not exist yet` };
      throw error;
    }

    const { entries, skipped } = parseStatusFileSafely(text);
    const resolvedUid = Number.isInteger(uid) ? uid : Number(this.env.KIKX_BOT_UID || this.context.uid);
    if (!Number.isInteger(resolvedUid))
      return { ok: false, reason: 'no uid known for this bot, so no allocation can be reported' };

    const usage = describeUsage({ entries, uid: resolvedUid, now: this.now(), intervalMs });
    const pool = summarizePool(entries);
    const allocation = usage.found && usage.enforced ? usage.quotaBytes : null;

    return {
      ok: true,
      available: true,
      uid: resolvedUid,
      label: usage.advisory ? 'advisory' : 'enforced',
      usage,
      pool,
      skippedLines: skipped,
      lines: this.renderLines({ usage, pool, allocation }),
    };
  }

  renderLines({ usage, pool, allocation }) {
    let lines = [];
    if (usage.found && usage.quotaBytes)
      lines.push(
        `Disk: ${formatBytes(usage.usedBytes)} of ${formatBytes(usage.quotaBytes)} allocated space used (${usage.percent}%).`
      );
    else if (usage.found) lines.push(`Disk: ${formatBytes(usage.usedBytes)} used; no per-bot quota is set.`);
    else lines.push(`Disk: ${usage.note}.`);

    if (pool.bots > 0)
      lines.push(
        `All bots: ${formatBytes(pool.usedBytes)} used across ${pool.bots} bot${pool.bots === 1 ? '' : 's'}` +
          (pool.quotaBytes ? ` of ${formatBytes(pool.quotaBytes)} allocated.` : '.')
      );
    if (allocation) lines.push(`Per-bot allocation: ${formatBytes(allocation)}, ${usage.advisory ? 'advisory' : 'enforced by user quota'}.`);
    else lines.push(`Per-bot allocation: none enforced; ${usage.note}.`);
    return lines;
  }

  async _execute(params = {}) {
    return await this.usage(params);
  }
}

function parseStatusFileSafely(text) {
  // Kept separate so a malformed line degrades to `skipped` rather than throwing at a
  // bot mid-task.
  const entries = [];
  let skipped = 0;
  for (let raw of String(text).split('\n')) {
    const line = raw.trim();
    if (line === '' || line.startsWith('#')) continue;
    const parts = line.split(/\s+/);
    if (parts.length < 4) {
      skipped++;
      continue;
    }
    const uid = Number(parts[0]);
    const usedBytes = Number(parts[1]);
    const quotaBytes = Number(parts[2]);
    const updatedAt = Date.parse(parts[3]);
    if (![uid, usedBytes, quotaBytes, updatedAt].every(Number.isFinite) || !Number.isInteger(uid)) {
      skipped++;
      continue;
    }
    entries.push({ uid, usedBytes, quotaBytes, updatedAt });
  }
  return { entries, skipped };
}
