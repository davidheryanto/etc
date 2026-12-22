"""Side bar entries Sublime lacks: relative path, filename, duplicate,
open in browser, open in default application, remove other folders from
project.

Build 4200 ships only "Copy Path" (absolute, single selection). These
commands fill the gaps. They also appear in the command palette, where no
paths are passed and the active sheet's file is used instead, and the copy
and open commands in the tab context menu, where the clicked tab arrives as
a group/index pair. A command reached from a tab must therefore accept
group/index: Sublime swallows the TypeError in is_visible() and retries with
no arguments, silently resolving the *active* tab instead of the clicked one.

Positioning lives in Default/Side Bar.sublime-menu -- menu files concatenate
in load order with User last, so entries added from User/ can only land at
the bottom of the menu. The exception is remove_other_folders_from_project,
which is positioned from Default/Side Bar Mount Point.sublime-menu because
it needs that file's top-level-folders-only scoping.
"""

import os
import plistlib
import shlex
import shutil
import subprocess
import threading
import webbrowser
from functools import partial
from pathlib import Path

import sublime
import sublime_plugin

# Spawned processes must outlive Sublime, and xdg-open's chatter has no
# business in the console. start_new_session is POSIX-only -- subprocess
# rejects it outright on Windows.
DETACHED = {"stdout": subprocess.DEVNULL, "stderr": subprocess.DEVNULL}
if sublime.platform() != "windows":
    DETACHED["start_new_session"] = True


class SideBarExtraCommand(sublime_plugin.WindowCommand):
    """Shared path resolution and clipboard reporting."""

    def resolve(self, paths, group=-1, index=-1):
        # The side bar passes the selected paths. The tab context menu passes
        # the clicked tab's group and index (Sublime fills in the -1
        # placeholders from the menu file). The command palette passes
        # nothing, so fall back to the active sheet's file.
        if paths:
            return [path for path in paths if path]
        if group >= 0 and index >= 0:
            # Sheets, not views: image and HTML tabs have no view, so view
            # indices point at the wrong tab (see close_other_tabs.py).
            sheets = self.window.sheets_in_group(group)
            name = sheets[index].file_name() if index < len(sheets) else None
            return [name] if name else []
        # active_sheet, not active_view, for the same reason: a focused image
        # sheet has no view but still has a file to copy.
        sheet = self.window.active_sheet()
        name = sheet.file_name() if sheet else None
        return [name] if name else []

    def is_visible(self, paths=[], group=-1, index=-1):
        return bool(self.resolve(paths, group, index))

    def to_clipboard(self, values):
        sublime.set_clipboard("\n".join(values))
        if len(values) == 1:
            self.window.status_message('Copied "%s"' % values[0])
        else:
            self.window.status_message("Copied %d paths" % len(values))


class CopyAbsolutePathCommand(SideBarExtraCommand):
    """Tab-context counterpart of the built-in copy_path, which takes no
    arguments and always resolves window.active_sheet() -- so it copies the
    wrong path when the right-clicked tab isn't the focused one. Named
    copy_absolute_path because registering copy_path from User would
    override the built-in everywhere, including the view context menu."""

    def run(self, paths=[], group=-1, index=-1):
        self.to_clipboard(self.resolve(paths, group, index))


class CopyFilenameCommand(SideBarExtraCommand):
    def run(self, paths=[], group=-1, index=-1):
        # rstrip the separator so a trailing slash on a folder doesn't yield ""
        names = [
            os.path.basename(path.rstrip(os.sep))
            for path in self.resolve(paths, group, index)
        ]
        self.to_clipboard(names)


def enclosing_root(path, roots):
    """The DEEPEST project folder containing path, or None.

    Deepest so nested roots give the shortest sensible relative path.
    commonpath compares whole path components, unlike startswith, which
    matches /foo/bar against a /foo/barbaz root and produces nonsense.
    """
    best = None
    for root in roots:
        # normpath the root, since commonpath returns one: a root carrying a
        # trailing separator (a Windows drive root, say) would never compare
        # equal otherwise. The ORIGINAL root is what's returned, so callers
        # can match it against window.folders() by identity.
        normalised = os.path.normpath(root)
        try:
            if os.path.commonpath([normalised, path]) != normalised:
                continue
        except ValueError:
            continue  # different drives on Windows, or a relative path
        if best is None or len(root) > len(best):
            best = root
    return best


