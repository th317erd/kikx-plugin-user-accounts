'use strict';

// Read-only: what this bot IS. The disk tool says how much space a bot has; this says
// which identity the plugin believes it holds — and says "unknown" where it genuinely
// is unknown. A bot must never be told it has its own account when it does not, so the
// absence of a homes root is reported as host mode rather than dressed up.

import { accountNameFor } from '../lib/account-name.mjs';
import { readAssignments } from '../lib/uid-pool.mjs';
import { checkHomeModes } from '../lib/home-provision.mjs';

export const BOT_ID_ENV = 'KIKX_BOT_ID';
export const FALLBACK_BOT_ID_ENV = 'KIKX_AGENT_ID';

export class BotIdentityStatusTool {
  static pluginID = 'internal:user-accounts';
  static featureName = 'identity-status';
  static displayName = 'Bot identity status';
  static description =
    'Report the identity this bot holds inside the container: the derived account name, the allocated uid, the home path, and whether that home is provisioned and has healthy modes. Read-only; reports unknown rather than guessing.';
  static version = '0.1.0';
  static riskLevel = 'none';
  static inputSchema = { type: 'object', properties: {}, additionalProperties: false };

  constructor(context = {}) {
    this.context = context;
    this.env = context.env || process.env;
    this.mode = context.mode || null;
    this.dependencies = context.dependencies || {};
  }

  botID() {
    const raw = this.context.botID || this.env[BOT_ID_ENV] || this.env[FALLBACK_BOT_ID_ENV] || '';
    return typeof raw === 'string' ? raw.trim() : '';
  }

  async _execute() {
    const mode = this.mode || { mode: 'host', perBotIdentity: false };
    const botID = this.botID();

    if (mode.mode !== 'container')
      return {
        ok: true,
        mode: mode.mode,
        perBotIdentity: false,
        accountName: null,
        uid: null,
        home: null,
        note:
          mode.reason ||
          'this is a host install: bots run as the install user and have no per-bot account or home',
      };

    if (!botID)
      return {
        ok: false,
        mode: mode.mode,
        perBotIdentity: true,
        accountName: null,
        uid: null,
        home: null,
        reason: `no bot ID in the environment (${BOT_ID_ENV} or ${FALLBACK_BOT_ID_ENV}), so identity is unknown rather than assumed`,
      };

    const name = (this.dependencies.accountNameFor || accountNameFor)(botID);
    const assignments = await (this.dependencies.readAssignments || readAssignments)(mode.homesRoot);
    const mine = assignments.find((entry) => entry.botID === botID) || null;

    if (!mine)
      return {
        ok: true,
        mode: mode.mode,
        perBotIdentity: true,
        botID,
        accountName: name,
        uid: null,
        home: null,
        assigned: false,
        note: 'not yet assigned in this homes root; the boot hook assigns on start',
      };

    let problems = [];
    if (mine.home) problems = await (this.dependencies.checkHomeModes || checkHomeModes)(mine.home);

    return {
      ok: true,
      mode: mode.mode,
      perBotIdentity: true,
      botID,
      accountName: mine.name || name,
      uid: mine.uid,
      home: mine.home,
      assigned: true,
      healthy: problems.length === 0,
      problems,
      lines: [
        `Identity: account ${mine.name || name}, uid ${mine.uid}, home ${mine.home}.`,
        problems.length === 0
          ? 'Home modes: healthy.'
          : `Home modes: ${problems.length} problem(s) — ${problems.join('; ')}.`,
      ],
    };
  }
}
