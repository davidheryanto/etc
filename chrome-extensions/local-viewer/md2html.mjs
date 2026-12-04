#!/usr/bin/env node
// Render a .md or .ipynb file to ONE standalone .html that looks exactly like
// extension's in-browser rendering — same markdown-it, same highlight.js,
// same theme.css, same bundled fonts (base64-inlined). No network at
// runtime, nothing to install: the output is a single file to email, drop
// in Slack, or open on a machine that has never seen the extension.
//
//   node md2html.mjs input.md    [output.html]
//   node md2html.mjs input.ipynb [output.html]
//   node md2html.mjs input.md    ~/Downloads     (writes ~/Downloads/input.html)
//
// The parity obligation: content.js is the source of truth for how a
// document is rendered. What is duplicated here is marked DUPLICATED —
// change it there, change it here. What cannot apply is marked OMITTED.

import { readFileSync, writeFileSync, readdirSync, statSync } from "node:fs";
import { dirname, resolve, basename, join, extname, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createContext, runInContext } from "node:vm";

const HERE = dirname(fileURLToPath(import.meta.url));

const [, , inputArg, outputArg] = process.argv;
if (!inputArg) {
	console.error("usage: node md2html.mjs input.{md,ipynb} [output.html | output-dir]");
	process.exit(1);
}
const input = resolve(inputArg);
const htmlName = basename(input).replace(/\.(md|markdown|ipynb)$/i, "") + ".html";
const isDir = (p) => {
	try {
		return statSync(p).isDirectory();
	} catch {
		return false;
	}
};
// A trailing separator, `.` or `..` says the output is meant to be a
// directory. It is read off the argument as typed, because resolve() drops
// all three: `newdir/` and `missing/.` would become a file named after the
// directory, and `notes.txt/` would overwrite notes.txt.
const dirShaped = (p) => {
	const last = p.split(sep === "\\" ? /[\\/]/ : "/").at(-1);
	return last === "" || last === "." || last === "..";
};
if (outputArg && dirShaped(outputArg) && !isDir(outputArg)) {
	console.error(`not an existing directory: ${outputArg}`);
	process.exit(1);
}
// An existing directory as the output means "put <name>.html in there".
const output = !outputArg
	? join(dirname(input), htmlName)
	: isDir(outputArg)
		? join(resolve(outputArg), htmlName)
		: resolve(outputArg);
// Comparing resolved path strings is not enough: the aliases that actually
// bite are a case-only variant (macOS is case-insensitive by default), a
// symlink, and a hard link — all of which name the same file with a
// different string. Inode identity sees through all three.
const sameFile = (a, b) => {
	if (a === b) return true;
	try {
		const x = statSync(a);
		const y = statSync(b);
		return x.dev === y.dev && x.ino === y.ino;
	} catch {
		return false; // output does not exist yet, so there is nothing to clobber
	}
};
if (sameFile(input, output)) {
	console.error(`refusing to overwrite the source: ${input}`);
	process.exit(1);
}

// ---------------------------------------------------------------------------
// The vendored browser bundles, loaded as-is.
//
// Both are UMD. In a vm context with no module/exports/define they take the
// browser branch and assign to `window` — which is why the sandbox is its own
// window. Using these files rather than an npm markdown-it is the whole point:
// a version drift between the extension and this script would render the same
// document two different ways.
// ---------------------------------------------------------------------------
const sandbox = {};
sandbox.window = sandbox;
sandbox.self = sandbox;
sandbox.globalThis = sandbox;
// markdown-it 15 unpacks its entity table with atob() while loading. Every
// browser has it; a bare vm context does not, so Node's own is lent in.
sandbox.atob = atob;
const context = createContext(sandbox);
// notebook.js joins the vendored bundles here rather than being duplicated:
// it is written as a plain script that assigns one global, so the same file
// serves the content script and this sandbox. That is why there is no
// DUPLICATED marker for notebook rendering — there is only one copy.
// details.js is shared the same way: the <details>/<summary> block rule is
// one copy (and tables.js, the <table> one), so an export and the extension agree on which lines are a
// disclosure.
for (const lib of ["markdown-it.min.js", "highlight.min.js", "details.js", "anchors.js", "images.js", "links.js", "breaks.js", "tables.js", "comments.js", "frontmatter.js", "notebook.js"]) {
	runInContext(readFileSync(join(HERE, lib), "utf8"), context, { filename: lib });
}
const { markdownit, hljs, notebookRender, markdownDetails, markdownAnchors, markdownImages, markdownLinks, markdownBreaks, markdownTables, markdownComments, markdownFrontMatter } = sandbox;

