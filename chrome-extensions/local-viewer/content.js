// Chrome shows a file:// text/plain document as a single <pre> holding the
// raw source. Read it out, render, and replace the page.
(() => {
	// Email mode: *.email.md (manifest loads email.css instead of theme.css
	// and no highlight.js). The page is a plain preview of what a mail
	// composer will show, and anything copied from it carries clean HTML —
	// see the "Email mode" section at the bottom.
	const EMAIL = /\.email\.md$/.test(location.pathname);
	// Notebook mode: *.ipynb (the manifest loads notebook.css on top of
	// theme.css and no email stylesheet). The source is JSON rather than
	// markdown, so build() takes a different first step and the same
	// everything-else: the image guards, the copy buttons, the rail, the
	// live refresh.
	const NOTEBOOK = /\.ipynb$/i.test(location.pathname);
	// Data mode: *.json and *.jsonl (the manifest loads json.css on top of
	// theme.css, json.js, and no markdown-it). Nothing here is a document:
	// json.js builds a lazy tree, and build() hands the whole page to it —
	// no images, no anchors, no task lists, no fences. The rail and the live
	// refresh are the same.
	const DATA = /\.jsonl?$/i.test(location.pathname);
	const JSONL = /\.jsonl$/i.test(location.pathname);
	// Code mode: a source file (code-types.js, which only the manifest's
	// entry for these loads, with code-file.js and no markdown-it). Not a
	// document either: code-file.js draws the whole page.
	const LANGUAGE = window.codeTypes ? window.codeTypes.language(location.pathname) : null;
	const CODE = LANGUAGE !== null;

	// Fonts are declared here, not in theme.css: relative url() in
	// content-script CSS resolves against the page's file:// folder, so the
	// bundled files 404. chrome.runtime.getURL gives the correct absolute
	// chrome-extension:// URLs (the files are in web_accessible_resources).
	// Weight ranges must cover 700: <strong> asks for bold, and a declared
	// range that stops short makes Chrome smear a synthetic bold over the
	// clamped weight instead of instantiating the real one from the
	// variable font.
	const FONTS = [
		// The body face everywhere -apple-system does not resolve to SF Pro
		// (theme.css). Inter 4.1 cut to Google's latin range, both axes and
		// every layout feature kept; opsz lets the headings take the display
		// cut on their own.
		['"Inter"', "normal", "100 900", "fonts/inter-latin.woff2"],
		['"Inter"', "italic", "100 900", "fonts/inter-latin-italic.woff2"],
		['"DM Mono"', "normal", "400", "fonts/dm-mono-latin.woff2"],
		// DM Mono tops out at Medium; declaring it up to 700 hands bold
		// requests the real 500 cut instead of a synthetic smear.
		['"DM Mono"', "normal", "500 700", "fonts/dm-mono-latin-medium.woff2"],
		// All Markdown code, chips and blocks, and notebook stream output. DM
		// Mono is a display mono — drawn as a companion to DM Sans for short
		// labels, with a low x-height and no weight above Medium — which is
		// right for the JSON summary's field chips and too pale for code in
		// running text. Geist Mono is drawn for reading code, and it is the
		// one candidate that both ships no `calt` (browsers force calt on,
		// so a ligating face would render != and -> as glyphs nobody typed)
		// and reserves no font name, so a subset needs no internal rename to
		// satisfy the OFL. Declared for every page; a face is only fetched
		// when something asks for it.
		['"Geist Mono"', "normal", "100 900", "fonts/geist-mono-latin.woff2"],
	];
	// The cmap of fonts/inter-symbols.woff2, read back from the file after it
	// was cut. DUPLICATED in md2html.mjs and ../single-file/fonts.js.
	const INTER_SYMBOLS =
		"U+0394,U+03A9,U+03BC,U+03C0,U+2070-2071,U+2074-208E,U+2090-209C,U+20A0-20AB," +
		"U+20AD-20AF,U+20B1-20B5,U+20B8-20BA,U+20BC-20C0,U+2100-2101,U+2103,U+2105-2106," +
		"U+2109,U+2113,U+2116-2117,U+211E-2121,U+2126,U+212A-212B,U+212E,U+2132,U+213B," +
		"U+214D,U+2150-217F,U+2183-2186,U+2189,U+2190,U+2192,U+2194-2199,U+21A9-21AA," +
		"U+21B0-21B1,U+21B3-21B5,U+21BA-21BB,U+21D0,U+21D2,U+21D4,U+21DE-21DF,U+21E4-21E5," +
		"U+21E7,U+21EA,U+2202,U+2205-2206,U+220F,U+2211,U+221A,U+221E,U+222B,U+2236,U+2248," +
		"U+2260,U+2264-2265,U+2295-2298,U+2303-2305,U+2318,U+2325-2327,U+232B,U+2380," +
		"U+2387,U+238B,U+23CE-23CF,U+2460-2468,U+24B6-24CF,U+24EA,U+25A0-25A2,U+25AA," +
		"U+25B2-25B3,U+25B6-25B7,U+25BA-25BD,U+25C0-25C1,U+25C4-25C7,U+25CA-25CB,U+25CF," +
		"U+25E6,U+25EF,U+2600,U+2605-2606,U+263C,U+2661,U+2665,U+266A-266B,U+26A0,U+2713," +
		"U+2717,U+2756,U+2764,U+2780-2788,U+27EF,U+27F5-27FA,U+2913,U+2B06,U+2B12-2B13," +
		"U+2B1C,U+2B24";
	const fontStyle = document.createElement("style");
	fontStyle.textContent =
		FONTS.map(
			([family, style, weight, path]) =>
				`@font-face{font-family:${family};font-style:${style};font-weight:${weight};` +
				`src:url("${chrome.runtime.getURL(path)}") format("woff2");}`
		).join("\n") +
		// Symbols slice of the full Inter: arrows, math, technical keys
		// (⌘ ⌥ ⇧), shapes, check marks, fractions, superscripts, the Greek
		// letters math borrows — everything the latin range strips, so these
		// glyphs would otherwise fall through to a system font at the wrong
		// optical position. Same family, declared last, and the unicode-range
		// is exactly the slice's cmap, which shares no code point with the
		// latin file's, so common punctuation keeps the latin cut.
		`\n@font-face{font-family:"Inter";font-style:normal;font-weight:100 900;` +
		`unicode-range:${INTER_SYMBOLS};` +
		`src:url("${chrome.runtime.getURL("fonts/inter-symbols.woff2")}") format("woff2");}`;
	if (!EMAIL) document.head.appendChild(fontStyle);

	// SF Pro or Inter? theme.css puts -apple-system first, so the body face is
	// SF Pro on Apple platforms and the bundled Inter everywhere else, and
	// the two want different tracking — which CSS cannot condition on the
	// face that won. A system font needs no load, so a canvas measure against
	// the monospace fallback answers at once, before the first render paints:
	// if -apple-system resolved to anything, the widths differ.
	if (!EMAIL) {
		const ctx = document.createElement("canvas").getContext("2d");
		const width = (font) => {
			ctx.font = "40px " + font;
			return ctx.measureText("abcdefghijklmnopqrstuvwxyz ABCDEFG").width;
		};
		if (width("-apple-system, BlinkMacSystemFont, monospace") !== width("monospace")) {
			document.documentElement.dataset.sf = "";
		}
	}

	// Defence in depth for notebooks, whose outputs are HTML the file author
	// wrote. The allowlist below is the primary guard; this is the backstop
	// that does not depend on the allowlist being right. Verified in Chrome:
	// a meta CSP inserted after parsing still governs content injected after
	// it. Fonts must stay reachable — they are this extension's own URLs from
	// web_accessible_resources, so their origin is read off the same
	// getURL() that names them — and style-src must allow the inline <style>
	// this file just appended.
	// Markdown documents too, for their diagrams (mermaid.js): Mermaid lays a
	// diagram out in the live page, so a url() that reached a drawing's CSS
	// past mermaid.js's own guard would be fetched there, unless this
	// refuses it.
	if (!EMAIL && !DATA) {
		const fonts = new URL(chrome.runtime.getURL("fonts/"), location.href).origin;
		const csp = document.createElement("meta");
		csp.httpEquiv = "Content-Security-Policy";
		csp.content =
			"default-src 'none'; img-src file: data:; style-src 'unsafe-inline'; " +
			`font-src ${fonts}; base-uri 'none'; form-action 'none'`;
		document.head.appendChild(csp);
	}


	const pre = document.body && document.body.querySelector("pre");
	const initial = pre ? pre.textContent : document.body && document.body.textContent;
	// An empty document renders nothing and is left alone — except in data
	// mode, where a just-created .json is the file about to be written:
	// render it as what it is (not valid JSON; no records) so the refresh
	// loop below is running when the first save lands.
	// An empty source file (__init__.py) says that it is empty.
	if (!initial && !DATA && !CODE) return;

	// html: false keeps raw HTML in the markdown escaped instead of executed;
	// markdown-it additionally refuses javascript: URLs in links by default.
	// Highlighting only when the fence declares a known language — no
	// auto-detection, so unlabeled blocks stay plain instead of guessing wrong.
	// breaks only in email mode: a newline in a draft is a line break, the
	// way Enter is in a composer; in a document it is a soft wrap.
	// Not loaded at all in data mode: the manifest leaves markdown-it out
	// for a .json, and nothing below reaches for `md` there.
	const md = DATA || CODE
		? null
		: window.markdownit({
				html: false,
				linkify: true,
				breaks: EMAIL,
				highlight: (code, lang) => {
					if (window.hljs && lang && hljs.getLanguage(lang)) {
						return hljs.highlight(code, { language: lang, ignoreIllegals: true }).value;
					}
					return "";
				},
			});

	// <details>/<summary> on their own lines become a real disclosure; the
	// rule and its allowlist live in details.js, shared with the exporter.
	// <img src width> becomes a sized image the same way, from images.js,
	// <a href> around one becomes a linked image, from links.js, <br> a
	// line break, from breaks.js, and a <table> of those a table, from
	// tables.js.
	// Not in email mode: a composer has no toggle to paste into, and the
	// manifest does not load details.js there — the pair stays text, the
	// way every other raw tag does in a draft.
	if (md && !EMAIL) {
		window.markdownDetails(md);
		window.markdownAnchors(md);
		window.markdownImages(md);
		window.markdownLinks(md);
		window.markdownBreaks(md);
		window.markdownTables(md);
	}
	// An HTML comment renders as nothing, from comments.js — in email mode
	// too, since a comment is a note for a tool, and one shown in a draft
	// would be copied into the email.
	if (md) window.markdownComments(md);
	// Front matter at the top of the file is a closed disclosure, from
	// frontmatter.js; in email mode it renders as nothing, so it is never
	// copied into the email. Not in a notebook, whose cells each render on
	// their own, and the manifest does not load frontmatter.js there.
	if (md && !NOTEBOOK) window.markdownFrontMatter(md, { show: !EMAIL });
	// Which source lines each block came from, for #L197 (lines.js, which the
	// manifest loads for Markdown documents and source files only).
	if (md && window.sourceLines) window.sourceLines.plugin(md);

	// markdown-it's default validateLink whitelists only gif/png/jpeg/webp
	// among data: URIs, so an SVG logo renders as raw ![…](data:…) text. An
	// <img> loads SVG in the secure static mode: no script execution, no
	// external subresource loads (verified in Chrome — a <script> inside the
	// SVG never runs and an <image href="https://…"> inside it is never
	// fetched), so the phone-home guarantee below still holds with SVG allowed.
	// This override cannot restrict itself to images: markdown-it calls
	// validateLink from every link rule too, so it also makes data: valid as
	// an <a href>. That half is taken back in the anchor pass below.
	const okData = /^data:image\/(gif|png|jpeg|webp|avif|svg\+xml)[;,]/;
	const badProto = /^(vbscript|javascript|file|data):/;
	if (md) {
		md.validateLink = (url) => {
			const str = url.trim().toLowerCase();
			return badProto.test(str) ? okData.test(str) : true;
		};
	}

	// A code chip in a table cell holding a path or a snake_case identifier
	// has no break opportunity in it, so it sets the column's minimum width
	// and blows the table out. Browsers break after a hyphen on their own —
	// which is why `al-af-camp-tv-ehub-processor.py` wraps and
	// `Campaign_TV_Eventhub_Processor` beside it does not — so <wbr> offers
	// the same at each `_` and `/`. It is the rule notebook.js already
	// applies to a DataFrame's column labels, and it renders nothing and
	// contributes nothing to textContent, so every copy path is untouched.
	//
	// Only in a table, because only there does one long token cost a whole
	// column; in prose the chip just wraps to the next line as it always did.
	// Not in email mode: the copy payload is meant to read as something a
	// person typed into a composer, and nobody types a <wbr>. Not after an
	// `_` or `/` that ends the chip, as in `reader-notes/`: a break there
	// splits nothing, and lets the comma after the chip start a line.
	//
	// DUPLICATED in md2html.mjs — change one, change both.
	if (md && !EMAIL) {
		// env, not a closure variable: markdown-it hands each render its own,
		// so a render that throws part-way cannot leave the flag set for the
		// next one. The renderer walks tokens in document order, so a plain
		// depth count is all a nested-free block construct needs.
		const depth = (env, by) => (env.tableDepth = (env.tableDepth || 0) + by);
		md.renderer.rules.table_open = (tokens, idx, options, env, self) => {
			depth(env, 1);
			return self.renderToken(tokens, idx, options);
		};
		md.renderer.rules.table_close = (tokens, idx, options, env, self) => {
			depth(env, -1);
			return self.renderToken(tokens, idx, options);
		};
		md.renderer.rules.code_inline = (tokens, idx, options, env, self) => {
			// Escape first, then insert: escapeHtml's replacements (&amp;
			// &lt; &gt; &quot;) contain neither `_` nor `/`, so the two
			// passes cannot reach into each other.
			const text = md.utils.escapeHtml(tokens[idx].content);
			const marked = env.tableDepth > 0 ? text.replace(/[_/](?!$)/g, "$&<wbr>") : text;
			return `<code${self.renderAttrs(tokens[idx])}>${marked}</code>`;
		};
	}

	// The opposite case: a short code in a table cell — OD-1, R1–R4,
	// 2026-10-31 — that must not break. Chrome breaks after a hyphen even
	// before a digit, where Unicode's line-breaking rules (UAX #14, LB25)
	// do not, and a table's automatic layout gives a column of such codes
	// barely more than its minimum width, so OD-16 came out as "OD-" over
	// "16". A cell whose whole text is one word with a digit in it, 16
	// characters at most, is marked, and theme.css keeps it on one line.
	// 16 takes in an ISO date (10) and a date and time (2026-10-19T09:20);
	// a file name longer than that still wraps. The digit is what tells a
	// code from a hyphenated word, which breaks at its hyphen like any
	// other. Bold, italics and a link may wrap the word; a code chip may
	// not, since making chips break is the job of the rule above.
	//
	// Markdown documents only. A notebook restates markdown-it's
	// text-align as a class (notebook.js), and a second class attribute
	// on the same cell would be dropped.
	//
	// DUPLICATED in md2html.mjs — change one, change both.
	if (md && !EMAIL && !NOTEBOOK) {
		const WRAPPERS = new Set(["strong_open", "strong_close", "em_open", "em_close", "s_open", "s_close", "link_open", "link_close"]);
		const keepWhole = (inline) => {
			if (!inline || inline.type !== "inline") return false;
			let text = "";
			for (const token of inline.children) {
				if (token.type === "text" || token.type === "text_special") text += token.content;
				else if (!WRAPPERS.has(token.type)) return false;
			}
			return text.length <= 16 && /\d/.test(text) && !/\s/.test(text);
		};
		const cell = (tokens, idx, options, env, self) => {
			if (keepWhole(tokens[idx + 1])) tokens[idx].attrJoin("class", "nowrap");
			return self.renderToken(tokens, idx, options);
		};
		md.renderer.rules.td_open = cell;
		md.renderer.rules.th_open = cell;
	}

	// A header row with nothing in any of its cells is GFM's required
	// header, left empty to lay out a grid of images: `| | | |` over a row
	// of screenshots. It is dropped from the render. Kept, it put a row's
	// height of nothing at the top of the panel with the dark rule under
	// it (theme.css), and a copy carried a blank first row. GitHub keeps
	// it, as a row of empty cells. Spaces and &nbsp; count as empty; a
	// cell that holds anything else, even an image with no alt text, keeps
	// the whole header.
	//
	// DUPLICATED in md2html.mjs — change one, change both.
	if (md) {
		md.core.ruler.push("empty_thead", (state) => {
			const tokens = state.tokens;
			for (let i = 0; i < tokens.length; i++) {
				if (tokens[i].type !== "thead_open") continue;
				let end = i;
				while (tokens[end].type !== "thead_close") end++;
				const empty = tokens.slice(i, end).every((t) => t.type !== "inline" ||
					t.children.every((c) => (c.type === "text" || c.type === "text_special") && !c.content.trim()));
				if (empty) tokens.splice(i, end - i + 1);
			}
		});
	}

	// A table whose body cells hold only images, a link around one
	// included, is a grid of pictures, not data: marked, and theme.css lays
	// it out as one. A header of text labels is allowed, and so is an empty
	// cell, which a short last row leaves, and a caption under a cell's
	// images after a <br>, of one or more lines, bold, italic, small
	// (<sub>) or plain (a gallery's label and its note, the only place an
	// HTML table can put them); one word beside an image, and it is a
	// table. Markdown documents only, as for nowrap above: the grid's
	// layout is the panel's, which a notebook does not have.
	//
	// DUPLICATED in md2html.mjs — change one, change both.
	if (md && !EMAIL && !NOTEBOOK) {
		const PICTURE = new Set(["image", "link_open", "link_close", "softbreak"]);
		const picture = (c) => PICTURE.has(c.type) || ((c.type === "text" || c.type === "text_special") && !c.content.trim());
		const CAPTION = new Set(["text", "text_special", "softbreak", "hardbreak", "strong_open", "strong_close", "em_open", "em_close", "sub_open", "sub_close", "sup_open", "sup_close"]);
		const pictures = (children) => {
			const br = children.findIndex((c) => c.type === "hardbreak");
			if (br < 0) return children.every(picture);
			const above = children.slice(0, br);
			return above.every(picture) && above.some((c) => c.type === "image") &&
				children.slice(br + 1).every((c) => CAPTION.has(c.type));
		};
		md.core.ruler.push("image_grid", (state) => {
			const tokens = state.tokens;
			for (let i = 0; i < tokens.length; i++) {
				if (tokens[i].type !== "table_open") continue;
				let end = i;
				while (tokens[end].type !== "table_close") end++;
				const cells = tokens.slice(i, end).filter((t, k) => t.type === "inline" && tokens[i + k - 1].type === "td_open");
				if (cells.every((t) => pictures(t.children)) && cells.some((t) => t.children.some((c) => c.type === "image"))) {
					tokens[i].attrJoin("class", "grid");
				}
			}
		});
	}

	const COPY_ICON =
		'<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5.5" y="5.5" width="8" height="8" rx="1.5"/><path d="M10.5 5.5V3.5a1 1 0 0 0-1-1h-6a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2"/></svg>';
	const DONE_ICON =
		'<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8.5l3.2 3.2L13 4.5"/></svg>';

	// The schemes where following a link is NOT inert: javascript: and
	// vbscript: run, and data: opens an SVG as a document, where script runs
	// too. Everything else a document might legitimately use — http, mailto,
	// but also tel:, ftp:, ssh: — is left alone, because unwrapping it would
	// take a working link away from a reader who wrote it on purpose.
	const UNSAFE_PROTOCOLS = new Set([
		"javascript:", "vbscript:", "data:", "blob:", "filesystem:",
	]);

	const decoded = (part) => {
		try {
			return decodeURIComponent(part);
		} catch {
			return part;
		}
	};
	const fileName = decoded(location.pathname.split("/").pop());

	// Source → <main>. Pure in the sense that matters: touches nothing
	// outside the element it returns, so the first paint and every refresh
	// go through the same path and cannot drift apart.
	// `expanded` is data mode's memory of which nodes the outgoing render
	// had open; `first` says this is the first paint, where a file that
	// does not parse is shown as such rather than left as Chrome's raw text.
	const build = (source, { expanded = null, query = "", first = false } = {}) => {
		if (DATA) {
			const icons = { copy: COPY_ICON, done: DONE_ICON };
			try {
				return window.jsonRender.render(source, { jsonl: JSONL, expanded, query, icons });
			} catch (error) {
				// Mid-save on a refresh: keep the last good render, like a
				// notebook. On first paint there is nothing to keep, so say
				// what is wrong above the text itself.
				if (!first) return null;
				return window.jsonRender.renderError(source, String(error.message || error), { jsonl: JSONL });
			}
		}
		if (CODE) {
			return window.codeFile.render(source, {
				language: LANGUAGE,
				name: fileName,
				icons: { copy: COPY_ICON, done: DONE_ICON },
			});
		}
		// Render into a <template> first: its content is inert, so nothing
		// loads while parsing. Assigning the HTML straight to a live (or even
		// detached) element would start fetching <img> sources immediately —
		// and with html:false, an image (![](https://…), or the sized <img> from
		// images.js, which renders as the same token) is the one way a document
		// could still reach the network. Keep only file:/data: images; remote ones
		// become plain links the reader can open deliberately.
		const template = document.createElement("template");
		if (NOTEBOOK) {
			const html = window.notebookRender.render(source, {
				md,
				hljs: typeof hljs === "undefined" ? null : hljs,
				// Chunked on purpose: spreading a whole encoded buffer into
				// String.fromCharCode exceeds V8's argument limit somewhere
				// past ~125KB and throws RangeError. A matplotlib SVG reaches
				// that easily, and the throw would abort the mount — and on a
				// refresh tick, exit before the next poll is scheduled.
				b64: (str) => {
					const bytes = new TextEncoder().encode(str);
					let binary = "";
					for (let i = 0; i < bytes.length; i += 0x8000) {
						binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
					}
					return btoa(binary);
				},
			});
			// Unparseable mid-save, or simply not a notebook. Signal it rather
			// than paint a broken page; mount() keeps the last good render.
			if (html === null) return null;
			template.innerHTML = html;
			// The security boundary, and it lives in notebook.js so that the
			// exporter runs this exact function rather than a second, weaker
			// copy. What arrives here is scaffolding built from escaped text;
			// each output's real HTML is still base64 in an attribute, and
			// hydrate() is what opens it — through the browser's own parser,
			// inside an inert <template>, behind an element/attribute
			// allowlist. Nothing untrusted has been parsed as markup yet.
			//
			// This is also why notebook.js emits no copy buttons: an inline
			// <svg> icon would have to be allowlisted, and inline SVG is
			// exactly what should not be. The buttons are added below, after.
			window.notebookRender.hydrate(template.content);
		} else {
			template.innerHTML = md.render(source);
			if (window.sourceLines) window.sourceLines.collect(template.content);
		}
		// Email mode first: every image, local or remote, becomes the
		// placeholder — before the pass below would turn a remote one into
		// a link, which a composer would then show as a link.
		if (EMAIL) emailPlaceholders(template.content);
		for (const img of template.content.querySelectorAll("img")) {
			const src = img.getAttribute("src") || "";
			let local = false;
			try {
				const url = new URL(src, location.href);
				// file: must also have no host: //host/share resolves to a UNC
				// file URL, which on Windows would reach the network over SMB.
				local =
					(url.protocol === "file:" && url.hostname === "") ||
					url.protocol === "data:";
			} catch {}
			if (local) continue;
			// Already inside a link, as in [![](https://…)](…), it becomes
			// its alt text in place: a link in a link is not one a browser
			// keeps, and the outer one is where the author sends a click.
			if (img.closest("a")) {
				img.replaceWith(img.getAttribute("alt") || src);
				continue;
			}
			const link = document.createElement("a");
			link.href = src;
			link.textContent = img.getAttribute("alt") || src;
			img.replaceWith(link);
		}

		// The validateLink widening above is for <img> only. As an <a href> a
		// data: URI is a different animal: navigating to an SVG opens it as a
		// document, where script does run. Chrome blocks top-level data:
		// navigation, but that is the browser's backstop, not ours — so any
		// anchor left pointing at data: is unwrapped to its own text. Covers
		// the raster types markdown-it has always let through as links, too.
		// Parsed, not prefix-matched: validateLink lowercases before testing,
		// so [x](DATA:image/svg+xml,…) passes it, and a "data:" string test
		// would then miss the anchor it let through.
		// A denial, not an allowlist. This once listed the four schemes it
		// would keep, because a notebook's output did not pass through
		// markdown-it and an <a href="javascript:…"> in a DataFrame repr had
		// nothing else stopping it. hydrate() holds that ground now, with a
		// strict allowlist over output HTML, so this pass is back to the one
		// job it was written for — and an allowlist here was taking tel: and
		// ftp: links out of ordinary markdown, which markdown-it accepts and
		// md2html.mjs still writes.
		for (const anchor of template.content.querySelectorAll("a[href]")) {
			let proto = "";
			try {
				proto = new URL(anchor.getAttribute("href"), location.href).protocol;
			} catch {}
			if (UNSAFE_PROTOCOLS.has(proto)) anchor.replaceWith(...anchor.childNodes);
		}

		const main = document.createElement("main");
		main.className = NOTEBOOK ? "prose nb" : "prose";
		main.appendChild(template.content);

		// GitHub-style task lists: markdown-it core leaves "[ ]"/"[x]" as text.
		// Never inside an output: "[x] done" printed by a cell is a string a
		// program wrote, not a checkbox the author drew, and the exporter
		// does this substitution before any output is decoded — so shaping it
		// here would make the two readers disagree about the same notebook.
		for (const li of main.querySelectorAll("li")) {
			if (li.closest(".output")) continue;
			const target =
				li.firstElementChild && li.firstElementChild.tagName === "P"
					? li.firstElementChild
					: li;
			const node = target.firstChild;
			if (!node || node.nodeType !== Node.TEXT_NODE) continue;
			const match = /^\[([ xX])\] /.exec(node.nodeValue);
			if (!match) continue;
			node.nodeValue = node.nodeValue.slice(match[0].length);
			const box = document.createElement("input");
			box.type = "checkbox";
			box.disabled = true;
			box.checked = match[1] !== " ";
			target.insertBefore(box, node);
			li.classList.add("task");
		}
		// Which paragraphs are figures, for the breakout in theme.css. A
		// figure is an image alone in its own top-level paragraph — with a
		// link around it or without — and nothing else but whitespace.
		// theme.css cannot ask that: :only-child counts ELEMENT children, so
		// it reads `before ![wide](x) after` as a standalone image and widens
		// it mid-sentence. The text nodes are the whole distinction, so the
		// question is answered here, once, against the real DOM.
		//
		// DUPLICATED in md2html.mjs — change one, change both.
		if (!EMAIL && !NOTEBOOK) {
			// The one element child, or null if there is any text beside it.
			const lone = (el) => {
				let only = null;
				for (const node of el.childNodes) {
					if (node.nodeType === Node.TEXT_NODE) {
						if (node.nodeValue.trim()) return null;
						continue;
					}
					if (only) return null;
					only = node;
				}
				return only;
			};
			for (const p of main.children) {
				if (p.tagName !== "P") continue;
				let node = lone(p);
				if (node && node.tagName === "A") node = lone(node);
				if (node && node.tagName === "IMG") p.classList.add("figure");
			}
			// Wholly in italics: one or more <em>, with nothing between them
			// but whitespace and hard breaks — `*¹ …*\` over `*² …*`, the way
			// a block of source notes is written. Any word outside the
			// emphasis makes it an ordinary paragraph.
			const italic = (p) => {
				let em = false;
				for (const node of p.childNodes) {
					if (node.nodeType === Node.TEXT_NODE) {
						if (node.nodeValue.trim()) return false;
					} else if (node.tagName === "EM") em = true;
					else if (node.tagName !== "BR") return false;
				}
				return em;
			};
			// A paragraph wholly in italics right after a figure is its
			// caption: `*Figure 1: …*` a blank line below the image, the way
			// writers already caption one. Right after a table it is the
			// table's source note, styled the same. Top-level tables only,
			// as for figures, and still bare here: the panel is added below.
			for (const p of main.querySelectorAll(":scope > p.figure + p, :scope > table + p")) {
				if (italic(p)) p.classList.add("caption");
			}
			// Each table sits in a panel, and the panel is the scroll box
			// (theme.css), so the table itself can be display: table and fill it.
			for (const table of main.querySelectorAll("table")) {
				const panel = document.createElement("div");
				panel.className = "tablewrap";
				table.replaceWith(panel);
				panel.appendChild(table);
			}
		}

		// After the task-list pass, which looks for the <p> this replaces.
		if (EMAIL) emailShape(main);

		// Copy button on fenced blocks. The <pre> scrolls horizontally, so the
		// button lives on a wrapper: inside the <pre> it would scroll away with
		// the code. Copies the source text, not the highlighted markup. One
		// delegated listener on <main>; the icon flips to a check as feedback.
		// navigator.clipboard needs a secure context and a user gesture —
		// file:// is one, and a click is the other.
		for (const pre of EMAIL || NOTEBOOK ? [] : main.querySelectorAll("pre")) {
			const block = document.createElement("div");
			block.className = "codeblock";
			pre.replaceWith(block);
			block.appendChild(pre);
			const button = document.createElement("button");
			button.type = "button";
			button.className = "copy";
			button.setAttribute("aria-label", "Copy code");
			button.title = "Copy";
			button.innerHTML = COPY_ICON;
			block.appendChild(button);
		}
		// Add the gap above a nested snippet only when the item has a label.
		// Tight list items can put that label in a bare text node.
		for (const canvas of EMAIL || NOTEBOOK ? [] : main.querySelectorAll("li > .codeblock, li > .tablewrap")) {
			let lead = true;
			for (let node = canvas.previousSibling; node && lead; node = node.previousSibling) {
				if (node.nodeType === 1 || (node.nodeType === 3 && node.textContent.trim())) lead = false;
			}
			canvas.classList.toggle("lead", lead);
		}
		// Added after sanitising, so the icon markup never has to survive the
		// allowlist. notebook.js marks which outputs have something copyable.
		if (NOTEBOOK) {
			const addButton = (host, cls, label, title) => {
				const button = document.createElement("button");
				button.type = "button";
				button.className = cls;
				button.setAttribute("aria-label", label);
				button.title = title;
				button.innerHTML = COPY_ICON;
				host.prepend(button);
			};
			for (const block of main.querySelectorAll(".codeblock")) {
				addButton(block, "copy", "Copy code", "Copy");
			}
			for (const box of main.querySelectorAll(".output.copyable")) {
				addButton(box, "copy out", "Copy result", "Copy result");
			}
		}

		main.addEventListener("click", (event) => {
			const button = event.target.closest("button.copy");
			if (!button) return;
			// Which block the button sits in decides what it copies — that is
			// the whole affordance, so there is no mode to pick. A result
			// copies as tab-separated rows, which is what pastes into a
			// spreadsheet; anything spanning both halves is a selection, and
			// the browser's own Ctrl+C already handles that.
			let text;
			if (button.classList.contains("out")) {
				// Every result in the cell, in document order — a cell can
				// print a table and then a summary line, or two frames, and
				// copying only the first reported success while dropping the
				// rest. A table becomes tab-separated rows, which is what
				// pastes into a spreadsheet; a stream keeps its own text.
				text = [...button.parentElement.querySelectorAll("table, pre")]
					.filter((el) => !el.parentElement.closest("table, pre"))
					.map((el) =>
						el.tagName === "TABLE"
							? window.notebookRender.tableToTsv(el)
							: el.textContent.replace(/\n$/, "")
					)
					.join("\n");
			} else {
				const pre = button.parentElement.querySelector("pre");
				text = pre.textContent.replace(/\n$/, "");
			}
			navigator.clipboard.writeText(text).then(
				() => flash(button, "done", "Copied"),
				() => flash(button, "failed", "Copy failed")
			);
		});
		// Only the transient state class is toggled. Assigning className wiped
		// the `out` marker with it, so a result button became a code button
		// after its first use — and then threw on a table, which has no <pre>.
		const flash = (button, state, title) => {
			button.classList.remove("done", "failed");
			button.classList.add(state);
			button.title = title;
			button.innerHTML = state === "done" ? DONE_ICON : COPY_ICON;
			clearTimeout(button.timer);
			button.timer = setTimeout(() => {
				button.classList.remove("done", "failed");
				button.title = button.classList.contains("out") ? "Copy result" : "Copy";
				button.innerHTML = COPY_ICON;
			}, 1500);
		};

		// Heading ids: h2/h3 only (h1 is the title, h4+ is noise). Scoped to
		// the new <main>, which is not in the document yet — so a refresh
		// cannot collide with ids the outgoing render still holds.
		const used = new Set([...main.querySelectorAll("[id]")].map((el) => el.id));
		for (const heading of outlineHeadings(main)) {
			if (heading.id) continue;
			const base =
				heading.textContent
					.toLowerCase()
					.trim()
					.replace(/[^\w\s-]/g, "")
					.replace(/\s+/g, "-") || "section";
			let id = base;
			for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
			used.add(id);
			heading.id = id;
		}
		return main;
	};

	// An <h2> inside a cell's output is data a DataFrame happened to print,
	// not a section of the document, so it earns neither an id nor a ToC
	// entry. Stated here once because md2html.mjs cannot see inside an
	// output at all — it assigns ids before hydrate() has opened one — and
	// the two readers must agree on what a #fragment points at.
	const outlineHeadings = (main) =>
		[...main.querySelectorAll("h2, h3")].filter((h) => !h.closest(".output"));

	// What the rail lists: { el, id, label, level }. Headings for a document;
	// for a data file, the top-level rows json.js marked — an object's keys,
	// a list's ranges — which are the outline of a file that has no headings.
	const outlineEntries = (main) =>
		DATA
			? [...main.querySelectorAll(".jn.top")].map((el) => ({
					el,
					id: el.id,
					label: el.dataset.label,
					level: "h2",
				}))
			: outlineHeadings(main).map((el) => ({
					el,
					id: el.id,
					label: el.textContent,
					level: el.tagName.toLowerCase(),
				}));

	// Rail links carry no href at rest. Chrome shows the address of whatever
	// link the pointer is over in a bubble at the window's bottom-left — which
	// is where the rail ends — so browsing the list flickered a URL over its
	// last entries, and nothing but a missing href turns that off. The href
	// is back for exactly as long as something native needs it: from a press
	// (so a click jumps, a right-click offers "Copy link address" and a
	// middle- or ctrl-click opens a tab, all by the browser's own handling)
	// or while the entry has keyboard focus (Enter only follows a link that
	// has one). The click listener covers a click with no press before it —
	// the anchor's default action reads the href after dispatch, so setting
	// it there is in time.
	const quietLinks = (links) => {
		for (const link of links) {
			const href = link.getAttribute("href");
			link.dataset.href = href;
			link.removeAttribute("href");
			link.tabIndex = 0;
			const arm = () => link.setAttribute("href", href);
			const disarm = () => {
				if (!link.matches(":focus-visible")) link.removeAttribute("href");
			};
			link.addEventListener("mousedown", arm);
			link.addEventListener("focus", arm);
			link.addEventListener("click", () => {
				arm();
				setTimeout(disarm, 0);
			});
			link.addEventListener("mouseleave", disarm);
			link.addEventListener("blur", () => link.removeAttribute("href"));
		}
	};

	// Table of contents: a flat list with a scroll-spy, no collapsing. Only
	// when it earns its place; theme.css hides it entirely on narrow windows.
	// Every window/document listener is bound to `signal`, so a refresh can
	// tear the whole rail down in one abort() instead of tracking handlers.
	const buildToc = (main, signal) => {
		const entries = outlineEntries(main);
		if (entries.length < 3) return null;
		const headings = entries.map((entry) => entry.el);
		const toc = document.createElement("nav");
		toc.className = "toc";
		const list = document.createElement("ul");
		// A button, pinned above the list (theme.css): it takes a list the
		// reader has scrolled back to its top.
		const label = document.createElement("button");
		label.type = "button";
		label.className = "toc-label";
		label.textContent = main.dataset.railLabel || "On this page";
		label.addEventListener("click", () => list.scrollTo({ top: 0, behavior: "smooth" }));
		toc.appendChild(label);
		// Synthetic first entry back to the top: the h1 and intro prose sit
		// above the first h2, so without this the rail has no way there and
		// the spy would claim section 1 while the reader is still in the intro.
		const overview = document.createElement("li");
		overview.className = "h2";
		const topLink = document.createElement("a");
		topLink.href = "#";
		topLink.textContent = "Overview";
		overview.appendChild(topLink);
		list.appendChild(overview);
		for (const entry of entries) {
			const item = document.createElement("li");
			item.className = entry.level;
			const link = document.createElement("a");
			link.href = "#" + entry.id;
			link.textContent = entry.label;
			item.appendChild(link);
			list.appendChild(item);
		}
		toc.appendChild(list);

		const links = [...list.querySelectorAll("a")];
		quietLinks(links);
		let ticking = false;
		// A clicked entry stays active even when the jump leaves a later
		// heading as the spy's winner (an h3 packed right under its h2 also
		// ends up above the 120px line). The jump itself fires a scroll
		// event, so scrolling can't release the pin — only real user input
		// (wheel, touch, key, mousedown) does.
		let pinned = -1;
		// A long outline scrolls inside the rail, and the spy lights an
		// entry wherever it is — including below the rail's visible box, so
		// the reader near the end of a document saw nothing lit at all.
		// Reveal the entry when the active one CHANGES, and only then: the
		// rail is the reader's to browse, so a spy that re-centred on every
		// scroll tick would fight a wheel over the rail, and one that fired
		// while the pointer is on it would yank the list from under a click.
		// The list's own scrollTop, not scrollIntoView: that walks every
		// scrollable ancestor and could move the document too. `nearest`
		// semantics — the smallest scroll that brings the entry fully in,
		// where "in" stops 40px short of each end: theme.css fades the
		// list's last 32px wherever more of it lies beyond, and an active
		// entry brought only that far would be lit and half-erased.
		let lastActive = -1;
		const reveal = (index) => {
			if (index === lastActive) return;
			lastActive = index;
			if (toc.matches(":hover")) return;
			const link = links[index];
			const box = list.getBoundingClientRect();
			const rect = link.getBoundingClientRect();
			const top = box.top + 40;
			const bottom = box.bottom - 40;
			if (rect.top < top) list.scrollTop -= top - rect.top;
			else if (rect.bottom > bottom) list.scrollTop += rect.bottom - bottom;
		};
		const spy = () => {
			ticking = false;
			if (pinned >= 0) {
				links.forEach((link, i) =>
					link.classList.toggle("active", i === pinned)
				);
				// The reader clicked it, so it is on screen; only the change
				// is recorded, so the release does not scroll the rail.
				lastActive = pinned;
				return;
			}
			// Index 0 is the Overview entry; heading i maps to link i + 1, so
			// Overview stays active until the first h2 crosses the spy line.
			let current = 0;
			// A short final section may never cross the 120px line even at
			// maximum scroll, so at the document's bottom the last heading
			// wins — but only when there is somewhere to scroll to, or a
			// fits-in-one-viewport page would start on its last entry.
			// A heading inside a closed <details> still has a rect — Chrome
			// lays the contents out and hides them with content-visibility —
			// so it would vote from a place the reader cannot see, at the
			// bottom too, where the last heading wins by position alone.
			// checkVisibility() is what knows. Its rail link still works:
			// Chrome opens the <details> on a jump to a fragment inside it.
			const shown = (i) => headings[i].checkVisibility();
			if (atBottom()) {
				for (let i = headings.length - 1; i >= 0; i--) {
					if (shown(i)) {
						current = i + 1;
						break;
					}
				}
			} else {
				for (let i = 0; i < headings.length; i++) {
					if (!shown(i)) continue;
					if (headings[i].getBoundingClientRect().top <= 120) current = i + 1;
				}
			}
			links.forEach((link, i) => link.classList.toggle("active", i === current));
			reveal(current);
		};
		const schedule = () => {
			if (!ticking) {
				ticking = true;
				requestAnimationFrame(spy);
			}
		};
		document.addEventListener("scroll", schedule, { passive: true, signal });
		// Resize reflows headings and flips the bottom predicate without a
		// scroll event, so it must re-run the spy too.
		window.addEventListener("resize", schedule, { signal });
		// So does a <details> opening or closing: headings appear, vanish
		// and move, and a shut one can leave its own entry lit. toggle does
		// not bubble, so listen in the capture phase.
		document.addEventListener("toggle", schedule, { capture: true, signal });
		list.addEventListener("click", (event) => {
			const link = event.target.closest("a");
			if (!link) return;
			pinned = links.indexOf(link);
			schedule();
		});
		const unpin = () => {
			if (pinned < 0) return;
			pinned = -1;
			schedule();
		};
		// Pointer input inside the rail is ignored: its overscroll-behavior
		// is contain, so wheel/touch there can only scroll the rail, and
		// browsing a long rail shouldn't release the pin. mousedown outside
		// covers page-scrollbar drags.
		const unpinOutsideToc = (event) => {
			if (!toc.contains(event.target)) unpin();
		};
		window.addEventListener("wheel", unpinOutsideToc, { passive: true, signal });
		window.addEventListener("touchstart", unpinOutsideToc, { passive: true, signal });
		window.addEventListener("mousedown", unpinOutsideToc, { signal });
		const scrollKeys = new Set([
			"ArrowUp",
			"ArrowDown",
			"PageUp",
			"PageDown",
			"Home",
			"End",
			" ",
		]);
		window.addEventListener(
			"keydown",
			(event) => {
				if (scrollKeys.has(event.key)) unpin();
			},
			{ signal }
		);
		spy();
		return toc;
	};

	const atBottom = () => {
		const doc = document.documentElement;
		return (
			doc.scrollHeight > window.innerHeight &&
			window.innerHeight + window.scrollY >= doc.scrollHeight - 2
		);
	};

	// Every <details> in the render with the key its open state is carried
	// under across a refresh: the summary text, and which occurrence of that
	// text it is, so two "Log" sections stay apart while an edit elsewhere
	// in the file cannot shift the state onto a neighbour the way a bare
	// index would. Data mode's expandedPaths() is the same idea for a tree.
	const disclosures = (main) => {
		const seen = new Map();
		return [...main.querySelectorAll("details")].map((el) => {
			const summary = el.querySelector(":scope > summary");
			const text = summary ? summary.textContent.trim() : "";
			const nth = seen.get(text) || 0;
			seen.set(text, nth + 1);
			return { el, key: `${nth}\n${text}` };
		});
	};

	// Mermaid's own bundle is 5.5 MB, too much to parse on every page, so it
	// is no content script: the first page with a diagram asks worker.js to
	// inject it into this tab, into the isolated world this script runs in,
	// where it sets window.mermaid. Once per page load; refreshes reuse it.
	const loadMermaid = () =>
		chrome.runtime.sendMessage({ type: "mermaid" }).then((ok) => {
			if (!ok || !window.mermaid) throw new Error("Mermaid did not load");
			return window.mermaid;
		});

	// Swap the page to a new render. Wholesale: <main> and the rail are
	// rebuilt, nothing inside them survives (selection, a copy button
	// mid-flash). What does survive is the reader's place: scrollY as a
	// number, or the bottom edge if they were reading at the bottom —
	// appending to a file while watching its tail is the common case, and a
	// fixed offset would leave them one paragraph short of it — and which
	// <details> they had open or shut, so a toggle they opened to read a
	// query does not snap closed on every save of the file around it.
	// All of this runs in one task, so nothing paints in between: no flash.
	let teardown = null;
	// Draws the page's diagrams again, for a scheme that changed under them.
	let redraw = null;
	const mount = (source) => {
		const wasAtBottom = teardown !== null && atBottom();
		// Not read on first paint: the page is still Chrome's raw <pre>, and
		// reading scrollY forces a layout of it — half a second on a 10MB
		// data file, spent measuring text about to be thrown away. The
		// position of that text means nothing to the render anyway.
		const y = teardown === null ? 0 : window.scrollY;
		// Data mode carries its open nodes across: a tree that snapped shut
		// on every save would make watching a file unbearable.
		const outgoing = DATA && teardown !== null && document.querySelector("main.jsn");
		const expanded = outgoing ? window.jsonRender.expandedPaths(outgoing) : null;
		const query = outgoing ? window.jsonRender.queryOf(outgoing) : "";
		// A document carries its toggles across the same way. The reader's
		// state wins over an authored `open` only for a section that was
		// already on the page; one the edit just added keeps what it says.
		const prose = !DATA && teardown !== null && document.querySelector("main.prose");
		const wasOpen = prose ? new Map(disclosures(prose).map(({ el, key }) => [key, el.open])) : null;
		const main = build(source, { expanded, query, first: teardown === null });
		// Notebook JSON caught mid-save parses to nothing. Keep what is on
		// screen rather than blanking the page between two good renders.
		if (main === null) return;
		if (wasOpen) {
			for (const { el, key } of disclosures(main)) {
				if (wasOpen.has(key)) el.open = wasOpen.get(key);
			}
		}
		if (teardown) teardown();
		const aborter = new AbortController();
		const signal = aborter.signal;
		teardown = () => aborter.abort();
		document.body.replaceChildren(main);

		// Not a bare querySelector: an <h1> a cell printed is not the
		// document's title, and with no authored title above it — or none at
		// all — it would be what names the browser tab. The exporter uses the
		// authored title or the filename, and so does this.
		const h1 = [...main.querySelectorAll("h1")].find((h) => !h.closest(".output"));
		document.title = h1
			? h1.textContent
			: fileName;

		// Scroll before the rail is built: its first spy() reads heading
		// positions, which only mean something once <main> is attached and
		// the viewport is back where the reader left it.
		const toBottom = () =>
			window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" });
		// The wrap button on code blocks (code-wrap.js), before the scroll
		// below: with the reader's lines wrapped, the page is taller, and
		// the position is restored against the page as it will paint.
		// Markdown only; the manifest loads it for no other mode.
		if (window.codeWrap) window.codeWrap(main, signal);
		// ```mermaid fences become diagrams (mermaid.js), before the scroll
		// below: a diagram drawn for an earlier render of the same source
		// comes back in this task, so the position is restored against the
		// page as it will paint. One still being drawn lands later, and
		// Chrome's scroll anchoring holds the reader's place while it grows
		// the page above them; at the bottom, it is re-pinned like an image.
		// Markdown and notebooks only; the manifest loads it for no other mode.
		if (window.mermaidDiagrams) {
			const diagrams = (drawn) => window.mermaidDiagrams(main, { load: loadMermaid, drawn });
			diagrams(() => {
				if (wasAtBottom) toBottom();
			});
			// No re-pin for a redraw: a drawing changes its colours, not its
			// size, and the reader may have scrolled up since this render.
			redraw = () => diagrams();
		}
		if (wasAtBottom) {
			toBottom();
			// An image whose size isn't known yet grows the page after this
			// scroll and would leave the reader one image short of the tail.
			// Re-pin as each one lands; the listeners die with this render.
			for (const img of main.querySelectorAll("img")) {
				if (!img.complete) img.addEventListener("load", toBottom, { signal });
			}
		} else if (y) {
			window.scrollTo({ top: y, behavior: "instant" });
		}

		const toc = EMAIL ? null : buildToc(main, signal);
		if (toc) document.body.appendChild(toc);
		// Outside <main>, so replaceChildren above took it; back it goes.
		if (themeButton) document.body.appendChild(themeButton);
		if (folderLink) document.body.appendChild(folderLink);
		if (NOTEBOOK) pinHeaders(main, signal);
		// Click a shrunken image to see it at its own size (image-viewer.js).
		// Once <main> is attached: whether an image is shrunken is a layout
		// question. Markdown and notebooks only; the manifest loads it for
		// no other mode.
		if (window.imageViewer) window.imageViewer(main);
		// First child of <main>: float + sticky keeps it at the column's edge.
		if (EMAIL) main.prepend(copyAllButton);
	};

	// A pandas MultiIndex head is two header rows. Pinning both at top:0 stacks
	// them on top of each other, so each row needs the summed height of the
	// rows above it — a number that only exists after layout. The same total
	// insets the scroll-snap, so a snapped row lands just BELOW the header
	// rather than under it; one measurement, two uses, so they cannot drift.
	// One walk per TABLE, in drawing order, carrying the stack height with it.
	// Two heads each pinned at top:0 put the second on top of the first; and
	// a body's snap inset is the height of the headers ABOVE IT, not of every
	// header in the table — a second head sitting between two bodies is not
	// yet stuck when the first body is on screen, so charging that body for
	// its height dropped every row a header lower than the one it was
	// clearing. notebook.js owns the section order; see rowSections().
	const pinHeaders = (main, signal) => {
		const tables = [...main.querySelectorAll(".out-html table")];
		if (!tables.length) return;
		const measure = () => {
			for (const table of tables) {
				let top = 0;
				for (const section of window.notebookRender.rowSections(table)) {
					if (section.tagName === "THEAD") {
						for (const row of section.rows) {
							for (const cell of row.cells) cell.style.top = top + "px";
							top += row.getBoundingClientRect().height;
						}
					} else if (section.tagName === "TBODY") {
						// notebook.css makes every body row a snap target.
						for (const row of section.rows) row.style.scrollMarginTop = top + "px";
					}
				}
			}
		};
		measure();
		// A wrapped header changes height with the window, and the bundled
		// faces land after first paint.
		window.addEventListener("resize", measure, { signal });
		if (document.fonts && document.fonts.ready) document.fonts.ready.then(measure);
	};

	// ---------------------------------------------------------------- Email mode
	// Two jobs. emailShape() turns the render into what a person would type
	// into a composer: every heading becomes a bold line, every paragraph a
	// line, a blank line between blocks, and images (which a file:// page
	// cannot hand to a composer) become a placeholder. emailPayload()
	// serialises a node to the clipboard pair — text/html with the few
	// styles that must survive a paste written inline on each element
	// (Gmail keeps style="", drops <style>), and a de-marked text/plain for
	// plain targets like a subject line. Both Ctrl+C on a selection and the
	// copy-all button go through it, so anything copied from an email
	// preview pastes the same way.
	//
	// No <p>. A composer has none: text typed into Gmail or Outlook web is a
	// <div> per line with <div><br></div> for a blank line, and that is what
	// the copy carries, so the paste is the same DOM the composer would have
	// built itself. A pasted <p> is foreign to it — Outlook stamps 1em
	// margins onto each one on the way in, and every block that Enter or
	// Shift+Enter splits off inherits them, so both keys read as "new
	// paragraph" (seen in the DOM of a pasted draft, 2026-09-02). The blank
	// line is the only spacing: the blocks that keep their tags (lists,
	// tables, code, quotes) carry margin:0 inline, see EMAIL_STYLE.
	const BLOCKS = "div, ul, ol, pre, blockquote, table, hr";
	const isList = (el) => el.tagName === "UL" || el.tagName === "OL";
	const isSpacer = (el) =>
		el.tagName === "DIV" && el.childNodes.length === 1 && el.firstChild.nodeName === "BR";
	const emailShape = (main) => {
		for (const heading of main.querySelectorAll("h1, h2, h3, h4, h5, h6")) {
			const strong = document.createElement("strong");
			strong.append(...heading.childNodes);
			heading.replaceWith(lineOf(strong));
		}
		for (const p of main.querySelectorAll("p")) {
			p.replaceWith(lineOf(...p.childNodes));
		}
		// A blank line between neighbouring blocks, where a person would have
		// pressed Enter twice. Inside a quote and a loose list item too, so
		// an authored blank line survives there. Only between two blocks: a
		// tight item's children are inline (<strong>, <a>, a task box) and
		// get nothing. A nested list follows its item directly, so inside an
		// item a list never gets one either.
		for (const parent of [main, ...main.querySelectorAll("blockquote, li")]) {
			const item = parent.tagName === "LI";
			for (const block of [...parent.children]) {
				const next = block.nextElementSibling;
				if (!next || !block.matches(BLOCKS) || !next.matches(BLOCKS)) continue;
				if (item && (isList(block) || isList(next))) continue;
				block.after(spacer());
			}
		}
	};
	const lineOf = (...nodes) => {
		const div = document.createElement("div");
		div.append(...nodes);
		return div;
	};
	const spacer = () => lineOf(document.createElement("br"));
	const emailPlaceholders = (root) => {
		for (const img of root.querySelectorAll("img")) {
			const span = document.createElement("span");
			span.className = "attach";
			span.textContent = `attach in client: ${img.getAttribute("alt") || imageName(img)}`;
			img.replaceWith(span);
		}
	};
	// Basename of the source, bounded and decoded defensively: a data: URI
	// has no path worth showing, and a malformed %-sequence must not throw
	// and take the whole render with it.
	const imageName = (img) => {
		const src = img.getAttribute("src") || "";
		if (/^data:/i.test(src)) return "image";
		let name = src.split(/[?#]/)[0].split("/").pop();
		try {
			name = decodeURIComponent(name);
		} catch {}
		return name.slice(0, 80) || "image";
	};

	// Inline styles: no font, size or colour on text — the composer's own
	// defaults are the point. margin:0 on every block that keeps its tag,
	// because the spacer line from emailShape() is the spacing and a
	// browser default margin on top of it would double the gap. Keep
	// email.css in step with this table.
	const EMAIL_STYLE = {
		table: "border-collapse:collapse;margin:0",
		th: "border:1px solid #ccc;padding:4px 8px;text-align:left;vertical-align:top;font-weight:bold",
		td: "border:1px solid #ccc;padding:4px 8px;text-align:left;vertical-align:top",
		ul: "margin:0",
		ol: "margin:0",
		pre: "font-family:monospace;white-space:pre-wrap;margin:0",
		code: "font-family:monospace",
		blockquote: "margin:0;padding-left:1em;border-left:2px solid #ccc",
		hr: "border:0;border-top:1px solid #ccc;margin:0",
	};

	const emailHtml = (fragment) => {
		const box = document.createElement("div");
		box.appendChild(fragment);
		for (const el of box.querySelectorAll(".attach, .copy-all")) {
			// Whatever held only the placeholder — a line, or an <a> around a
			// linked image and then its line — goes with it. Two images on
			// consecutive lines leave a <br> between their placeholders; that
			// is not content either.
			let parent = el.parentElement;
			el.remove();
			while (parent && parent !== box && !parent.textContent.trim() && !parent.querySelector(":not(br)")) {
				const next = parent.parentElement;
				parent.remove();
				parent = next;
			}
		}
		// A removed line leaves its two spacers adjacent; one blank line, not
		// two, and none at either end.
		for (const div of [...box.querySelectorAll("div")]) {
			if (!isSpacer(div)) continue;
			const prev = div.previousElementSibling;
			if (!prev || isSpacer(prev) || !div.nextElementSibling) div.remove();
		}
		// Task boxes as characters: a composer strips <input>, and a clone
		// carries no checked state anyway.
		for (const check of box.querySelectorAll('input[type="checkbox"]')) {
			check.replaceWith(check.checked ? "\u2611 " : "\u2610 ");
		}
		for (const el of box.querySelectorAll("*")) {
			el.removeAttribute("id");
			el.removeAttribute("class");
			// Keep markdown-it's own text-align on table cells.
			const own = el.getAttribute("style") || "";
			const style = EMAIL_STYLE[el.tagName.toLowerCase()] || "";
			const merged = [style, own].filter(Boolean).join(";");
			if (merged) el.setAttribute("style", merged);
			else el.removeAttribute("style");
		}
		return box.innerHTML;
	};

	// De-marked plain text: block elements separated by blank lines, lists
	// as "- " / "1. ", links as "text (url)", table rows tab-separated.
	const emailText = (fragment) => {
		const out = [];
		const inline = (node) => {
			if (node.nodeType === Node.TEXT_NODE) return node.nodeValue;
			if (node.nodeType !== Node.ELEMENT_NODE) return "";
			const tag = node.tagName.toLowerCase();
			if (tag === "br") return "\n";
			if (tag === "input" && node.type === "checkbox") return node.checked ? "[x] " : "[ ] ";
			if (node.classList.contains("attach")) return "";
			const text = [...node.childNodes].map(inline).join("");
			if (tag === "a") {
				const href = node.getAttribute("href") || "";
				if (!text.trim()) return "";
				return text.trim() === href ? text : `${text} (${href})`;
			}
			return text;
		};
		// A <br> is followed by the source's own newline; fold the two.
		const fold = (text) => text.replace(/[ \t]*\n[ \t\n]*/g, "\n").trim();
		const block = (node, indent) => {
			if (node.nodeType === Node.TEXT_NODE) {
				if (node.nodeValue.trim()) out.push(indent + node.nodeValue.trim());
				return;
			}
			if (node.nodeType !== Node.ELEMENT_NODE) return;
			const tag = node.tagName.toLowerCase();
			if (tag === "ul" || tag === "ol") {
				let n = Number(node.getAttribute("start")) || 1;
				for (const li of node.children) {
					if (li.tagName !== "LI") continue;
					const marker = tag === "ol" ? `${n++}. ` : "- ";
					// Inline runs and <p> children (loose lists) become lines;
					// the first takes the marker, the rest indent under it. A
					// nested list is emitted where it stands, between them.
					const pad = " ".repeat(marker.length);
					let first = true;
					let run = "";
					const flush = () => {
						const text = fold(run);
						run = "";
						for (const line of text ? text.split("\n") : []) {
							out.push(indent + (first ? marker : pad) + line);
							first = false;
						}
					};
					for (const child of li.childNodes) {
						if (child.nodeType === Node.ELEMENT_NODE && /^[UO]L$/.test(child.tagName)) {
							flush();
							if (first) {
								out.push(indent + marker.trimEnd());
								first = false;
							}
							block(child, indent + "  ");
							// block() ends a list with a blank line; inside an
							// item the parent list owns that.
							if (out[out.length - 1] === "") out.pop();
						} else if (child.nodeType === Node.ELEMENT_NODE && /^(P|DIV)$/.test(child.tagName)) {
							flush();
							run = inline(child);
							flush();
						} else {
							run += inline(child);
						}
					}
					flush();
				}
				out.push("");
				return;
			}
			if (tag === "table") {
				for (const row of node.querySelectorAll("tr")) {
					out.push(indent + [...row.children].map((cell) => inline(cell).trim()).join("\t"));
				}
				out.push("");
				return;
			}
			if (tag === "pre") {
				out.push(node.textContent.replace(/\n$/, ""), "");
				return;
			}
			if (tag === "hr") {
				out.push(indent + "---", "");
				return;
			}
			// A container recurses; a line <div> (paragraph, heading) is a
			// block of its own, and a spacer's lone <br> folds to nothing.
			if (tag === "blockquote" || tag === "main" || (tag === "div" && node.querySelector(BLOCKS))) {
				for (const child of node.childNodes) block(child, indent);
				return;
			}
			// Lines, and anything else inline-ish.
			const text = fold(inline(node));
			if (text) out.push(indent + text, "");
		};
		for (const child of fragment.childNodes) block(child, "");
		return out.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
	};

	const emailPayload = (fragment) => ({
		html: emailHtml(fragment.cloneNode(true)),
		text: emailText(fragment),
	});

	// Fragment to copy: the selection when there is one, else the whole render.
	const emailSelection = () => {
		const selection = window.getSelection();
		const main = document.querySelector("main.prose");
		if (selection && !selection.isCollapsed && selection.rangeCount) {
			// cloneContents() drops the ancestors the range starts and ends
			// inside — the <a> around selected link text, the <li> and <ul>
			// around a selected item, the <td>…<table> around a cell. Wrap
			// the clone back in shallow clones of that chain up to <main>,
			// so the serialisers still see a link, a list, a table.
			const range = selection.getRangeAt(0);
			let fragment = range.cloneContents();
			let node = range.commonAncestorContainer;
			if (node.nodeType !== Node.ELEMENT_NODE) node = node.parentElement;
			for (; node && node !== main && main && main.contains(node); node = node.parentElement) {
				const wrap = node.cloneNode(false);
				// A shallow <ol> clone keeps the list's start while the items
				// before the selection are gone; renumber from the first
				// item the range touches so "2." still pastes as 2.
				if (node.tagName === "OL") {
					const first = [...node.children].findIndex((li) => range.intersectsNode(li));
					wrap.start = (Number(node.getAttribute("start")) || 1) + Math.max(first, 0);
				}
				wrap.appendChild(fragment);
				fragment = document.createDocumentFragment();
				fragment.appendChild(wrap);
			}
			return fragment;
		}
		const fragment = document.createDocumentFragment();
		if (main) fragment.append(...[...main.childNodes].map((n) => n.cloneNode(true)));
		return fragment;
	};

	const copyAllButton = document.createElement("button");
	if (EMAIL) {
		document.addEventListener("copy", (event) => {
			if (!event.clipboardData) return;
			const { html, text } = emailPayload(emailSelection());
			event.clipboardData.setData("text/html", html);
			event.clipboardData.setData("text/plain", text);
			event.preventDefault();
			flashAll("done");
		});
		copyAllButton.type = "button";
		copyAllButton.className = "copy-all";
		copyAllButton.setAttribute("aria-label", "Copy all for email");
		copyAllButton.title = "Copy all";
		copyAllButton.innerHTML = COPY_ICON;
		copyAllButton.addEventListener("click", () => {
			const main = document.querySelector("main.prose");
			const fragment = document.createDocumentFragment();
			fragment.append(...[...main.childNodes].map((n) => n.cloneNode(true)));
			const { html, text } = emailPayload(fragment);
			navigator.clipboard
				.write([
					new ClipboardItem({
						"text/html": new Blob([html], { type: "text/html" }),
						"text/plain": new Blob([text], { type: "text/plain" }),
					}),
				])
				.then(() => flashAll("done"), () => flashAll("failed"));
		});
	}
	// Feedback: the icon flips for a moment. Same idiom as the code-block
	// copy button; no toast.
	const flashAll = (state) => {
		copyAllButton.className = "copy-all " + state;
		copyAllButton.innerHTML = state === "done" ? DONE_ICON : COPY_ICON;
		copyAllButton.title = state === "done" ? "Copied" : "Copy failed";
		clearTimeout(copyAllButton.timer);
		copyAllButton.timer = setTimeout(() => {
			copyAllButton.className = "copy-all";
			copyAllButton.innerHTML = COPY_ICON;
			copyAllButton.title = "Copy all";
		}, 1200);
	};

	// Light, dark or the OS setting (theme.js, which the manifest loads for
	// every mode but an email draft). One quiet button in the window's top
	// right corner, showing the choice in force, opens a menu of the three.
	// A menu, not a button that steps through them: stepping from dark to
	// "system" on a dark OS changed nothing a reader could see, and the
	// options were only found by clicking through them. Built once and kept
	// across renders.
	const THEMES = {
		auto: {
			label: "System",
			icon: '<circle cx="8" cy="8" r="5.25"/><path d="M8 2.75a5.25 5.25 0 0 1 0 10.5z" fill="currentColor"/>',
		},
		light: {
			label: "Light",
			icon: '<circle cx="8" cy="8" r="2.75"/><path d="M8 1.5v1.25M8 13.25v1.25M1.5 8h1.25M13.25 8h1.25M3.4 3.4l.9.9M11.7 11.7l.9.9M3.4 12.6l.9-.9M11.7 4.3l.9-.9"/>',
		},
		dark: {
			label: "Dark",
			icon: '<path d="M13.25 9.6A5.6 5.6 0 0 1 6.4 2.75a5.6 5.6 0 1 0 6.85 6.85z"/>',
		},
	};
	const theme = window.viewerTheme;
	const themeButton = theme && theme.supported ? document.createElement("div") : null;
	if (themeButton) {
		const icon = (choice) =>
			'<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" ' +
			`stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${THEMES[choice].icon}</svg>`;
		themeButton.className = "theme-picker";
		const toggle = document.createElement("button");
		toggle.type = "button";
		toggle.className = "theme-toggle";
		toggle.title = "Theme";
		toggle.setAttribute("aria-haspopup", "menu");
		const menu = document.createElement("div");
		menu.className = "theme-menu";
		menu.setAttribute("role", "menu");
		menu.setAttribute("aria-label", "Theme");
		menu.hidden = true;
		const items = Object.keys(THEMES).map((choice) => {
			const item = document.createElement("button");
			item.type = "button";
			item.setAttribute("role", "menuitemradio");
			item.dataset.choice = choice;
			item.innerHTML = icon(choice) + `<span>${THEMES[choice].label}</span>`;
			menu.appendChild(item);
			return item;
		});
		// The list of keyboard shortcuts (keys.js), for whoever does not know
		// that ? opens it. Hidden where the page has none.
		const keys = window.viewerKeys ? document.createElement("button") : null;
		if (keys) {
			keys.type = "button";
			keys.className = "theme-keys";
			keys.setAttribute("role", "menuitem");
			keys.innerHTML = "<span>Keyboard shortcuts</span><kbd>?</kbd>";
			keys.addEventListener("click", () => {
				open(false, true);
				window.viewerKeys.show();
			});
			menu.appendChild(keys);
		}
		themeButton.append(toggle, menu);
		const paint = () => {
			const choice = theme.choice();
			toggle.setAttribute("aria-label", "Theme: " + THEMES[choice].label.toLowerCase());
			toggle.innerHTML = icon(choice);
			for (const item of items) item.setAttribute("aria-checked", String(item.dataset.choice === choice));
		};
		const open = (show, focus) => {
			menu.hidden = !show;
			if (keys) keys.hidden = !window.viewerKeys.any();
			toggle.setAttribute("aria-expanded", String(show));
			if (show) items.find((item) => item.getAttribute("aria-checked") === "true").focus();
			else if (focus) toggle.focus();
		};
		toggle.addEventListener("click", () => open(menu.hidden));
		menu.addEventListener("click", (event) => {
			const item = event.target.closest("[data-choice]");
			if (!item) return;
			theme.set(item.dataset.choice);
			open(false, true);
		});
		themeButton.addEventListener("keydown", (event) => {
			if (menu.hidden) return;
			if (event.key === "Escape") {
				event.stopPropagation();
				open(false, true);
			} else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
				event.preventDefault();
				const all = keys && !keys.hidden ? [...items, keys] : items;
				const at = all.indexOf(document.activeElement);
				all[(at + (event.key === "ArrowDown" ? 1 : -1) + all.length) % all.length].focus();
			}
		});
		// A click or a focus anywhere else shuts it.
		document.addEventListener("pointerdown", (event) => {
			if (!menu.hidden && !themeButton.contains(event.target)) open(false);
		});
		themeButton.addEventListener("focusout", (event) => {
			if (!menu.hidden && event.relatedTarget && !themeButton.contains(event.relatedTarget)) open(false);
		});
		// Also when another tab changed it, or the OS did under "system".
		theme.onChange(() => {
			paint();
			if (redraw) redraw();
		});
		paint();
		open(false);
	}

	// The way to the file's folder (folder.js), in the window's top left
	// corner, for a file opened from the editor, where Back leads nowhere.
	// Not on an email draft, whose page is only the email.
	const folderLink = EMAIL ? null : document.createElement("a");
	if (folderLink) {
		const folder = location.pathname.split("/").slice(-2)[0];
		folderLink.className = "folder-link";
		folderLink.href = new URL("./", location.href).href;
		folderLink.title = "Open the folder";
		folderLink.innerHTML =
			'<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" ' +
			'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.75 3.5 5.25 8l4.5 4.5"/></svg>';
		const label = document.createElement("span");
		label.textContent = decoded(folder) || "/";
		folderLink.appendChild(label);
	}

	mount(initial);

	const viewport = document.createElement("meta");
	viewport.name = "viewport";
	viewport.content = "width=device-width, initial-scale=1";
	document.head.appendChild(viewport);

	// Live refresh. A content script cannot fetch() a file:// URL (the page's
	// origin is a unique file: origin and Chrome refuses the scheme), so the
	// service worker reads the file on its behalf — and reads only the tab's
	// own URL, which it takes from the sender, never from the message. The
	// timer lives here, in the tab, where it survives; the worker is
	// stateless and free to be unloaded between reads. Polls once a second
	// while the tab is visible, pauses when hidden, and reads immediately on
	// becoming visible again — switching back from the editor is exactly
	// when an update is due. Identical text, an unreadable file (mid-save,
	// deleted) or an empty one leave the last good render in place.
	// Compared with line endings normalised: Chrome's text viewer already
	// folded CRLF to LF in the <pre> the first paint came from, while the
	// worker hands back the file's bytes as written — without this a CRLF
	// file would "change" on its first poll. markdown-it normalises the
	// same way before parsing, so the render is identical either way.
	const normalise = (text) => text.replace(/\r\n?/g, "\n");
	let last = normalise(initial);
	if (window.sourceLines) window.sourceLines.start(() => last.replace(/\n$/, "").split("\n").length);
	let timer = 0;
	let stopped = false;
	// Only the latest tick may act: a hidden→visible poll can start while a
	// timer poll is still awaiting its reply, and if the file changed between
	// the two reads the older reply may land last. Each tick takes a number
	// and drops its reply if another tick has started since.
	let generation = 0;
	const tick = async () => {
		timer = 0;
		if (stopped || document.visibilityState !== "visible") return;
		const mine = ++generation;
		let text;
		try {
			text = await chrome.runtime.sendMessage({ type: "read" });
		} catch (error) {
			// Extension reloaded or removed under this tab: the runtime is
			// gone for good. Stop quietly; the page stays as rendered.
			console.debug("local-viewer: refresh stopped —", String(error));
			stopped = true;
			return;
		}
		if (mine !== generation) return;
		if (typeof text === "string" && text) {
			text = normalise(text);
			if (text !== last) {
				last = text;
				mount(text);
			}
		}
		schedule();
	};
	// Once a second for the files this was written for, which are kilobytes.
	// A data file can be a hundred megabytes, and re-reading that every
	// second is a disk and a string compare that never sleeps — so in data
	// and code mode only, the interval grows one second per two megabytes, to ten
	// at most. The other modes keep their second whatever the size.
	const interval = () =>
		DATA || CODE ? Math.min(10000, 1000 + Math.floor(last.length / 2e6) * 1000) : 1000;
	const schedule = () => {
		if (!stopped && !timer) timer = setTimeout(tick, interval());
	};
	document.addEventListener("visibilitychange", () => {
		if (document.visibilityState !== "visible") return;
		clearTimeout(timer);
		timer = 0;
		tick();
	});
	schedule();
})();
