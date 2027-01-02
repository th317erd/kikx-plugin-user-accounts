# M2 work order — the container, the seam, and the enforcing half

**Branch:** `build/m2`, cut from `beeb6c08`.
**Base:** `beeb6c08` — *"docs(m1): record that item 6 is closed, with the negative control"*,
the tip of `origin/build/m1`, 4 commits ahead of `main` (`a772ef5`), 0 behind.

**Authority chain, so a later reader can check this document against its sources:**

| level | source | what it decides |
| --- | --- | --- |
| owner | `docs/design.md` — decisions 1–7, decision record, "Why we advise and do not enforce on the host" | SSH is the boundary; warn, never validate |
| record | `docs/design.md` — "Core dependency", R1–R11, acceptance tests 1–8 | what M2 must satisfy |
| build | `docs/build/m1-work-order.md` | *"Do not touch the image or `kikx-docker`. That is M2."* |
| state | `docs/build/m1-report.md` | what M1 actually shipped, and what it left absent |
| this | `docs/build/m2-work-order.md` | M2 only |

Read `docs/design.md` completely before starting, including R1–R11. R1, R4, R5, R6
and R7 are M2's own work; the rest are guards M2 must not break.

---

## §0. Measured starting state

Every number below was produced by running the command, at `beeb6c08`, not carried
over from a report.

```
$ git rev-parse HEAD                     -> beeb6c08
$ git rev-list --count beeb6c08..main    -> 0
$ git rev-list --count main..beeb6c08    -> 4
$ node --test spec/*-spec.mjs
  ℹ tests 61  ℹ pass 61  ℹ fail 0  ℹ skipped 0  ℹ todo 0
```

Files M1 delivered (bytes, at `beeb6c08`): `index.mjs` 5,057 · `lib/account-name.mjs` 1,219 ·
`lib/uid-pool.mjs` 4,715 · `lib/home-provision.mjs` 4,291 · `lib/status-file.mjs` 3,144 ·
`lib/bootstrap-identity.mjs` 3,994 · `tools/disk-tool.mjs` 4,609 · `tools/status-tool.mjs` 3,556,
plus 8 spec files (61 tests).

**What M1 proved, and it matters for M2's regression gate:** the 61/61 is not
decoration. In a scratch copy with the status-tool registration removed and `onInit`
neutered, the suite drops to **53 pass / 8 fail**. The assertions bite.

**What M1 left absent — not stubbed, absent.** Quoting `m1-report.md`:

- real uids and `chown` need privilege, and **the integration spec that would prove
  them does not exist** — so `skipped 0` must not be read as "integration is covered";
- the **exec-time identity field** is a core change, out of scope by design;
- quota enforcement is modelled `enforced` vs `advisory`, never invented.

M2's job is exactly those three plus the image. Nothing in §4 re-opens M1's modules;
where M2 extends one, the item says so and names the file.

---

## §1. The seam dependency, pinned

**This is a pinned external reference, not a note that core should implement something later.**
The plugin's real-uid behaviour depends on code that exists in the Kikx core repository
(`github.com/…/kikx`, the repo this plugin is *not*), on branches that are **pushed and
not merged to `main`**.

| ref | sha | what it is |
| --- | --- | --- |
| **`origin/plugin/user-account`** | **`29b79d23`** | **THE PIN.** `feat(isolation): degraded-mode visibility for per-bot execution identity` |
| `origin/plugin/identity-landing` | `a262ce27` | `feat(agents): per-bot execution identity, store and degraded-mode visibility` — **an ancestor of `29b79d23`** |
| `origin/plugin/identity-coherence` | `efef64b1` | slice 1 (`execution identity seam (slice 1)`), **diverged** — 2 ahead / 1 behind `29b79d23`, and it has no `agent-identity-store.mjs` |
| `origin/main` | `82f6730a` | **no identity carriage at all** (`identity|uid|gid` = 0 hits in the exec seam) |

**`29b79d23` is the pin because it is the measured superset, not because it is named here.**
`a262ce27` is an ancestor of it; `efef64b1` is not, so pinning `efef64b1` would silently
lose the store and the degraded-mode visibility. Pin the branch **and** the sha: a branch
is a moving target and a sha alone does not say where it came from.

### What the pin provides, measured at `29b79d23`

- `src/core/tools/execution-identity.mjs` present — `assertExecutionIdentity` (all-or-nothing
  uid+gid+user+home), `resolveExecutionIdentity`, `applyExecutionIdentity`, `isExecutionIdentityDenied`,
  `describeIdentityDowngrade`; sets `HOME`, `USER`, `LOGNAME`, `TMPDIR` alongside the uid (R4).