class CopyRelativePathCommand(SideBarExtraCommand):
    def run(self, paths=[], group=-1, index=-1):
        roots = self.window.folders()
        self.to_clipboard(
            [
                self.relative_to_project(path, roots)
                for path in self.resolve(paths, group, index)
            ]
        )

    @staticmethod
    def relative_to_project(path, roots):
        best = enclosing_root(path, roots)
        return os.path.relpath(path, best) if best else os.path.basename(path)


def macos_default_browser():
    """Bundle id of the app registered for http -- i.e. the default browser.

    LaunchServices keeps the choice in this plist and exposes no CLI for it.
    Safari is the fallback because a Mac whose default was never changed has
    no LSHandlers entry at all: the default is implicit.
    """
    plist = os.path.expanduser(
        "~/Library/Preferences/com.apple.LaunchServices"
        "/com.apple.launchservices.secure.plist"
    )
    try:
        with open(plist, "rb") as handle:
            handlers = plistlib.load(handle).get("LSHandlers", [])
    except (OSError, ValueError):
        handlers = []
    for handler in handlers:
        if handler.get("LSHandlerURLScheme") == "http":
            # RoleAll is what the Settings pane writes; RoleViewer covers an
            # app registered for viewing only.
            bundle = handler.get("LSHandlerRoleAll") or handler.get(
                "LSHandlerRoleViewer"
            )
            if bundle:
                return bundle
    return "com.apple.Safari"


def windows_browser_command():
    """Command line of the default browser, per the registry.

    UserChoice holds the ProgId picked for https, and that ProgId's shell open
    command is the browser's command line. UNVERIFIED: written from the
    documented registry layout, with no Windows machine to test on.
    """
    import winreg  # Windows-only, so import it inside the Windows branch.

    try:
        with winreg.OpenKey(
            winreg.HKEY_CURRENT_USER,
            r"Software\Microsoft\Windows\Shell\Associations"
            r"\UrlAssociations\https\UserChoice",
        ) as handle:
            prog_id = winreg.QueryValueEx(handle, "ProgId")[0]
        with winreg.OpenKey(
            winreg.HKEY_CLASSES_ROOT, prog_id + r"\shell\open\command"
        ) as handle:
            command = winreg.QueryValueEx(handle, "")[0]
    except OSError:
        return None
    # posix=False leaves backslashes alone but keeps the quotes inside the
    # token, hence the strip.
    try:
        tokens = shlex.split(command, posix=False)
    except ValueError:  # unbalanced quoting in someone else's registry value
        return None
    if not tokens:
        return None
    # The whole command line is kept, not just the executable. Its arguments
    # are the invocation Windows guarantees works: Chrome's "--single-argument
    # %1" is what makes an unquoted path with spaces arrive intact, and a
    # wrapper registered as "launcher.exe --open-url %1" can exit 0 without
    # opening anything if its flags are dropped -- a silent no-op, which is
    # the bug being fixed. PLACEHOLDER stays put for command_line() to fill.
    #
    # These values are commonly REG_EXPAND_SZ -- "%ProgramFiles%\B\b.exe" "%1"
    # -- and QueryValueEx hands back the unexpanded text, which Popen will not
    # expand. Expanding here rather than after substitution keeps a path of
    # the user's that happens to contain %NAME% from being mangled.
    return [os.path.expandvars(token.strip('"')) for token in tokens]



# Linux's answer from browser_argv(): defer to webbrowser, which is a real
# resolution strategy there rather than a fallback. Distinct from None, which
# means resolution *failed* -- collapsing the two would send a Windows lookup
# failure into webbrowser, and webbrowser on Windows is os.startfile of the
# file: URL, i.e. the document-type routing this whole command avoids.
USE_WEBBROWSER = object()

