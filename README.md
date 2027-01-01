# kikx-plugin-user-accounts

Per-bot Unix user accounts **inside the Kikx container** — one identity, one
home, one SSH keypair per bot — so that host access is granted, named and
revoked per bot instead of being shared by everyone.

## Status

Design only. Nothing is implemented; the plan is complete in
[`docs/design.md`](docs/design.md).

## The shape, in five lines

- Accounts are **pre-provisioned in the image** (a non-root container cannot
  `useradd`); the plugin **assigns** one uid per bot and records the bot ID in
  the account's GECOS comment.
- Each bot's home is `0700` and holds its keypair, `~/.ssh/config` and shell
  startup file. The **key comment carries the bot ID**.
- A bot reaches a host by running **`ssh host …`** itself. There is no `target`
  argument on the shell tool.
- File tools accept **`ssh://host/path`** and use the SFTP subsystem — no
  mounts, no FUSE, no `CAP_SYS_ADMIN`.
- **Kikx run directly on a host is unchanged**: no accounts, no mapping, no SSH
  setup. The plugin degrades explicitly and says so.

## Authorisation stays with the operator

The plugin generates a key; the operator adds it to whichever host account they
choose. Revocation is deleting that line, and the sshd log names the bot. Kikx
requires nothing of a host's sshd configuration — it only documents the
trade-offs.

## Licence

MIT.