- `src/core/config/child-env.mjs` present — the child-env allowlist. Without it the seam
  spreads the full ambient environment into every bot child.
- Exec seam: `identity` resolved per request (`resolveRequestIdentity`, params win over the
  constructor), applied at normalisation, `uid`/`gid` handed to `spawn`, EPERM degrade-and-warn.
- `src/core/isolation/isolation-status.mjs` — the getent-based account resolver and probe.
- `src/core/agents/agent-identity-store.mjs` — the advisory report row.

### What the pin does **not** provide — see §2. Do not assume it is complete.

### 1.1 Merging the seam to `main` is the owner's decision, not this build's

The seam exists on three pushed branches and is not on `main`. **M2 must not merge it,
rebase it, cherry-pick it, or push to any core branch.** That is a merge decision for
Wyatt. M2's obligation is to make the plugin behave correctly *whichever* the answer is —
which is what §3 is for.

---

## §2. The measured gap: the design asks for **two** core changes, **one** ships

`docs/design.md`, "Core dependency", is unambiguous:

> - an `identity: { uid, gid }` field threaded through normalisation and `spawn`,
>   defaulting to `null` (current behaviour);
> - **unknown request keys rejected rather than dropped**, so a privilege field can
>   never vanish silently.

And acceptance test 8 is the test for the second half:

> 8. An unknown field on an exec request **throws** instead of being dropped.

**Measured, this half does not exist on any available ref.** There is no allow-list, no
key comparison and no throw — `ALLOWED|allowedKeys|KNOWN_KEYS|Object.keys(` returns **no match**
in the exec seam at `29b79d23`:

```
$ git show <ref>:src/core/tools/local-command-execution-service.mjs \
    | grep -cE 'Unknown|unknown|not supported|unexpected|Unrecognised|unrecognized'
29b79d23  -> 1   (and it is not key validation)
efef64b1  -> 0
82f6730a  -> 0
```

**Read that `1` before trusting it.** The single hit at `29b79d23` is
`local-command-execution-service.mjs:231` — `typeof process.getuid === 'function' ? process.getuid() : 'unknown'`,
a fallback *string* in a warning line. It is not key validation, and a grep count alone would
have over-claimed here in either direction. The substance is proved by reading
`normalizeExecutionRequest`: it builds a fixed object from named params and never inspects the
keys it did not name, so an unknown key is dropped without comment.

`normalizeExecutionRequest` still hand-picks its keys (`command`, `cwd`, `env`, `shell`,
`stdin`, `timeoutMs`, …) and **silently discards everything else**. That is the exact
behaviour the design calls out as the reason a privilege field can vanish.

**Consequence, stated plainly so no one is surprised at the end:** acceptance test 8 is
**not implementable in this repository against any currently existing core ref.** It is an
upstream gap. M2 records it as a blocked item with a named owner action; it does not fake
it, does not skip it silently, and does not relax the assertion until it passes.

> **Upstream item, not M2's to fix:** "reject unknown exec-request keys" must land in core
> (the natural place is beside the identity work, since identity is the field whose silent
> loss motivates it). Until it lands, M2's own defences are supply-side: see M2-4.

---

## §3. The dual-path rule — binding on every item

Every M2 item that involves real uid enforcement must specify **both** behaviours and have
a test for each. "The seam will be there" is not an assumption this order permits.

| | **path (a) — seam present** | **path (b) — seam absent (core `main` 82f6730a)** |
| --- | --- | --- |
| detection | capability probe reports `enforced` | probe reports `advisory`; **never** `enforced` by timeout, by absence of error, or by assumption |
| command run | as the bot's uid, `HOME`/`USER`/`LOGNAME`/`TMPDIR` set | as the install user |
| what the bot is told | its own identity | **that it has no separate identity**, once, on the status surface |
| failure | EPERM downgrades to (b) with the cause recorded, once per process | n/a — (b) is the floor |
| forbidden | — | silently behaving like (a); claiming an identity it was not given |

**Path (b) is not a degraded code path bolted on afterwards — it is the default and the
floor.** A bot must never believe it has its own identity when it does not; that sentence
is the design's own, and it is the single rule most likely to be broken by accident.

### 3.1 Capability detection must not be a guess

New file `lib/seam-capability.mjs`. It answers one question — *does the executor in front of
me actually apply a uid?* — with a tri-state result: `enforced`, `advisory`, `unknown`.

- `unknown` is a real answer and must be reported as itself. It is **never** collapsed
  into `enforced`.
