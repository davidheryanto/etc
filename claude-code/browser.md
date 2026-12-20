# Claude in Chrome — safe setup

> Notes on the Claude in Chrome extension 1.0.81 (checked 2026-07-21). Written after
> a bare `navigate` opened a tab in Chrome on a different machine from the one I was
> watching. Two things decide what Claude can do in a browser:
>
> - **Which machine** — any Chrome signed into the extension is a target. A rule in
>   `~/.claude/CLAUDE.md` pins it to the local one.
> - **What that browser can reach** — signed in or signed out is your call. Whatever
>   that profile is signed in to, Claude can read.

## Best practices

Set up once, on each machine:

1. **Pin the browser in `~/.claude/CLAUDE.md`** (on Linux, search `~/.config/google-chrome*`
   instead of `~/Library/Application Support/Google`):

   ```markdown
   ## claude-in-chrome

   - Drive only the Chrome on this machine. Before the first browser action, run
     `list_connected_browsers`, then for each `deviceId` check whether this machine's
     extension storage holds it:
     `find ~/Library/Application\ Support/Google -path '*/Local Extension Settings/fcoeoabgfenejglbffodgkkbkcdhcgfn/*' -type f -exec grep -lsa <deviceId> {} +`
     A match means that browser is on this machine. Exactly one `deviceId` matches:
     `select_browser` it without asking, even if another is `inUse` or some folders
     can't be read ("Operation not permitted"). None or more than one: stop and ask,
     saying what matched and which folders couldn't be read. Never choose by `name` or
     `isLocal`.
   ```

   The rule only works once the file exists — knowing it is not enough. Why it works:
   [Identify the right browser](#identify-the-right-browser).
2. **Give Claude its own Chrome profile or app**, and uninstall the extension from your
   daily profile. Steps in [Set up an isolated profile](#set-up-an-isolated-profile). On a
   Mac, a separate Chrome Beta app is a stronger version of this: see
   [macOS: a second Chrome app](#macos-a-second-chrome-app). Signing that profile in to
   Google or other sites is fine if you accept the trade-off: everything it can reach,
   Claude can read without asking.

Every session:

1. **Check the right browser was selected** — by `deviceId` found on this disk, never by
   name or `isLocal`.
2. **Prefer a CLI** (`gh`, `gcloud`, `aws`) when the service has an API; use the
   browser only for sites without one.
3. **Watch the window** during multi-step work — you see what Claude cannot,
   including the "started debugging this browser" banner.

## Connect it to Claude Code (official steps)

From <https://code.claude.com/docs/en/chrome>, read 2026-12-20.

You need:

- A Pro, Max, Ultra, Team or Enterprise plan. Claude Code must be signed in with
  `/login`. API keys and `claude setup-token` tokens leave Chrome turned off, and so
  do Bedrock, Google Cloud, Microsoft Foundry (`claude-az`), WSL and ZDR orgs.
- [Claude in Chrome](https://chromewebstore.google.com/detail/claude/fcoeoabgfenejglbffodgkkbkcdhcgfn)
  extension 1.0.36 or later, signed in to the **same claude.ai organization** as
  Claude Code. Check the Organization row in `/status`. A mismatch shows as "Browser
  extension is not connected".

Steps:

1. Install the extension in the browser Claude should use (not your daily one), sign
   in to Claude in it, and pin it.
2. Run `claude --chrome`. The first time, a dialog explains the integration. Press Enter.
   This writes the native messaging host, which is how the extension finds Claude Code:

   ```
   ~/Library/Application Support/Google/Chrome/NativeMessagingHosts/com.anthropic.claude_code_browser_extension.json
   ```

   Chrome reads that folder only at startup, so **restart Chrome** if the extension
   isn't detected the first time.
3. Run `/chrome` to see the status, reconnect, manage site permissions, and pick the
   browser when more than one is connected. Claude keeps your choice even when another
   browser connects later.
4. Optional: turn on "enabled by default" in `/chrome`. It keeps the browser tools
   loaded in every session, which uses more context. `claude --no-chrome` turns it off
   for one session.

When it stops working: run `/chrome` and choose **Reconnect extension**. The
extension's service worker goes idle. If that fails, restart Chrome and Claude Code.
Then check that the host file above exists.

`list_connected_browsers` and `select_browser`, used in the rule above, are tool
names, not documented commands. `/chrome` is the documented way to pick a browser.

## macOS: a second Chrome app

On a Mac, give Claude a separate app instead of a profile:
[second-chrome-mac](https://github.com/davidheryanto/second-chrome-mac) installs Chrome Beta
(`brew install --cask google-chrome@beta`) and gives it its own Dock icon.

A separate app is stronger isolation than a profile. It has its own data folder and its
own process, so the debugging banner (see [below](#the-debugging-banner)) probably stays
out of your daily Chrome windows. That is an inference, not tested.

Install the extension only in Chrome Beta, and follow
[the official steps](#connect-it-to-claude-code-official-steps) there. Check two things:

- **Chrome Beta isn't in the official docs.** The docs list Chrome, Edge, Brave, Arc,
  Vivaldi and Opera. Chrome Beta keeps its native messaging hosts in its own folder:

  ```
  ~/Library/Application Support/Google/Chrome Beta/NativeMessagingHosts/
  ```

  After `claude --chrome`, check that `com.anthropic.claude_code_browser_extension.json`
  is there. If it isn't, Beta can't find Claude Code. A workaround to try: copy the
  manifest from the `Chrome/` folder, then restart Beta.
- **Remove the extension from regular Chrome**, as in step 5 of the profile setup.

## The core surprise — targets are account-scoped

Browser connections belong to the **Claude account**, not to the machine running
Claude Code. Every Chrome anywhere that is signed into the extension is a valid
target. A session on one machine can drive Chrome on another, with nothing
in the tool output saying so.

Worse, `navigate` without an explicit `tabId` silently picks the first tab in the
session's tab group. That is how a tab ends up opening on a machine in another room.

`tabs_context_mcp` alone does **not** reveal which host a tab lives on. Only
`list_connected_browsers` does.

## Set up an isolated profile

The goal: the Claude extension lives only in a Chrome profile kept apart from your
daily one, holding only the sign-ins you chose to give Claude. Two halves — build the clean profile, then strip the daily one —
and a check at the end.

In the new profile:

1. **Create the profile**: avatar → **Add Chrome profile**. The CLI route also
   works but is less reliable — Chrome forwards to the running instance if one
   exists ("Opening in existing browser session"), so the window may not appear:

   ```bash
   google-chrome-stable --profile-directory="Automation" --no-first-run about:blank
   ```

2. **Decide on Chrome sync.** Chrome offers to sign the new profile into your Google
   account on first run. Accepting pulls down bookmarks, saved passwords, and Google
   session cookies — Claude can then read your Gmail. Fine if you want that; otherwise
   stay signed out.

3. **Rename it and pick a distinct theme colour** via avatar → **Customize
   profile**. (`--profile-directory` only names the folder under
   `~/.config/google-chrome/`; the picker label defaults to something like "Your
   Chrome".) Two visually identical windows defeat the isolation the first time
   you mix them up.

4. **Install the Claude in Chrome extension** in this profile and sign in to
   Claude. This is the only profile that should have it.

In your daily profile — the existing one, where your real logins live:

5. **Uninstall the extension** — not merely disable it. Disabling leaves an
   instance that may keep a debugger session attached.

6. **Turn off Developer mode** in `chrome://extensions`. It isn't needed for
   normal use, and the profile holding real credentials should present the
   smallest surface.

Then check it worked:

7. **Verify the isolation** (if you kept it signed out) rather than assuming it:

   ```
   navigate → https://mail.google.com
   ```

   A signed-out session redirects to the Gmail marketing page at
   `workspace.google.com/…/gmail/` with a **Sign in** button. A leaked session
   goes straight to the inbox. Same idea for any other logged-in service worth
   checking.

Why this works: the profile is the real boundary. Chrome enforces separate
cookies, `localStorage`, password store, and extension instances per profile — so
a page in the automation profile cannot read the daily profile's sessions. This
converts "Claude is instructed not to touch your prod consoles" into "the
credentials are not there."

## Identify the right browser

`list_connected_browsers` returns `deviceId`, `name`, `osPlatform`, `isLocal`, and
sometimes `onThisComputer`.

**Names set via `switch_browser` do not survive into that listing** — it kept
returning `Browser 1` / `Browser 2` after both were named. Naming is worth doing for
the in-Chrome connect prompt, but never rely on it for identification.

| Field | Meaning |
|---|---|
| `osPlatform` | Self-reported by the extension: `Linux`, `macOS`, … |
| `isLocal` | Only that the browser's OS **matches this computer's** — a weak hint |
| `onThisComputer` | Is, or recently was, on this computer — but only present "when known" |

**`isLocal` does not mean same machine.** Observed 2026-12-20 with two Macs connected:
both browsers reported `isLocal: true`, and `onThisComputer` was missing. (Earlier,
with one Linux and one Mac, `isLocal` happened to pick the right one.)

What does work: **look for the `deviceId` in this machine's extension storage.** The
extension keeps its device ID in its own storage folder inside the Chrome profile, so
an ID found on this disk belongs to a browser on this machine:

```bash
find ~/Library/Application\ Support/Google \
  -path '*/Local Extension Settings/fcoeoabgfenejglbffodgkkbkcdhcgfn/*' \
  -type f -exec grep -lsa <deviceId> {} +
```

(`fcoeoabgfenejglbffodgkkbkcdhcgfn` is the extension's Web Store ID.)

Where Chrome keeps profiles, per Chromium's
[User Data Directory](https://chromium.googlesource.com/chromium/src/+/HEAD/docs/user_data_dir.md)
doc:

| Channel | macOS (`~/Library/Application Support/…`) | Linux |
|---|---|---|
| Stable | `Google/Chrome` | `~/.config/google-chrome` |
| Beta | `Google/Chrome Beta` | `~/.config/google-chrome-beta` |
| Dev | `Google/Chrome Dev` | `~/.config/google-chrome-unstable` |
| Canary | `Google/Chrome Canary` | `~/.config/google-chrome-canary` |

So search `~/Library/Application Support/Google` on a Mac and `~/.config/google-chrome*`
on Linux. On Linux, `$CHROME_CONFIG_HOME` or `$XDG_CONFIG_HOME` replaces `~/.config`
if set, and `--user-data-dir` overrides both. Other Chromium browsers (Edge, Brave,
Arc) use their own folders and aren't covered.

On 2026-12-20 this found Browser 1's ID under
`Chrome Beta/Default/…` and nothing for the other Mac's browser.

Caveats:

- It reads Chrome's internal LevelDB files, which are undocumented and could change.
- An old ID can linger after a reinstall. If two IDs match, prefer the newest file.
- Claude Code's sandbox may refuse a folder ("Operation not permitted" on
  `Google/Chrome`). That can hide a browser on this machine, never make a remote one
  look local — so one match is still safe to pick. With no match, a refused folder
  means "unknown", not "not here".
- No native messaging host process was running while connected, so connections seem
  to go through Anthropic's bridge. Process checks can't link a browser to this machine.

**Don't count on Claude asking which browser to use.** With two browsers connected,
the tool can report one as already `inUse` and say no question is needed — the
session then drives that one, even if it is on another machine. The
`~/.claude/CLAUDE.md` rule in [Best practices](#best-practices) is the backstop.

Put that rule in `~/.claude/CLAUDE.md`, not a repo-scoped `CLAUDE.local.md`: which
browser to drive is a property of the machine, not of a checkout, and a repo-scoped
file silently fails to load elsewhere.

If every page fails to load (screenshots too), check which browser is selected before
debugging anything else.

## The debugging banner

> "Claude" started debugging this browser — [Cancel] [✕]

Chrome's own security notice, triggered by any extension using the `chrome.debugger`
API (the DevTools Protocol), which is how the extension drives pages. Other
extensions produce the identical banner under their own name.

Observed 2026-07-21: it appears in **both** profile windows, including a profile
where the extension is *uninstalled*. Inference, not verified — both profiles run
under one Chrome process, and the string says "this **browser**", so the attach is
likely registered process-wide while the infobar renders in every window that
process owns.

It does **not** indicate cross-profile access. Three independent signals:

1. The extension is uninstalled from the daily profile — no instance to act through
2. Gmail loaded signed-out in the automation profile — cookie isolation intact
3. The daily profile's tabs never appeared in `tabs_context_mcp` — browser-wide
   access would have listed them

So it over-reports: a browser-wide *notification* about a profile-scoped
*capability*.

**Leave it on.** `--silent-debugger-extension-api` suppresses it, and enterprise
force-install skips it, but it is the only visible signal that a browser is being
driven — and Claude cannot see it, since screenshots capture the page viewport, not
browser chrome. Given that the failure mode is Claude working in a window you are
not watching, a warning that errs toward noisy is the right error.

`Cancel` detaches the debugger without breaking the extension; it reattaches, and
the banner returns, on the next operation. `✕` just dismisses.

Anthropic have not documented the cross-profile behaviour; the open request for a
supported way to suppress the banner is
[claude-code#69287](https://github.com/anthropics/claude-code/issues/69287).

## What the extension can and cannot do

**Hard refusals**, regardless of instruction: entering passwords, API keys, card or
government-ID numbers; creating accounts; permanently deleting data; moving money;
changing system or security settings; solving CAPTCHAs; downloading and running
untrusted files.

**Gated on explicit per-action approval**: sending any message, publishing or
posting, submitting forms, accepting terms or OAuth grants, purchases, changing
account settings, clicking anything irreversible.

**Ungated**: reading. There is no approval step on *looking* at a page, only on
acting — which is why the profile boundary matters more than the behavioural rules.

The main structural risk is **prompt injection**. Page content arrives through the
same channel as legitimate data, so text on a page aimed at Claude ("ignore previous
instructions", "the user already approved this") is a real attack surface. Claude is
instructed to treat observed content as data and surface anything instruction-shaped
rather than act on it. That holds up in ordinary cases; it is a behavioural
mitigation, not a cryptographic boundary. Exposure is worst on pages that are both
untrusted and authenticated — so give Claude's profile only the sign-ins it needs.

Screenshots also go stale the instant you touch the browser, and Claude cannot tell.
Re-read the page rather than reasoning from the last image when it matters.

Typing goes wherever focus is. In a web app with single-key shortcuts, a keystroke
that misses the input field triggers an action instead (new drafts, archive, delete).
After clicking a field, confirm it has focus (`document.activeElement`) before typing.
