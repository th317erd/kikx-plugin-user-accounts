'use strict';

// =============================================================================
// kikx-plugin-user-accounts — one Unix identity per bot, container only
// =============================================================================
// WHY THIS IS AN EXTERNAL PLUGIN
//
// Kikx run directly on a host must behave exactly as it does today: no user
// accounts, no account mapping, no SSH machinery. That constraint makes this a
// deployment feature, not a core one — an install that wants per-bot identity opts
// in by running the confined image, and everything it needs lives here.
//
// M1 (this milestone) is deliberately the part that needs NO core change: account
// naming, uid allocation, home provisioning, the usage reader and the disk tool.
// The exec-time identity field is a separate core seam (docs/design.md, "Core
// dependency") and nothing here depends on it yet.
//
// DEGRADATION IS EXPLICIT. No homes root, no status file, or a host install means we
// report what we know and say we do not know the rest. A bot must never believe it
// has its own identity — or its own quota — when it does not.

import { DiskUsageTool } from './tools/disk-tool.mjs';

export const pluginName = 'user-accounts';

export const HOMES_ROOT_ENV = 'KIKX_USER_ACCOUNTS_HOMES_ROOT';
export const POOL_BASE_ENV = 'KIKX_USER_ACCOUNTS_UID_BASE';
export const POOL_SIZE_ENV = 'KIKX_USER_ACCOUNTS_UID_COUNT';

/**
 * Report which deployment mode this is. Host mode is not a failure: it is the open
 * path, where bots run as the install user and none of this machinery applies.
 */
export function deploymentMode({ env = process.env } = {}) {
  const root = env[HOMES_ROOT_ENV];
  if (typeof root !== 'string' || root.trim() === '')
    return {
      mode: 'host',
      reason: `${HOMES_ROOT_ENV} is unset, so this is a host install: bots run as the install user`,
      perBotIdentity: false,
    };
  return {
    mode: 'container',
    homesRoot: root.trim(),
    uidBase: Number(env[POOL_BASE_ENV] || 2001),
    uidCount: Number(env[POOL_SIZE_ENV] || 64),
    perBotIdentity: true,
  };
}

export function setup(provide) {
  return provide(({ registry, readConfig } = {}) => {
    // Config is read per call, not at load, so an operator can point the plugin at a
    // different homes root or status file without restarting the process.
    class ConfiguredDiskUsageTool extends DiskUsageTool {
      constructor(context = {}) {
        super(context);
        this.readConfig = readConfig;
      }

      async _execute(params = {}) {
        if (this.readConfig) {
          const configured = await this.readConfig('KIKX_USER_ACCOUNTS_STATUS_FILE', null);
          if (typeof configured === 'string' && configured.trim()) this.context.statusFile = configured.trim();
        }
        return await super._execute(params);
      }
    }

    registry.registerTool('kikx:user-accounts-disk', ConfiguredDiskUsageTool);
    return {
      mode: deploymentMode(),
      tools: ['kikx:user-accounts-disk'],
    };
  });
}

export default { pluginName, setup };
