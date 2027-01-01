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

## Decision record — why, in the owner's terms

Every decision above was argued out on 2027-01-01. This section records the
reasoning, with short verbatim fragments of what the owner said, so that whoever
implements this can fill a gap **in the same direction** instead of guessing.
Where a fragment is quoted, it is the owner's own words from that discussion.

### Why the accounts live in the container, not on the host

> *"I don't think we should demand that a host system behave in a specific way
> regarding SSH... we're not the masters of the world and we're not supposed to
> be telling the users how to admin their own systems."*

So: Kikx configures nothing on a host. No sshd changes, no `authorized_keys`
relocation, no daemon. The container is ours to shape; the host is theirs.

> *"If the bot can reach the host account, then the host admin has done the
> proper thing, and hopefully the host admin is smart enough not to do anything
> stupid."*

So: once a key is authorised, that grant is the host administrator's decision and
their risk. We document the consequence once, at the moment it matters, and do
not police it.

### Why one image, and where the "open" path went

> *"I don't think we need two Docker images... the Open System pathway, it will
> just be direct Node and database."*

Early in the discussion there were two images (open and confined). The owner
collapsed them: **the image is always confined; "open" means no container at
all.** That is why this plugin must not change host-mode behaviour — host mode
*is* the open path, and it must keep working exactly as it does today.

> *"Kikx itself, when run on a host system, needs to operate the same way it does
> right now. It won't be creating user accounts, it won't be having any account
> mappings, it won't need all this SSH stuff."*

### Why the pool is pre-provisioned

A container running unprivileged cannot `useradd`, and the alternative — running
the container as root so it can — was rejected outright: it would undo the
PUID mapping and every mounted file's ownership.

> *"By default, when people install Kikx as an agent runner, I just want it to
> work for them, and I don't want them to go to the trouble to set up user
> accounts for all their bots."*

So the image carries a uid pool and the plugin only assigns from it. Zero
runtime privilege and zero setup.

### Why the map is derivable, not stored

The owner proposed naming accounts by bot ID rather than bot name, and then went
further: derive the account from the ID instead of keeping a table.

> *"Bot names change; there could be a potential for a naming collision... The
> mapping doesn't need to be stored, it could just be a hash function."*

Accepted in spirit, with one refinement: a bare hash gives a *name* but no
durability, so the **bot ID is written into the account's GECOS comment**. The
assignment is then derivable from the filesystem, survives a wiped home, and
needs no second source of truth to drift.

### Why the home is the credential store

> *"Why not have the home folder as a credential store, and why not let the bot
> manage its own keys? It might end up with multiple SSH keys for multiple
> systems' accesses, and we might actually want that."*

Agreed — and it removes a whole subsystem: no key table, no vault, no secret
service. A key without a host grant is inert, so a leaked or backed-up private
key is no more dangerous than the key in place, and revocation is deleting the
line on the host.

The one asymmetry kept deliberately: **the home lets a bot present an identity;
it must not let a bot grant one.** A bot that could write its own key *and* have
the host accept it automatically would turn its home into an escalation point.

> *"The only way it could matter is if one bot added another bot's SSH key,
> therefore granting it access automatically without the user's approval."*

That is the accepted residual risk: cross-granting is inherent to giving a bot a
shell on an account. What remains in our control is **attribution** — hence
`0700` homes (so a bot can't read another's key and act as it, muddying logs) and
bot IDs in key comments (so a revocation has a name to delete).

### Why there is no `target` argument on the shell tool

> *"If the bot wants to reach out to the host environment, it should just do the
> SSH command necessary to do so... we already have a separation of concerns
> there."*

So exec always runs locally, as the bot's uid. Host access is an ordinary
command, which also deleted four costs: a second layer of startup files, special
handling of SSH exit 255, file-tool inconsistency, and any transport abstraction
in core.

### Why the file tools use `ssh://` instead of a mount

> *"The bots can currently only read and write files through the read tool and
> the write tool anyhow... why don't we just expose a path where those calls can
> go to the host system?"*

That removed the entire mount problem: no sshfs, no FUSE, no `/dev/fuse`, no
`CAP_SYS_ADMIN` — the capability discussion closed itself. The remote path is
resolved by the **host account's** permissions, so authority is exactly what the
key already grants.