# Where the file goes in a resolved command line. Windows registry commands
# already use this spelling; anything without one gets the path appended.
PLACEHOLDER = "%1"


def command_line(argv, path):
    """Fill argv's placeholder with path, or append it if there is none."""
    if any(PLACEHOLDER in argument for argument in argv):
        return [argument.replace(PLACEHOLDER, path) for argument in argv]
    return argv + [path]


def browser_argv():
    """Command line for opening a local file in the default browser, with the
    file's position marked by PLACEHOLDER or left to be appended.

    USE_WEBBROWSER hands the job to webbrowser; None means no browser could be
    resolved and the caller should report rather than improvise.
    """
    # An explicit override wins everywhere -- one setting to pin a browser on
    # a machine whose OS default is not what you want to render Markdown in,
    # e.g. ["open", "-b", "com.google.chrome"] or ["/usr/bin/firefox"].
    override = sublime.load_settings("Preferences.sublime-settings").get(
        "open_in_browser_command"
    )
    if override:
        return list(override)

    platform = sublime.platform()
    if platform == "osx":
        # `open -b` hands the file to a named app. Without -b, LaunchServices
        # picks the app by document type -- the whole bug this avoids.
        return ["open", "-b", macos_default_browser()]
    if platform == "windows":
        return windows_browser_command()
    # Linux: webbrowser asks `xdg-settings get default-web-browser` and moves
    # that browser to the front of its own search order, so it normally lands
    # on a real browser binary. See the README for when it does not.
    return USE_WEBBROWSER


class OpenInBrowserPathCommand(SideBarExtraCommand):
    """Side-bar and tab-context counterpart of the built-in open_in_browser,
    which is a TextCommand and so only exists in the view's context menu.

    Resolves the default *browser* explicitly rather than handing a file: URL
    to the OS. Every platform's "open this URL" call routes a file: URL by
    document type, not by scheme, so a .md goes to whatever owns .md -- on
    macOS that is typically Sublime itself, which looks like the entry doing
    nothing at all. See browser_argv() for the per-platform detail.
    """

    # Wider than the built-in's .html/.htm, by the same test each time: the
    # browser is the only thing that shows the file as it is meant to look.
    # .md, .ipynb, .json and .jsonl rely on the chrome-extensions/local-viewer
    # extension (see that folder's README) to render; without it the browser
    # shows the raw source -- for .ipynb, a wall of JSON, which is also all
    # Sublime shows. .svg needs no extension -- Sublime only ever shows its
    # XML source.
    # A folder counts too: the same extension turns Chrome's bare listing of
    # one into a tree with a search by file name.
    EXTENSIONS = (".html", ".htm", ".md", ".markdown", ".ipynb", ".json", ".jsonl", ".svg")
    # Source files local-viewer shows with highlighting: its code-types.js, and
    # its test/run.mjs fails when the two lists differ. Exact case, as there.
    CODE_EXTENSIONS = (
        ".py", ".pyi", ".sh", ".bash", ".zsh", ".js", ".mjs", ".cjs", ".jsx",
        ".ts", ".mts", ".tsx", ".css", ".scss", ".less", ".toml", ".ini",
        ".cfg", ".conf", ".lock", ".sql", ".graphql", ".tf", ".go", ".rs",
        ".rb", ".php", ".pl", ".lua", ".r", ".R", ".java", ".kt", ".kts",
        ".gradle", ".swift", ".c", ".h", ".cc", ".cpp", ".hpp", ".cs", ".diff",
        ".patch", ".mk", ".txt",
    )
    CODE_NAMES = ("Makefile", "Dockerfile", ".gitignore", ".dockerignore", ".editorconfig")

    def renders(self, path):
        return (
            path.lower().endswith(self.EXTENSIONS)
            or path.endswith(self.CODE_EXTENSIONS)
            or os.path.basename(path) in self.CODE_NAMES
        )

    def is_visible(self, paths=[], group=-1, index=-1):
        # isfile keeps an already-deleted file from showing an entry that
        # would silently do nothing.
        selected = self.resolve(paths, group, index)
        return bool(selected) and all(
            os.path.isdir(path)
            or (self.renders(path) and os.path.isfile(path))
            for path in selected
        )

    def run(self, paths=[], group=-1, index=-1):
        # Re-checked here: the menu snapshot can go stale between draw and
        # click.
        selected = [
            path for path in self.resolve(paths, group, index) if os.path.exists(path)
        ]
        if selected:
            # Off the UI thread: `open` and friends block until the browser
            # has been launched, which is seconds on a cold start.
            threading.Thread(target=self.launch, args=(selected,)).start()

    # A launcher (`open -b …`) exits as soon as the browser has the file, and
    # fails fast when it fails; a browser executable stays up. So: wait
    # briefly, and read "still running" as success. This deliberately does not
    # try to classify the two -- an override can be either, and a launcher
    # misclassified as a browser is the silent failure being fixed.
    LAUNCH_TIMEOUT = 5

    def launch(self, paths):
        argv = browser_argv()
        for path in paths:
            if argv is USE_WEBBROWSER:
                # Not "file://" + path like the built-in: as_uri()
                # percent-encodes spaces and "#", which a bare concatenation
                # hands over broken.
                if not webbrowser.open_new_tab(Path(path).as_uri()):
                    self.window.status_message(
                        'Could not open "%s" in a browser' % path
                    )
                continue
            if argv is None:
                self.window.status_message(
                    'Could not find the default browser to open "%s"' % path
                )
                continue

            command = command_line(argv, path)
            try:
                process = subprocess.Popen(command, **DETACHED)
            except OSError as error:
                self.window.status_message('Could not open "%s": %s' % (path, error))
                continue
            try:
                failed = process.wait(timeout=self.LAUNCH_TIMEOUT) != 0
            except subprocess.TimeoutExpired:
                failed = False
                # Still alive, so it is the browser itself. Reap it on its own
                # thread: dropping the reference leaves the exited process a
                # zombie until some later subprocess call happens to sweep it,
                # and this host runs for days.
                threading.Thread(target=process.wait, daemon=True).start()
            if failed:
                # Deliberately no webbrowser fallback here. On these platforms
                # webbrowser IS the mechanism this command exists to avoid: it
                # would hand the file: URL back to the OS, which routes by
                # document type, reopen the .md in Sublime and report success.
                # Saying so beats silently doing the wrong thing.
                self.window.status_message(
                    'Could not open "%s" with %s' % (path, " ".join(command))
                )


