# Node.js cheatsheet

> Personal cheatsheet — Node 26 LTS era (2026). Current defaults, fewer dependencies.

## Contents

- **Install Node** — `fnm` on macOS, official binary or `fnm` on Linux; no sudo either way
- **Run code** — run a script, `--watch`, `--env-file`, REPL, shell-out
- **npm** — `install` vs `ci`, scripts, `overrides`, inspect a package, `~/.npmrc`
- **Supply-chain safety (npm/npx)** — two vectors (install-hook vs npx-run), configure once, read the name, install-don't-npx, sandbox, verify
- **Project setup** — ESM default, `package.json` essentials
- **Recipes** — path, fs, crypto, http one-liners

## Install Node

Every method here needs no `sudo`, and `npm install -g` works without root because the prefix is
user-owned. The current LTS line is on <https://nodejs.org/en/download>.

### macOS — fnm

[`fnm`](https://github.com/Schniz/fnm) is a single binary that installs Node versions side by
side and switches between them:

```bash
brew install fnm
echo 'eval "$(fnm env --use-on-cd)"' >> ~/.zshrc   # then open a new shell
fnm install 26 && fnm default 26   # 26 = the LTS line; resolves to its newest release
node -v && npm -v
```

Day to day:

```bash
fnm install 24      # a second version, side by side
fnm use 24          # switch this shell only
fnm list            # installed versions (fnm list-remote: everything available)
fnm uninstall 24
```

- **Per-project version:** with `--use-on-cd`, a `.node-version` file (a bare `24`) switches
  the version when you `cd` into the project. Run `fnm install` there once if that version
  isn't installed yet.
- **Upgrading** is the same two commands as installing: `fnm install 26` fetches the newest
  26.x and `fnm default 26` moves the default to it. The old release stays until you
  `fnm uninstall` it, so rollback is free.
- **Globals are per version:** each version has its own `npm install -g` packages and its own
  bundled npm, so reinstall them after moving to a new version (`npm ls -g --depth=0` lists
  them).
- **`node` exists only in shells that ran `fnm env`.** Something that doesn't read `~/.zshrc`
  (a GUI app, a launchd job) needs the fixed path of the default version instead:
  `~/.local/share/fnm/aliases/default/bin`.

### Linux — official binary

Download the official prebuilt binary into a user-owned dir and put it on `PATH`; no `dnf`,
no package manager:

```bash
V=v26.15.1   # ← set to the current LTS from the link above

# x64
cd ~ && curl -fsSL https://nodejs.org/dist/$V/node-$V-linux-x64.tar.xz | tar xJ
mv node-$V-linux-x64 ~/.node
```

Add to `PATH` in `~/.bashrc` (or `~/.zshrc`), then restart the shell:

```bash
export PATH="$HOME/.node/bin:$PATH"
```

Verify — `npm install -g` now needs no `sudo` (the prefix is user-owned):

```bash
node -v && npm -v
npm install -g <tool>        # installs into ~/.node, no root
```

**Upgrading Node** — the sign you need to: with `engine-strict=true` (see below), an install
fails with `EBADENGINE` because the package wants a newer Node (e.g. `skills@latest`). Global
packages live *inside* `~/.node/lib/node_modules`, so swapping the dir drops them — list them
first, then reinstall:

```bash
npm ls -g --depth=0                  # note your globals (npm itself comes with Node)
V=v26.15.1; P=linux-x64              # new LTS
# download + check BEFORE touching ~/.node; each && stops the chain on failure
cd ~ && curl -fsSL https://nodejs.org/dist/$V/node-$V-$P.tar.gz | tar xz \
  && node-$V-$P/bin/node -v \
  && [ ! -e ~/.node.old ] \
  && mv ~/.node ~/.node.old && mv node-$V-$P ~/.node \
  && hash -r && node -v && npm -v \
  && npm install -g npm@latest skills @openai/codex   # …whatever the list showed
# chain stopped at `[ ! -e … ]`? a previous ~/.node.old exists — check it, remove, re-run
# rm -rf ~/.node.old                 # by hand, once you're happy — not part of the paste
```

`npm@latest` is in that list on purpose: each Node release bundles its own npm (v26.15.1 ships
npm 11.21), so swapping `~/.node` silently downgrades an npm you'd upgraded yourself.

Run it in a fresh shell, not one whose `PATH` predates the switch. A long-lived process
(an editor, an agent session) keeps resolving the old `node`/`npm` until restarted.

### Linux — fnm (equally good; not tried here yet)

Same tool and same commands as on macOS, and the one to pick when you need more than one Node
version. Only the install differs: drop the release binary into a user-owned dir already on
`PATH` (x64 shown; `fnm-arm64.zip` on ARM):

```bash
cd ~ && curl -fsSLO https://github.com/Schniz/fnm/releases/latest/download/fnm-linux.zip \
  && unzip fnm-linux.zip -d ~/.local/bin && chmod +x ~/.local/bin/fnm && rm fnm-linux.zip
echo 'eval "$(fnm env --use-on-cd)"' >> ~/.bashrc   # then open a new shell
fnm install 26 && fnm default 26
```

Everything under [macOS — fnm](#macos--fnm) then applies as written. If `~/.node/bin` is
still on `PATH` from the binary method, remove that line so the two don't compete.
[`mise`](https://mise.jdx.dev) is the alternative if you want one tool for Node + Python +
Go + …; both read `.node-version`.

### Pin a project's Node version

So collaborators / CI / future-you know the target — no tool required:

```jsonc
// package.json
"engines": { "node": ">=26" }
```

A `.node-version` file (a bare `26`) does the same and is what version managers read.

## Run code

```bash
node app.js
node --watch app.js              # auto-restart on file change (replaces nodemon)
node --env-file=.env app.js      # load .env into process.env (replaces dotenv)
node --env-file=.env --env-file=.env.local app.js   # later files win
```

REPL tricks:

```text
.load some-file.js      # eval a file into the REPL session
_                       # value of the last evaluated expression
.editor                 # multi-line editor mode (Ctrl-D to run)
```

Run a shell command from Node:

```js
import { promisify } from 'node:util';
import { exec as execCb } from 'node:child_process';
const exec = promisify(execCb);

const { stdout } = await exec('ls -la');
console.log(stdout);
```

Serve a static directory (`npx` fetches `http-server` into its cache on first run):

```bash
npx http-server -p 8080 -a 0.0.0.0
```

## npm

```bash
npm install                  # dev: install + update package-lock.json
npm ci                       # CI/Docker/deploy: clean, exact, fails on lockfile drift
npm install <pkg>@<version>  # pin a specific version
npm run <script>             # run a package.json script
node --run <script>          # same, but faster (no npm overhead; no pre/post hooks)
```

- **`npm ci`** — "clean install" (the name also nods to *continuous integration*); the
  standard command for CI, Docker, and deploys. Wipes `node_modules` and installs exactly
  what `package-lock.json` says, erroring if the lockfile and `package.json` disagree
  instead of silently re-resolving. **Always commit `package-lock.json`.**
- **Run scripts in parallel** with [`concurrently`](https://github.com/open-cli-tools/concurrently):
  ```jsonc
  "dev": "concurrently --kill-others \"npm:watch\" \"npm:serve\""
  ```
- **Patch a transitive dependency** (e.g. force a fixed version for a CVE) — root
  `package.json` only:
  ```jsonc
  "overrides": { "lodash": "4.17.21" }
  ```
- **Inspect a package** before (or after) installing:
  ```bash
  npm view <pkg>                       # latest metadata
  npm view <pkg> versions              # every published version
  npm view <pkg> time maintainers      # publish dates + who owns it
  ```
- **Useful `~/.npmrc`:**
  ```ini
  save-exact=true            # write exact versions, not ^ranges
  engine-strict=true         # error (not warn) on an engines mismatch
  # supply-chain hardening — see that section: ignore-scripts=true, min-release-age=7
  # behind a corporate proxy:
  proxy=http://proxy.company.com:8080
  https-proxy=http://proxy.company.com:8080
  ```

## Supply-chain safety (npm/npx)

Installing *or running* a package executes its author's code as you — and there are **two
separate vectors; one config does not cover both.** That gap is the trap:

- **`npm install <pkg>`** runs code through install **hooks** (`postinstall` etc.) →
  `ignore-scripts=true` blocks it.
- **`npx <pkg>` / running a CLI** executes the package's **bin** directly. That's the
  intended action, *not* a hook, so `ignore-scripts` does **nothing** for it — and a typo
  in the name can resolve to a *different real package*, which npx then fetches and runs as
  you, full stop.

### Configure once — covers the install/hook vector

**Block install scripts** — `postinstall`/`preinstall` hooks are the #1 malware vector on
the install path:

```bash
npm config set ignore-scripts true            # writes ~/.npmrc; applies to npm + npx installs
npm install <pkg> --ignore-scripts=false      # opt back in for one trusted install (npm 12: approved deps only, see below)
npm rebuild <pkg> --ignore-scripts=false      # build an already-installed native dep
```

> **A skipped build fails silently** — `npm install` still prints "added N packages, found
> 0 vulnerabilities" while a native dep (esbuild, sharp, better-sqlite3) lands with its
> binary unbuilt; you only learn at **runtime** (missing `.node` / "did not self-register").
> **Fix: allowlist builds deliberately.** npm 12 gates dependency install scripts behind an
> `allowScripts` policy: unapproved deps' scripts don't run, even with `ignore-scripts` at its
> default `false`. `ignore-scripts=true` still overrides everything, approvals included.
> - **Project:** `npm approve-scripts --allow-scripts-pending` lists deps waiting for approval;
>   `npm approve-scripts <dep>` writes it into `package.json` (`allowScripts`); then
>   `npm rebuild <dep> --ignore-scripts=false`. (Bare `npm approve-scripts` just errors; it
>   refuses global mode.)
> - **Global tool:** `npm install -g <pkg> --ignore-scripts=false --allow-scripts=<dep>`.
>
> (`pnpm` does the same via `pnpm approve-builds`.)

**Install cooldown (rolling window, never a fixed date)** — only install/run versions public
a while, so a release pulled within hours of a compromise never reaches you. It filters by
*publish age*, so it stops fresh malware but **not a long-dormant typosquat** (npm 11.10+;
value in **days**):

```bash
npm config set min-release-age 7    # rolling: always "≥7 days old"
npm config set min-release-age-exclude "@openai/codex*"  # trusted fast-moving CLI
```

`min-release-age` is relative by design — npm recomputes it to `before = now − N days` each
run, so it needs zero upkeep. Don't hand-set a fixed `before=<date>` — it silently goes
stale until you remember to bump it. Exempt only packages you deliberately trust; glob
patterns work, so `@openai/codex*` covers `@openai/codex` and its platform packages.

```bash
npm config get min-release-age
npm config get min-release-age-exclude
```

### Before you run something unfamiliar — covers the npx/exec vector

**Read the name before you press `y`** — the main guard here, since `ignore-scripts` can't
help. The `Need to install … Ok to proceed?` prompt appears when the package isn't cached (or a
newer version of it is out), so a tool you run *often* usually won't prompt; **a prompt on a
familiar command means stop and read the name** — it may be a new version, or it may not be the
package you meant. Without a TTY (CI, scripts) npx doesn't ask at all. npx runs whatever name
resolves, so a one-letter slip can run a real package you never meant to: `skills` is the
tool you want, but `skill` is **a different one, owned by a stranger** — confirm that prompt
and you've handed them your shell. Match the printed name to your intent exactly.

**For tools you run repeatedly, install once instead of `npx`-ing each time** — `npx`
couples *fetch* and *run*, so a typo executes a stranger in one step; a real install turns
that same typo into a harmless `command not found`:

```bash
npm install -g skills        # one vetted, cooldown-checked install; bin is NOT auto-run
skills update                # runs YOUR binary (fetches skills, never the CLI) — a typo just errors out
npm install -g skills@latest # update the CLI itself, deliberately
```

**Inspect without executing** — `npm pack` on a **registry** package downloads the tarball and
runs nothing; read the bin and `scripts` before you ever run it. (Packing a local folder or a
git URL *does* run `prepack`/`prepare` — add `--ignore-scripts` there.)

```bash
f=$(npm pack <pkg> | tail -1) && tar xzf "$f"   # exact filename (scoped @a/b → a-b-1.2.3.tgz); then read package/bin/* and package.json
```

**Sandbox an unfamiliar CLI** — no network (can't exfiltrate), throwaway home (can't read
your secrets):

```bash
firejail --net=none --private npx <pkg> ...   # Linux only; dnf install firejail
```

On macOS (or Linux without firejail), use a throwaway container. It can't see your home, but it
does have network access (untested here; needs Docker or Podman):

```bash
docker run --rm -it node:lts npx <pkg> ...
```

Firejail caveat (untested here): `--private` also hides `~/.node` and the npm cache, and `--net=none`
blocks the fetch itself, so as written it only works with a system-wide `node` and a package
that's already reachable inside the sandbox. Adapt it before relying on it.

**Vet it** — red flags: long-dormant then freshly republished, ~0 weekly downloads, an
unknown maintainer, or a name shadowing a popular one:

```bash
npm view <pkg> time maintainers      # rapid releases? unknown owner?
curl https://api.npmjs.org/downloads/point/last-week/<pkg>   # download count
```

### After installing

**Verify** — registry signatures + build provenance; run after `npm ci`/`install`:

```bash
npm audit signatures
```

**npx flags & cache (reference):**

```bash
npx --no <pkg> ...           # run only if already available; fail rather than download
npx --offline <pkg> ...      # cache-only (no network); fail if missing
npx --yes <pkg> ...          # auto-confirm — skips the name check; scripts/CI only

ls ~/.npm/_npx/*/package.json   # what's cached (each lists _npx.packages)
rm -rf ~/.npm/_npx/<hash>       # remove a bad / typo'd entry
```

## Project setup

- **ESM is the default for new projects** — set it once:
  ```jsonc
  // package.json
  { "type": "module" }
  ```
  Use `.cjs` to force a CommonJS file, `.mjs` to force ESM, inside the opposite-type
  package. Modern Node can `require()` an ESM package, so dual-publishing is rarely needed.
- **`package.json` essentials:**
  ```jsonc
  {
    "type": "module",
    "engines": { "node": ">=26" },
    "exports": "./index.js"        // modern entry map; prefer over "main"
  }
  ```
- **Prefix core imports** with `node:` (e.g. `import fs from 'node:fs'`) — disambiguates
  core modules from npm packages.
- **Package manager:** `npm` is the simple default and ships with Node. Reach for
  [`pnpm`](https://pnpm.io) only if you want its speed / disk-dedup win across many projects.

## Recipes

```js
// Parse a path
import path from 'node:path';
path.parse('/dir/file.json');        // { dir, base: 'file.json', name: 'file', ext: '.json' }

// Portable line endings
import os from 'node:os';
text.split(os.EOL);

// HTTP status text
import http from 'node:http';
http.STATUS_CODES[400];              // 'Bad Request'

// Stringify an Error (own non-enumerable props are otherwise dropped)
JSON.stringify(err, Object.getOwnPropertyNames(err));

// Random token (sync form — no callback needed)
import crypto from 'node:crypto';
crypto.randomBytes(32).toString('hex');

// Inspect an object with colors
console.dir(obj, { colors: true });
```

Watch files/directories for changes — [`chokidar`](https://github.com/paulmillr/chokidar)
is still the robust cross-platform choice when `node --watch` isn't enough.
