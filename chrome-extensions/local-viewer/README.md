# Local Viewer

Local Viewer is a Chrome extension for reading local developer files in the
browser. It supports:

- Markdown (`.md` and `.markdown`)
- Jupyter notebooks (`.ipynb`)
- JSON (`.json`)
- JSON Lines (`.jsonl`)
- Source code and plain text, such as `.py`, `.sh`, `.toml`, `.ts` and `.sql`
- Email drafts (`.email.md`)
- [Folders](#folders), as a tree with a search by file name

It reads files directly from `file://` URLs. It does not need a server or send
file contents anywhere. When a file changes, the open page updates without a
full reload and keeps its scroll position.

## Install

1. Open `chrome://extensions`.
2. Enable **Developer mode**.
3. Click **Load unpacked** and select this directory.
4. Open the extension's **Details** page.
5. Enable **Allow access to file URLs**.

Then open any supported local file in Chrome.

The Sublime Text side-bar command **Open in Browser**, defined in
`sublime-packages/User/side_bar_extras.py`, supports folders and the same file
types, and `.html` and `.svg`, which Chrome shows by itself.

## Markdown

Markdown files use the **Canvas** theme, modelled on Apple's
Machine Learning Research articles: 17-pixel sans-serif text on white in a
720-pixel column, or light text on dark gray in [dark mode](#light-and-dark). The text font is SF Pro on macOS and the bundled Inter
elsewhere; see [Fonts](#fonts). Links are blue, with no underline until you
hover over them.
Documents with at least three headings get an **On this page** navigation rail. The rail tracks the current
section and is hidden on narrow screens. The text stays centred in the window
beside it; on a wide display the rail moves in to sit next to the content. A long rail scrolls under its label
without a scrollbar: its edges fade where more entries lie beyond them, and
clicking the label returns the list to its top. Hovering a rail entry does not
show Chrome's link-address bubble, which would cover the rail's last entries;
right-click and middle-click on an entry still work as they do on any link.

Tables, galleries, figures and code share the prose column’s left edge.
Wide objects can expand to the right into the available space. Tables and
images sit directly on the page. Code uses a shaded surface with space for
its controls. Inside lists, code fits the snippet and stays aligned with its
item. Quotations use a thin vertical rule. The viewer
never enlarges images, and only an image alone in its paragraph becomes a
figure. A paragraph written wholly in italics
directly below a figure, after a blank line, becomes its caption:

```markdown
![Render time by file size](chart.png)

*Figure 1: Median time to first paint, in milliseconds.*
```

A wholly italic paragraph directly below a table becomes its source note, in
the same small gray style. Several italic lines joined by a trailing `\` count
as one paragraph, for figure captions too:

```markdown
| Test | Today |
|---|---|
| Lists with 3+ items | 94%¹ |

*¹ End of Play logs, 15 Sep–12 Oct.*\
*² Observed on mobile web, 19 Oct.*
```

Only the first paragraph below counts, and any word outside the italics leaves
it as body text. Tables inside a list, quote, or `<details>` keep their notes as
body text, and so does an italic paragraph after ordinary text.

A code block whose lines run past its panel scrolls sideways, and has a wrap
button beside its copy button. One click wraps the long lines in every code
block on the page, which suits a document that quotes prose in its fences, such
as a transcript of prompts; the next click unwraps them. A wrapped panel keeps
its width, so the button stays under the pointer, and the lines stay wrapped
while the file updates live. Copying still gives the lines as written. Printed
code always wraps.

Inline code in table cells can wrap after an `_` or `/` inside it, but not
after one that ends it, such as the `/` of `reader-notes/`. A cell that holds only a
short code with a digit in it, such as OD-1 or 2026-10-31, stays on one line
instead of breaking at its hyphen. Content that is still too wide scrolls
inside its panel. A header row with every cell empty, the usual way to lay out
a grid of images (`| | | |`), is left out, so the grid has no blank row or
header rule above it. A table whose body cells hold only images, with or
without a header row of labels, is laid out as a grid of pictures: it shrinks
to its images, with left-aligned labels and bottom-aligned cells by default, with 28 pixels between images across and down and no rules between
rows. An empty cell, as in a short last row, still counts, and so does a
caption under a cell's images after a `<br>`: one or more lines, plain, bold,
italic or small (`<sub>`), as in `![](voxel.jpg)<br>**Voxel**<br><sub>stepped
cubes</sub>`. In a grid, `<sub>` text is set as a figure caption is, 13 pixels
in gray, rather than GitHub's 75% size. One word beside an image makes it an
ordinary table.

A fenced block with the info string `mermaid` is drawn as a diagram, as on
GitHub, by the same Mermaid version GitHub ran in October 2026 (12.2.0). The
diagram takes the code block's panel and the page's font, and the panel's
copy button still copies the source. A diagram Mermaid cannot parse stays as
code, under Mermaid's error message, so a mistake shows here before GitHub
refuses it. A diagram cannot set its own CSS, theme variables or font in an
`%%{init}%%` directive or its front matter; the rest of Mermaid's
configuration, such as a theme, works as written. Mermaid is loaded only for a
page with a diagram, and an edited diagram keeps its old drawing until the new
one is ready.

A `<details>` block with an optional `<summary>` renders as a collapsible
section, closed unless written as `<details open>`. The tags must be on their
own lines, and the summary may share the opening line. Everything between the
tags is ordinary Markdown. A tag with any other attribute, a tag inside a
paragraph, or an opening tag that is never closed stays visible as text. A
closing tag closes only a section opened in the same list item or quote. Open
sections stay open when the file changes. A heading inside a closed section is
listed in the navigation rail, and its link opens the section.

This is a Local Viewer convention and differs from CommonMark and GitHub,
which treat `<details>` as raw HTML. There, Markdown in a summary stays
literal and inline tags such as `<b>` or `<code>` render instead, and the body
needs a blank line after `</summary>` to be parsed. Here, a summary takes
inline Markdown, no blank lines are needed, and any other HTML tag stays
visible as text. The portable form that renders the same in both is a
plain-text summary with blank lines around the body.

A standalone empty anchor such as `<a id="old-section"></a>` creates an
invisible link target, preserving links after a heading is renamed. Only a
single quoted `id` is allowed; IDs start with an ASCII letter and contain
letters, digits, `_`, `.`, `:`, or `-`. Other anchor HTML stays visible as text.
This convention is disabled in email mode.

An HTML comment such as `<!-- confluence-page-id: 123 -->` renders as nothing,
on its own lines or inside a paragraph, as on GitHub. A comment in code stays
visible. Text after a comment that starts a line is shown as its own
paragraph. A `|` inside a comment in a table row still divides the cells. A
`<!--` that is never closed stays visible as text; on GitHub, one at the start
of a line hides the rest of the file. Comments are hidden in email mode too.

Front matter, the metadata block at the top of a file that tools such as
md2conf, Jekyll and Hugo read, renders as a closed "Front matter" toggle that
shows it as a code block. It must start on the file's first line with `---`
(YAML) or `+++` (TOML) and ends at the next line that repeats that marker,
however far down, as on GitHub. A file with no such line renders as ordinary
Markdown. What is inside is not
parsed, so malformed YAML is shown as written. It never becomes a heading or
an entry in **On this page**. Further down a file, `---` is still a rule or a
heading underline. Notebooks have no front matter.

Markdown has no syntax for image size, so an `<img>` tag sets one, the way
GitHub, GitLab, and VS Code accept it:

```markdown
| Before | After |
|---|---|
| <img src="before.png" width="260"> | <img src="after.png" width="260"> |
```

The tag must be lowercase, with quoted values, and may use only `src`, `alt`,
`title`, `width`, and `height`, each once. Width and height are whole pixels
from 1 to 9999, with no unit. Height only sets the shape the image holds while
it loads; it never squashes the picture. The tag renders like
`![alt](src "title")` at that width, so the remote-image rule below applies. Any other attribute,
such as `style`, `srcset`, or an event handler, leaves the tag visible as text.
This convention is disabled in email mode.

A sized image can be a link, written either of the ways GitHub accepts:

```markdown
[<img src="after.png" width="260">](after.png)
<a href="after.png"><img src="after.png" width="260"></a>
```

The `<a>` tag must be lowercase, with a quoted `href` and optionally a
`title`, each once, around exactly one `<img>` accepted above, with only
spaces between the tags. Any other attribute, such as `target` or `id`, or any
text inside the link, leaves the tags visible as text around the image. This
convention is disabled in email mode.

A pipe table cannot put a label under each picture, so a captioned gallery is
written as an HTML table, as GitHub accepts it:

```markdown
<table>
<tr><td align="center" valign="top" width="33%"><img src="voxel.jpg" width="260"><br><b>Voxel</b></td>
<td align="center" valign="top" width="33%"><img src="clay.jpg" width="260"><br><b>Toy / clay</b></td></tr>
</table>
```

It renders as the table a pipe table would make: in a panel, and laid out as
a grid of pictures when its cells hold images. The `<table>` tag must start a
line and `</table>` end one, with no blank line between them. Inside are only
`<tr>` rows (no attributes, like `<table>`), optionally in `<thead>` and `<tbody>`, of `<td>` and `<th>`
cells, every tag lowercase and closed. A cell may set `align` (`left`,
`center` or `right`), `valign` (`top`, `middle` or `bottom`) and `width`, each
quoted and once; the viewer drops `width`, since the panel sets a table's
width. The header row is the `<thead>`, or a first row made only of `<th>`
cells. A cell's contents are Markdown, so a sized image, a linked one, `<br>`,
and `**bold**` work in it, and, in these cells only, `<b>` or `<strong>` is
bold and `<i>` or `<em>` italic. GitHub shows Markdown inside an HTML cell
literally. Any other tag or attribute, such as `style`, `colspan` or a class
on `<table>`, a missing closing tag, or a blank line leaves the whole table
visible as text. This convention is disabled in email mode.

`<sub>` and `<sup>` work anywhere in Markdown, in a paragraph, heading, list
or table cell: `H<sub>2</sub>O`, `x<sup>2</sup>`, a footnote mark, or the small
note under a gallery's label, the way READMEs written for GitHub use them.
Each tag must be lowercase, with no attributes, and closed within the same
stretch of formatting, so `<sup>*x</sup>*` stays text. An escaped tag, such as
`\<sup>`, stays text too. A line with a raised or lowered character keeps the
paragraph's line spacing. This convention is disabled in email mode.

An image shown noticeably smaller than its file, whether sized this way or
narrowed to fit the column, shows a zoom cursor. Clicking it opens the image over the page at
its natural size, or as large as the window allows, with its caption beneath
it: the lines under its grid cell's images (a bold label over a smaller gray note),
the italic caption under a figure, the image's `title`, or else its alt text.
An alt text of just `image`, as GitHub fills in for a pasted picture, or of a
file name, is no caption, and an image with none of these has none. When it shares a table or
a paragraph with other images, a strip of their thumbnails sits at the foot
of the window, beneath it: the left and right arrow keys move through them,
row by row, and wrap round at either end, and clicking a thumbnail opens that
image. Bringing the mouse near either side of the window shows an arrow
there, and clicking the arrow steps the same way; the arrows stay hidden
otherwise, and are always shown on a touch screen. The arrows and the strip
stay put from one image to the next, whatever their sizes, so the mouse can
rest on an arrow and click through. A strip too long for the window scrolls,
with the current thumbnail kept in view. A click
anywhere else, any other key, or the scroll wheel closes the image; over a
strip that scrolls, the wheel scrolls the strip. An image inside a link keeps its link, unless the
link's address is the image's own `src`, written the same way, as in the
examples above: then a click opens the image over the page too, and
Ctrl-click or middle-click still follows the link. Exported HTML files behave
the same way.

## Jupyter notebooks

Notebooks open as read-only pages. They do not require Jupyter, a kernel, or a
server.

- Each code cell appears directly above its output.
- Code and output can use the wider right-hand area; Markdown text keeps the
  normal reading width.
- DataFrames get readable column alignment and wrapping for `snake_case`
  headings.
- Tall tables scroll inside their own box with pinned headers.
- Hover over code to copy it. Hover over output to copy it as tab-separated
  text for a spreadsheet.
- Tracebacks keep their error colors.
- Widgets show a placeholder because they require a live kernel.
- A `mermaid` fence in a Markdown cell is drawn as in a Markdown file. Cell
  output is never drawn.

Styles created by `df.style` are removed for security. Notebook HTML output is
also cleaned before it is added to the page. See [Security](#security).

## JSON and JSON Lines

JSON files open as collapsible trees. Only visible parts of the tree are added
to the page, and large containers are grouped into ranges of 100 items. This
keeps large files responsive.

The header shows the data type, entry count, and file size. For a list of
records, it also summarizes the fields and how often each field appears. The
left rail lists top-level keys or ranges.

- Click a key to copy its JavaScript-style path, such as
  `items[3].nested.x`.
- Hover over an object or array to copy its value as formatted JSON.
- Alt-click a triangle to expand everything below it.
- **Expand all** expands from the root.
- Bulk expansion stops at 5,000 rows.
- Strings longer than 400 characters are shortened until expanded.
- URL strings become links.
- Integers larger than JavaScript's safe integer limit keep their exact digits.

Press `/` or `Ctrl+F` to search keys, values, and paths. Search checks the
parsed file, including closed nodes, rather than only visible rows. It accepts
plain text or `/pattern/flags` regular expressions. Enter and Shift+Enter move
between matches and open the tree as needed.

Live updates keep expanded nodes and the current search. Polling slows down for
large files, up to a maximum interval of ten seconds.

A JSON Lines file uses the same interface. Records are parsed when their range
is opened. An invalid line becomes an error row without preventing other lines
from loading. Blank lines are ignored. Copying a record or range preserves the
original JSON Lines format.

The data viewer has no filter-only mode.

## Folders

A folder opens as a tree in place of Chrome's bare listing. Clicking a
subfolder opens it in place, and Cmd-click (Ctrl-click elsewhere) opens it in a
tab of its own. The parent folders above the title are links. A file opens in
the same tab, and Back returns to the folder with the same subfolders open and
the same search.

Press `/` or click the search box to search. It finds files by name in every
folder below, and each word may match anywhere in the path: `deep target`
finds `deep/Target.md`. Enter opens the first result. From the box, down
moves into the list; there, up and down move through it, right and left open
and close a folder, `/` returns to the box, and Esc clears it.

- `.git`, `.venv`, `venv`, `node_modules` and `__pycache__` are in the tree, in
  gray, but not searched. `.DS_Store` is never shown.
- The folders below are read only when one is opened or a search starts. A
  search stops at 20,000 files or 5,000 folders and says so; the nearest
  folders are read first. Coming back to the tab reads them again.
- A link to a parent folder is not followed round in circles.
- It searches names, not contents.
- A file the extension does not render opens however Chrome shows it, such as a
  PDF in Chrome's own viewer. Chrome downloads some text types, `.yaml`, `.yml` and `.csv` among them, instead of
  showing them.
- The page follows the [light or dark](#light-and-dark) choice but has no button
  to change it.

Every page but an email draft has a link in its top left corner to the folder
the file is in.

## Source code

Source files open with line numbers and GitHub's syntax colours, and update as
the file changes. A long line scrolls inside the panel while the numbers stay in
place. Selecting or copying gives the code without the numbers. `.txt` files
open without numbers, and their long lines wrap.

`code-types.js` lists the types and their languages. A type highlight.js's
common build has no language for, such as `.tf`, is numbered but not coloured,
and so is a file over 500,000 characters. To add a type, add it there, to both
entries in `manifest.json` and to `sublime-packages/User/side_bar_extras.py`; a
test fails if the three differ. Chrome must show the type as text, which was
checked on macOS for every type listed; Linux may treat some differently.

## Go to a line

In a Markdown document or a source file, press **L** and type a line number to
scroll to it. A range (`10-20`) or a pasted reference (`tailscale.md:197`) works
too. The line flashes, and in Markdown the whole block it belongs to does, except
in a code block. A closed toggle around it opens.

The address does the same: `notes.md#L197`, or `#L10-L20`, as on GitHub, in a
link between files or typed. A link clicked in a terminal opens the file at the
top, though: macOS cuts `#L197` off a `file:` link before Chrome gets it.

## Keyboard shortcuts

Press **?** to see the keys that work on the page you are on, or choose
**Keyboard shortcuts** in the theme menu. **Esc**, **?** or a click outside closes
the list. Folders have the key but no menu; notebooks and email drafts have no
shortcuts of their own.

A new or changed key goes in `keys.js` too, and in the test that presses it.

## Light and dark

Markdown, notebooks and the data viewer follow the system's light or dark
setting. Graphite uses a `#1d1d1f` page with code on a slightly lighter gray, and GitHub's
dark syntax colours.

The button in the top right corner of the window overrides the system
setting. It opens a menu of System, Light and Dark, and its icon shows the
one in force. The choice is saved, applies to every file the
extension renders, and reaches the tabs already open. Diagrams are redrawn in
the new scheme.

Three things stay light: email drafts, a printed page, and a file from the
[HTML exporter](#export-to-html), which is light on any machine that opens
it. An image with a transparent background keeps its own colours, so dark
line art on a transparent background is hard to see in dark mode.

Dark mode needs Chrome 123 or later.

## Highlights and notes

In a Markdown document you can mark passages and keep notes on them for
yourself. The file is never changed: highlights are stored in Chrome, for
this file only, and come back when you open it again.

- **Highlight:** press **M**, or click the pen beside the theme button, to
  turn on marker mode. While it is on, every passage you select becomes a
  highlight. To highlight one selection without turning the mode on, press
  **H**. A highlight snaps to whole words and stays within one paragraph,
  list item or table cell. Press **M** or **Esc** to leave marker mode.
- **Select:** click a highlight to select it. It gets a ring, and its card
  opens in the margin with its note and **Delete**, **Copy** and **Note**.
  **Esc** or a click elsewhere closes the card.
- **Delete:** with a highlight selected, press **Backspace** or **Delete**,
  or click **Delete** in its card. For ten seconds afterwards, **Undo** in
  the message at the bottom, or **⌘Z** (**Ctrl+Z** on Windows and Linux),
  brings it back with its note. **⌘Z** straight after making a highlight
  removes it again, if it is still on screen.
- **Note:** with a highlight selected, press **↵**, start typing, click the
  note, or click the highlight again (a double-click works too). The note
  saves as you type. **Esc**, **⌘↵** (**Ctrl+↵**) or a click elsewhere
  closes it. A highlight with a note is underlined. While a card is open,
  every key that types a character starts the note, **M** and **H**
  included, except **Space**, **[** and **]**, and except while text is
  selected.
- **Find:** each highlight has a tick on the window's right edge. Click a
  tick to jump to its highlight and select it, and click it again to edit
  its note, which is the way in for a highlight inside a link, where a click
  follows the link. **]** and **[** step to the next and previous highlight
  and select it; a counter in the corner shows where you are. The steps
  stop at the first and last highlight; they do not wrap around.
- **Copy:** the copy button beside the pen, shown once the document has
  highlights, copies them as Markdown: each passage as a quote under its
  section heading, with its note below it. **Copy** in a highlight's card
  copies just that one, the same way.

When the file changes, each highlight is found again by its words and the
words around it. A highlight whose passage was reworded or deleted is no
longer shown, but it is kept, and listed under **No longer in the file**
when you copy. Such highlights appear as hollow ticks at the foot of the
column; click one to read its note or delete it. Selecting over an existing
highlight does not add a second one.

Two tabs on the same file share its highlights; a change in one shows in
the other, and neither overwrites the other's.

Highlights are tied to the file's path. Renaming or moving the file, moving
the extension's folder (Chrome derives an unpacked extension's identity from
it) or removing the extension loses them, and they stay on this computer. Copy
them out to keep them.

## Email drafts

A file ending in `.email.md` opens as a plain email preview for Gmail or
Outlook on the web. It uses the mail client's default font and colors rather
than the document theme.

Copying a selection or using the copy-all button puts two versions on the
clipboard:

- HTML with only the inline styles needed for tables, code, and quotes.
- Plain text with Markdown removed, links written as `text (url)`, and table
  cells separated by tabs.

Each source line becomes a separate email line. Images show an **attach in
client** placeholder and are omitted when copied because a webmail composer
cannot reliably receive local images from a `file://` page.

Email mode does not target classic Outlook desktop.

`email.css` styles the preview. `EMAIL_STYLE` in `content.js` contains the same
styles for copied HTML. Update both when changing email styles.

Email mode does not render `<details>` blocks; the tags stay visible as text.
Diagrams stay as code blocks. HTML comments and front matter are hidden, so
they are not copied into the email.

## Live updates

The visible tab checks its file for changes about once per second. Background
tabs stop checking and catch up when selected. A small background script reads
only the file shown in the requesting tab and keeps no state. It also adds
Mermaid to a Markdown or notebook tab whose page has a diagram.

## Export to HTML

Use `md2html.mjs` to create a standalone HTML file from Markdown or a notebook:

```sh
node md2html.mjs notes.md            # writes notes.html beside notes.md
node md2html.mjs run.ipynb           # writes run.html
node md2html.mjs notes.md /tmp/x.html
node md2html.mjs notes.md ~/Downloads  # writes ~/Downloads/notes.html
```

An output directory must already exist. A path ending in `/`, `.` or `..`
that is not an existing directory is an error, and so is an output file whose
parent directory is missing.

To run it from anywhere, add a shell function to your shell's startup file,
such as `~/.zshrc` or `~/.bashrc` (the same line works in both):

```sh
md2html() { node ~/github.com/davidheryanto/etc/chrome-extensions/local-viewer/md2html.mjs "$@"; }
```

The script needs Node.js but no installed packages. It includes the theme,
fonts, scripts, and readable local images in one file. Bundled fonts make the
smallest output about 470 KB. On a Mac the exported page shows SF Pro, like the
extension; the bundled Inter is what every other system shows. A document with
a diagram also carries Mermaid, about 5.5 MB more, and draws its diagrams when
opened. An export has no Content Security Policy, since it keeps remote images
remote, but a diagram still cannot set its own CSS.

Unreadable local images remain as relative links and produce a warning. Remote
HTTPS images remain remote.

Some Markdown rendering logic is duplicated between `content.js` and
`md2html.mjs`. These sections are marked `DUPLICATED`; update both copies.
Intentional differences are marked `OMITTED`. Notebook rendering, the
`<details>` rule and diagrams are shared through `notebook.js`, `details.js`
and `mermaid.js` and are not duplicated.

## Tests

Run rendering and copy tests:

```sh
node test/run.mjs          # all cases
node test/run.mjs email    # one case
node test/run.mjs md2html  # the exporter's CLI; needs no Chrome
```

The runner starts `google-chrome`. On macOS, point it at Chrome:

```sh
CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" node test/run.mjs
```

Run the real extension in a visible Chromium window:

```sh
node test/e2e.mjs            # rendering, live updates, scroll-spy, diagrams, folders, code
node test/e2e.mjs coldstart  # also restart the background worker; about 1 minute
```

Set `CHROME=/path/to/chromium` to choose a browser binary. By default, the
end-to-end test uses Playwright Chromium from `~/.cache/ms-playwright` because
branded Chrome ignores `--load-extension`.

The fast tests serve fixtures over the local loopback interface because
headless Chrome does not allow unpacked extensions to run on `file://` pages.
The end-to-end tests load the actual extension and cover local-file access,
background-worker behavior, and live updates.

## Main files

| File | Purpose |
| --- | --- |
| `manifest.json` | Chrome Manifest V3 configuration and file-type matching. |
| `content.js` | Renders Markdown and email drafts, builds navigation and copy buttons, and requests live updates. |
| `anchors.js` | Supports invisible legacy fragment targets. Shared with the HTML exporter. |
| `details.js` | Renders `<details>` and `<summary>` tags in Markdown. Shared with the HTML exporter. |
| `breaks.js` | Renders `<br>` tags in Markdown as line breaks. Shared with the HTML exporter. |
| `comments.js` | Hides HTML comments in Markdown. Shared with the HTML exporter. |
| `frontmatter.js` | Renders front matter as a closed toggle. Shared with the HTML exporter. |
| `images.js` | Renders sized `<img>` tags in Markdown. Shared with the HTML exporter. |
| `links.js` | Renders `<a href>` around a sized `<img>` in Markdown, and marks a link to its own image for the image viewer. Shared with the HTML exporter. |
| `tables.js` | Renders an HTML `<table>` of the allowed shape in Markdown as a table, with `<b>` and `<i>` in its cells, and `<sub>` and `<sup>` anywhere. Shared with the HTML exporter. |
| `image-viewer.js` | Opens a shrunken image at its natural size on click, with its caption, and steps through the images beside it. Shared with the HTML exporter. |
| `code-wrap.js` | Adds the button that wraps long lines in every code block on the page. Shared with the HTML exporter. |
| `mermaid.js` | Draws `mermaid` fences as diagrams. Shared with the HTML exporter. |
| `code-file.js` | Draws a source file: name, line numbers, colours and copy button. |
| `code-file.css` | Source file styles. |
| `lines.js` | Scrolls to the source lines an address names, such as `#L197`, and asks for one on **L**. |
| `keys.js` | Lists the keyboard shortcuts of the page on **?**. |
| `code-types.js` | Which files open as code, and in what language; shared by `content.js` and `worker.js`. |
| `folder.js` | Shows a folder as a tree and finds files by name below it. |
| `folder.css` | Folder page styles. |
| `listing.js` | Reads Chrome's folder listing as data, and decides which folders a page may ask for; shared by `folder.js` and `worker.js`. |
| `worker.js` | Reads the current tab's local file when asked by `content.js`, lists folders for `folder.js`, adds Mermaid to a page with a diagram, and writes a document's highlights, one change at a time per file. |
| `notebook.js` | Renders notebooks and safely inserts notebook output. Shared with the HTML exporter. |
| `notebook.css` | Notebook layout and styles. |
| `json.js` | Builds the JSON tree, search, summaries, copy actions, and refresh state. |
| `json.css` | JSON and JSON Lines styles. |
| `email.css` | Email preview styles. |
| `theme.css` | Main theme, light and dark, navigation rail, and wide-content layout. |
| `theme.js` | Applies the saved light or dark choice before the page renders, and tells the other scripts when it changes. |
| `marks.js` | Highlights and notes in Markdown: marker mode, the note card, the ticks and **[** / **]**, and copying them as Markdown. |
| `marks-store.js` | The stored form of a document's highlights and the four changes made to them (add, remove, note, and the Undo of a removal); shared by `marks.js` and `worker.js`. |
| `markdown-it.min.js` | Vendored markdown-it 15.0.1. |
| `highlight.min.js` | Vendored highlight.js 11.11.1 common build. |
| `mermaid.min.js` | Vendored Mermaid 12.2.0. Not a content script: added only to a page with a diagram. |
| `fonts/` | Bundled WOFF2 fonts under the SIL Open Font License. |
| `md2html.mjs` | Standalone HTML exporter. Not loaded by the extension. |
| `test/` | Test scripts and fixtures. Not loaded by the extension. |

For each batch of user-visible changes, bump the version in `manifest.json` in
a separate commit.

## Fonts

The text font is SF Pro on macOS and Inter everywhere else. SF Pro is the
system's own font and is never bundled: Apple's licence allows it only for
mock-ups and forbids embedding it. Every other font is bundled, so a page looks
the same on any Linux or Windows machine. The two text fonts take different
letter spacing; `content.js` checks which one rendered before the first paint.

| Font | Use |
| --- | --- |
| SF Pro (macOS) or Inter | Text, headings, tables, and navigation |
| DM Mono | Field names in the JSON summary |
| Geist Mono | Code in Markdown and notebooks, notebook output, and the JSON tree |

Inter 4.1 is cut from the official release into three files: Latin, Latin
italic, and a symbols file with arrows, math, technical keys, shapes, and check
marks. The symbols file's character list is repeated in `content.js` and
`md2html.mjs`, so update both if the file is cut again.

## Security

The extension is designed to open files that may not be trusted.

- It runs only on supported local `file://` URLs, not on web pages.
- It does not send file contents over the network. It stores only the light
  or dark choice and the highlights and notes you make, in Chrome's storage
  for the extension. Highlights include the passages you marked, and stay
  there until you remove them or the extension.
- Remote images in local Markdown are changed to links before the page loads,
  or to their alt text when already inside a link, so opening a file cannot
  load a tracking image. The image viewer shows only
  an image already on the page, so it fetches nothing new.
- Raw HTML in Markdown is shown as text, not executed. The exceptions are
  standalone empty anchors with only an `id`, `<details>`/`<summary>`
  blocks with no authored attributes other than `open`, `<img>` with only
  `src`, `alt`, `title`, `width`, and `height`, `<a>` with only `href` and
  `title` around one such `<img>`, `<br>` with no attributes,
  and HTML comments, which render as nothing.
- Unsafe link types such as `javascript:`, `data:`, and `blob:` are rejected.
- Diagrams are drawn by Mermaid in its strict mode: labels are encoded, click
  actions are off, and its output is cleaned. A diagram cannot give Mermaid
  CSS, theme variables or a font of its own, and one that names an image on
  another computer (a file URL with a host, which on Windows reaches the
  network) is not drawn. Mermaid lays a diagram out in the
  page itself, so Markdown pages, like notebook pages, also carry a Content
  Security Policy that blocks every resource except local and embedded images
  and the extension's own fonts; a URL that did reach a diagram's styles is
  never fetched.
- JSON values are inserted as text, so HTML inside a JSON string cannot run.
- The background worker reads only the supported local file shown in the tab
  that requested it, lists only folders at or below the one a tab shows, and adds Mermaid only to a Markdown or notebook tab that
  asks for it.

Notebook output needs stricter handling because a notebook can contain saved
HTML from an earlier kernel run. `notebook.js` stores that HTML as base64,
parses it in an inactive document fragment, and allows only known-safe HTML
elements, attributes, and URLs before displaying it.

Notebook output cannot add styles or reuse the viewer's CSS classes. Remote
images become links. Local images and safe embedded images are allowed. SVG
output is loaded as an image rather than inserted as page markup; the one SVG
inserted as markup is a diagram Mermaid drew, under the policy above.

The extension and exported notebooks use the same cleaning code. Exported
notebook output requires JavaScript so the browser can check it before display;
the document text and code remain readable without JavaScript.

The third-party JavaScript files are stored locally and match their official
packages:

- `markdown-it.min.js` SHA-256:
  `f9f377ca892291fbe32904e77a00c6e27e8f95c14f435a54c8cb6859b3d97692`
- `highlight.min.js` SHA-256:
  `c4a399dd6f488bc97a3546e3476747b3e714c99c57b9473154c6fb8d259b9381`
- `mermaid.min.js` (from the `mermaid` 12.2.0 npm package, `dist/`) SHA-256:
  `a8a6a6f805b074a8261a2825c86f99c8054acb3b35f50bb7e24a4f9f2c3c3b9f`