class OpenExternallyPathCommand(SideBarExtraCommand):
    """Open the selection with the OS default application. Build 4200 has no
    built-in for this at all -- nothing in the Default package or the binary
    launches a file externally, and there is no open-externally setting -- so
    a PDF or image double-clicked in the side bar only ever opens as raw
    bytes in a tab. Named with the _path suffix so a future built-in named
    open_externally is never shadowed (same reasoning as copy_absolute_path).

    Deliberately not extension-filtered: "open this the way the OS would" is
    meaningful for every file, and an allowlist rots. Files only, though --
    for a directory this would just duplicate Open Containing Folder."""

    def is_visible(self, paths=[], group=-1, index=-1):
        selected = self.resolve(paths, group, index)
        return bool(selected) and all(os.path.isfile(path) for path in selected)

    def run(self, paths=[], group=-1, index=-1):
        for path in self.resolve(paths, group, index):
            # Re-checked here: the menu snapshot can go stale between draw
            # and click.
            if not os.path.isfile(path):
                continue
            try:
                if sublime.platform() == "windows":
                    os.startfile(path)
                    continue
                opener = "open" if sublime.platform() == "osx" else "xdg-open"
                # Routing by document type is the intent here, unlike Open in
                # Browser -- "the way the OS would open it" is the whole point.
                subprocess.Popen([opener, path], **DETACHED)
            except OSError as error:
                self.window.status_message('Could not open "%s": %s' % (path, error))


