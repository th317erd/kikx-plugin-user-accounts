# Per-bot user accounts — design

Status: design agreed with the owner 2027-01-01. Nothing implemented.
Audience: implementers of `kikx-plugin-user-accounts`.
Related: `kikx:docs/plans/command-execution-seam.md` (the core seam this
depends on), and the shell-portability defect recorded there as §2a.

## The problem

Bots in a container share one identity. Today the fleet container runs as a
single uid that maps to the host user, with the host home directory mounted
read-write, so every bot holds the operator's identity, files and credentials.
Nothing distinguishes one bot from another in a log, and nothing can be revoked
for one bot without revoking it for all.

The goal is a **per-bot identity**: its own home, its own SSH key, its own
reachability to whatever host accounts the operator authorises — and a single
image that is always confined.

## The two deployment modes, and why only one has accounts

| mode | how Kikx runs | per-bot accounts |
| --- | --- | --- |
| **container** | one rootless image, always confined | **yes** — one uid per bot from a pre-provisioned pool |
| **host** | `node` directly on the host with a database connection | **no** — bots run as the install user, exactly as today |

Host mode creates no accounts, keeps no mapping, and needs none of the SSH
machinery. **Kikx itself must behave the same in host mode as it does now**; this
feature lives entirely in this plugin. Core changes are allowed only where the
plugin interface cannot do the job — currently that is one thing: the executor
must be able to run a command as a given uid (see "Core dependency" below).

There is **one image**, not two. The "open" pathway is the host install, not a
second, looser container.

## Decisions

### 1. Identity is pre-provisioned, not created at runtime

A container running as non-root cannot `useradd`. Accounts therefore exist at
**image build time**: a uid pool (for example 2001–2064) with homes already
present, and the plugin only **assigns** one to a bot. No runtime privilege, no
root container.

- Assignment must be **stable**: a bot keeps its uid across restarts.
- The account carries the bot ID in its **GECOS comment**, so the mapping is
  derivable from the filesystem rather than stored. No map table, no amnesia.

### 2. The home is the identity

Each bot's home holds its keypair, its `.ssh/config` and its shell startup file.
`0700`, never shared, never writable by another bot.

- Keys are generated **by the bot, in its container home**.
- The **key comment carries the bot ID**, so the host's `authorized_keys` line
  says whose key it is without any host configuration.
- Authorisation happens **outside** the container: the operator adds the bot's
  public key to whatever host account they choose. Revocation is deleting a
  line, and the sshd log names the bot.

### 3. Host access is ordinary SSH, run by the bot

There is **no `target` argument** on the shell tool. A command always runs
locally, as the bot's uid. To reach a host, the bot runs `ssh <alias> …` itself.

Each bot gets an `~/.ssh/config` naming a host alias:

```
Host host
    HostName 192.168.1.10
    User sans
    IdentityFile ~/.ssh/id_ed25519
    ControlMaster auto
    ControlPersist 60s
```

The bot types `ssh host …`; no hostname, account or key path appears in any
prompt, and the operator configures the alias.

### 4. File tools get an `ssh://` scheme, and nothing else

The read/write/list tools accept `ssh://<alias>/<path>`. Local paths behave
exactly as today. Implementation: the **SFTP subsystem in batch mode**
(`sftp -b - <alias>`), not `ssh cat`, because SFTP handles quoting, spaces and
listing without remote shell injection and provides `stat` and rename.

- Authorisation is unchanged: the remote path is resolved by the **host
  account's** permissions, so a bot reaches only what that account can reach.
- Costs, accepted: no random access or mmap, no file watching, full transfer for
  large files, atomic rename only if implemented.
- This replaces mounts entirely.

### 5. No FUSE, no mounts, no `SYS_ADMIN`

An earlier draft proposed `sshfs`. It was **removed** when the `ssh://` file-tool
scheme replaced mounts. Keep it that way:

> **Do not add `/dev/fuse` or `CAP_SYS_ADMIN` to the image to make sshfs work.**
> That would reopen the capability discussion this design closed, and `SYS_ADMIN`
> is the capability container escapes are usually built on.

Image additions are exactly two packages: **`openssh-client`** (ssh, scp, sftp)
and **`rsync`**. `sftp` ships inside `openssh-client`; `sftp-server` lives on the
host.

