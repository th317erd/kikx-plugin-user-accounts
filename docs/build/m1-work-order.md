# M1 work order — identity, homes, and the read-only surfaces

Owner 2027-01-01: *"spin up your own engineered (balanced) team of bots to start
building this plugin. In a new child-session please."*

Read `docs/design.md` first, completely, including the review findings. They are
not background reading: R1–R6 are the difference between a working build and one
that appears to work.

## Team (balanced, four roles)

| role | agent | job |
| --- | --- | --- |
| recon | `scout` | read the design, `kikx-plugin-transcribe` as the plugin reference, and the core seam files; return compressed context |
| plan | `planner` | turn the scope below into an ordered task list with file names and test names |
| build | `worker` | implement it, tests first where practical |
| review | `reviewer` | adversarial pass against the design, then against R1–R6 |

Every role must read `docs/design.md` itself; summaries are not a substitute.

## Scope — M1 only

Everything here is implementable **without touching Kikx core**. If a task turns
out to need a core change, stop and record it; do not make the change.

1. **`lib/account-name.mjs`** — derive an account name from a bot ID: a leading
   letter plus 60 bits of a hash, ≤16 chars. Deterministic, no map.
2. **`lib/uid-pool.mjs`** — allocate a uid by scanning `/home/bots` for the highest
   uid in use and taking the next free one (R2: never hash into the pool). Encode
   and decode the bot ID in the GECOS comment. Pool exhaustion raises a named
   error with the operator action.
3. **`lib/home-provision.mjs`** — create/repair a home: `0700`, owned by the bot's
   uid, containing `bot-id`, `tmp/`, and a generated `.ssh/config`. On a bot-ID
   mismatch, refuse and report (R5). Generate `BatchMode yes`,
   `StrictHostKeyChecking accept-new`, `ControlMaster auto`, `ControlPersist 60s`
   (R3).
4. **`lib/status-file.mjs`** — parse the host-written usage file (`uid used_bytes
   quota_bytes updated_at`), treat a file older than 3× the interval as **advisory**
   with an explicit note (R9), and never invent a quota.
5. **`tools/disk-tool.mjs`** — one tool returning allocation, used, available, pool
   totals and an explicit `enforced` / `advisory` label.
6. **`index.mjs`** — wire the above into `setup(provide)`: a status tool, a disk
   tool, and a boot hook that assigns and provisions. **Degrade explicitly**: no
   pool or no privilege → report host-mode behaviour, never pretend.
7. **Specs** — `node:test`, one file per module, plus:
   - name derivation is deterministic and ≤16 chars;
   - uid allocation never returns a used uid, and exhaustion throws;
   - GECOS round-trips a bot ID;
   - home provisioning sets `0700` and refuses a foreign bot ID;
   - the generated ssh config contains the three R3 directives;
   - a stale status file reports `advisory`;
   - the disk tool never labels a share as a quota.

Anything requiring real uids, `chown` or sshd belongs in an **integration** spec
that skips unless it can prove it has privilege. Never make a skipped test look
like a pass.

## Rules

- **Do not touch Kikx core.** The identity seam is a separate change.
- **Do not touch the image or `kikx-docker`.** That is M2.
- Work on branch **`build/m1`**, commit in small steps, run `npm test` before each
  commit, push the branch. Do not force-push; do not rewrite `main`.
- No secrets in the repository. No host names, no keys.
- If the design is wrong or ambiguous, say so in the report with the evidence; the
  design is a decision record, not scripture, but contradicting it needs a reason
  written down.

## Deliverable

`docs/build/m1-report.md` — what was built, what the tests prove, what is stubbed,
every place the design was found wanting, and the exact commands to run it. Plus a
pushed `build/m1` branch.