class DuplicatePathCommand(SideBarExtraCommand):
    def is_visible(self, paths=[]):
        return len(self.resolve(paths)) == 1

    def run(self, paths=[]):
        selected = self.resolve(paths)
        if not selected:
            return
        source = selected[0]

        panel = self.window.show_input_panel(
            "Duplicate as:", source, partial(self.on_done, source), None, None
        )

        # Preselect just the name, leaving the directory and extension out of
        # the selection so typing replaces only the part you want to change.
        # Loop over splitext so multi-part extensions (.tar.gz) survive whole.
        leaf = os.path.basename(source)
        stem = leaf
        while True:
            head, ext = os.path.splitext(stem)
            if not ext:
                break
            stem = head
        # Measure back from the end rather than len(dirname) + len(os.sep):
        # for a file directly under a filesystem root ("/foo.txt") the dirname
        # already ends in the separator, and adding another shifts the
        # selection one character right.
        start = len(source) - len(leaf)
        panel.sel().clear()
        panel.sel().add(sublime.Region(start, start + len(stem)))

    def on_done(self, source, destination):
        if not destination or destination == source:
            return
        if not os.path.isabs(destination):
            destination = os.path.join(os.path.dirname(source), destination)
        # Cheap early rejection for the common case; the copy itself is what
        # actually guarantees no clobbering (see below).
        if os.path.exists(destination):
            self.window.status_message('"%s" already exists' % destination)
            return
        threading.Thread(target=self.copy, args=(source, destination)).start()

    def copy(self, source, destination):
        try:
            parent = os.path.dirname(destination)
            if parent:
                os.makedirs(parent, exist_ok=True)
            if os.path.isdir(source):
                # copytree refuses an existing destination on its own.
                shutil.copytree(source, destination)
            else:
                # Not shutil.copy2: it overwrites silently, and the check in
                # on_done can go stale between there and here. Opening "xb"
                # makes creation exclusive, so a destination that appeared in
                # the meantime raises FileExistsError instead of being lost.
                with open(source, "rb") as src, open(destination, "xb") as dst:
                    shutil.copyfileobj(src, dst)
                shutil.copystat(source, destination)
        except FileExistsError:
            # Something was already there and this call did not create it.
            # Leave it strictly alone.
            self.window.status_message('"%s" already exists' % destination)
            return
        except OSError as error:
            # Both branches above fail outright when the destination already
            # exists, so whatever is sitting there now was created by this
            # call. Remove it: a truncated file, or a half-copied tree, would
            # otherwise survive and make the next attempt report "already
            # exists" while looking complete.
            self.discard(destination)
            self.window.status_message("Could not duplicate: %s" % error)
            return
        # Back to the main thread for anything touching the UI.
        sublime.set_timeout(partial(self.reveal, destination), 0)

    @staticmethod
    def discard(path):
        try:
            if os.path.isdir(path):
                shutil.rmtree(path)
            elif os.path.exists(path):
                os.remove(path)
        except OSError:
            # Nothing further to try; the caller still reports the original
            # failure, which is the more useful message.
            pass

    def reveal(self, destination):
        self.window.status_message('Duplicated to "%s"' % destination)
        self.window.run_command("refresh_folder_list")
        if os.path.isfile(destination):
            self.window.open_file(destination)


