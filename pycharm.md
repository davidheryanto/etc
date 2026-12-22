# PyCharm cheatsheet

> Personal notes for the latest PyCharm on macOS: notebook setup, navigation shortcuts and
> docstring type stubs. Notes shared by all JetBrains IDEs, including general shortcuts and
> how settings files work, are in [jetbrains.md](jetbrains.md).
>
> Notebook section checked on PyCharm 2026.3 (2026-12-20).

## Notebooks on macOS

### Run a cell with `⌘⏎`

The default is `⌃⏎`. To add `⌘⏎`:

1. Open **Settings** (`⌘,`) → **Keymap**.
2. Search for "Run Cell" (under Jupyter).
3. Right-click it → **Add Keyboard Shortcut** → press `⌘⏎`.

The built-in "macOS" keymap is read-only, so PyCharm offers to make an editable copy
named "macOS copy" and switches to it.

### Where the keymap is saved

The version folder changes with each release.

```
~/Library/Application Support/JetBrains/PyCharm<version>/keymaps/macOS copy.xml   # the shortcuts
~/Library/Application Support/JetBrains/PyCharm<version>/options/mac/keymap.xml   # selects the active keymap
```

The shortcut above is stored as:

```xml
<action id="NotebookRunCellAction">
  <keyboard-shortcut first-keystroke="meta enter" />
</action>
```

Close PyCharm before editing these files by hand: it writes its settings back on exit.
More on the settings folder: [jetbrains.md](jetbrains.md#settings-are-xml-files).

## Brackets

### Avoid `))` when closing a bracket by hand

On trial since 2026-12-22: **Settings → Editor → General → Smart Keys** → tick **Insert paired
brackets**. `(` then inserts `()`, and typing `)` steps over the existing `)` instead of adding
a second one. So `def set(self, key):` typed in full inside a class ends with a single `)`.

With it off, PyCharm still adds a `)` in some places, such as after `def set(` in a class, and
closing by hand leaves `))`.

The same from a script. Quit PyCharm first, since it writes its settings back on exit. This
flips an existing entry; if `grep` prints nothing, there is none and PyCharm uses its default,
which is on.

```bash
f=~/Library/Application\ Support/JetBrains/PyCharm2026.3/options/editor.xml
sed -i.bak '/"AUTOINSERT_PAIR_BRACKET"/s/value="false"/value="true"/' "$f"
grep AUTOINSERT_PAIR_BRACKET "$f"
```

To go back, swap `true` and `false` in the `sed` line.

## Completion

### Stop completion from adding `()` after a function name

With **Insert paired brackets** off (Settings → Editor → General → Smart Keys), typing `)`
no longer steps over an existing `)`. Completion still inserts `()` after a function name,
so closing the call by hand leaves `))`.

To make completion insert the name only: **Settings → Editor → General → Code Completion →
Popup** → untick **Insert parentheses automatically when applicable**. Parameter info no longer
pops up by itself; `⌘P` shows it.

The same from a script, for a new machine. Quit PyCharm first, since it writes its settings
back on exit. [pycharm/completion-parens.py](pycharm/completion-parens.py) edits
`options/editor.xml` in the newest `PyCharm<version>` folder:

```bash
pycharm/completion-parens.py off      # completion inserts the name only
pycharm/completion-parens.py on       # back to PyCharm's default
pycharm/completion-parens.py status   # show the current value, change nothing
```

## Navigation

| Action | Shortcut |
|---|---|
| Quick Definition (peek at the code without leaving the file) | `⌥Space` |
| Go to Implementation | `⌥⌘B` |

## Docstrings with types

### Add `:type` and `:rtype` to the docstring stub

In **Settings**, search for "smart keys" and open the Python page. Tick **Insert 'type' and
'rtype' to the documentation comment stub**. Typing `"""` after a function declaration then
creates a stub with the type fields.

### Fill the types in from a debug run

1. In **Settings**, search for "Collect run-time types" and tick **Collect run-time types
   information for code insight** (on the Python Debugger page).
2. Run the code under the debugger, so PyCharm sees the real argument and return types.
3. Type `"""` after the function declaration: the stub comes with the types filled in.

Reference: <https://www.jetbrains.com/help/pycharm/using-docstrings-to-specify-types.html>