> *"What would SSHFS be for anyhow? How would the user ever use it if they didn't
> have the FUSE subsystem... which is exactly what we don't want to put in the
> Docker image?"*

Nothing. It was dropped, and the prohibition is stated in §5 so nobody
reintroduces FUSE to "fix" a missing sshfs.

### Why the image is rootless, and the container as a whole is the boundary

> *"Can we use this rootless user namespace system... have Kikx run inside the
> root space and have all the bots user accounts isolated?"*

Yes, and that is the intended shape: Kikx is uid 0 **inside its own user
namespace** — real power within the container, none on the host — and bots are
non-root uids inside it. A compromised Kikx gets the container and nothing else.

### Why we advise and do not enforce on the host

> *"We should strongly caution and warn against having authorized keys in the
> home folder... but I don't think we should demand that a certain setup happen
> inside of Kikx, because we're not the masters of the world."*

Hence §7: guidance in setup, docs and at the moment a key is authorised, with
the verified snippet, and no requirement anywhere.

### The test for a close call

If an implementer hits a gap, these questions resolve it in the same direction:

1. **Does it require the host to change?** Then it is guidance, not a feature.
2. **Does it let a bot grant rather than present an identity?** Then it is wrong,
   however convenient.
3. **Does it add a capability to the container?** Only if there is no way to do
   it with the privileges we already have — and "no way" has to be demonstrated.
4. **Does it change host-mode Kikx?** Then it belongs behind a check that keeps
   host mode byte-identical to today.
5. **If it fails, does it fail loudly?** Silent degradation is how a bot ends up
   believing it has an identity it does not have.

## Storage: where bot homes live, and how they are bounded

Bots clone repositories and install toolchains, so a home is not a few kilobytes
of key material — it is real disk. Three separate questions, deliberately kept
separate.

### Image size

Pre-creating the homes at image build time costs **directories and inodes**, a
few KB of metadata per home. Layers store file *content*, and empty directories
cost essentially nothing. The image grows when repositories are written into the
container's writable layer — not from the accounts. **Accounts do not bloat the
image.**

### Location: a named volume at `/home/bots`

Everything a bot writes goes to the host filesystem through a volume, not into
the image. Two consequences, both wanted:

- the image stays slim regardless of what bots clone;
- **homes survive container rebuilds** — which resolves open question 2 (key
  rotation): a persisted home keeps its keypair, so host authorisations survive.

### Bounding it

| option | gives | cost |
| --- | --- | --- |
| **XFS project quota on `/home/bots`** | real per-directory hard limits; O(1) usage via `xfs_quota -c report` | host FS must be XFS with `prjquota`, or a dedicated XFS volume |
| **ZFS user quotas** (`userquota@2001=10G` on one dataset) | per-uid hard limits; O(1) usage via `zfs userspace`; no per-bot datasets | needs ZFS, which the owner's hosts already run |
| **Bind mount** | placement only — **no quota**; the limit still comes from the underlying filesystem | none, and it solves nothing on its own |
| **Loopback file per bot** | exact per-bot size | **rejected**: mounting a loop needs `mount()` inside the container, i.e. `CAP_SYS_ADMIN`. Host-side works but brings per-bot loop devices, awkward backups and no snapshots |
| whole-volume quota / `--storage-opt size=` | one limit for all bots | coarse |

**Cheap reporting needs one small coupling.** Per-bot usage lives in the host's
quota data, and `xfs_quota`/`zfs` are not inside the container. So the host writes
usage to a **status file** (one line per uid, on a timer) which the container reads.
Without that the plugin falls back to a TTL-cached `du`, which is the expensive
thing the guidance exists to avoid. Writing a status file is host configuration —
allowed, because the host admin owns host configuration.

**Rejected: a loopback image per bot.** It would give a hard per-bot quota, but
mounting it requires `mount()` in the container — precisely the capability this
design removed. A disk problem must not reopen the mount decision. (See §5.)

**Rootless deployments:** storage lives under `~/.local/share/docker` and
`--storage-opt size` is generally unavailable with fuse-overlayfs, so there the
quota belongs to the **host filesystem**, not to Docker. Document that rather
than pretend the flag works.