class RemoveOtherFoldersFromProjectCommand(sublime_plugin.WindowCommand):
    """Keep the clicked top-level folder(s), drop every other one from the
    project. The side bar counterpart of close_other_tabs.

    Build 4200 ships remove_folder, which removes the folders you clicked --
    a side bar multi-selection included -- but nothing for the inverse, so
    keeping one folder out of a dozen means selecting the other eleven first.

    Declared in Default/Side Bar Mount Point.sublime-menu rather than the
    main side bar menu, so it inherits that file's scoping for free: Sublime
    merges those entries in only for top-level project folders, which is
    exactly where removing a folder means anything. See README.md.

    Not a SideBarExtraCommand: this one deals in dirs and project roots
    rather than in the paths/tab/active-sheet resolution the others share.
    """

    @staticmethod
    def key(path):
        # Both sides of every comparison go through this: a mismatch keeps
        # nothing, and an empty keep is refused below, so the entry silently
        # stops appearing rather than misfiring.
        #
        # normpath drops a trailing separator. normcase folds case on
        # Windows, and macOS needs the same -- its volumes are
        # case-insensitive by default -- but normcase is a no-op there, hence
        # the explicit lower(). On the rarer case-SENSITIVE macOS volume this
        # conflates two roots differing only in case, which errs toward
        # keeping a folder rather than removing one.
        path = os.path.normcase(os.path.normpath(path))
        return path.lower() if sublime.platform() == "osx" else path

    def root_for(self, name, roots):
        # Canonical paths on both sides, so a root reached through a symlink
        # still matches -- the sheet's file name can be the resolved path
        # while the root is the link, or the reverse. Ranked on the canonical
        # paths too, not merely fixed up when the literal comparison fails:
        # with roots /real and /link/sub -> /real/sub, a file in the latter
        # matches both, and only the canonical form shows which is deeper.
        # The ORIGINAL root comes back out, since that is what folders()
        # lists and what remove_folder expects.
        originals = {}
        for root in roots:
            originals.setdefault(self.key(os.path.realpath(root)), root)
        best = enclosing_root(self.key(os.path.realpath(name)), list(originals))
        return originals.get(best) if best else None

    def resolve(self, dirs):
        roots = self.window.folders()
        if dirs:
            # Every selected path must be a top-level folder, or the whole
            # selection is refused: nothing matched means nothing kept, and
            # is_visible then hides the entry. That covers a sub-folder --
            # the mount point menu already scopes this to top-level folders,
            # so this is the belt to that brace -- and, more usefully, a
            # mixed selection of a root and something inside another root,
            # where keeping only the root would quietly remove the folder the
            # other half of the selection was pointing at.
            selected = {self.key(path) for path in dirs if path}
            if not selected <= {self.key(root) for root in roots}:
                selected = set()
        else:
            # Palette: nothing was clicked, so keep the root holding the
            # active sheet's file. None of them holds it -- an unsaved buffer,
            # or a file outside every root -- and the entry hides itself.
            sheet = self.window.active_sheet()
            name = sheet.file_name() if sheet else None
            root = self.root_for(name, roots) if name else None
            selected = {self.key(root)} if root else set()
        keep = [root for root in roots if self.key(root) in selected]
        return keep, [root for root in roots if self.key(root) not in selected]

    def is_visible(self, dirs=[]):
        keep, others = self.resolve(dirs)
        return bool(keep) and bool(others)

    def run(self, dirs=[]):
        keep, others = self.resolve(dirs)
        # Both the menu and the palette filter on is_visible, so this is
        # belt-and-braces: a key binding or a run_command from the console
        # reaches run() directly, and a menu built moments ago can go stale.
        if not keep or not others:
            return
        if not dirs and not self.confirm(keep, others):
            return

        before = len(self.window.folders())
        # Delegate to the built-in rather than rewriting project_data: a
        # folder's "path" there may be relative to the .sublime-project file,
        # and remove_folder already handles that. One call per folder because
        # that shape holds whether or not the built-in accepts several dirs at
        # once, which is the one link in this chain not verified; it takes
        # paths rather than indices, so the calls can't disturb each other.
        for folder in others:
            self.window.run_command("remove_folder", {"dirs": [folder]})

        # Count what actually went, not what was attempted.
        removed = before - len(self.window.folders())
        self.window.status_message(
            "Removed %d folder%s from the project, kept %s"
            % (
                removed,
                "" if removed == 1 else "s",
                ", ".join(self.label(root) for root in keep),
            )
        )

    @staticmethod
    def label(root):
        # basename of a filesystem root -- "/", a Windows drive, a UNC share
        # -- is empty once the separator is stripped, so show the path itself.
        return os.path.basename(root.rstrip(os.sep)) or root

    def confirm(self, keep, others):
        # Only from the palette. A side bar click is its own confirmation --
        # the folder to keep is under the pointer -- but from the palette
        # nothing names the target, and removing a folder has no undo: the
        # paths are gone from the window and have to be found again by hand.
        return sublime.ok_cancel_dialog(
            "Remove %d folder%s from the project, keeping %s?"
            % (len(others), "" if len(others) == 1 else "s", keep[0]),
            "Remove",
        )
