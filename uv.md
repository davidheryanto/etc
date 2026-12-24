# uv cheatsheet

> Personal cheatsheet — uv 0.14 era (Dec 2026, checked on 0.14.0). Python packaging with uv; supply-chain defaults
> first. Commands work on macOS and Linux, in bash and zsh. npm counterpart: [node.md](node.md) → *Supply-chain safety*.

## Contents

- **Install & upgrade uv** — standalone installer, `uv self update`, one copy only
- **Supply-chain safety (Python)** — three execution vectors, cooldown everywhere, the
  lockfile catch in shared repos, urgent-fix exemptions, source builds, `uvx`
- **Check a machine for a known-bad version** — without starting Python

## Install & upgrade uv

Standalone installer puts the binary in `~/.local/bin` (receipt in
`~/.config/uv/uv-receipt.json`), so uv updates itself:

```bash
curl -LsSf https://astral.sh/uv/install.sh | sh
uv self update          # upgrade to latest
uv --version
```

Keep **one** distribution. A second copy (e.g. Homebrew's) never gets `self update`d and
silently takes over if `PATH` order changes:

```bash
which -a uv uvx          # expect only ~/.local/bin
brew uninstall uv        # if Homebrew also has it
```

## Supply-chain safety (Python)

Installing a package and then using it runs its author's code as you. Python has **three
vectors**, and install-time settings only reach the first:

- **Building an sdist** — `setup.py` / build backend runs at install time. The closest
  thing to npm's `postinstall`. Wheels run **no** code at install.
- **Importing** — code in the package runs on `import`. Nothing stops this; it's why you
  installed it.
- **`.pth` files at interpreter startup** — executable lines in `site-packages/*.pth` run
  every time *that environment's* Python starts, even if you never import the package.

Real case: **litellm 1.82.7 / 1.82.8** (PyPI, 2026-03-24, TeamPCP) — credential stealer
shipped inside the **wheel**: 1.82.7 in `proxy_server.py` (on import), 1.82.8 added
`litellm_init.pth` (on every Python start). Blocking builds would not have helped; it was
quarantined within hours, so a **cooldown would have**.

### Cooldown — configure once (user level)

Only resolve versions uploaded at least N days ago. Relative, so it never goes stale:

```toml
# ~/.config/uv/uv.toml
exclude-newer = "7 days"
```

Applies to `uv lock` / `uv sync` / `uv add` / `uv pip` / `uvx` / `uv tool`. Confirm it's
loaded:

```bash
uv pip compile <(echo idna) -v 2>&1 | grep 'exclude-newer'
# DEBUG Solving with exclude-newer: global: 2026-09-06T...
```

**Why 7 days** — most malicious releases are caught within a week. 1-3 days stops many of
them; 7 leaves room for slower detection. Much longer mainly delays fixes.

Limits: it filters by *upload time*, so it stops fresh malware, not a long-dormant
typosquat. It also delays legitimate security fixes, so check for known vulnerabilities:

```bash
uv audit      # in a project; still experimental in 0.14
```

**Private index without upload times** — uv treats its packages as unavailable under a
cooldown. Switch the cooldown off for that index only (experimental in 0.14, so uv prints a
warning):

```toml
[[tool.uv.index]]      # [[index]] in uv.toml
name = "internal"
url = "https://pypi.example.com/simple"
exclude-newer = false
```

### The lockfile catch — shared repos

uv **records the cooldown in `uv.lock`**:

```toml
[options]
exclude-newer = "0001-01-01T00:00:00Z" # This has no effect and is included for backwards compatibility ...
exclude-newer-span = "P7D"
```

So a cooldown that lives only in *your* `~/.config/uv/uv.toml` disagrees with teammates
and CI:

| Situation | Result |
|---|---|
| Repo lock made **without** cooldown, you run `uv sync --locked` / `uv lock --check` | fails: "To update the lockfile, run `uv lock`" |
| Same lock, you run plain `uv sync` | **rewrites `uv.lock`** (and drops anything < 7 days old); the only sign is `Resolving despite existing lockfile: Global exclude-newer cutoff set` |
| Lock made **with** your user cooldown, teammate/CI without it runs `--locked` | fails |

**Fix: make the repo the authority.** Project config overrides user config, so everyone
resolves identically and nobody needs a personal setting:

```toml
# pyproject.toml (or the repo's uv.toml, which wins over [tool.uv])
[tool.uv]
exclude-newer = "7 days"
```

```bash
uv lock && git add pyproject.toml uv.lock   # commit policy + lock together
```

**Team repo that hasn't adopted a cooldown** — don't churn their lock; switch yours off
per command:

```bash
uv sync --locked --exclude-newer false
UV_EXCLUDE_NEWER=false uv lock --check
```

(`--frozen` also avoids the mismatch, but skips *all* lock-freshness checks — not a
substitute for `--locked`.)

Don't use `--no-config` to opt out: it ignores the repo's `[tool.uv]` too, so `--locked`
fails in a repo that *has* adopted a cooldown.

**CI** — pin the uv version and consume the committed policy:

```bash
uv sync --locked
```

**Update bots** — match the cooldown or they propose versions uv refuses to lock:

```jsonc
// renovate.json
{ "minimumReleaseAge": "7 days" }
```

```yaml
# .github/dependabot.yml
- package-ecosystem: "uv"
  cooldown:
    default-days: 7
```

### Urgent security fix inside the window

Exempt **one** package, **in the repo** (not a one-off CLI flag — otherwise the next
`uv lock` by a teammate, CI or you resolves without it), then remove the exemption once
the release is > 7 days old:

```toml
[tool.uv]
exclude-newer = "7 days"
exclude-newer-package = { cryptography = false }   # TODO remove after <date>
```

```bash
uv lock --upgrade-package 'cryptography==<fixed-version>'
```

One-off, local only: `--exclude-newer-package cryptography=false`.

### Source builds — `no-build`

Refuses to build third-party sdists (the install-time vector). Since **uv 0.12.20**
(#21988) it no longer blocks *your own* project: `UV_NO_BUILD=1 uv sync` builds and
installs it. Before 0.12.20 every project with a `[build-system]` table failed with
`can't be installed because it is marked as --no-build`.

A global `no-build = true` is therefore workable now, but any sdist-only dependency fails
to resolve:

```
hint: Wheels are required for `docopt` because building from source is disabled for all packages (i.e., with `--no-build`)
```

Use it where it fits:

```bash
UV_NO_BUILD=1 uv sync --locked             # CI / deploy images
uv sync --no-install-project --no-build    # deps only, own project skipped
```

```toml
[tool.uv]
no-build-package = ["some-sdist-only-pkg"]   # distrust specific packages
```

Not safety flags: `--no-build-isolation` and `--prefer-binary` still build.

### `uvx` — the npx vector

`uvx <pkg>` fetches **and runs** in one step; a typo runs a stranger's package. For tools
you use repeatedly, install once — a later typo is just `command not found`:

```bash
uv tool install ruff      # vetted, cooldown-checked install
ruff check                # runs YOUR binary
uv tool upgrade ruff      # deliberate update
```

## Check a machine for a known-bad version

**Don't run `python` or `pip` in a suspect environment** — a malicious `.pth` fires on
interpreter start. Search the filesystem instead. These use only options that GNU (Linux)
and BSD (macOS) tools share:

```bash
PKG=litellm; BAD='1\.82\.[78]'

# find across the whole disk; skips /proc and macOS's second view of the same files
scan() { find / \( -path /proc -o -path /System/Volumes/Data \) -prune -o "$@" 2>/dev/null; }

# installed copies (venvs, conda, uv tools) + uv cache
scan -iname "${PKG}-*.dist-info" -print | grep -iE "${PKG}-${BAD}\."

# known malicious file names
scan -name 'litellm_init.pth' -print

# any .pth that executes suspicious code (coverage/coloredlogs .pth are benign — read them)
scan -name '*.pth' -path '*-packages*' -exec grep -lE 'base64|subprocess|b64decode' {} +

# pinned in lockfiles / typed in history
grep -rIsl --include='uv.lock' --include='requirements*.txt' -E "${PKG}.{0,40}${BAD}" ~
grep -sE "${PKG}.{0,5}${BAD}" ~/.bash_history ~/.zsh_history

# when did uv fetch each version? (gap around the incident date = never pulled)
find "$(uv cache dir)" -name "${PKG}-*.dist-info" -exec ls -ld {} +
```

**No output isn't proof of a clean machine** — folders you can't read are skipped without a
message. Use a root shell to cover other users; on macOS, also give the terminal Full Disk
Access. To check that the scan works, set `PKG` to something you know is installed and
`BAD='.*'`.

Then check the incident's persistence IOCs (published in the advisory). If a bad version
was ever installed: **rotate every credential the machine could reach**.
