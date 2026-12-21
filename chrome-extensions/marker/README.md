# Marker

Highlight passages on any web page and keep notes on them, for yourself.

Marker is off until you ask for it. It has no access to a page until you
click its button there (or use a shortcut, or its right-click item), and then
only to that tab. Highlights are stored in Chrome on this computer; nothing is
sent anywhere, and the page itself is not changed.

It is the highlighter from [Local Viewer](../local-viewer), which does the
same for local Markdown files, running on web pages.

## Install

1. Open `chrome://extensions` and turn on **Developer mode**.
2. **Load unpacked**, and choose this folder.
3. Pin **Marker** to the toolbar (the puzzle-piece menu).

To use it on local files too, turn on **Allow access to file URLs** in the
extension's details.

## Use

- **Marker mode:** click the pen in the toolbar, or press **Alt+M**. While it
  is on, every passage you select becomes a highlight. Click the pen again or
  press **Esc** to stop. **⌘Z** (**Ctrl+Z**) straight after making a
  highlight removes it again, and a second one puts it back.
- **One highlight:** select text and press **Alt+H**, or right-click the
  selection and choose **Highlight selection**.
- **A highlight's card:** click a highlight. The card has its note, and
  **Delete**, **Copy** and **Note**. **Backspace** deletes it, with an Undo
  for a few seconds; **Enter**, or simply typing, edits the note, which saves
  as you type; **Esc** closes the card.
- **Finding them:** each highlight has a tick on the window's right edge;
  **]** and **[** step to the next and previous one.
- **Copying them:** the copy button in the bottom-right corner copies all of
  the page's highlights as Markdown, each passage as a quote with its note
  below it.

The toolbar pen shows the tab's state: grey before Marker is in the page, gold
once it is, a yellow square in marker mode.

The two shortcuts can be changed, or set if another extension already has
them, at `chrome://extensions/shortcuts`.

### Deleting many

- **All on the page:** right-click the toolbar pen and choose **Delete all
  highlights on this page**. For ten seconds, **Undo** or **⌘Z** brings
  them all back, notes included.
- **Several:** click the first, press **Backspace**, then alternate **]**
  and **Backspace**: **]** lands on the next highlight and selects it.

### Coming back to a page

Your highlights are kept, but they are not painted when you open the page
again: Marker cannot see a page before you click. Click the pen and they
show.

### Pages with highlights

Right-click the toolbar pen and choose **Pages with highlights** for a list of
every page you have marked, grouped by site, the most recent first, with a
filter over titles, addresses, passages and notes. Pages can be deleted there,
one at a time or a whole site. The list is read from Marker's own storage: it
does not need to see your tabs.

## What is stored

Per page, under its address: each highlight's words, some thirty characters
either side (to find it again), its note and when it was made; and the page's
title, for the list. The address is stored without its `#fragment` and without
the parameters that only record where a link was clicked (`utm_…`, `fbclid`,
`gclid` and the like), so a page opened from a newsletter shows the same
highlights as the page opened plainly.

When a page changes, each highlight is found again by its words and the words
around it. One whose passage was reworded or removed is kept, shown as a
hollow tick at the foot of the right edge, and listed last when you copy.

## Permissions

- `activeTab` and `scripting`: put the highlighter into the tab you clicked
  in. Nothing is granted for any other tab, or before the click.
- `storage`: keep the highlights.
- `contextMenus`: the two right-click items.

There are no host permissions, so Chrome shows no "read your data on websites"
warning, and no `tabs` permission, so Marker never sees which pages you open.

## Limits

- Text inside a frame (an embedded page) cannot be highlighted.
- Chrome's own pages, the Web Store and the built-in PDF viewer refuse
  extensions; the pen shows **✕** for a moment there.
- Highlights are tied to the page's address. A site that serves the same
  article at two addresses has two sets.
- After reloading the extension itself at `chrome://extensions`, reload the
  tabs it was already in.

## Development

`marks.js`, `marks-store.js` and `marks.css` are copies from Local Viewer and
must not be edited here. After changing the highlighter there:

```bash
./sync-marks.sh          # copy the three files
./sync-marks.sh --check  # or only check they are up to date
```

What a web page needs differently is set in `host.js` (behaviour: the whole
page as the root, the address as the key, a shadow root for the controls) and
in `ui.css` and `page.css` (looks).

```bash
python3 test/run.py         # needs Python and Chrome
python3 test/run.py icons   # regenerate icons/*.png from icons/make.html
```

The tests load the real files in headless Chrome and stub the `chrome.*`
calls. They do not cover the manifest, the permissions or the injection
itself; for those, load the extension and try it.
