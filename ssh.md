# SSH

Client-side notes. The client config lives in `~/.ssh/config`.

## Contents

- [Offer only the key each host needs](#offer-only-the-key-each-host-needs) (`IdentitiesOnly`)
- [Prefer post-quantum key exchange on macOS](#prefer-post-quantum-key-exchange-on-macos) (`KexAlgorithms`)
- [Run a command on the server right after login](#run-a-command-on-the-server-right-after-login) (`ssh -t`)

## Offer only the key each host needs

By default the client offers every key loaded in the agent. A server that allows only a few
attempts can then reject you with `Too many authentication failures` before it reaches the
right key. `IdentitiesOnly yes` makes the client offer only the `IdentityFile` set for that
host ([explanation](https://serverfault.com/a/515214/530228)).

```ssh-config
Host *
    IdentitiesOnly yes

Host github.com
    User git
    IdentityFile ~/.ssh/private_key_for_github

Host 1.2.3.4
    Port 1111
    User username
    IdentityFile ~/.ssh/private_key_onetwothreefour
```

## Prefer post-quantum key exchange on macOS

*Checked 2026-12 on macOS 27.2.1 with OpenSSH_10.5p1.*

**Why:** Apple's `/etc/ssh/crypto.conf` (a symlink to `/etc/ssh/crypto/apple.conf`) contains
`KexAlgorithms ^ecdh-sha2-nistp256`. This puts P-256 ahead of `mlkem768x25519-sha256`, the
post-quantum hybrid key exchange that OpenSSH uses by default. The ciphers and MACs in that
file (AES-GCM, HMAC-SHA2) are fine as they are.

**Still needed?** Only while this prints the P-256 line:

```bash
grep -i kex /etc/ssh/crypto/apple.conf
```

**Fix:** add this as the first line of `~/.ssh/config`, above any `Host` or `Match` block.
It changes only your account, needs no sudo, and macOS updates don't undo it.

```ssh-config
KexAlgorithms ^mlkem768x25519-sha256,sntrup761x25519-sha512
```

**Check it:**

```bash
ssh -G host | grep -i kexalgorithms                    # mlkem768x25519-sha256 is listed first
ssh -v user@host exit 2>&1 | grep "kex: algorithm"     # mlkem768x25519-sha256 was negotiated
```

If the server's OpenSSH is too old for ML-KEM, the connection falls back to the next shared
algorithm.

## Run a command on the server right after login

```bash
ssh -t user@host htop
```

Commands that need a terminal, such as `htop`, need `-t` to force a TTY
([explainshell](https://explainshell.com/explain?cmd=ssh%20-t)).
