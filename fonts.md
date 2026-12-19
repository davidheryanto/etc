# Fonts cheatsheet

> Personal cheatsheet for choosing a typeface: the picks in daily use, the alternatives worth
> knowing, when each one fits, and a preview of each.
>
> Links checked and previews rendered on 2026-11-12. Read a font's licence before you ship
> it to other people; the licence section says which notes here were checked.

## Contents

- **[Pick by job: Inter for screens, SF Mono or Geist Mono for code, XCharter for long reads](#pick-by-job-inter-for-screens-sf-mono-or-geist-mono-for-code-xcharter-for-long-reads)**
- **[Read a preview: same words, same size, so only the typeface differs](#read-a-preview-same-words-same-size-so-only-the-typeface-differs)**
- **[Sans-serifs for interfaces and screen text](#sans-serifs-for-interfaces-and-screen-text)**
    - [Inter](#inter)
    - [Atkinson Hyperlegible Next](#atkinson-hyperlegible-next)
    - [SF Pro](#sf-pro)
    - [Public Sans](#public-sans)
    - [Ubuntu](#ubuntu)
    - [Helvetica Neue](#helvetica-neue)
    - [Circular](#circular)
    - [FF Kievit Pro](#ff-kievit-pro)
- **[Serifs for long-form reading](#serifs-for-long-form-reading)**
    - [XCharter](#xcharter)
    - [Literata](#literata)
    - [Noto Serif](#noto-serif)
    - [Bookerly](#bookerly)
    - [Selane Web ST One](#selane-web-st-one)
- **[Monospace for code and terminals](#monospace-for-code-and-terminals)**
    - [SF Mono](#sf-mono)
    - [Geist Mono](#geist-mono)
    - [Iosevka](#iosevka)
    - [DM Mono](#dm-mono)
    - [Consolas](#consolas)
    - [Monaco](#monaco)
- **[Free to embed, or tied to a vendor: check before you publish](#free-to-embed-or-tied-to-a-vendor-check-before-you-publish)**
- **[Install a font, or add one to this page](#install-a-font-or-add-one-to-this-page)**

## Pick by job: Inter for screens, SF Mono or Geist Mono for code, XCharter for long reads

| Job | Use | Why this one |
| --- | --- | --- |
| Interface, dashboard, docs on a screen | [Inter](#inter) | Free, and already the text font across this repo's tools |
| Text full of IDs and codes, or read by people with low vision | [Atkinson Hyperlegible Next](#atkinson-hyperlegible-next) | Free; I, l, 1 and O, 0 can't be mixed up |
| Code in an editor or terminal on your own machine | [SF Mono](#sf-mono) | Already set in Ghostty and Sublime Text |
| Code inside something you publish | [Geist Mono](#geist-mono) | Free to embed; SF Mono is not |
| Dense code: split panes, side-by-side diffs, wide terminal tables | [Iosevka](#iosevka) | Free and narrow, so more columns fit |
| Paper, essay, anything read for more than a page | [XCharter](#xcharter) | Free serif with a matching math font |
| Long reading on a screen: articles, notes, e-books | [Literata](#literata) | Free serif drawn for screens, with optical sizes |
| Body text that should look like Tiempos Text | [Noto Serif](#noto-serif) | Free, and within 1% of Tiempos on size, width and darkness |
| Headings that should not look like body text | [Circular](#circular) | Rounder and friendlier than Inter, but commercial |
| Small labels and field names | [DM Mono](#dm-mono) | Reads as a label, not as code |

If two fonts both fit, take the free one: it can go into a web page, a PDF or a repo without
a second thought.

## Read a preview: same words, same size, so only the typeface differs

Every text preview sets the same large line (44px regular, where the letter shapes that
identify a font are easiest to see), heading (26px bold), paragraph (16px, with one italic
and one bold phrase) and small grey line (13px). Every monospace preview sets the same code at
14px in the regular weight. The images are 720px wide, drawn at 2x.

The previews were drawn by Chrome on Linux. macOS draws the same font a little heavier, so
a font you know from a Mac looks slightly thinner here. The letter shapes are the same.

Look at these four things:

- **`Q`, `G`, `R`, `a` and `g` in the large line.** These differ most between typefaces,
  and a bold weight can hide them: the tail on Helvetica Neue's `a` nearly vanishes in bold.
- **The paragraph at reading distance.** Does it look even, or do some letters catch the eye?
- **`Il1 O0 rn m` in the small line.** Capital I, lowercase l and the digit 1 should differ,
  and so should O and 0.
- **The figures `0123456789`.** Lining figures stand as tall as capitals; oldstyle figures
  dip below the line and suit running text, not tables.

## Sans-serifs for interfaces and screen text

### Inter

<img src="fonts/inter.png" width="720" alt="Inter specimen">

- **Use it for:** interfaces, tables and documentation on a screen. It is the text font of
  `local-viewer` and `single-file`, and the sans-serif that `fedora.md` substitutes for
  Segoe UI, Helvetica Neue and others.
- **Skip it when:** capital I and lowercase l must be told apart (they are the same bar, as
  the preview shows; use [Atkinson Hyperlegible Next](#atkinson-hyperlegible-next)), or when the page should have a look of its own. Inter is a common
  default.
- **Get it:** <https://rsms.me/inter/> (4.1). SIL Open Font License.

### Atkinson Hyperlegible Next

<img src="fonts/atkinson-hyperlegible-next.png" width="720" alt="Atkinson Hyperlegible Next specimen">

- **Use it for:** text where a misread character costs something: IDs, reference codes,
  account numbers, form fields and small print. Also for readers with low vision, which is
  who the Braille Institute designed it for. Capital I has serifs, lowercase l has a tail
  and zero is slashed, so `Il1` and `O0` stay distinct at any size. It is a separate design,
  not a modified Inter. This 2025 version replaces the 2019 Atkinson Hyperlegible, which
  had only regular and bold: Next has weights from 200 to 800 with italics, so it can also
  carry headings and interface text.
- **Skip it when:** the text is ordinary prose with many numbers. Every zero is slashed,
  so `3,000` and `2026` look busy in running text (see the preview). Inter is quieter when
  no one has to copy a code by eye.
- **Get it:** <https://fonts.google.com/specimen/Atkinson+Hyperlegible+Next> (2.001, the
  variable files from `google/fonts`), source at
  <https://github.com/googlefonts/atkinson-hyperlegible-next>. SIL Open Font License.

### SF Pro

<img src="fonts/sf-pro.png" width="720" alt="SF Pro specimen">

- **Use it for:** mock-ups of Apple interfaces, and pages that only you read on a Mac.
  `local-viewer` shows it on macOS, where it is the system font.
- **Skip it when:** the font has to be bundled or embedded. Apple's licence allows
  mock-ups only, which is why `local-viewer` bundles Inter for every other system.
- **Get it:** <https://developer.apple.com/fonts/> (a `.dmg`). The preview is the variable
  `SF-Pro.ttf` (version 16, 2020), so the heading uses the tighter display cut as it
  would on a Mac. A Mac also adjusts letter spacing by size, which this preview
  does not.

### Public Sans

<img src="fonts/public-sans.png" width="720" alt="Public Sans specimen">

- **Use it for:** plain, neutral pages such as forms and reference material. It comes from
  the U.S. Web Design System.
- **Skip it when:** you already use Inter. The two are close enough that mixing them looks
  like a mistake.
- **Get it:** <https://github.com/uswds/public-sans> (2.001). SIL Open Font License.

### Ubuntu

<img src="fonts/ubuntu.png" width="720" alt="Ubuntu specimen">

- **Use it for:** a warmer, more informal page. The curved l and the open shapes give it
  more character than Inter.
- **Skip it when:** the page should not remind people of Ubuntu. It is that system's brand
  font and is recognised as such.
- **Get it:** <https://fonts.google.com/specimen/Ubuntu> for this classic family (the
  preview was drawn from it). <https://design.ubuntu.com/font> is Canonical's own page.
  Ubuntu Font Licence.

### Helvetica Neue

<img src="fonts/helvetica-neue.png" width="720" alt="Helvetica Neue specimen">

- **Use it for:** mock-ups that must match a design already set in it. It ships with macOS.
- **Skip it when:** the result leaves your machine. It is a commercial font, and the GitHub
  copy below is an unofficial mirror. Inter covers the same ground for free.
- **Get it:** already on macOS. Mirror: <https://github.com/ifvictr/helvetica-neue>.

### Circular

<img src="fonts/circular.png" width="720" alt="Circular specimen">

- **Use it for:** headings and titles. The round letters are friendly at large sizes. It
  was first noted here as Airbnb's brand font.
- **Skip it when:** you cannot buy a licence for the project. It is commercial.
- **Get it:** <https://lineto.com/typefaces/circular> (commercial).

### FF Kievit Pro

<img src="fonts/ff-kievit.png" width="720" alt="FF Kievit Pro specimen">

The preview sets the Medium weight, the one picked here, so the paragraph is darker than
the others on this page. It is drawn without an italic.

- **Use it for:** short, confident text such as headings, cards and labels. The narrow
  letters fit more words on a line than Inter.
- **Skip it when:** numbers sit in tables or next to capitals. Its default figures are
  oldstyle (see `3,000` and `09:41` in the preview). It is also commercial.
- **Get it:** <https://www.myfonts.com/collections/ff-kievit-font-fontfont> (commercial).
  CSS name: `'FF Kievit Pro'`.

## Serifs for long-form reading

### XCharter

<img src="fonts/xcharter.png" width="720" alt="XCharter specimen">

- **Use it for:** papers, essays and PDFs. It is Michael Sharpe's extension of Bitstream
  Charter, with small caps and oldstyle figures in all four styles and a matching math
  font, so text and formulas agree. First noticed as the body font of the paper "Formal
  Verification of Signal".
- **Skip it when:** the text is an interface. Sturdy serifs at 13px in buttons and menus
  look heavy next to a sans-serif.
- **Get it:** <https://ctan.org/pkg/xcharter> (1.26, OpenType files in `opentype/`). On
  Fedora, `sudo dnf install texlive-xcharter texlive-xcharter-math texlive-newtx` for
  LaTeX and desktop apps: the package links its fonts into `/usr/share/fonts/xcharter`,
  so browsers and other apps can use XCharter by name. Fedora 42 packages version 1.24.
- **Licence (read from its README):** Bitstream's free Charter licence, which allows use,
  modification, sale and redistribution if the notice stays intact. The LaTeX support files
  are LPPL 1.3.

In LaTeX, from the package documentation (not compiled here):

```latex
% pdfLaTeX: the documentation's examples pair it with newtxmath
\usepackage{XCharter}
\usepackage[charter]{newtxmath}

% XeLaTeX or LuaLaTeX: loads fontspec, unicode-math and XCharter-Math.otf
\usepackage[otfmath]{XCharter}
```

The documentation also names an `xcharter` option for `newtxmath`.

### Literata

<img src="fonts/literata.png" width="720" alt="Literata specimen">

- **Use it for:** long text read on a screen, such as articles, notes and e-books. It was
  drawn by TypeTogether for Google Play Books, so it is the free counterpart to
  [Bookerly](#bookerly). Its optical-size axis (7 to 72) gives large headings finer
  detail and small text sturdier strokes, and browsers pick the size automatically. Its
  default figures are lining, so tables work too.
- **Skip it when:** the text is a paper with formulas. [XCharter](#xcharter) has a matching
  math font and Literata does not.
- **Close to Tiempos Text, but second to [Noto Serif](#noto-serif):** set
  `font-weight: 385` and leave optical size on automatic. At 20px that matches Tiempos'
  line length, is 1.5% darker, and has lowercase letters about 3% smaller. Fixing the
  optical size does not help: `"opsz" 12` is 5% darker, and sizes below 12 run up to 12%
  wider. The italic is the visible difference: Literata's is more upright and rounder.
- **Get it:** <https://fonts.google.com/specimen/Literata> (3.103, the variable files from
  `google/fonts`), source at <https://github.com/googlefonts/literata>. SIL Open Font
  License.

### Noto Serif

<img src="fonts/noto-serif.png" width="720" alt="Noto Serif specimen">

- **Use it for:** body text that should look like Tiempos Text, Klim's paid newspaper
  serif (US$60 a style). Side by side it is the closest free match, roman and italic
  both: the italic slopes 12°, as Tiempos' does. It has a width axis (62.5 to 100) and a
  weight axis, and sibling Noto fonts cover Chinese, Tamil and most other scripts.
- **Skip it when:** you want warmth more than a match. It is plainer than Tiempos, with
  flatter serifs; [Literata](#literata) is more bookish.
- **Settings that match Tiempos at 20px:**

  ```css
  font-family: "Noto Serif", Georgia, serif;
  font-size: 19.8px;   /* 0.99 of the Tiempos size */
  font-stretch: 98%;
  ```

  That comes within 1% of Tiempos on lowercase height, line width and darkness. Measured
  on 2026-12-19 against Klim's Tiempos test font, from headless Chrome renders on macOS;
  separate checks by Codex and Fable also ranked Noto Serif first. PT Serif at 1.06 of the
  Tiempos size came next.
- **Get it:** <https://fonts.google.com/specimen/Noto+Serif>, variable files in
  `google/fonts` at `ofl/notoserif`. SIL Open Font License.

### Bookerly

<img src="fonts/bookerly.png" width="720" alt="Bookerly specimen">

- **Use it for:** reading books on a Kindle or on your own screen. It is Amazon's Kindle
  font, and `kindle.txt` has the steps to load custom fonts on the device.
- **Skip it when:** you publish the result. It belongs to Amazon. Its figures are oldstyle
  (see `3,000` in the preview), which is also wrong for tables.
- **Get it:** it ships with Kindle devices and apps.

### Selane Web ST One

<img src="fonts/selane.png" width="720" alt="Selane Web ST One specimen">

The font has one weight, with no bold or italic, so the preview shows the regular cut
throughout.

- **Use it for:** large headlines with a newspaper feel. It was seen on The Straits Times.
- **Skip it when:** the text is small or long. The strokes are thin and the contrast is
  high, so the 13px line in the preview is already faint. It is not a free font.
- **Get it:** no public source found.

## Monospace for code and terminals

All six have a slashed or dotted zero and a distinct `I`, `l` and `1`. Choose on texture
and on licence.

### SF Mono

<img src="fonts/sf-mono.png" width="720" alt="SF Mono specimen">

- **Use it for:** your own editor and terminal. It is set in `ghostty.md` and `sublime.md`,
  and `fedora.md` substitutes it for Consolas, Source Code Pro and other monospace names.
- **Skip it when:** the font has to travel with the output, such as a web page or an
  exported file. It is Apple's, and is not licensed for embedding.
- **Get it:** install steps for macOS and Linux are in `ghostty.md`.

### Geist Mono

<img src="fonts/geist-mono.png" width="720" alt="Geist Mono specimen">

- **Use it for:** code in anything you publish. `local-viewer` bundles it for code blocks,
  notebook output and the JSON tree.
- **Skip it when:** the code sits next to SF Mono elsewhere on the same screen. Geist Mono
  is squarer and a little narrower, and the mismatch shows.
- **Get it:** <https://vercel.com/font>, source at <https://github.com/vercel/geist-font>.
  SIL Open Font License.

### Iosevka

<img src="fonts/iosevka.png" width="720" alt="Iosevka specimen">

- **Use it for:** code where width is scarce: split editor panes, side-by-side diffs, wide
  `kubectl` or log tables in a terminal, and laptop screens. Each character is half an
  em wide, against about 0.6 em for most code fonts: a line that takes 525px in Iosevka
  takes 630px in JetBrains Mono or Geist Mono and 649px in SF Mono (measured in Chrome at
  15px), so about a fifth more fits before it wraps. The letters keep their height, so it
  stays readable. Its sibling Iosevka Aile
  gives each letter its natural width, for notes and prose that should match a coding
  setup.
- **Skip it when:** you dislike ligatures and cannot turn them off. The default build joins
  `=>`, `!=` and `<=` into single symbols (see the preview); disable them with the editor's
  ligature setting, or with `font-variant-ligatures: none` on the web. Also skip it for a
  page that loads the full web font: each weight is about 1.7 MB, so cut it down to the
  characters you need first.
- **Get it:** <https://github.com/be5invis/Iosevka> (34.9.1). The releases page has TTF
  and web font packages; `brew install --cask font-iosevka` on macOS. SIL Open Font
  License.

### DM Mono

<img src="fonts/dm-mono.png" width="720" alt="DM Mono specimen">

- **Use it for:** short labels, field names and captions. `local-viewer` sets JSON field
  names in it.
- **Skip it when:** the text is dense code. The f that drops below the line and the
  slanted zero are charming in a label and tiring over fifty lines.
- **Get it:** <https://fonts.google.com/specimen/DM+Mono>. SIL Open Font License.

### Consolas

<img src="fonts/consolas.png" width="720" alt="Consolas specimen">

- **Use it for:** matching what Windows users see. It ships with Windows and Office, and
  it is the narrowest of the five, so more code fits on a line.
- **Skip it when:** you are not on Windows and have no reason to match it. It is
  Microsoft's, and `fedora.md` already swaps it for SF Mono.
- **Get it:** already on Windows.

### Monaco

<img src="fonts/monaco.png" width="720" alt="Monaco specimen">

- **Use it for:** the classic macOS terminal look.
- **Skip it when:** you need bold or italic. The copy here has a regular weight only, so
  syntax themes that rely on bold lose their emphasis. It is Apple's.
- **Get it:** already on macOS.

## Free to embed, or tied to a vendor: check before you publish

**A vendor's font is fine on your own screen and a problem once it ships inside a page, a
PDF or a repo.** That is the main reason to skip a font you otherwise like.

| Free to embed and redistribute | Owned by a vendor |
| --- | --- |
| Inter, Atkinson Hyperlegible Next, Public Sans, Literata, Noto Serif, Geist Mono, Iosevka, DM Mono (SIL Open Font License) | SF Pro, SF Mono, Monaco (Apple) |
| Ubuntu (Ubuntu Font Licence) | Consolas (Microsoft) |
| XCharter (Bitstream Charter licence) | Helvetica Neue, FF Kievit (Monotype) |
| | Circular (Lineto), Bookerly (Amazon), Selane (The Straits Times) |

The free column was checked against each font's licence file on 2026-11-12, and Noto Serif
on 2026-12-19. The vendor column is from memory, except SF Pro, which follows the note in
the `local-viewer` README.

## Install a font, or add one to this page

Install for your user only, with no root:

```bash
mkdir -p ~/.local/share/fonts
cp ~/path/to/*.otf ~/.local/share/fonts/
fc-cache -f ~/.local/share/fonts
```

`fedora.md` has the fontconfig file that maps other font names to the ones you installed.

To add a font to this page, put its files in a folder outside the repo, add one line to
the `FONTS` list in `fonts/render.mjs`, and render it:

```bash
node fonts/render.mjs ~/path/to/font-files new-font-slug
```

The script writes `fonts/new-font-slug.png` and fails if the font did not load, so a
fallback font never passes as a preview. Commit the image, not the font files.