### Decided

Approved by the owner 2027-01-01. Implement this, not the alternatives:

1. A **named volume at `/home/bots`**, from day one.
2. **Real per-bot quotas**, by either supported mechanism — **XFS project
   quotas** on the bots volume, or **ZFS `userquota@<uid>`** on one dataset. Both
   are host-filesystem configuration set once by the administrator, with a
   documented one-liner; neither requires anything of the container.
3. **Usage comes from a host-written status file** (one line per uid, refreshed on
   a timer) that the plugin reads. This is what makes reporting O(1). The plugin
   labels the source: `enforced by user quota` when the file carries a quota,
   `advisory` when it does not. If no status file exists it may fall back to a
   TTL-cached `du`, and must say so.
4. **Prompt rendering is exactly three lines**, real numbers only:

   ```
   Disk: 8.9GB of 10GB allocated space used (89%).
   All bots: 34GB of 100GB pool used.
   Default per-bot allocation: 10GB, enforced by user quota.
   ```

   No invented figures, and no number presented as a limit unless it is one.

## Disk guidance: how a bot learns it is running out

Agreed 2027-01-01. Soft guidance, never a hard wall — a bot stopped mid-task
loses work it could have been warned about. Three surfaces, in ascending order of
how reliably a bot will notice them.

### 1. A disk tool

Reports the bot's home: allocation, used, available, and the share of the pool.
**It must say which kind of number it is** — an enforced filesystem quota, or a
computed share of a shared volume, because `statvfs` on a volume describes the
whole filesystem. Reporting a share as if it were a limit teaches bots something
untrue.

### 2. A shell function in the bot's own `.bashrc`

Not a hijacked `df` binary. Replacing a system binary would make the container
lie about itself to every script, installer and monitoring probe that parses
`df`, permanently, to reach one reader — and it is bypassable anyway
(`busybox df`, `os.statvfs`). A function in the bot's own startup file is
visible, overridable, scoped to its interactive shell, and affects no binary
anything else calls.

### 3. A prompt section, so the bot never has to look

The plugin contributes a **prompt section** rendered into the initial preamble and
again after every compaction:

```
Disk: 89% of your allocated space in use (8.9G of 10G).
```

and, over the line:

```
WARNING: you are 542M over your allocated disk space. Clean up files you no
longer need.
```

Compaction is exactly when a bot forgets, so that is where it must reappear.

**Two engineering constraints, both learned the hard way elsewhere:**

- **Do not `du` on every turn.** A full scan of a home holding cloned
  repositories is expensive and would run constantly. Use the filesystem's own
  accounting where it exists (XFS project quotas, ZFS `used`) — that is O(1) —
  and otherwise cache a `du` with a TTL, refreshing on the same events that
  rebuild the preamble.
- **Protect the prompt cache.** A section whose text changes every turn
  invalidates the cached prefix and costs far more than the information is worth.
  Render the percentage in **coarse buckets** (whole percent, or 5% steps) and
  keep the line's position stable, so the text changes only when the number
  genuinely moves.

### 4. In-band notices while working

If a bot crosses a threshold *during* a session, a router message is cheaper than
waiting for the next preamble: rate-limited to once per session per threshold, and
escalating — a notice at 80%, a firmer one past 100%, and something an **operator**
sees past 200%, because past a point a human has to act, not the bot.

### The layer that is not guidance

None of the above protects the host. A real filesystem quota (see "Storage") is
the catastrophic limit: it is not there to discipline bots, it is there so one
runaway clone cannot fill the machine. Guidance in-band for the bot; a ceiling at
the operator level. Different jobs, both needed.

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
2. ~~**Key rotation.**~~ **Resolved** by the named volume at `/home/bots`: a
   persisted home keeps its keypair, so host authorisations survive a rebuild.
3. **Cross-granting.** A bot authorised to a host account can add another bot's
   key there. Accepted as inherent to granting a shell; documented, not solved.
4. **Windows host install** needs the shell-portability fix before per-bot startup
   files mean anything there.
5. **Rootless container**: confirm pasta/slirp networking and LAN-addressed SSH
   work on the target hosts before the plan leans on them.
