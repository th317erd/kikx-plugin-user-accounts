'use strict';

// Usage comes from a file the HOST writes, not from scanning the disk here: a `du`
// over homes full of cloned repositories is expensive, and the quota numbers already
// exist in the host's accounting (design: Storage, and §Disk guidance).
//
// A stale file is not current truth. It is reported as advisory with an explicit note,
// because a bot acting on a number from three days ago is worse than a bot that knows
// it does not know.

export const DEFAULT_STALE_FACTOR = 3;

/** Parse `uid used_bytes quota_bytes updated_at` lines. */
export function parseStatusFile(text) {
  let entries = [];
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
    if (!Number.isInteger(uid) || !Number.isFinite(usedBytes) || !Number.isFinite(quotaBytes) || !Number.isFinite(updatedAt)) {
      skipped++;
      continue;
    }
    entries.push({ uid, usedBytes, quotaBytes, updatedAt });
  }
  return { entries, skipped };
}

/** Summarise one bot's usage, refusing to present a share as a quota. */
export function describeUsage({ entries, uid, now = Date.now(), intervalMs = 300_000, staleFactor = DEFAULT_STALE_FACTOR }) {
  const entry = entries.find((candidate) => candidate.uid === uid);
  if (!entry)
    return { found: false, enforced: false, advisory: true, note: 'no usage line for this uid; allocation unknown' };

  const age = Math.max(0, now - entry.updatedAt);
  const stale = age > intervalMs * staleFactor;
  const enforced = entry.quotaBytes > 0;
  const percent = enforced ? Math.min(100, Math.round((entry.usedBytes / entry.quotaBytes) * 100)) : null;

  return {
    found: true,
    usedBytes: entry.usedBytes,
    quotaBytes: enforced ? entry.quotaBytes : null,
    enforced,
    advisory: !enforced || stale,
    stale,
    ageMs: age,
    percent,
    note: stale
      ? `usage is ${Math.round(age / 1000)}s old; treat it as indicative, not current`
      : enforced
        ? 'enforced by user quota'
        : 'no quota set for this uid; the figure describes the shared volume',
  };
}

/** Totals across every bot line, for the pool line in the prompt. */
export function summarizePool(entries) {
  let usedBytes = 0;
  let quotaBytes = 0;
  for (let entry of entries) {
    usedBytes += entry.usedBytes;
    quotaBytes += Math.max(0, entry.quotaBytes);
  }
  return { bots: entries.length, usedBytes, quotaBytes: quotaBytes > 0 ? quotaBytes : null };
}

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes)) return 'unknown';
  const units = ['B', 'K', 'M', 'G', 'T'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  const rounded = value >= 10 || unit === 0 ? Math.round(value) : Math.round(value * 10) / 10;
  return `${rounded}${units[unit]}`;
}
