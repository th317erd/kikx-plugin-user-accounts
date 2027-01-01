'use strict';

// =============================================================================
// kikx-plugin-user-accounts — one Unix identity per bot, container only
// =============================================================================
// WHY THIS IS AN EXTERNAL PLUGIN
//
// Kikx run directly on a host must behave exactly as it does today: no user
// accounts, no account mapping, no SSH machinery. That constraint makes this a
// deployment feature, not a core one — an install that wants per-bot identity
// opts in by running the confined image, and everything it needs lives here.
//
// The design lives in docs/design.md. The short version:
//   - accounts are PRE-PROVISIONED in the image (a non-root container cannot
//     useradd), and this plugin only ASSIGNS one;
//   - the bot's home IS its identity: keypair, ssh config, startup file, 0700;
//   - host access is ordinary SSH the bot runs itself, with no target argument
//     on any tool;
//   - file tools reach the host through an ssh:// scheme over SFTP, so there are
//     no mounts and no FUSE — and therefore no CAP_SYS_ADMIN anywhere.
//
// DEGRADATION IS EXPLICIT. No pool, no privilege, or a host install means bots
// run as the install user. The plugin reports that state; it never pretends a
// bot has its own identity when it does not.

export const pluginName = 'user-accounts';

export function setup(provide) {
  return provide(() => {
    // Intentionally empty for now: the plugin is being designed, and the first
    // commit records the plan rather than a half-built assignment path. The
    // surfaces named in docs/design.md ("What the plugin contributes") land
    // against the core identity seam described there.
  });
}
