# JetBrains IDEs cheatsheet

> Personal notes that apply to every JetBrains IDE (IntelliJ IDEA, PyCharm, WebStorm,
> DataGrip) on macOS: shortcuts, where settings are stored, code style, plus a few
> IntelliJ / Java specifics. PyCharm-only notes are in [pycharm.md](pycharm.md).
>
> Shortcuts are for the default "macOS" keymap. Config folder layout checked on
> PyCharm 2026.3 (2026-12-20).

## Shortcuts

### Editing

| Action | Shortcut |
|---|---|
| Select the next occurrence of the selection | `⌃G` |
| Select all occurrences | `⌃⌘G` |
| Unselect the last occurrence | `⌃⇧G` |
| Column (vertical) selection mode on / off | `⇧⌘8` |
| Column selection with the mouse | `⌥` + drag |
| Join lines (also merges a multi-line string) | `⌃⇧J` |
| Insert a live template (JetBrains' name for snippets) | `⌘J` |

### Make `⌘D` select the next occurrence, as in VS Code and Sublime

The default keymap puts this action on `⌃G` and uses `⌘D` to duplicate a line. My keymap
("macOS copy") changes two shortcuts, matching JetBrains' built-in "Sublime Text (macOS)"
keymap:

| Action | Default | Mine |
|---|---|---|
| Add Selection for Next Occurrence | `⌃G` | `⌃G` and `⌘D` |
| Duplicate Line or Selection | `⌘D` | `⇧⌘D` (Sublime's shortcut) |

In **Settings** → **Keymap**, right-click each action → **Add Keyboard Shortcut**. When
PyCharm reports a conflict, choose **Remove**. The keymap file then holds:

```xml
<action id="SelectNextOccurrence">
  <keyboard-shortcut first-keystroke="control G" />
  <keyboard-shortcut first-keystroke="meta D" />
</action>
<action id="EditorDuplicate">
  <keyboard-shortcut first-keystroke="shift meta D" />
</action>
<action id="SendEOF" />                 <!-- ⌘D in the Python console -->
<action id="Compare.SameVersion" />     <!-- ⌘D: compare with the last commit -->
<action id="CompareTwoFiles" />         <!-- ⌘D: Compare Files -->
<action id="Diff.ShowDiff" />           <!-- ⌘D: Show Diff, e.g. in the Commit window -->
<action id="Diff.ShowSettingsPopup" />  <!-- ⇧⌘D in the diff viewer -->
```

An empty `<action … />` removes all of that action's default shortcuts. Each action above
had only the one in its comment.

Remove `⌘D` from the compare actions as well. Otherwise, when the new shortcut isn't
handled where you press it (in a notebook, for example), `⌘D` opens a diff against the
last commit instead. Those actions stay in the right-click and VCS menus, and `⏎` or a
double-click opens a diff in the Commit window.

To see every action on a shortcut, use the **Find Actions by Shortcut** icon (a magnifier
with a keyboard) next to the Keymap search box.

I left the other VS Code / Sublime shortcuts out because PyCharm already uses their keys:
`⌘U` is Go to Super Method and `⌘K` is Commit.

### Make `⇧⌘K` delete the line, as in VS Code

The default keymap deletes the line with `⌘⌫`. In VS Code and Sublime, `⌘⌫` deletes only from
the cursor to the start of the line. My keymap matches them:

| Action | Default | Mine |
|---|---|---|
| Delete Line | `⌘⌫` | `⇧⌘K` |
| Delete to Line Start | none | `⌘⌫` |
| Push | `⇧⌘K` | none (use the Git menu) |

In **Settings** → **Keymap**, choose **Remove** when `⇧⌘K` conflicts with Push, but **Leave**
for any other action on `⌘⌫`, such as deleting a file in the Project view. The keymap file
then holds:

```xml
<action id="EditorDeleteLine">
  <keyboard-shortcut first-keystroke="shift meta K" />
</action>
<action id="EditorDeleteToLineStart">
  <keyboard-shortcut first-keystroke="meta BACK_SPACE" />
</action>
<action id="Vcs.Push" />                <!-- ⇧⌘K -->
```

Sublime needs one extra binding on macOS: [sublime.md](sublime.md#keybindings).

### Free `⇧⌘A` (Find Action) from macOS

Find Action runs any action by name, e.g. `rename`. On macOS, `⇧⌘A` can open a Terminal
window with man page results instead, because Terminal's "Search man Page Index in
Terminal" service uses the same shortcut.

To turn the service off, go to **System Settings** → **Keyboard** → **Keyboard
Shortcuts…** → **Services** → **Text** and uncheck it. Or from a script (the setting is
undocumented by Apple):

```bash
defaults write pbs NSServicesStatus -dict-add \
  '"com.apple.Terminal - Search man Page Index in Terminal - searchManPages"' \
  '{ enabled_context_menu = 0; enabled_services_menu = 0; presentation_modes = { ContextMenu = 0; ServicesMenu = 0; }; }'
/System/Library/CoreServices/pbs -flush
```

Then restart the IDE; if Terminal still opens, log out and back in. To undo, check the
box again.

### Code folding

| Action | Shortcut |
|---|---|
| Collapse / expand the block at the cursor | `⌘-` / `⌘+` |
| Collapse / expand everything in the file | `⇧⌘-` / `⇧⌘+` |
| Fold the selection into a custom region | `⌘.` |
| Wrap the selection in a named `region … endregion` | `⌥⌘T` (Surround With) |

### Navigation and search

| Action | Shortcut |
|---|---|
| Go to declaration | `⌘B` or `⌘` + click |
| Show the current file in the Project view | `⌥F1`, then pick Project View |
| Expand / collapse everything in the Project view | `⌘+` / `⌘-` with the Project view focused |
| Find in files | `⇧⌘F` |
| Replace in files | `⇧⌘R` |
| Find any action or setting by name | `⇧⌘A` |

## Settings are XML files

There is no single JSON settings file. Each IDE keeps its settings as XML files in its own
versioned folder:

```
~/Library/Application Support/JetBrains/<Product><version>/   # e.g. PyCharm2026.3
├── options/              # IDE-wide settings, one XML file per area (editor.xml, colors.scheme.xml, …)
├── options/mac/          # macOS-specific settings, such as the active keymap
├── keymaps/              # custom keymaps
├── codestyles/           # code style schemes
└── <product>.vmoptions   # JVM options (memory, …)
```

Per-project settings are in the project's `.idea/` folder.

**Close the IDE before editing these files by hand.** It keeps settings in memory and
writes them back on exit, so edits made while it runs are overwritten.

### Moving settings between machines

| Approach | Good for |
|---|---|
| **Backup and Sync** (built in, uses a JetBrains account) | Keeping machines in step without managing files |
| **File → Manage IDE Settings → Export / Import Settings** | A one-off `.zip` of selected settings |
| **`.editorconfig`** in the repo | Code style that other editors read too |
| **Copy selected XML files from a dotfiles repo** | Scripted, version-controlled setup |

Copy single files such as `keymaps/*.xml`, not the whole folder: its name changes with
each release, and it also holds machine-specific state.

References:
<https://www.jetbrains.com/help/idea/directories-used-by-the-ide-to-store-settings-caches-plugins-and-logs.html>,
<https://www.jetbrains.com/help/idea/sharing-your-ide-settings.html>

## Code style

### Show a guide line at a column

**Settings** (`⌘,`) → **Editor** → **Code Style** → **Visual guides**. Enter one or more
columns, such as `100, 120`.

### Import the Google Java style

**Settings** → **Editor** → **Code Style** → **Java** → gear icon next to **Scheme** →
**Import Scheme** → **IntelliJ IDEA code style XML**. Pick
[intellij-java-google-style.xml](intellij-java-google-style.xml) from this repo.

### Put `⌘/` comments at the code's indentation

By default a line comment starts at the first column. To indent it with the code, in
**Settings** → **Editor** → **Code Style** → **Java** → **Code Generation** → **Comment
Code**, untick **Line comment at first column**.

## IntelliJ IDEA: Java

### Jar artifact has the wrong `MANIFEST.MF`

When creating the JAR artifact (**Project Structure** → **Artifacts**), set the manifest
directory to `src/main/resources`, so the file ends up at
`src/main/resources/META-INF/MANIFEST.MF`. With the default `src/main/java`, a Maven
project builds a jar without your manifest.

Reference:
<https://stackoverflow.com/questions/20952713/wrong-manifest-mf-in-intellij-idea-created-jar>

### CPU profiler on Linux: kernel settings

Linux only. The async profiler needs these kernel options:

```bash
sudo sh -c 'echo 1 >/proc/sys/kernel/perf_event_paranoid'
sudo sh -c 'echo 0 >/proc/sys/kernel/kptr_restrict'
```

To keep them across reboots:

```bash
sudo sh -c 'echo kernel.perf_event_paranoid=1 >> /etc/sysctl.d/99-perf.conf'
sudo sh -c 'echo kernel.kptr_restrict=0 >> /etc/sysctl.d/99-perf.conf'
sudo sh -c 'sysctl --system'
```

Reference: <https://www.jetbrains.com/help/idea/profiler-intro.html>
