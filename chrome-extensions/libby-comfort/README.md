# Libby Comfort

Bigger text for books in [Libby](https://libbyapp.com) that will not let you
change it.

Some books, often technical ones, are fixed layout: every page is a picture, like
a PDF, and Libby's text size says "Not available for this book". This extension
crops what is not text, Libby's toolbar and the page's blank margins, and gives
the text the room. The whole page still fits the window, about 20% larger. If
that is not enough, it goes larger from there.

In every book, pages turn at once, without Libby's sliding animation. Books that
do reflow are otherwise left alone; use Libby's own text size (the **A**).

## Use

Open a book and start reading. The page fills the window by itself.

- **Libby's toolbar and menus:** click the middle of the page, as always in
  Libby. The normal view comes back, and clicking again returns to the text.
- **Text size:** **+** and **−**, or the bar in Libby's toolbar. Below "whole
  page" is Libby's own size, which turns the extension off for that book. **0**
  goes back to "whole page". **⌘** (**Ctrl**) with these keys works too.
- **Larger than the window:** **→** or **Space** moves down the page, then turns
  it. **←** or **Shift+Space** goes back the same way. A tick in the margin marks
  the line you had got to. The wheel and **↑** **↓** scroll. Clicking the side of
  the page always turns it.
- **Two pages:** shown whole at most. For larger text switch to one page, with
  the button in Libby's toolbar.

The size is remembered for each book, and a new book starts with the last one
used.

## Install

1. `chrome://extensions`, and turn on **Developer mode**.
2. **Load unpacked**, and choose this folder.

After an edit, press reload on the extension's card and refresh Libby.

## How it works

Libby shows the reader in an iframe the size of the window. `shell.js`, in the
page around it, scales that iframe up and scrolls it, so the parts not worth
seeing fall outside the window. Libby lays the book out as it always does and
does not notice. That makes switching instant and leaves links, highlights and
page turns working.

`reader.js`, inside the reader, reports what the shell cannot see from outside:

- **Whether you are reading.** Libby keeps its mode as a class on `<html>`. Only
  `data-mode_reading` is enlarged, so every menu appears in Libby's own layout.
- **Where the text is.** It looks for the edges of the ink in each page's picture.
  The margin is then the whole book's, so text keeps its size from page to page. A
  page that sticks out, like a cover, is shown whole by itself.
- **Keys**, because focus is in there.

It also redraws the pages, because enlarging a picture blurs it. Libby's pictures
are about 1000 pixels wide, and a dense screen shows them over nearly twice that.
Each page is drawn again at exactly its size on screen, with a filter that keeps
edges and then a moderate sharpening, and laid over Libby's own picture. Links and
highlights stay on top. The next and previous pages are done ahead. To change the
strength, edit `SHARPEN` in `reader.js`; at 0 there is only the better filter.

No permissions, and nothing is sent anywhere. The sizes and margins are kept in
libbyapp.com's own storage in your browser.

All of this rests on Libby's class names (`bifocal-frame`, `pre-paginated`,
`book-portal`, `spool`, `data-mode_*`). If Libby renames them, the extension stops
doing anything and Libby is as it was.

## Limits

- Sharpening brings out what is in the picture and cannot add what is not. The
  thinnest strokes stay a little grey, and very large sizes still look soft.
- Only the web reader in Chrome, not the phone app.
