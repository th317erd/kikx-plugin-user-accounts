# M1 report — identity, homes, and the read-only surfaces

- **Branch:** `build/m1` @ `57b24bbd` — `feat(m1): identity, homes and the usage surfaces` (1 commit ahead of `main`)
- **Verified:** 2027-01-02, by an independent fresh clone (not the builder's worktree) on `node v24.24.0`
- **Scope check:** this repository only. No Kikx core file, no image, no `kikx-docker` was touched.

## What was built

| file | bytes | role |
| --- | --- | --- |
| `lib/account-name.mjs` | 1,219 | deterministic account name from a bot ID, leading letter + hash, no map |
| `lib/uid-pool.mjs` | 4,715 | uid allocation by scanning `/home/bots`, GECOS encode/decode, named exhaustion error |
| `lib/home-provision.mjs` | 4,291 | home create/repair at `0700`, `bot-id`, `tmp/`, generated `.ssh/config` |
| `lib/status-file.mjs` | 3,144 | parse `uid used_bytes quota_bytes updated_at`, staleness → `advisory` |
| `tools/disk-tool.mjs` | 4,609 | allocation / used / available / pool totals + explicit `enforced` vs `advisory` |
| `index.mjs` | 3,086 | `setup(provide)`, deployment mode, host-vs-container degradation |
| `spec/*-spec.mjs` (7 files) | 17,657 | `node:test` per module, plus a design spec |

## What the tests prove

`npm test` → **47 tests, 47 pass, 0 fail, 0 cancelled, 0 skipped, 0 todo**, 123.9 ms.

The assertions that carry the real risk are present and named for what they guard:

- `allocation never returns a uid already in use`
- `an exhausted pool throws a named error instead of sharing a uid` (R2)
- `a home recorded for another bot is refused, never adopted` (R5)
- `a home belonging to another bot is refused` (R5)
- `a stale line is advisory even when it carries a quota` (R9)
- `a fresh line without a quota is advisory, never a limit`
- `the disk tool never labels a share as a quota` / `pool totals … report no quota when none is set`
- `checkHomeModes reports a loosened mode instead of passing quietly`
- `host mode is reported as host, not as a failure`

`spec/design-spec.mjs` additionally pins five decisions from the design record (no FUSE / `CAP_SYS_ADMIN` for sshfs, no target argument on the shell tool, host install unchanged, the single named core dependency, decision record present), so a later edit cannot quietly contradict the record.

## The finding this report exists for — item 6 is only half built

The work order's item 6 asks `index.mjs` to wire *"a status tool, a disk tool, and a boot hook that assigns and provisions"*. Measured, that is not what the branch contains:

- imports in `index.mjs`: **one** — `import { DiskUsageTool } from './tools/disk-tool.mjs';` (line 22)
- tools registered: **one** — `registry.registerTool('kikx:user-accounts-disk', ConfiguredDiskUsageTool)` (line 70)
- consumers of `lib/account-name.mjs`, `lib/uid-pool.mjs`, `lib/home-provision.mjs`: **none outside `spec/`**

So the status tool does not exist, the boot hook does not exist, and the three identity modules (10,225 B) are unreachable from the plugin entry point. The 47/47 run is honest — it is simply not evidence that the plugin *uses* any of it. A module whose only caller is its own spec is not delivered.

**Recommendation:** close this before M2, one of two ways, and say which in the commit:
1. wire `accountNameFor` → `allocateUid` → `provisionHome` into a boot hook in `setup(provide)`, and register the status tool; or
2. state in `index.mjs` that these three are a library awaiting the core identity seam, and make the omission deliberate rather than accidental.

## Item 6 has since been closed

Commit `532b090` on this branch wires what the finding above said was missing. The
finding is kept verbatim so the record shows what was true when it was measured.

| added | bytes | role |
| --- | --- | --- |
| `tools/status-tool.mjs` | 3,556 | read-only identity report: account name, uid, home, provisioned state, home-mode problems |
| `lib/bootstrap-identity.mjs` | 3,994 | assign-then-provision, idempotent, degrades to a reported result |
| `index.mjs` | 5,057 | registers BOTH tools and exposes `lifecycleHooks({onInit})` |

`onInit` is the loader lifecycle name, and the loader runs it after every provide
callback has fired — that is the boot hook the work order asked for.

`npm test` is now **61 tests, 61 pass, 0 fail**. The negative control matters more
than the green: in a scratch copy with the status-tool registration removed and
`onInit` neutered, the suite drops to **53 pass / 8 fail**. The new assertions bite.

Still true, and still not done here: real uids and `chown` need privilege, and the
integration spec that would prove them still does not exist. The exec-time identity
field is still the separate core seam.

## Stubbed, or deliberately absent in M1

- **Real uids, `chown`, sshd:** the work order assigns these to an integration spec that skips unless it can prove privilege. **That file does not exist.** The surface is absent, not skipped — so `skipped 0` must not be read as "integration is covered".
- **Exec-time identity field:** a Kikx core change, out of scope by design (see `docs/design.md`, "Core dependency").
- **Quota enforcement:** modelled as `enforced` vs `advisory` and never invented; no enforcement is implemented, which is what the design asks for.

## Process deviation

The work order asked for small commits with `npm test` before each. The branch arrives as a **single** commit covering all eleven files, so the per-step test history it wanted does not exist. Not a correctness problem — a lost audit trail.

## Exact commands

```bash
git clone -b build/m1 https://github.com/th317erd/kikx-plugin-user-accounts.git
cd kikx-plugin-user-accounts
npm test                                  # 47/47
node --test spec/uid-pool-spec.mjs        # one module at a time
grep -nE "^import" index.mjs              # shows the single import above
```
