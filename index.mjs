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
import { BotIdentityStatusTool } from './tools/status-tool.mjs';
import { bootstrapIdentity } from './lib/bootstrap-identity.mjs';

export const pluginName = 'user-accounts';

export const HOMES_ROOT_ENV = 'KIKX_USER_ACCOUNTS_HOMES_ROOT';
export const POOL_BASE_ENV = 'KIKX_USER_ACCOUNTS_UID_BASE';
export const POOL_SIZE_ENV = 'KIKX_USER_ACCOUNTS_UID_COUNT';

export const DISK_TOOL_NAME = 'kikx:user-accounts-disk';
export const STATUS_TOOL_NAME = 'kikx:user-accounts-status';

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

// Last boot outcome, kept so an operator can read what the last start actually did
// rather than what it was supposed to do.
let boot = null;

export function lastBootResult() {
  return boot;
}

export function setup(provide) {
  const mode = deploymentMode();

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

    class ConfiguredIdentityStatusTool extends BotIdentityStatusTool {
      constructor(context = {}) {
        super({ ...context, mode });
      }
    }

    registry.registerTool(DISK_TOOL_NAME, ConfiguredDiskUsageTool);
    registry.registerTool(STATUS_TOOL_NAME, ConfiguredIdentityStatusTool);
    return { mode, tools: [DISK_TOOL_NAME, STATUS_TOOL_NAME] };
  });
}

/**
 * The boot hook item 6 asks for: "a boot hook that assigns and provisions".
 *
 * The loader's lifecycle contract is `onInit`, which runs after every provide
 * callback for this plugin has fired — so the registry is complete and the identity
 * work has a stable starting point. Assignment is idempotent: a restart never moves a
 * bot to a new uid, and a home recorded for a different bot is refused rather than
 * adopted.
 *
 * It reports and never takes the host down. A full pool, a conflicting home, or a
 * home it may not create is an operator problem to read, not a reason to refuse to
 * boot. Programming errors still throw so they are not mistaken for degrade paths.
 */
export function lifecycleHooks({ mode: overrideMode, env = process.env, botID, hosts = [], dependencies = {} } = {}) {
  const resolvedMode = overrideMode || deploymentMode({ env });
  return {
    async onInit() {
      boot = await bootstrapIdentity({ mode: resolvedMode, env, botID, hosts, dependencies });
      if (boot && boot.ok === false && typeof console !== 'undefined' && console.warn)
        console.warn(
          `user-accounts: identity not usable — ${boot.reason}` + (boot.detail ? `: ${boot.detail}` : ''),
        );
      return boot;
    },
  };
}

export default { pluginName, setup, lifecycleHooks, lastBootResult };