### 6. Shells and startup files

The shell tool currently hardcodes `bash -lc`, which is a bash/sh convention, and
falls back to `SHELL || /bin/bash`. On Windows every command therefore fails at
spawn (recorded as §2a of the seam document). This plugin ships **only inside the
Linux image**, where bash is correct — but the host install path needs the fix,
and per-bot startup files depend on it.

Contract: `startup: 'login' | 'none'`, mapped per platform (Unix login profile;
PowerShell `$PROFILE`; cmd `AutoRun`). Per-bot startup files work automatically
once a bot has its own `HOME`, because a login shell reads them from there.

An RC file is **code executed before every command** — treat it as part of the
bot's identity, never on a path another bot can write.

### 7. What Kikx may not be asked to do

The plugin must not require anything of the host: no sshd configuration change,
no `authorized_keys` relocation, no service, no daemon. Host administrators
manage their own systems.

Guidance, not policy — surfaced in three places (setup, install docs, website)
and at the moment a key is authorised:

> *"If this host account owns its own `~/.ssh`, the bot can re-add a key you
> remove. Moving keys to a system-level location avoids that."*

With the copy-paste block:

```
# /etc/ssh/sshd_config.d/50-bot-keys.conf
Match User <bot-account>
    AuthorizedKeysFile /etc/ssh/authorized_keys.d/%u
```

Verified on a scratch account: sshd accepts **root-owned** keys and only rejects
group/world-**writable** ones, so both the system-level file and a root-owned
`~/.ssh/authorized_keys` work.

## Core dependency (the only core change)

`LocalCommandExecutionService` calls `spawn()` with no `uid`/`gid`, and
`normalizeExecutionRequest()` **silently drops unknown keys**. The plugin cannot
work around that. Required:

- an `identity: { uid, gid }` field threaded through normalisation and `spawn`,
  defaulting to `null` (current behaviour);
- unknown request keys rejected rather than dropped, so a privilege field can
  never vanish silently.

Stages 1–3 of `command-execution-seam.md` cover exactly this.

## What the plugin contributes

| surface | purpose |
| --- | --- |
| boot hook | assign a uid to each bot, create/repair its home and `.ssh/config`, verify modes |
| tool | `user-accounts` status: which uid a bot resolves to, and why (assigned / degraded) |
| command | `accounts` for operators: list assignments, show the public key per bot |
| startup check | if the uid pool is absent → run in **host mode**, say so once, do not pretend |

**Degradation is explicit.** No pool, no privilege, or host mode → bots run as
the install user, and the plugin reports that state rather than silently doing
nothing. A bot must never believe it has its own identity when it does not.

## Acceptance tests

1. Two bots get **different uids** and cannot read each other's `~/.ssh` (mode
   check plus a read attempt as the other uid).
2. A bot's home survives a container restart and its **uid is unchanged**.
3. The GECOS comment carries the bot ID, so the assignment is derivable without
   a map file.
4. `ssh <alias>` succeeds with the bot's key and **fails without it** — proven
   by removing the line from the host's `authorized_keys`.
5. The `ssh://` file tool reads, writes and lists over SFTP; a path the host
   account cannot reach is refused **by the host**, not by us.
6. Host mode: no pool → no accounts, one clear log line, bots run as the install
   user, everything else behaves exactly as before.
7. No `/dev/fuse`, no `CAP_SYS_ADMIN`, no mount in the container.
8. An unknown field on an exec request **throws** instead of being dropped.

## Open questions

1. **Pool size.** 64 uids is plenty for most installations; is a larger pool or a
   configurable range worth the image complexity?
2. **Key rotation.** A rebuilt home yields a new key and every host authorisation
   breaks. Persist `/home/bots`, or treat re-authorisation as part of rebuilding?
3. **Cross-granting.** A bot authorised to a host account can add another bot's
   key there. Accepted as inherent to granting a shell; documented, not solved.
4. **Windows host install** needs the shell-portability fix before per-bot startup
   files mean anything there.
5. **Rootless container**: confirm pasta/slirp networking and LAN-addressed SSH
   work on the target hosts before the plan leans on them.