- Detection is by inspecting the executor's own surface (does it expose the identity API
  and accept an identity request), not by running a command and inferring from the fact
  that nothing errored. A probe that treats "no error" as "enforced" is the bug this file
  exists to prevent.
- It must not write, must not spawn a child, and must be cheap enough to call once at boot.

**Negative control, required:** with a stub executor that has no identity support, the probe
must report `advisory`. A test that passes against both a supporting and a non-supporting
stub proves nothing and must be rejected in review.

---

## §4. Scope — M2 items

Each item states its path (a)/(b) behaviour and what proves it. File names are proposals;
renaming is fine if the report says why.

### M2-1 — `lib/seam-capability.mjs` (new) — the tri-state probe
Per §3.1. The single place the plugin decides whether it may claim enforcement.
**Proves:** three specs — supporting stub → `enforced`; non-supporting stub → `advisory`;
malformed/absent executor → `unknown`, and `unknown` never equals `enforced` in the
reporting path.
**Both paths:** this module *is* the mechanism for both, so it is tested against stubs for
each, plus one real-shape object reflecting `82f6730a`'s seam.

### M2-2 — supply the identity, server-side only (new `lib/exec-identity.mjs`)
The seam **carries** identity; on `29b79d23` nothing **supplies** it — the seam is
constructed in core with `cwd` only, and the process-manager has no identity reference.
M2 supplies it from the plugin side, resolved per bot.

- Resolution order: the bot the request is authenticated as → `accountNameFor(botID)` →
  the assigned uid from the pool's own record / GECOS → an all-or-nothing identity object
  (`{uid, gid, user, home}`) or `null`.
- **Never from model/tool input.** A caller-supplied `identity` field on a request must be
  discarded, not honoured. The seam gives a caller-supplied identity precedence, so a
  model-facing field that reaches it is a privilege-escalation surface: measured, an
  injected `identity:{uid:0,…}` survives normalisation and reaches `spawn` today.
- Partial identity (uid without gid/user/home) is a `TypeError` in the seam's own
  validation; M2 must produce all four or `null`.
- **Path (a):** identity supplied, `spawn` receives uid/gid. **Path (b):** probe says
  advisory → supply nothing, and the status surface says so.
**Proves:** a request carrying a bogus `identity` never produces a uid on the spawn options;
with no assigned bot the resolved identity is `null`, not a fabricated one.

### M2-3 — the integration spec that M1 left absent (new `spec/integration-spec.mjs`)
M1's report calls this out as the honest gap: the work order assigned real uids, `chown`
and sshd to an integration spec, **and that file does not exist**.

- **Placement is not free.** `package.json` runs `node --test spec/*-spec.mjs`, which
  **does not match a nested directory** — measured: an integration spec at
  `spec/integration/int-spec.mjs` is not executed at all, so it would report nothing and
  look like a pass by absence. M2 either puts the file at `spec/integration-spec.mjs` or
  widens the script to `node --test "spec/**/*-spec.mjs"`; whichever is chosen, **prove the
  file is actually collected** by making it print its test count into the run, and say in
  the report which was done. A suite that skips a whole file silently is the same
  dishonesty as a skipped test that looks like a pass.
- Privilege detection first, with a named reason when it cannot proceed. `test(..., {skip})`
  with a **printed reason** is acceptable; a silent pass, a commented-out test, or a test
  that asserts nothing is not. M1's rule stands: *"Never make a skipped test look like a pass."*
- Covers design acceptance tests 1, 2, 4 and the missing T9–T14, as far as privilege allows:
  two bots get different uids and cannot read each other's `~/.ssh`; a home survives a
  restart with its uid unchanged; a home recorded for bot A and assigned to bot B is
  refused or archived, never adopted (R5/T12); pool exhaustion at the 65th bot fails with
  a clear message (T9); `HOME` is the bot's own home under its uid, proven by `pwd` and by
  reading `$HOME/bot-id` (T10, R4); `ssh host` with a passphrase-protected key **fails fast**
  rather than hanging (T13/R3); the `accounts` command refuses a non-operator caller (T14/R7).
- **Both paths:** each case states what it asserts when the seam is absent — for several
  (T10 in particular) the honest answer is "cannot be asserted; mark blocked with the reason",
  and that must be visible in the report, not folded into a pass count.

### M2-4 — supply-side hardening, because the upstream half is missing (extends `index.mjs`)
Design acceptance test 8 cannot be satisfied upstream (§2). M2 does what it *can* on its own
side and says clearly that the rest is upstream:

- the plugin **strips** any caller-supplied `identity` (and any other privilege-shaped key)
  from a request before handing it on, at the one place the plugin controls the request;
- the strip is unconditional — it does not depend on the probe's answer, because a
  privilege field must not become accepted merely because the seam is absent;
- **does not** claim this equals "unknown keys throw". It is a mitigation, and the report
  says which half of the design requirement remains unmet and by whom.
**Proves:** a request carrying `identity:{uid:0,…}` (and `uid`, `gid` separately) reaches the
executor with those keys absent. **Negative control:** comment out the strip → the identity
reaches the executor and the test fails. A test that passes with and without the strip is
not evidence.

### M2-5 — the `ssh://` file tools (new `tools/file-tool.mjs`)
Design decision 4 is not built in M1 at all. Reads, writes and lists over the SFTP
subsystem; a path the host account cannot reach is refused **by the host**, not by us
(acceptance test 5). No mounts, no FUSE, no `CAP_SYS_ADMIN` (decision 5, acceptance test 7).
This item is **not seam-dependent** — it works identically on main and on the pin, and it is
the largest genuinely-independent piece of M2. Keep it that way.

### M2-6 — the `accounts` operator command (new `tools/accounts-command.mjs`, R7)
Lists assignments and shows the public key per bot. **Operator-only** — a bot calling it
must be refused (T14). It exposes bot IDs and public keys; treat that as the sensitive
surface it is. No secrets, no private key material, ever, in output or in a log line.

### M2-7 — image and volume work — **BLOCKED, input missing**
The M1 work order assigns the image and `kikx-docker` to M2: pre-provisioned accounts at
build (R1), rootless and the container as the boundary, `no /dev/fuse`, no `CAP_SYS_ADMIN`,
no mount; the named volume at `/home/bots` so homes survive rebuilds; the host-side
status-file writer. All of it lives outside this repository.
**I could not resolve a `kikx-docker` source in this environment**, and I will not invent a
path, a Dockerfile, or a compose file to look complete. M2 records this item with the exact
inputs it needs — repos, refs, base image, the host's filesystem choice for quota — and does
not start it. If those inputs arrive, this item is written as its own order.

### M2-8 — the docs the operator actually reads
`README.md` currently says *"Design only. Nothing is implemented"* — false since M1, and
actively misleading given M1 shipped 61 tests. Correct it to the measured state. Then, per
the owner's decision: **document and advise, never validate or refuse.** The operator
section says what to add to a host (the bot's public key in the chosen account's
`authorized_keys`), how to revoke (delete the line), and that Kikx **requires nothing** of a
host's sshd configuration. It must not contain a validation step, a probe of the host's sshd,
or language implying the plugin will check that the operator complied — per-bot host accounts
are a **hardening recommendation**, not a precondition, and SSH plus `authorized_keys` *is*
the boundary.

---

## §5. Regression gate — the part that must not move

1. **`node --test spec/*-spec.mjs` at 61 tests, 61 pass, 0 fail, 0 skipped, 0 todo** on the
   M1 surfaces, at every commit on `build/m2`. Not "≥61": the same 61 assertions must still
   pass, and any new test is additional.
2. **The negative control must still bite.** Remove the status-tool registration and neuter
   `onInit` in a scratch copy, and the suite must drop from 61/61 to **53 pass / 8 fail**.
   **Re-measured at `beeb6c08` while writing this order — it reproduces exactly: 61 tests,
   53 pass, 8 fail.** (A first, sloppier control that only stubbed the `onInit` *signature* and
   left the body intact gave 51 pass / 1 fail — a reminder that the control has to actually
   remove the behaviour. Apply it as: drop the `registerTool(STATUS_TOOL_NAME …)` line, replace
   `boot = await bootstrapIdentity(…)` with `boot = undefined`, and drop `STATUS_TOOL_NAME` from
   the returned `tools` array.) If M2 cannot reproduce 53/8, M2 has loosened M1's assertions to
   accommodate itself, which is the failure mode this gate exists to catch.
3. **M2 must run against core `main` (`82f6730a`) alone**, with no core change, no patched
   core, no local branch. Every seam-gated item is marked and reports its path-(b)
   behaviour. Nothing may be silently skipped: the report carries a table of every
   seam-gated test with `pass` / `fail` / `blocked (reason)` / `not applicable (reason)`.
4. **Runnable-against-main is itself a test**, not a claim: the probe in (b) mode plus the
   M1 suite green with no identity available.

---

## §6. Constraints that are not negotiable

- **SSH + `authorized_keys` is the boundary.** Kikx warns, documents and advises. It does
  not validate, enforce, or refuse a host's SSH setup.