// DUPLICATED from content.js — markdown-it options.
const md = markdownit({
	html: false,
	linkify: true,
	highlight: (code, lang) => {
		if (hljs && lang && hljs.getLanguage(lang)) {
			return hljs.highlight(code, { language: lang, ignoreIllegals: true }).value;
		}
		return "";
	},
});
markdownDetails(md);
markdownAnchors(md);
markdownImages(md);
markdownLinks(md);
markdownBreaks(md);
markdownTables(md);
markdownComments(md);

// DUPLICATED from content.js — the data: URI whitelist. markdown-it ships
// gif/png/jpeg/webp only, which renders an SVG logo as raw ![…](data:…) text.
const okData = /^data:image\/(gif|png|jpeg|webp|avif|svg\+xml)[;,]/;
const badProto = /^(vbscript|javascript|file|data):/;
md.validateLink = (url) => {
	const str = url.trim().toLowerCase();
	return badProto.test(str) ? okData.test(str) : true;
};

// DUPLICATED from content.js — <wbr> at each `_` and `/` inside a code chip
// in a table cell, so a path or a snake_case identifier stops setting the
// column's minimum width. See the long note there for why it is scoped to
// tables, and for why none goes after an `_` or `/` that ends the chip. The
// email-mode exclusion has no counterpart here: this script does not render
// email drafts.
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
	const text = md.utils.escapeHtml(tokens[idx].content);
	const marked = env.tableDepth > 0 ? text.replace(/[_/](?!$)/g, "$&<wbr>") : text;
	return `<code${self.renderAttrs(tokens[idx])}>${marked}</code>`;
};

const IS_NOTEBOOK = /\.ipynb$/i.test(input);

// DUPLICATED from content.js — front matter, for a Markdown file only: a
// notebook renders each cell on its own, and each would have a first line.
if (!IS_NOTEBOOK) markdownFrontMatter(md);

