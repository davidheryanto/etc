# macOS Keychain in SSH sessions

macOS keeps user secrets in the *login Keychain*, which is unlocked automatically when you log in graphically but **stays locked from SSH sessions** (a different macOS security context). CLI tools that stash auth in Keychain (Claude Code, `gh`, `aws`, `op`, etc.) work fine when run from the console but prompt for re-login from SSH. Symptom: "I authenticated this tool yesterday on the console, why is it asking me to log in again from SSH?"

## Preferred: tool-specific file/env auth

This is the headless exception to the keyring-first rule in [secrets.md](secrets.md); on a desktop you sit at, keep tokens in the Keychain. Most Keychain-using CLIs have a way to bypass the Keychain. The auth then lives in a file or env var readable by your UID, so it works identically in console, SSH, `.envrc`, scripts, and cron.

- **Claude Code**: run `claude setup-token` once on the console (opens a browser to confirm) to generate a long-lived (~1 year) OAuth token. Export it in `~/.zshrc`:
  ```bash
  export CLAUDE_CODE_OAUTH_TOKEN="<token>"
  ```
  Then `chmod 600 ~/.zshrc`, because the default 644 is world-readable, which defeats the point of moving the token off Keychain. (Alternative: keep `~/.zshrc` shareable and put just the secret line in a sourced `~/.zshenv.local` you `chmod 600`.)
  **Keeps your Pro/Max subscription billing**, works over SSH, no Keychain needed. This is Anthropic's [documented pattern](https://code.claude.com/docs/en/authentication) for remote-only hosts. The alternative `ANTHROPIC_API_KEY` is also accepted but switches billing from subscription to API pay-as-you-go; usually not what you want if you have a plan.
- **`gh`**: re-login with `env -u GH_TOKEN gh auth login -h github.com --insecure-storage` (the `env -u` is needed if `GH_TOKEN` is already exported, since `gh auth login` refuses to run otherwise). Token moves from Keychain to `~/.config/gh/hosts.yml`, mode 600. Re-run once per account if you have multiple. Verify with `gh auth status`: no entry should show source `keyring`.
- **`aws`**: file-based by default (`~/.aws/credentials`); Keychain only enters the picture via opt-in `credential_process` flows.
- **`op` (1Password CLI)**: no flat-file fallback. For headless use, switch to a [service-account token](https://developer.1password.com/docs/service-accounts/): `export OP_SERVICE_ACCOUNT_TOKEN=...`.

Tradeoff: a file/env-stored token is readable by any process with access to the file (= shell as you, or root). Keychain requires unlocking first, which is meaningfully better in multi-user contexts. On a single-user home Mac the gap is mostly theoretical: anyone with shell as you can also run `security unlock-keychain` (still needs the login password, but trivially phishable).

## Fallback: generic Keychain workarounds

For tools without a file/env escape:

1. **`security unlock-keychain`: canonical SSH workaround.** Unlock the user Keychain in the SSH session itself; the `security` CLI talks to `securityd`, which honors the file-backed unlock state regardless of audit session. Wrap in a per-tool function in `~/.zshrc` to auto-unlock on first call:
   ```bash
   <tool>() {
     if [ -n "$SSH_CONNECTION" ] && [ -z "$KEYCHAIN_UNLOCKED" ]; then
       security unlock-keychain ~/Library/Keychains/login.keychain-db
       export KEYCHAIN_UNLOCKED=true
     fi
     command <tool> "$@"
   }
   ```
   One macOS login password prompt per SSH session.
2. **Long-lived `tmux` in the GUI session, attach via SSH.** `tmux new -s main` on the Mac console (GUI) once per boot; SSH in and `tmux attach -t main`. The attached shell inherits the GUI session's bootstrap namespace and Keychain unlock. Brittle across reboots: the tmux server has to be re-started inside a fresh GUI session every time.
3. **`sudo launchctl asuser`: last resort.** `sudo launchctl asuser $(id -u) <cmd>` runs the command in the GUI user's launchd domain. **Needs `sudo` from SSH** because crossing audit sessions is a privileged operation (per Apple, `asuser` is a "legacy" command, not recommended for new use). NOPASSWD sudoers eliminates the password prompt but lets any process running as you escalate to root via `sudo launchctl asuser 0 /bin/sh`, so avoid it on personal machines.