- **Per-bot host accounts are a hardening recommendation, not a precondition.** Nothing may
  fail, block, or refuse because an operator has not created one.
- **Warn, never gate.** If a check cannot tell, it reports and continues.
- **No host mutation from the plugin.** No `sshd_config` edits, no `useradd` at runtime, no
  `sudoers`, no mounts, no key creation on a host.
- **No secrets in the repository.** No private keys, no tokens, no host names, no addresses.
  Public keys only, and only where the operator is meant to see them.
- **Do not merge, rebase, cherry-pick or push to any Kikx core branch.**
- **Never make a skipped test look like a pass.**

---

## §7. M2 does **not** include

- Merging the seam to core `main`, or choosing that merge's timing. Wyatt's decision.
- Fixing the upstream "reject unknown exec-request keys" gap. M2 mitigates and reports it.
- Quota enforcement. It stays modelled as `enforced` vs `advisory`; the ceiling belongs to
  the host filesystem, not to us.
- Cross-granting (design open question 3). Accepted, documented, not solved.
- Isolation *against Kikx*. Kikx can read every home; the isolation bought here is
  **between bots**. Do not imply otherwise in any doc or log line.
- Per-bot `PrivateTmp`. `/tmp` stays shared (R6); `TMPDIR=$HOME/tmp` reduces the blast radius
  and the limitation is documented.
- Windows host portability (open question 4).
- Any change to `lib/account-name.mjs`, `lib/uid-pool.mjs`, `lib/home-provision.mjs`,
  `lib/status-file.mjs`, `tools/disk-tool.mjs`, `tools/status-tool.mjs` **other than** an
  extension a specific item above names. M1's 61 tests are the contract.

---

## §8. Deliverable

`docs/build/m2-report.md`, on branch `build/m2`, pushed, plus:

1. **What was built**, with file sizes, against each item in §4 — including the items that
   are blocked, with the input each is missing.
2. **The test ledger:** the 61/61 baseline re-run, the negative control (53/8), every new
   test, and the seam-gated table from §5.3.
3. **The path (a)/(b) matrix**, filled in with what was actually measured for each item.
4. **What the pin is, in the report's own words**, with the sha, so the dependency is not
   left to this document's memory.
5. **Every place this order or the design was found wanting**, with evidence. The design is
   a decision record, not scripture — but contradicting it needs a reason written down.

Commit in small steps, `npm test` before each. Do not force-push. Do not rewrite `main`.

---

## Appendix — measurement log

| claim | how it was measured |
| --- | --- |
| `beeb6c08` is M1's tip | `git rev-parse`, `git log --oneline -1 beeb6c08` → *"docs(m1): record that item 6 is closed…"* |
| `main` is contained in it | `git rev-list --count beeb6c08..main` → 0 |
| 61/61 at `beeb6c08` | `node --test spec/*-spec.mjs` → tests 61, pass 61, fail 0, skipped 0, todo 0 |
| 53/8 negative control | `m1-report.md`, "Item 6 has since been closed" — to be re-proved in M2 (§5.2) |
| pin is a superset | `git merge-base --is-ancestor a262ce27 29b79d23` → true; `efef64b1` → false (2 ahead / 1 behind), no `agent-identity-store.mjs` |
| `29b79d23` off main | `git rev-list --count 82f6730a..29b79d23` → 4 ahead, 0 behind |
| main has no identity | `identity|uid|gid` in the exec seam at `82f6730a` → 0 hits |
| pin has identity | 41 `identity|uid|gid` mentions in the exec seam at `29b79d23`; `execution-identity.mjs`, `child-env.mjs`, `isolation-status.mjs`, `agent-identity-store.mjs` all present |
| unknown-key rejection absent | no `ALLOWED|allowedKeys|KNOWN_KEYS|Object.keys(` in the exec seam at `29b79d23`; the one `unknown` grep hit is `:231`, a `'unknown'` fallback string, not validation |
| caller-supplied identity is honoured | seam `resolveRequestIdentity` — params win over the constructor (read at `29b79d23`) |
| test glob excludes nested dirs | `package.json` → `node --test spec/*-spec.mjs`; measured that `spec/integration/int-spec.mjs` is not matched by that glob |
| 53/8 negative control reproduced | faithful control at `beeb6c08`: 61 tests, **53 pass / 8 fail** (a weaker signature-only stub gave 51/1 — recorded so the number is trusted, not copied) |
| `kikx-docker` unavailable here | searched `/home/wyatt` for a `kikx-docker` tree; not found. M2-7 is blocked on it, not invented |