// DUPLICATED from content.js — a table cell that is one short word with a
// digit in it (OD-1, 2026-10-31) is marked, and theme.css keeps it on one
// line. See the long note there for the 16 and the digit. Markdown only,
// as there: a notebook turns text-align into a class of its own.
if (!IS_NOTEBOOK) {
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

// DUPLICATED from content.js — a header row with nothing in any of its cells
// (`| | | |` over a grid of images) is dropped. See the note there.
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

// DUPLICATED from content.js — a table whose body cells hold only images,
// each optionally captioned after a <br>, on one or more lines, is marked a
// grid of pictures. See the note there. Markdown only, as there.
if (!IS_NOTEBOOK) {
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

let source;
try {
	source = readFileSync(input, "utf8");
} catch (error) {
	const why = error.code === "ENOENT" ? "no such file" : error.message;
	console.error(`cannot read ${input}: ${why}`);
	process.exit(1);
}
// Chrome strips a UTF-8 BOM when it decodes a file:// text document, so
// content.js never sees one; readFileSync keeps it. Left in place it would
// hide the first heading behind an invisible character.
source = source.replace(/^\uFEFF/, "");

let html;
if (IS_NOTEBOOK) {
	html = notebookRender.render(source, {
		md,
		hljs,
		b64: (str) => Buffer.from(str, "utf8").toString("base64"),
	});
	if (html === null) {
		console.error(`not a readable notebook: ${input}`);
		process.exit(1);
	}
	// What `html` holds is scaffolding: escaped source, escaped streams, and
	// each output's real markup still base64 in a data attribute. It is not
	// markup this script has to be careful with, and there is nothing here a
	// crafted output could break out of — the boundary is hydrateScript
	// below, which runs notebook.js's own allowlist in the reader's parser.
} else {
	html = md.render(source);
}

// OMITTED from content.js: the <img> rewrite. That guard exists because the
// extension renders untrusted local files in a live page — with html:false,
// a remote image (![](https://…) or a sized <img>, the same token) is the one
// way such a file could phone home while
// you merely open it. Here the author is publishing their own document on
// purpose, and a stripped image would be a rendering bug rather than a
// safety win. Remote images are left exactly as written.
//
// Local ones cannot be: "one file to email" is the whole promise, and a
// relative src breaks the moment the HTML is written anywhere but beside the
// source — or is sent anywhere at all. They travel inlined, like the fonts.
//
// OMITTED for the same reason: the <a href="data:…"> unwrap that content.js
// does alongside its <img> rewrite. Widening validateLink to pass SVG makes
// data: valid as a link target as well as an image source; in the extension
// that is someone else's file, so the anchor is taken back. Here it is the
// author's own link, deliberately written, and dropping it would be the
// rendering bug again.
const IMAGE_TYPES = {
	".png": "image/png",
	".jpg": "image/jpeg",
	".jpeg": "image/jpeg",
	".gif": "image/gif",
	".webp": "image/webp",
	".avif": "image/avif",
	".svg": "image/svg+xml",
	".bmp": "image/bmp",
	".ico": "image/x-icon",
};

// DUPLICATED from content.js — which src counts as local. Same URL parse
// against the document's own file: URL, same rule: data:, or file: with no
// host. The host clause is the load-bearing one — //host/share resolves to
// a *hosted* file: URL, which on Windows is SMB, so it is remote. Getting
// this by hand-rolled string tests was wrong in both directions: ///tmp/x
// and //localhost/tmp/x are hostless, hence local.
const BASE = pathToFileURL(input);
const localUrl = (src) => {
	let url;
	try {
		url = new URL(src.replace(/&amp;/g, "&"), BASE); // undo attribute escaping
	} catch {
		return null;
	}
	if (url.protocol === "data:") return url;
	return url.protocol === "file:" && url.hostname === "" ? url : null;
};
const isRemote = (src) => localUrl(src) === null;

const inlineImage = (src) => {
	const url = localUrl(src);
	if (!url || url.protocol !== "file:") return null; // remote, or already inline
	let file;
	try {
		// Query and fragment are not part of the path; fileURLToPath drops
		// them and undoes the percent-encoding markdown-it applied, so a file
		// named "pic#1.png" (written "pic%231.png") resolves to itself.
		file = fileURLToPath(url);
	} catch {
		console.warn(`warning: not inlined, malformed URL — ${src}`);
		return null;
	}
	if (file === input) return null; // a bare "#anchor" resolves to the document
	const type = IMAGE_TYPES[extname(file).toLowerCase()];
	if (!type) {
		console.warn(`warning: not inlined, unknown image type — ${src}`);
		return null;
	}
	try {
		return `data:${type};base64,${readFileSync(file).toString("base64")}`;
	} catch {
		console.warn(`warning: not inlined, cannot read — ${src}`);
		return null;
	}
};

// html:false means every <img> here came from markdown image syntax or the
// sized <img> that images.js turns into the same image token, so the tag is
// markdown-it's own output: attributes are escaped and quoted, and a
// data: URI never contains a quote to close one early.
// All three quoting forms: markdown-it always emits src="…", but a notebook's
// text/html output is written by whatever produced it, and a single-quoted or
// bare src would otherwise survive as a relative path — which breaks the
// one-file promise the moment the export is moved or sent.
// Rewritten per <img> tag rather than per "src=" substring: the old pattern
// matched the src inside data-src and inlined THAT, leaving the real one
// relative. srcset is handled too — the browser may prefer a candidate there
// over src, and either way an un-inlined candidate is a local-file dependency
// in a file that claims to be self-contained.
// One thing this no longer reaches: an <img> inside a notebook's text/html
// output, which is base64 at this point and only becomes markup in the
// reader's browser. Those are data: URIs in practice (a matplotlib figure
// arrives as image/png, not as a path); a relative one would stay relative.
const SRC_ATTR = /(^|[\s"'])src\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i;
const SRCSET_ATTR = /(^|[\s"'])srcset\s*=\s*(?:"([^"]*)"|'([^']*)')/i;
html = html.replace(/<img\b(?:"[^"]*"|'[^']*'|[^>"'])*>/gi, (tag) => {
	let out = tag.replace(SRC_ATTR, (m, lead, dq, sq, bare) => {
		const src = dq !== undefined ? dq : sq !== undefined ? sq : bare;
		const inlined = inlineImage(src);
		return inlined ? `${lead}src="${inlined}"` : m;
	});
	out = out.replace(SRCSET_ATTR, (m, lead, dq, sq) => {
		const list = dq !== undefined ? dq : sq;
		const rewritten = list
			.split(",")
			.map((candidate) => {
				const parts = candidate.trim().split(/\s+/);
				if (!parts[0]) return candidate.trim();
				const inlined = inlineImage(parts[0]);
				if (inlined) parts[0] = inlined;
				return parts.join(" ");
			})
			.join(", ");
		return `${lead}srcset="${rewritten}"`;
	});
	return out;
});

// ---------------------------------------------------------------------------
// Post-processing. content.js does these against a real DOM; string work is
// the honest equivalent for a build step, so each rule below is deliberately
// narrow about what it matches.
// ---------------------------------------------------------------------------

// Text of a heading, for the slug and the ToC label: tags dropped, entities
// resolved — the same string .textContent would have given.
//
// The <img> rule is load-bearing for parity. content.js de-fangs a remote
// image into <a> labelled `alt || src` *before* it reads textContent, so
// "## ![API](https://…)" slugs as "api" there. Dropping the tag outright
// would slug it "section" here and leave a blank ToC entry. A local image
// stays an <img> in content.js and contributes nothing — as here.
const textOf = (fragment) =>
	fragment
		.replace(/<img\b[^>]*>/g, (tag) => {
			const src = /\ssrc="([^"]*)"/.exec(tag);
			if (!src || !isRemote(src[1])) return "";
			const alt = /\salt="([^"]*)"/.exec(tag);
			return (alt && alt[1]) || src[1];
		})
		.replace(/<[^>]*>/g, "")
		.replace(/&lt;/g, "<")
		.replace(/&gt;/g, ">")
		.replace(/&quot;/g, '"')
		.replace(/&#39;/g, "'")
		.replace(/&amp;/g, "&");

// DUPLICATED from content.js — GitHub-style task lists. markdown-it core
// leaves "[ ]"/"[x]" as literal text. Anchored to the start of the item (or
// of its first paragraph, for loose lists), so a "[x]" mid-sentence is safe.
html = html.replace(
	/<li>(\s*(?:<p>)?)\[([ xX])\] /g,
	(_match, lead, mark) =>
		// No space after the checkbox: content.js slices "[x] " off the text
		// node and inserts the box directly before what is left, and
		// theme.css already carries the gap as a right margin.
		`<li class="task">${lead}<input type="checkbox" disabled${
			mark === " " ? "" : " checked"
		}>`
);

// DUPLICATED from content.js — the figure pass. A figure is an image alone
// in its own paragraph, with a link around it or without; anything else in
// there, including a bare word, makes it an inline image instead. Matched
// on markdown-it's own output, whose shape is known and whose attribute
// values have every > escaped — the same ground the task-list and heading
// passes above and below stand on.
html = html.replace(
	/<p>(\s*(?:<a\b[^>]*>\s*)?<img\b[^>]*>(?:\s*<\/a>)?\s*)<\/p>/g,
	'<p class="figure">$1</p>',
);

if (!IS_NOTEBOOK) {
	// DUPLICATED from content.js — the caption: a paragraph wholly in italics
	// right after a figure, or right after a top-level table as its source
	// note. markdown-it writes `*x*` as <em>x</em> and a trailing `\` as
	// <br>, so that is a paragraph of <em>s with nothing between them but
	// whitespace and <br>. The figure is matched up to its own </p> and no
	// further: a lazy [\s\S]*? would backtrack past it, and caption an
	// italic paragraph anywhere further down.
	const EM = String.raw`<em>(?:(?!<\/?em\b)[\s\S])*<\/em>`;
	const ITALIC = String.raw`(?:\s|<br>)*${EM}(?:\s|<br>|${EM})*`;
	html = html.replace(
		new RegExp(String.raw`(<p class="figure">(?:(?!<\/p>)[\s\S])*<\/p>\s*)<p>(${ITALIC})<\/p>`, "g"),
		'$1<p class="caption">$2</p>',
	);
	// Top-level tables only, as content.js reads main's own children: one in
	// a list item, a quote or a <details> keeps its note as body text. Those
	// are the only containers markdown-it and details.js put a table in, and
	// with html:false every such tag here is one they wrote.
	html = html.replace(
		new RegExp(String.raw`(<\/table>\s*)<p>(${ITALIC})<\/p>`, "g"),
		(match, gap, note, at) => {
			let depth = 0;
			for (const tag of html.slice(0, at).matchAll(/<(\/?)(?:blockquote|li|details)\b/g)) {
				depth += tag[1] ? -1 : 1;
			}
			return depth ? match : `${gap}<p class="caption">${note}</p>`;
		},
	);
	// DUPLICATED from content.js — each table in its panel. markdown-it emits
	// no nested tables, so the first </table> closes the one that opened. A
	// grid of images opens with <table class="grid">.
	html = html.replace(/<table[\s>][\s\S]*?<\/table>/g, '<div class="tablewrap">$&</div>');
}

// DUPLICATED from content.js — heading ids, same slug rules and same
// numeric de-duplication, so a link into the HTML matches a link into the
// extension's rendering of the same file.
const headings = [];
const used = new Set([...html.matchAll(/ id="([^"]*)"/g)].map((m) => m[1]));
html = html.replace(/<h([23])>([\s\S]*?)<\/h\1>/g, (_match, level, inner) => {
	const text = textOf(inner);
	const base =
		text
			.toLowerCase()
			.trim()
			.replace(/[^\w\s-]/g, "")
			.replace(/\s+/g, "-") || "section";
	let id = base;
	for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
	used.add(id);
	headings.push({ level, id, text });
	return `<h${level} id="${id}">${inner}</h${level}>`;
});

const escapeAttr = (value) => value.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
const escapeText = (value) =>
	value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// DUPLICATED from content.js — the rail earns its place at 3+ headings, and
// carries a synthetic "Overview" entry for the prose above the first h2.
const toc =
	headings.length >= 3
		? `<nav class="toc"><button type="button" class="toc-label">On this page</button><ul>` +
		  `<li class="h2"><a href="#">Overview</a></li>` +
		  headings
				.map(
					(h) =>
						`<li class="h${h.level}"><a href="#${escapeAttr(h.id)}">${escapeText(
							h.text
						)}</a></li>`
				)
				.join("") +
		  `</ul></nav>`
		: "";

// DUPLICATED from content.js — <h1> names the document, filename otherwise.
const h1 = /<h1>([\s\S]*?)<\/h1>/.exec(html);
const title = h1 ? textOf(h1[1]) : basename(input);

// ---------------------------------------------------------------------------
// Fonts, inlined. In the extension these are chrome-extension:// URLs from
// web_accessible_resources; standalone they have to travel inside the file,
// so each woff2 becomes a data: URI. That is what makes the output render
// the same on a machine that has never installed Inter. On a Mac the body
// is SF Pro, the OS's own, which never travels (and may not: its licence
// forbids embedding).
//
// DUPLICATED from content.js: the family/style/weight table and the
// symbols slice's unicode-range. The weight ranges and the range are
// load-bearing — see the comments there before touching either.
// ---------------------------------------------------------------------------
const dataUri = (file) =>
	`data:font/woff2;base64,${readFileSync(join(HERE, "fonts", file)).toString("base64")}`;

const face = ([family, style, weight, file, range]) =>
	`@font-face{font-family:${family};font-style:${style};font-weight:${weight};` +
	(range ? `unicode-range:${range};` : "") +
	`src:url("${dataUri(file)}") format("woff2");}`;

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

const FACES = [
	['"Inter"', "normal", "100 900", "inter-latin.woff2"],
	['"Inter"', "italic", "100 900", "inter-latin-italic.woff2"],
	['"DM Mono"', "normal", "400", "dm-mono-latin.woff2"],
	['"DM Mono"', "normal", "500 700", "dm-mono-latin-medium.woff2"],
	['"Geist Mono"', "normal", "100 900", "geist-mono-latin.woff2"],
	['"Inter"', "normal", "100 900", "inter-symbols.woff2", INTER_SYMBOLS],
];

// Every font file must be accounted for: a new slice added to fonts/ and
// wired into content.js but not into the table above would render here in a
// system fallback, quietly, and only on the glyphs it covers.
const known = new Set(FACES.map((f) => f[3]));
for (const file of readdirSync(join(HERE, "fonts"))) {
	if (file.endsWith(".woff2") && !known.has(file)) {
		console.warn(`warning: fonts/${file} is not inlined — add it to md2html.mjs`);
	}
}

const theme = readFileSync(join(HERE, "theme.css"), "utf8");
// Same order as the manifest: notebook.css states only the differences and
// relies on cascading over theme.css.
const notebookCss = IS_NOTEBOOK ? readFileSync(join(HERE, "notebook.css"), "utf8") : "";

// Only the families this file's CSS names travel with it. DM Mono is the
// JSON viewer's, which never comes through here; carrying it in every
// export would add ~40KB of base64 for nothing.
const fontCss = FACES.filter(([family]) => (theme + notebookCss).includes(family))
	.map(face)
	.join("\n");

// DUPLICATED from content.js — the scroll-spy, verbatim apart from reading
// the rail out of the document instead of building it and dropping the
// `signal` option on the listeners (that AbortSignal only serves the live
// refresh). Emitted only when there is a rail to drive.
// OMITTED from content.js: the live refresh — the content-script poll and
// worker.js. An export is a static file; there is nothing to watch.
const spyScript = toc
	? `
<script>
(() => {
	const list = document.querySelector(".toc ul");
	if (!list) return;
	const toc = document.querySelector(".toc");
	toc.querySelector(".toc-label").addEventListener("click", () =>
		list.scrollTo({ top: 0, behavior: "smooth" })
	);
	const links = [...list.querySelectorAll("a")];
	// DUPLICATED from content.js — quietLinks; the reasons are there. The
	// markup keeps its hrefs, so the rail still works with scripts off.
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
	// The same exclusion the ToC was built with. The links were chosen while
	// every output was still opaque base64; hydrate() has since inserted any
	// headings an output happened to print, and counting those here would
	// shift every index and light the wrong link.
	const headings = [...document.querySelectorAll("main.prose h2, main.prose h3")]
		.filter((h) => !h.closest(".output"));
	let ticking = false;
	let pinned = -1;
	let lastActive = -1;
	const reveal = (index) => {
		if (index === lastActive) return;
		lastActive = index;
		if (toc.matches(":hover")) return;
		const box = list.getBoundingClientRect();
		const rect = links[index].getBoundingClientRect();
		const top = box.top + 40;
		const bottom = box.bottom - 40;
		if (rect.top < top) list.scrollTop -= top - rect.top;
		else if (rect.bottom > bottom) list.scrollTop += rect.bottom - bottom;
	};
	const spy = () => {
		ticking = false;
		if (pinned >= 0) {
			links.forEach((link, i) => link.classList.toggle("active", i === pinned));
			lastActive = pinned;
			return;
		}
		let current = 0;
		const doc = document.documentElement;
		const bottom =
			doc.scrollHeight > window.innerHeight &&
			window.innerHeight + window.scrollY >= doc.scrollHeight - 2;
		// Inside a closed <details>: not visible, so no vote — at the
		// bottom too, where the last heading wins by position alone.
		const shown = (i) => headings[i].checkVisibility();
		if (bottom) {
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
	document.addEventListener("scroll", schedule, { passive: true });
	window.addEventListener("resize", schedule);
	document.addEventListener("toggle", schedule, { capture: true });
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
	const unpinOutsideToc = (event) => {
		if (!toc.contains(event.target)) unpin();
	};
	window.addEventListener("wheel", unpinOutsideToc, { passive: true });
	window.addEventListener("touchstart", unpinOutsideToc, { passive: true });
	window.addEventListener("mousedown", unpinOutsideToc);
	const scrollKeys = new Set(["ArrowUp","ArrowDown","PageUp","PageDown","Home","End"," "]);
	window.addEventListener("keydown", (event) => {
		if (scrollKeys.has(event.key)) unpin();
	});
	spy();
})();
</script>`
	: "";

// NOT duplicated, and that is the point: the exported page runs notebook.js's
// own hydrate() — the same function, serialised. An export has no extension
// behind it and no CSP, so it used to make do with a string-level clean, and
// four review passes each found a different way through that. Here the
// untrusted markup is parsed and allowlisted by the reader's own browser, so
// the export is guarded by exactly what the extension is guarded by.
// The whole file, not a hand-picked list of functions. Serialising them one
// by one meant every helper they closed over had to be remembered too, and
// the first helper added after that rule was written was promptly forgotten —
// the exported page threw "rowGroups is not defined" on its first copy click.
// notebook.js is a plain script that assigns one global, so the export can
// simply run it, and then calls it exactly as content.js does. There is now
// no list to keep in step: the export runs the same file the extension does.
// A "</script" anywhere in an inlined file would end the block early and put
// the rest of the file into the page as markup. It cannot today; fail loudly
// rather than silently write a broken page if that ever changes.
const inline = (file) => {
	const source = readFileSync(join(HERE, file), "utf8");
	if (/<\/script/i.test(source)) {
		console.error(`md2html: ${file} contains </script and cannot be inlined`);
		process.exit(1);
	}
	return `<script>\n${source}\n</script>\n`;
};
// image-viewer.js travels the same way, for the same reason: the export
// opens an image with the extension's own file. Only where there can be an
// image — a notebook's are decoded in the page, so there always can.
const VIEWER = IS_NOTEBOOK || html.includes("<img");
// code-wrap.js travels the same way, wherever there is a code block. Not in
// a notebook, which the extension does not give it either.
const WRAP = !IS_NOTEBOOK && html.includes("<pre");
// mermaid.js travels the same way, with Mermaid's own bundle, and only with
// a diagram to draw: the bundle is 5.5 MB. The extension injects the bundle
// when a page asks; here it is simply already in the page. Drawn after the
// copy buttons, which give each fence the panel the diagram takes over.
// A fence in a notebook's markdown cell is in `html` as markup like any
// other; one in an output is base64 here, and mermaid.js skips outputs.
// OMITTED from content.js: the page CSP, the backstop that refuses a url()
// which reached a diagram's CSS past mermaid.js's own guard. An export has
// none, as it keeps remote images (see the <img> rewrite above): it is the
// author's own document. That guard, the SECURE list, still applies.
const DIAGRAMS = html.includes('<code class="language-mermaid">');
const inlineScript =
	(IS_NOTEBOOK ? inline("notebook.js") : "") +
	(VIEWER ? inline("image-viewer.js") : "") +
	(WRAP ? inline("code-wrap.js") : "") +
	(DIAGRAMS ? inline("mermaid.min.js") + inline("mermaid.js") : "");
const hydrateScript = IS_NOTEBOOK ? "\twindow.notebookRender.hydrate(main);\n" : "";
const viewerScript = VIEWER ? "\twindow.imageViewer(main);\n" : "";
const wrapScript = WRAP ? "\twindow.codeWrap(main);\n" : "";
const diagramScript = DIAGRAMS ? "\twindow.mermaidDiagrams(main, { load: () => Promise.resolve(window.mermaid) });\n" : "";

// DUPLICATED from content.js — the copy button on fenced blocks, verbatim.
// Client-side because the export builds its HTML as a string, and the
// button is only worth having where script runs to serve it anyway.
const copyScript = `${inlineScript}
<script>
(() => {
	const main = document.querySelector("main.prose");
	const COPY_ICON =
		'<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5.5" y="5.5" width="8" height="8" rx="1.5"/><path d="M10.5 5.5V3.5a1 1 0 0 0-1-1h-6a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2"/></svg>';
	const DONE_ICON =
		'<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8.5l3.2 3.2L13 4.5"/></svg>';
	// DUPLICATED from content.js — buttons are added rather than emitted by
	// notebook.js, so nothing has to survive the extension's allowlist.
	if (main.classList.contains("nb")) {
${hydrateScript}		const add = (host, cls, label, title) => {
			const button = document.createElement("button");
			button.type = "button";
			button.className = cls;
			button.setAttribute("aria-label", label);
			button.title = title;
			button.innerHTML = COPY_ICON;
			host.prepend(button);
		};
		for (const block of main.querySelectorAll(".codeblock")) add(block, "copy", "Copy code", "Copy");
		for (const box of main.querySelectorAll(".output.copyable")) add(box, "copy out", "Copy result", "Copy result");
		// DUPLICATED from content.js pinHeaders() — notebook.css sets
		// position:sticky on header cells but supplies no top offset;
		// without it an exported header scrolls away, and a MultiIndex head
		// has no per-row offset, so its two rows would overlap.
		const pin = () => {
			// One walk per table in drawing order — see content.js pinHeaders().
			for (const table of main.querySelectorAll(".out-html table")) {
				let top = 0;
				for (const section of window.notebookRender.rowSections(table)) {
					if (section.tagName === "THEAD") {
						for (const row of section.rows) {
							for (const cell of row.cells) cell.style.top = top + "px";
							top += row.getBoundingClientRect().height;
						}
					} else if (section.tagName === "TBODY") {
						for (const row of section.rows) row.style.scrollMarginTop = top + "px";
					}
				}
			}
		};
		pin();
		addEventListener("resize", pin);
		if (document.fonts && document.fonts.ready) document.fonts.ready.then(pin);
	}

	// Markdown only: a notebook's <pre> blocks are either already inside a
	// .codeblock or are deliberately bare output, and wrapping those would
	// turn every printed result into an input panel.
	if (!main.classList.contains("nb")) {
		for (const pre of main.querySelectorAll("pre")) {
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
		// DUPLICATED from content.js — a canvas that opens its list item.
		for (const canvas of main.querySelectorAll("li > .codeblock, li > .tablewrap")) {
			let lead = true;
			for (let node = canvas.previousSibling; node && lead; node = node.previousSibling) {
				if (node.nodeType === 1 || (node.nodeType === 3 && node.textContent.trim())) lead = false;
			}
			canvas.classList.toggle("lead", lead);
		}
	}
	main.addEventListener("click", (event) => {
		const button = event.target.closest("button.copy");
		if (!button) return;
		let text;
		if (button.classList.contains("out")) {
			// Every result in the cell, in document order — a cell can print
			// a table and then a summary line, or two frames, and copying only
			// the first reported success while dropping the rest. A table
			// becomes tab-separated rows via the shared grid serialiser, which
			// is what pastes into a spreadsheet; a stream keeps its own text.
			text = [...button.parentElement.querySelectorAll("table, pre")]
				.filter((el) => !el.parentElement.closest("table, pre"))
				.map((el) =>
					el.tagName === "TABLE"
						? window.notebookRender.tableToTsv(el)
						: el.textContent.replace(/\\n$/, "")
				)
				.join("\\n");
		} else {
			const pre = button.parentElement.querySelector("pre");
			text = pre.textContent.replace(/\\n$/, "");
		}
		navigator.clipboard.writeText(text).then(
			() => flash(button, "done", "Copied"),
			() => flash(button, "failed", "Copy failed")
		);
	});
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
${wrapScript}${diagramScript}${viewerScript}})();
</script>`;

// data-theme="light": an export is light wherever it is opened. theme.css
// would otherwise follow the reader's OS, with no button here to change it
// and diagrams drawn for the light canvas.
const page = `<!doctype html>
<html lang="en" data-theme="light">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeText(title)}</title>
<script>
// DUPLICATED from content.js — SF Pro or Inter, for the tracking; the
// reasons are there. In <head>, so it is settled before the first paint.
(() => {
	const ctx = document.createElement("canvas").getContext("2d");
	const width = (font) => {
		ctx.font = "40px " + font;
		return ctx.measureText("abcdefghijklmnopqrstuvwxyz ABCDEFG").width;
	};
	if (width("-apple-system, BlinkMacSystemFont, monospace") !== width("monospace")) {
		document.documentElement.dataset.sf = "";
	}
})();
</script>
<style>
${fontCss}
</style>
<style>
${theme}
</style>${
	notebookCss
		? `
<style>
${notebookCss}
</style>`
		: ""
}
</head>
<body>
<main class="prose${IS_NOTEBOOK ? " nb" : ""}">
${
	IS_NOTEBOOK
		? '<noscript><p class="out-note">Cell output needs JavaScript in this file: each ' +
			"result is decoded and checked by your browser rather than trusted as " +
			"markup. Prose and code read fine without it.</p></noscript>\n"
		: ""
}${html}</main>
${toc}${copyScript}${spyScript}
</body>
</html>
`;

try {
	writeFileSync(output, page);
} catch (error) {
	const why = error.code === "ENOENT" ? "no such directory" : error.message;
	console.error(`cannot write ${output}: ${why}`);
	process.exit(1);
}
const kb = Math.round(Buffer.byteLength(page) / 1024);
console.log(`${output}  (${kb} KB, ${headings.length} headings${toc ? "" : ", no ToC"})`);
