// DUPLICATED: synced from local-viewer/marks.js by sync-marks.sh.
// Do not edit here: edit it there and re-run the script.

// Highlights and notes in a Markdown document, for the reader alone. The
// file is never written: the viewer only reads, the editor beside it may
// hold unsaved changes, and these specs get published, so a private mark
// in the source would ship with it. Marks live in chrome.storage.local,
// one key per file (its URL without the fragment), and leave as Markdown
// through the copy button. Marker mode was chosen with a prototype of four
// ways to start a highlight, over a popup on the selection of the kind
// Outlook.com shows, which covers the next line while you read.
//
// Making one: a pen button by the theme button, or M, turns on marker mode,
// in which every selection becomes a highlight; H highlights the current
// selection once without it. A highlight snaps to whole words and stays in
// the block (paragraph, item, cell) the selection began in, not counting a
// list nested in it, so a quote never glues two together.
//
// Working with one: a click selects it, drawn with a ring, and shows its
// card in the margin: the note as text, and Delete, Copy and Note. Backspace
// or Delete removes it, with an Undo (and Cmd/Ctrl+Z) for a few seconds,
// and Cmd/Ctrl+Z straight after making one takes it back;
// Enter, a click on the note, a second click on the highlight, or simply
// typing edits the note, which saves as you type; Escape, Cmd/Ctrl+Enter or
// a click elsewhere closes the card. Chosen with a prototype of four ways
// (prototype/highlight-actions): over a card that opens straight into the
// note, where Backspace can only edit it; a selection with no card, where a
// note is out of sight; and a toolbar above the passage, which covers the
// line before it.
//
// Painting: the CSS Custom Highlight API, so the rendered DOM is never
// touched and nothing content.js builds has to know. A live re-render
// replaces <main>; each mark is found again by its quote, with the words
// either side, then its old position, to choose between repeats. One that
// is no longer there stays stored, with a hollow tick that opens its card,
// and is listed at the end of the export: never silently dropped.
//
// Saving: each change (add, remove, set a note, undo a removal; marks-store.js) is sent to
// worker.js, which applies it to the list as stored, one at a time per
// file, so two tabs never write over each other and a note sent as the tab
// closes is still written. The change shows here at once, and is undone if
// the worker could not write it.
//
// Finding them: a tick per highlight on the window's right edge, and [ / ]
// to step through them in order, each landing as a click does. Steps do
// not wrap: at either end the counter says so, where a jump back to the top
// read as a glitch.
(() => {
	// Loaded before content.js, so <main> is not built yet: the observer at
	// the end paints once it is, and again after every re-render.
	if (!window.CSS || !CSS.highlights || !self.marksStore) return;
	const store = typeof chrome !== "undefined" && chrome.storage ? chrome.storage.local : null;
	if (!store) return;
	const { normal, apply } = self.marksStore;
	// What differs where this runs. In the viewer nothing is set, and every
	// default below is the viewer's. The Marker extension carries a copy of
	// this file for web pages (its sync-marks.sh) and sets self.marksHost
	// first, in its host.js: the whole page as the root, an address as the
	// key, its own layer for the controls.
	const host = self.marksHost || {};
	const keyOf = host.key || self.marksStore.key;
	let KEY = keyOf(location.href);
	const send = host.send || ((op) => chrome.runtime.sendMessage({ type: "marks", op }));
	// "No longer in the file", or on the page.
	const WHERE = host.where || "in the file";

	let marks = []; // as stored (marks-store.js), plus changes still on their way
	const live = new Map(); // uid → Range, for the marks found in this render
	const byUid = (uid) => marks.find((m) => m.uid === uid);
	const main = host.root || (() => document.querySelector("main.prose"));
	const clip = (text, n) => (text.length > n ? text.slice(0, n - 1) + "…" : text);

	// ---------------------------------------------------------- Text
	// The text a reader sees in <main>, as one string over its text nodes.
	// Controls the viewer adds are not text: a copy button's label or a
	// diagram's SVG labels would otherwise land inside a quote.
	// Nor is a drawn diagram's source, which stays in the page hidden.
	const SKIP = "button, .copy, svg, .toc, script, style, .marks-ui, .diagram > pre" + (host.skip ? ", " + host.skip : "");
	const textNodes = () => {
		const root = main();
		if (!root) return [];
		const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
			acceptNode: (n) => (n.parentElement.closest(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
		});
		const out = [];
		let base = 0;
		for (let n; (n = walker.nextNode()); ) {
			out.push({ node: n, base });
			base += n.data.length;
		}
		return out;
	};
	const joined = (nodes) => nodes.map((x) => x.node.data).join("");
	const offsetsOf = (range, nodes) => {
		let start = -1, end = -1;
		for (const { node, base } of nodes) {
			if (!range.intersectsNode(node)) continue;
			const s = base + (node === range.startContainer ? range.startOffset : 0);
			const e = base + (node === range.endContainer ? range.endOffset : node.data.length);
			if (start < 0) start = s;
			end = e;
		}
		return start < 0 || end <= start ? null : { start, end };
	};
	const rangeAt = (start, end, nodes) => {
		const r = document.createRange();
		let started = false;
		for (const { node, base } of nodes) {
			const len = node.data.length;
			if (!started && start < base + len) { r.setStart(node, start - base); started = true; }
			if (started && end <= base + len) { r.setEnd(node, end - base); return r; }
		}
		return null;
	};
	// Every exact occurrence of the quote, scored by how many characters of
	// the stored context still adjoin it on each side, so a passage whose
	// neighbourhood changed by a letter still beats an unrelated repeat;
	// between equals, the one nearest where the mark was made. The quote
	// itself must match exactly: a passage that was reworded is reported as
	// gone rather than guessed at.
	const agree = (a, b, fromEnd) => {
		let n = 0;
		const len = Math.min(a.length, b.length);
		while (n < len && (fromEnd ? a[a.length - 1 - n] === b[b.length - 1 - n] : a[n] === b[n])) n++;
		return n;
	};
	const find = (m, text) => {
		let best = -1, bestScore = -1, bestGap = Infinity;
		for (let i = text.indexOf(m.quote); i >= 0; i = text.indexOf(m.quote, i + 1)) {
			const before = text.slice(Math.max(0, i - m.prefix.length), i);
			const after = text.slice(i + m.quote.length, i + m.quote.length + m.suffix.length);
			const score = agree(before, m.prefix, true) + agree(after, m.suffix, false);
			const gap = Math.abs(i - m.start);
			if (score > bestScore || (score === bestScore && gap < bestGap)) { best = i; bestScore = score; bestGap = gap; }
		}
		return best;
	};

	// ---------------------------------------------------------- Paint
	let focused = null; // uid of the highlight [ or ] last landed on
	// Where the last selected highlight starts, kept once its card closes
	// or it is deleted, so ] and [ go on from there: from the window's top
	// instead, they landed on it again. Let go of, as focus is, once it is
	// scrolled away from, and at a re-render, which replaces its text.
	// A Range is live, and moves to the body when the text under it is
	// replaced, so the text node it began in is kept too.
	let place = null, placeNode = null;
	const placeGone = () => !main() || !main().contains(placeNode);
	// Both at once, so a replaced document is not kept alive by its node.
	const dropPlace = () => { place = placeNode = null; };
	// What the ranges were found for: marks are looked for again only when
	// the document was re-rendered or a mark came or went, not for a note;
	// and nothing is redrawn for a list that changed nothing drawn, as the
	// echo of this tab's own write.
	let found = null, drawn = null;
	const paint = (rendered = false) => {
		const anchors = JSON.stringify(marks.map((m) => [m.uid, m.quote, m.prefix, m.suffix, m.start]));
		const view = anchors + marks.map((m) => (noteOf(m).trim() ? 1 : 0)).join("");
		if (!rendered && view === drawn) return;
		drawn = view;
		// Not for every change to the body (the image viewer adds its
		// dialog there), only once its text is gone.
		if (place && placeGone()) dropPlace();
		if (rendered || anchors !== found) {
			found = anchors;
			live.clear();
			// No walk over a long document for a reader who has no marks in it.
			if (marks.length) {
				const nodes = textNodes(), text = joined(nodes);
				for (const m of marks) {
					const at = find(m, text);
					const r = at < 0 ? null : rangeAt(at, at + m.quote.length, nodes);
					if (r) live.set(m.uid, r);
				}
			}
		}
		if (focused && !live.has(focused)) focused = null;
		// A card opened from a hollow tick whose passage is back: selected,
		// as one opened on it would be.
		if (openMark && live.has(openMark.uid)) {
			cardLive = true;
			focused = openMark.uid;
		}
		renderTicks();
		paintFills();
		if (rendered) closeOutOfSight();
		copyButton.hidden = !marks.length;
	};
	// Words typed and not yet written count as the mark's note.
	const noteOf = (m) => (unsaved.has(m.uid) ? unsaved.get(m.uid) : m.note);
	// The focused highlight is painted instead of the plain fill, not over
	// it: stacked, the two darkened dark mode's to 4.7:1 against its text.
	// The ticks take the same two states.
	const paintFills = () => {
		const ranges = (keep) => [...live].filter(([uid]) => keep(uid)).map(([, r]) => r);
		const noted = new Set(marks.filter((m) => noteOf(m).trim()).map((m) => m.uid));
		CSS.highlights.set("lv-mark", new Highlight(...ranges((uid) => uid !== focused)));
		const current = new Highlight(...ranges((uid) => uid === focused));
		current.priority = 1;
		CSS.highlights.set("lv-mark-current", current);
		CSS.highlights.set("lv-mark-noted", new Highlight(...ranges((uid) => noted.has(uid))));
		for (const t of ticks.querySelectorAll(".marks-tick:not(.gone)")) {
			t.classList.toggle("noted", noted.has(t.dataset.uid));
			t.classList.toggle("current", t.dataset.uid === focused);
		}
		drawRing();
	};
	// The selected highlight, the one whose card is showing, is ringed: a
	// fill a shade stronger alone did not tell it from the rest. A box per
	// line it runs over, the pieces of one line (bold, a code span) joined.
	// Clipped as the text is: in a code block or wide table scrolled
	// sideways, the part out of its box is not ringed.
	const drawRing = () => {
		const r = openMark && live.get(openMark.uid);
		const lines = [];
		let clip = { left: -Infinity, top: -Infinity, right: Infinity, bottom: Infinity };
		for (let e = r && r.startContainer.parentElement; e && e !== document.body; e = e.parentElement) {
			const css = getComputedStyle(e);
			if (css.overflowX === "visible" && css.overflowY === "visible") continue;
			const c = e.getBoundingClientRect();
			clip = { left: Math.max(clip.left, c.left), top: Math.max(clip.top, c.top), right: Math.min(clip.right, c.right), bottom: Math.min(clip.bottom, c.bottom) };
		}
		for (const whole of r ? r.getClientRects() : []) {
			const b = { left: Math.max(whole.left, clip.left), right: Math.min(whole.right, clip.right), top: whole.top, bottom: whole.bottom, height: whole.height };
			b.width = b.right - b.left;
			if (b.width <= 0 || whole.bottom <= clip.top || whole.top >= clip.bottom) continue;
			const line = lines.find((l) => Math.abs(l.top - b.top) < b.height / 2);
			if (!line) lines.push({ left: b.left, right: b.right, top: b.top, bottom: b.bottom });
			else Object.assign(line, { left: Math.min(line.left, b.left), right: Math.max(line.right, b.right), top: Math.min(line.top, b.top), bottom: Math.max(line.bottom, b.bottom) });
		}
		if (openMark && !card.hidden) layoutCard();
		ring.replaceChildren(...lines.map((l) => {
			const box = el("div", "marks-ring");
			box.style.left = l.left + scrollX + "px";
			box.style.top = l.top + scrollY + "px";
			box.style.width = l.right - l.left + "px";
			box.style.height = l.bottom - l.top + "px";
			return box;
		}));
	};

	// ---------------------------------------------------------- Storage
	// This tab's marks are always the list last known stored, with the
	// changes still on their way applied over it: so a change that fails is
	// dropped alone, without restoring or losing any other, and a list read
	// from storage mid-flight still shows them.
	let confirmed = [];
	const outstanding = [];
	// The highlight made last in this tab, by uid, while making it is still
	// the last thing done to the marks: what Cmd/Ctrl+Z takes back. Any
	// other change (a removal, a note, an Undo) lets go of it.
	let lastMade = null;
	// An open card stays bound to its mark by uid: with no words of its own
	// unwritten, it shows the note as it now stands. A mark removed
	// elsewhere shuts it.
	const rebuild = () => {
		marks = outstanding.reduce(apply, confirmed);
		if (openMark) {
			const m = byUid(openMark.uid);
			if (!m) {
				// Kept aside: an Undo whose add failed offers them again.
				if (unsaved.has(openMark.uid)) dropped.set(openMark.uid, unsaved.get(openMark.uid));
				unsaved.delete(openMark.uid);
				closeNote(false);
			} else {
				openMark = m;
				if (!unsaved.has(m.uid) && area.value !== m.note) area.value = m.note;
				if (cardMode === "view") {
					showNote();
					layoutCard();
				}
			}
		}
		paint();
	};
	// The one way a stored list comes in: read from storage, never taken
	// from a worker's answer or a change event, and a read that lands after
	// one started later is dropped, so no snapshot can roll back a newer
	// one. finish runs once the read has landed, before the redraw: a
	// written change leaves outstanding only then, so it never blinks out
	// between its answer and the read.
	// A read reflects every change answered before it began, so each of
	// those leaves outstanding as it lands, not only the one that asked:
	// an Undo's add, read first, cannot be masked by the remove before it,
	// still waiting on its own, older read.
	let reads = 0, landed = 0;
	const retire = (op) => {
		const i = outstanding.indexOf(op);
		if (i >= 0) outstanding.splice(i, 1);
	};
	const reread = (finish) => {
		// The key as it was when the read began: one that lands after a host
		// said the page moved on is another page's list, and is dropped.
		const n = ++reads, key = KEY;
		return store.get(key).then((items) => {
			if (n > landed && key === KEY) {
				landed = n;
				confirmed = normal(items && items[key]);
				for (const op of [...outstanding]) if (op.answered < n) retire(op);
			}
		}, () => {}).then(() => {
			if (finish) finish();
			rebuild();
		});
	};
	// Sent at once, inside the caller's event (the executor runs then), so a
	// change made as the page closes leaves before it does. Resolves false
	// if it was not written, as once the extension was reloaded under this
	// tab: the change is undone, so the page never shows a mark that will
	// not be there next time.
	const commit = (op) => {
		if (op.kind !== "add") lastMade = null;
		outstanding.push(op);
		rebuild();
		const done = () => retire(op);
		return new Promise((resolve) => resolve(send(op))).then(
			(list) => {
				if (!Array.isArray(list)) throw new Error("not written");
				op.answered = reads;
				return reread(done).then(() => true);
			},
		).catch((error) => {
			console.debug("local-viewer: highlights not saved —", String(error));
			say("Not saved: reload the page");
			done();
			rebuild();
			return false;
		});
	};
	// Another tab changed the file's marks, or this one's write echoes back.
	// The list is read afresh rather than taken from the event, so an echo
	// that arrives late cannot roll this tab back to an earlier state.
	if (chrome.storage.onChanged) {
		chrome.storage.onChanged.addListener((changes, area) => {
			if (area === "local" && KEY in changes) reread();
		});
	}

	// ---------------------------------------------------------- Make
	const BLOCK = "p, li, td, th, h1, h2, h3, h4, h5, h6, dt, dd, pre, figcaption, summary";
	const blockOf = (node) => node.parentElement && node.parentElement.closest(BLOCK);
	const selectionRange = () => {
		const sel = getSelection();
		if (!sel.rangeCount || sel.isCollapsed || !sel.toString().trim()) return null;
		const r = sel.getRangeAt(0);
		const root = main();
		return root && root.contains(r.commonAncestorContainer) ? r : null;
	};
	const create = () => {
		const r = selectionRange();
		if (!r) return;
		const sel = getSelection();
		const nodes = textNodes(), text = joined(nodes);
		const o = offsetsOf(r, nodes);
		// One block: the run of text the drag began in (its anchor; a range's
		// start is only its earlier end), and only that block's own text, so
		// a selection that runs on stops at the block's edge, whichever way
		// it ran, and an item's text never takes in the list nested under it.
		const anchor = sel.anchorNode;
		let at = nodes.findIndex((x) => x.node === anchor);
		if (at < 0 && anchor) {
			const child = anchor.childNodes && anchor.childNodes[sel.anchorOffset];
			at = nodes.findIndex((x) => (child ? child === x.node || child.contains(x.node) : anchor.contains(x.node)));
		}
		sel.removeAllRanges();
		if (!o) return;
		if (at >= 0) {
			const block = blockOf(nodes[at].node);
			let a = at, b = at;
			while (a > 0 && blockOf(nodes[a - 1].node) === block) a--;
			while (b < nodes.length - 1 && blockOf(nodes[b + 1].node) === block) b++;
			o.start = Math.max(o.start, nodes[a].base);
			o.end = Math.min(o.end, nodes[b].base + nodes[b].node.data.length);
		}
		while (o.start < o.end && /\s/.test(text[o.start])) o.start++;
		while (o.end > o.start && /\s/.test(text[o.end - 1])) o.end--;
		// Whole words, as an e-reader does: a quick drag that starts or ends
		// mid-word would otherwise keep "maining places across lan".
		// Within the text that reads as one line around each end: across
		// inline formatting (pre**fix** is one word), never across an image,
		// a break or a block edge, which side by side in the joined text
		// would look like one word.
		const word = /[\p{L}\p{N}'’_-]/u;
		const glued = (a, b) => {
			if (blockOf(a) !== blockOf(b)) return false;
			const between = document.createRange();
			between.setStart(a, a.data.length);
			between.setEnd(b, 0);
			return !between.cloneContents().querySelector("img, br, svg, input, button");
		};
		const runAt = (i) => nodes.findIndex((x) => i >= x.base && i < x.base + x.node.data.length);
		let first = runAt(o.start), last = runAt(o.end - 1);
		while (first > 0 && glued(nodes[first - 1].node, nodes[first].node)) first--;
		while (last >= 0 && last < nodes.length - 1 && glued(nodes[last].node, nodes[last + 1].node)) last++;
		const lo = first >= 0 ? nodes[first].base : 0;
		const hi = last >= 0 ? nodes[last].base + nodes[last].node.data.length : text.length;
		while (o.start > lo && word.test(text[o.start - 1]) && word.test(text[o.start])) o.start--;
		while (o.end < hi && word.test(text[o.end]) && word.test(text[o.end - 1])) o.end++;
		if (o.end <= o.start) return;
		// Not over another highlight: twins would paint as one, and Remove
		// would then seem to do nothing. Compared as ranges, which a diagram
		// drawn since the marks were found does not move, as it does offsets.
		const made = rangeAt(o.start, o.end, nodes);
		if (!made) return;
		for (const x of live.values()) {
			if (made.compareBoundaryPoints(Range.START_TO_END, x) > 0 && made.compareBoundaryPoints(Range.END_TO_START, x) < 0) {
				return say("Already highlighted");
			}
		}
		const mark = {
			quote: text.slice(o.start, o.end),
			prefix: text.slice(Math.max(0, o.start - 32), o.start),
			suffix: text.slice(o.end, o.end + 32),
			start: o.start,
			note: "",
			created: Date.now(),
		};
		const uid = self.marksStore.uid(mark);
		commit({ kind: "add", mark: { uid, ...mark } });
		lastMade = uid;
	};

	// ---------------------------------------------------------- UI
	// On <html>, outside the <body> every render replaces, so a note being
	// typed survives a save in the editor.
	const ui = document.createElement("div");
	ui.className = "marks-ui";
	document.documentElement.appendChild(ui);
	// Where the controls go: the element itself, or what a host puts in it
	// (a shadow root, so a web page's styles never reach them).
	const layer = host.layer ? host.layer(ui) : ui;
	const el = (tag, className, html) => {
		const e = document.createElement(tag);
		if (className) e.className = className;
		if (html) e.innerHTML = html;
		return e;
	};
	const svg = (paths, size = 16) =>
		`<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.8" ` +
		`stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
	const PEN = svg('<path d="m9 11-6 6v3h9l3-3"/><path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4"/>');
	const COPY = svg('<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>');
	const DONE = svg('<path d="M20 6 9 17l-5-5"/>');

	// The corner, left of the theme button: copy (only once there is
	// something to copy), then the pen.
	const corner = el("div", "marks-corner");
	const copyButton = el("button", "marks-button", COPY);
	copyButton.type = "button";
	copyButton.title = "Copy highlights as Markdown";
	copyButton.setAttribute("aria-label", "Copy highlights as Markdown");
	copyButton.hidden = true;
	const pen = el("button", "marks-button marks-pen", PEN);
	pen.type = "button";
	pen.title = "Marker (M)";
	pen.setAttribute("aria-label", "Marker");
	pen.setAttribute("aria-pressed", "false");
	corner.append(copyButton, pen);
	layer.append(corner);

	let marking = false;
	const setMarking = (on) => {
		marking = on;
		pen.setAttribute("aria-pressed", String(on));
		document.documentElement.classList.toggle("marking", on);
		if (host.marking) host.marking(on);
	};
	// A pointer click leaves no focus behind, or the button would show a
	// focus ring at the next key press; a keyboard press keeps it.
	pen.addEventListener("click", (event) => {
		closeNote();
		setMarking(!marking);
		if (event.detail) pen.blur();
	});
	copyButton.addEventListener("click", (event) => {
		closeNote();
		if (event.detail) copyButton.blur();
		navigator.clipboard.writeText(exportMarkdown()).then(() => flash(DONE, "Copied"), () => flash(COPY, "Copy failed"));
	});
	const flash = (icon, title) => {
		copyButton.innerHTML = icon;
		copyButton.title = title;
		clearTimeout(copyButton.timer);
		copyButton.timer = setTimeout(() => {
			copyButton.innerHTML = COPY;
			copyButton.title = "Copy highlights as Markdown";
		}, 1200);
	};

	// A word or two in the bottom right corner, for a moment.
	const counter = el("div", "marks-counter");
	counter.setAttribute("role", "status");
	layer.append(counter);
	const say = (text) => {
		counter.textContent = text;
		counter.classList.add("show");
		clearTimeout(counter.timer);
		counter.timer = setTimeout(() => counter.classList.remove("show"), 1400);
	};

	// In marker mode a finished selection becomes a highlight.
	document.addEventListener("mouseup", (event) => {
		if (!marking || event.button !== 0 || event.target.closest?.(".marks-ui")) return;
		setTimeout(create, 0);
	});

	// ---------------------------------------------------------- Note
	// A card for the selected highlight, in two states: reading, with the
	// note as text and the actions, where Backspace removes the highlight;
	// and editing, with the cursor in the note, where Backspace is the box's.
	const MAC = /Mac|iPhone|iPad/.test(navigator.platform);
	// The keys as icons, centred on the label by the row's flex: the ↵ and ⌫
	// characters come from a fallback font, which set them off the label's
	// middle.
	const ENTER = svg('<path d="M9 10 4 15l5 5"/><path d="M20 4v7a4 4 0 0 1-4 4H4"/>', 12);
	const BACK = svg('<path d="M10 5a2 2 0 0 0-1.34.52l-6.33 5.74a1 1 0 0 0 0 1.48l6.33 5.74A2 2 0 0 0 10 19h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2z"/><path d="m12 9 6 6"/><path d="m18 9-6 6"/>', 12);
	const button = (html, label, name = "") => {
		const b = el("button", "marks-text" + name, html);
		b.type = "button";
		if (label) b.setAttribute("aria-label", label);
		return b;
	};
	const ring = el("div");
	layer.append(ring);
	const card = el("div", "marks-note");
	card.hidden = true;
	const cardQuote = el("div", "marks-quote");
	const view = el("div", "marks-view");
	view.title = "Edit note (Enter)";
	const area = el("textarea");
	area.placeholder = "Note to self";
	area.rows = 3;
	area.setAttribute("aria-label", "Note");
	const row = el("div", "marks-row");
	const remove = button(`Delete<kbd>${BACK}</kbd>`, "Delete highlight", " marks-delete");
	const copyOne = button("Copy", "Copy highlight as Markdown", " marks-copy");
	const edit = button(`Note<kbd>${ENTER}</kbd>`, "Edit note", " marks-edit");
	const done = button(`Done<kbd>${MAC ? "⌘" : "Ctrl+"}${ENTER}</kbd>`, "", " marks-done");
	row.append(remove, copyOne, edit, done);
	card.append(cardQuote, view, area, row);
	layer.append(card);
	let openMark = null;
	let cardMode = "view";
	// Words typed in a card and not yet written, by uid: kept until a write
	// of those very words is answered, so a write that fails leaves them
	// here, in the box or for the card's next opening, to go again.
	const unsaved = new Map();
	const dropped = new Map(); // uid → words typed on a mark that went away
	const sending = new Map(); // uid → the words on their way, not to send twice
	const showNote = () => {
		const note = noteOf(openMark).trim();
		view.textContent = note || "Add a note…";
		view.classList.toggle("empty", !note);
	};
	const setMode = (mode) => {
		cardMode = mode;
		const reading = mode === "view";
		view.hidden = copyOne.hidden = edit.hidden = !reading;
		area.hidden = done.hidden = reading;
		remove.querySelector("kbd").hidden = !reading;
		if (reading) showNote();
		else {
			area.focus({ preventScroll: true });
			area.setSelectionRange(area.value.length, area.value.length);
		}
		// The box is taller than the note as text.
		layoutCard();
	};
	// Never over the highlight: in the margin beside it, right of the
	// widest thing on its row (a wide table or code block reaches past the
	// text column), where there is room; else under it, or over it when
	// there is no room under it, as a popover flips; for a mark no longer in
	// the file, in the bottom right corner by its hollow tick.
	const layoutCard = () => {
		const m = openMark;
		const width = document.documentElement.clientWidth;
		const r = live.get(m.uid);
		const rect = r && r.getBoundingClientRect();
		const root = main();
		let edge = root ? root.getBoundingClientRect().right : innerWidth;
		for (let e = r && r.startContainer.parentElement; e && root && root.contains(e) && e !== root; e = e.parentElement) {
			edge = Math.max(edge, e.getBoundingClientRect().right);
		}
		// Nor the passage itself, which a long unbroken word can carry out
		// past its block.
		if (rect) edge = Math.max(edge, rect.right);
		const x = edge + 24, w = card.offsetWidth, h = card.offsetHeight;
		let left, top;
		if (!rect) [left, top] = [width - w - 32, innerHeight - h - 24];
		// Beside it, kept in the window when its first line is above it.
		else if (x + w + 16 <= width) [left, top] = [x, Math.max(8, Math.min(rect.top - 8, innerHeight - h - 8))];
		else {
			left = Math.max(8, Math.min(rect.left, width - w - 8));
			top = rect.bottom + h + 8 > innerHeight && rect.top - h - 8 >= 0 ? rect.top - h - 8 : rect.bottom + 8;
		}
		card.style.left = left + scrollX + "px";
		card.style.top = top + scrollY + "px";
	};
	// The mark as it now stands: a tick's, made at its last drawing, may
	// carry a note changed since.
	let cardLive = false; // the card was opened on a passage in the page
	const openNote = (stale, mode = "view") => {
		closeNote();
		const m = byUid(stale.uid) || stale;
		openMark = m;
		const r = live.get(m.uid);
		cardLive = !!r;
		if (r) {
			focused = m.uid;
			place = r.cloneRange();
			place.collapse(true);
			placeNode = r.startContainer;
		}
		cardQuote.textContent = clip(m.quote, 140);
		area.value = noteOf(m);
		card.hidden = false;
		setMode(mode);
		paintFills();
	};
	let typing = 0;
	// Writes the open card's words, if it holds any not yet written and not
	// already on their way. A card closed untouched writes nothing.
	const flush = () => {
		clearTimeout(typing);
		if (!openMark) return;
		const id = openMark.uid, note = unsaved.get(id);
		if (note === undefined || sending.get(id) === note) return;
		sending.set(id, note);
		commit({ kind: "note", uid: id, note }).then((ok) => {
			if (sending.get(id) === note) sending.delete(id);
			if (ok && unsaved.get(id) === note) unsaved.delete(id);
		});
	};
	// Closing lets go of the highlight too, so nothing stays drawn as
	// selected with no card to say why.
	const closeNote = (save = true) => {
		if (!openMark) return;
		if (save) flush();
		clearTimeout(typing);
		card.hidden = true;
		if (focused === openMark.uid) focused = null;
		openMark = null;
		paintFills();
	};
	area.addEventListener("input", () => {
		if (!openMark) return;
		const was = !!noteOf(openMark).trim();
		unsaved.set(openMark.uid, area.value);
		// Only crossing between empty and not changes anything drawn.
		if (was !== !!area.value.trim()) paintFills();
		clearTimeout(typing);
		typing = setTimeout(flush, 300);
	});
	// From the box or any button.
	card.addEventListener("keydown", (event) => {
		if (event.key === "Escape" || (event.key === "Enter" && (event.metaKey || event.ctrlKey))) {
			event.preventDefault();
			event.stopPropagation();
			closeNote();
		}
	});
	view.addEventListener("click", () => setMode("edit"));
	edit.addEventListener("click", () => setMode("edit"));
	done.addEventListener("click", () => closeNote());
	remove.addEventListener("click", () => removeMark(openMark.uid));
	// One highlight's entry, as the export writes it.
	copyOne.addEventListener("click", (event) => {
		if (event.detail) copyOne.blur();
		const said = (text) => {
			copyOne.textContent = text;
			clearTimeout(copyOne.timer);
			copyOne.timer = setTimeout(() => (copyOne.textContent = "Copy"), 1200);
		};
		navigator.clipboard.writeText(entryOf(openMark).join("\n") + "\n").then(() => said("Copied"), () => said("Copy failed"));
	});
	// Leaving the tab or the page within the save delay keeps the last words:
	// the change is handed to the worker before the page goes.
	document.addEventListener("visibilitychange", () => { if (document.hidden) flush(); });
	addEventListener("pagehide", flush);

	// Removing one is a key away, so it can be taken back: for a few
	// seconds, Undo or Cmd/Ctrl+Z adds the same mark again, with its note
	// and any words not yet written. Its uid comes from where it is, so it
	// is the same highlight, and a remove that failed leaves no twin.
	const toast = el("div", "marks-toast");
	toast.hidden = true;
	toast.setAttribute("role", "status");
	const undoButton = button(`Undo<kbd>${MAC ? "⌘Z" : "Ctrl+Z"}</kbd>`, "", " marks-undo");
	const toastLabel = el("span", "", "Highlight deleted");
	toast.append(toastLabel, undoButton);
	layer.append(toast);
	// What the Undo would bring back: one highlight, or every highlight of
	// the page removed together (removeAll), never both.
	let removed = null, removedAll = null;
	const hideToast = () => {
		clearTimeout(toast.timer);
		toast.hidden = true;
		removed = removedAll = null;
	};
	const showToast = (gone, all = null) => {
		removed = gone;
		removedAll = all;
		toastLabel.textContent = all ? `${all.length} highlight${all.length === 1 ? "" : "s"} deleted` : "Highlight deleted";
		toast.hidden = false;
		clearTimeout(toast.timer);
		toast.timer = setTimeout(hideToast, 10000);
	};
	// Words not yet written stay unsaved until the removal is: one that
	// fails leaves the highlight, and its draft, as they were.
	const removeMark = (uid) => {
		const m = byUid(uid);
		if (!m) return;
		const gone = { ...m, note: noteOf(m) };
		closeNote(false);
		showToast(gone);
		commit({ kind: "remove", uid }).then((ok) => {
			if (ok && !byUid(uid)) unsaved.delete(uid);
			if (!ok && removed === gone) hideToast();
		});
	};
	// Every highlight of the page at once, for a host that has somewhere to
	// ask for it (Marker: its button's menu). One removal each, as a single
	// one is written, and one Undo for the lot: each goes back as a single
	// one does, with its note and any words not yet written.
	const removeAll = () => {
		closeNote();
		if (!marks.length) return say("No highlights here");
		const gone = marks.map((m) => ({ ...m, note: noteOf(m) }));
		showToast(null, gone);
		for (const { uid } of gone) {
			commit({ kind: "remove", uid }).then((ok) => {
				if (ok && !byUid(uid)) unsaved.delete(uid);
			});
		}
	};
	// Not one that another highlight now lies over (again): Undo never
	// makes a second highlight over a first.
	const undoAll = () => {
		const gone = removedAll;
		hideToast();
		for (const m of gone) {
			const there = again(m);
			if (there !== false) commit({ kind: "restore", mark: m, onto: there ? there.uid : m.uid });
		}
		return true;
	};
	// Shown again where it came back, any fold around it opened and
	// scrolled to if the reader has moved on, so its card is never out of
	// sight. An add that fails offers the Undo again.
	// The same words highlighted again where the deleted one was, here or
	// in another tab: under its uid, or another if the text around it has
	// changed since it was made.
	// Another highlight over some of its words is false: Undo would make a
	// second highlight over the first, which create() never allows.
	const again = (m) => {
		const found = byUid(m.uid);
		if (found) return found;
		if (!live.size) return null;
		const nodes = textNodes(), at = find(m, joined(nodes));
		const r = at < 0 ? null : rangeAt(at, at + m.quote.length, nodes);
		if (!r) return null;
		for (const [id, x] of live) {
			const other = byUid(id);
			if (other && r.compareBoundaryPoints(Range.START_TO_END, x) > 0 && r.compareBoundaryPoints(Range.END_TO_START, x) < 0) return other.quote === m.quote ? other : false;
		}
		return null;
	};
	// The worker decides (marks-store.js, restore), against the list as
	// stored: back in, or its note onto the mark already there. A draft is
	// let go of only once its very words are stored. A write that fails
	// offers the Undo again, with any words typed on the card it opened.
	const undo = () => {
		if (removedAll) return undoAll();
		if (!removed) return false;
		const m = removed;
		const there = again(m);
		if (there === false) {
			say("Another highlight is there now");
			return true;
		}
		hideToast();
		const target = there ? there.uid : m.uid;
		commit({ kind: "restore", mark: m, onto: target }).then((ok) => {
			if (!ok) {
				if (byUid(target) || removed) return;
				const typed = dropped.get(m.uid);
				dropped.delete(m.uid);
				return showToast(typed === undefined ? m : { ...m, note: typed });
			}
			const stored = confirmed.find((x) => x.uid === target);
			if (stored && stored.note === m.note && unsaved.get(target) === m.note) unsaved.delete(target);
		});
		const back = byUid(target);
		const r = back && live.get(back.uid);
		if (r) reveal(r);
		if (back) openNote(back);
		return true;
	};
	undoButton.addEventListener("click", undo);
	// Cmd/Ctrl+Z with no removal to take back: the highlight just made goes,
	// a stray drag in marker mode being the likeliest slip. Only while it
	// can be seen (scrolled off or folded away, the key does nothing: no key
	// removes a highlight out of sight), and as a removal like any other, so
	// the Undo is offered and a second Cmd/Ctrl+Z puts it back.
	const unmake = () => {
		const m = lastMade && byUid(lastMade);
		const r = m && live.get(m.uid);
		if (!r) return false;
		const b = r.getBoundingClientRect();
		if (b.bottom <= 0 || b.top >= innerHeight || b.right <= 0 || b.left >= innerWidth) return false;
		removeMark(m.uid);
		return true;
	};

	// The highlight under a point, if any.
	const markAt = (x, y) => {
		const pos = document.caretPositionFromPoint && document.caretPositionFromPoint(x, y);
		if (!pos) return null;
		for (const [id, r] of live) {
			try {
				if (r.isPointInRange(pos.offsetNode, pos.offset) && !(pos.offsetNode === r.endContainer && pos.offset === r.endOffset)) {
					return byUid(id);
				}
			} catch {}
		}
		return null;
	};
	// A plain click on highlighted text selects it and shows its card; on
	// the one already selected, or a double-click, it edits the note. A
	// click elsewhere closes the card. A click that ends a drag, or lands on
	// a link, a summary or a button, does what it always did; a highlight
	// there opens from its tick instead. The pen, the copy button and the
	// ticks close a card themselves.
	document.addEventListener("click", (event) => {
		if (event.target.closest(".marks-ui")) return;
		const m = event.target.closest("a, summary, button, input") ? null : markAt(event.clientX, event.clientY);
		if (m && openMark && m.uid === openMark.uid && (getSelection().isCollapsed || event.detail > 1)) {
			// The double-click's word selection is not wanted.
			if (event.detail > 1) getSelection().removeAllRanges();
			// While editing too: the click took the box's focus.
			setMode("edit");
			return;
		}
		closeNote();
		if (m && getSelection().isCollapsed) openNote(m);
	});
	let hoverQueued = false;
	document.addEventListener("mousemove", (event) => {
		if (hoverQueued || !live.size) return;
		hoverQueued = true;
		requestAnimationFrame(() => {
			hoverQueued = false;
			document.documentElement.classList.toggle("over-mark", !!markAt(event.clientX, event.clientY));
		});
	});

	// ---------------------------------------------------------- Find
	const ticks = el("div", "marks-ticks");
	layer.append(ticks);
	// The outermost closed <details> around a node: what a reader sees in
	// place of a passage folded inside it.
	const foldOf = (node) => {
		let fold = null;
		for (let d = node.parentElement && node.parentElement.closest("details"); d; d = d.parentElement && d.parentElement.closest("details")) {
			if (!d.open) fold = d;
		}
		return fold;
	};
	// The marks found in this render, in document order, each with where it
	// sits on the page: a folded one at its fold's summary.
	const ordered = () => {
		const index = new Map(marks.map((m) => [m.uid, m]));
		return [...live]
			.map(([id, r]) => ({ m: index.get(id), r }))
			.sort((a, b) => a.r.compareBoundaryPoints(Range.START_TO_START, b.r))
			.map((x) => {
				const fold = foldOf(x.r.startContainer);
				const box = fold ? (fold.querySelector("summary") || fold).getBoundingClientRect() : x.r.getBoundingClientRect();
				return { ...x, top: box.top + scrollY, shown: box.height > 0 };
			})
			.filter((x) => x.shown);
	};
	// Opens any fold around a highlight, then scrolls it a third of the way
	// down the window: always, or only if it is out of sight.
	const reveal = (r, always = false) => {
		for (let d = r.startContainer.parentElement.closest("details"); d; d = d.parentElement && d.parentElement.closest("details")) d.open = true;
		// And sideways, in a code block or wide table scrolled away from it.
		for (let e = r.startContainer.parentElement; e && e !== document.body; e = e.parentElement) {
			if (e.scrollWidth <= e.clientWidth || getComputedStyle(e).overflowX === "visible") continue;
			const c = e.getBoundingClientRect(), b = r.getBoundingClientRect();
			if (b.left < c.left || b.right > c.right) e.scrollLeft += b.left - c.left - 24;
		}
		const b = r.getBoundingClientRect();
		if (always || b.bottom < 0 || b.top > innerHeight) scrollTo({ top: b.top + scrollY - innerHeight / 3, behavior: "instant" });
	};
	// Lands on a highlight, and selects it there, card and all, as a click
	// would.
	const jump = (item, list) => {
		reveal(item.r, true);
		openNote(item.m);
		say(`${list.findIndex((x) => x.m.uid === item.m.uid) + 1} / ${list.length}`);
	};
	const step = (dir) => {
		const list = ordered();
		if (!list.length) return;
		if (place && placeGone()) dropPlace();
		const at = focused ? list.findIndex((x) => x.m.uid === focused) : -1;
		let target;
		if (at >= 0) target = list[at + dir];
		// Closed or deleted since: the next one on from where it started.
		else if (place) {
			const after = (x) => x.r.compareBoundaryPoints(Range.START_TO_START, place) > 0;
			const before = (x) => x.r.compareBoundaryPoints(Range.START_TO_START, place) < 0;
			target = dir > 0 ? list.find(after) : [...list].reverse().find(before);
		}
		// Nothing landed on yet, or scrolled away from it: ] takes the first
		// highlight from the window's top edge down, [ the last one above it.
		else target = dir > 0 ? list.find((x) => x.top >= scrollY) : [...list].reverse().find((x) => x.top < scrollY);
		if (!target) return say(dir > 0 ? `${list.length} / ${list.length}, last` : `1 / ${list.length}, first`);
		jump(target, list);
	};
	// A card being read whose highlight cannot be seen closes, so a key
	// never deletes or edits what is out of sight: scrolled off, moved off
	// by a re-render or a resize, folded away, or clipped out of a box
	// scrolled sideways (no ring drawn). One with no passage in this render
	// goes by its own box. A note being typed stays open.
	// In sight: some piece of its ring, each already clipped to any box
	// scrolled sideways, within the window.
	const ringInSight = () => [...ring.children].some((box) => {
		const b = box.getBoundingClientRect();
		return b.bottom > 0 && b.top < innerHeight && b.right > 0 && b.left < innerWidth;
	});
	const closeOutOfSight = () => {
		if (!openMark || cardMode !== "view") return false;
		let gone;
		if (live.has(openMark.uid)) gone = !ringInSight();
		// Its passage lost at a re-render, or a card opened from a hollow
		// tick and scrolled away.
		else if (cardLive) gone = true;
		else {
			const b = card.getBoundingClientRect();
			gone = b.bottom < 0 || b.top > innerHeight;
		}
		if (gone) closeNote();
		return gone;
	};
	// Focus lasts while the highlight is on screen; scrolled away, the next
	// step starts from where the reader now is, and a card only being read
	// closes, so a Backspace never removes a highlight out of sight. A note
	// being typed stays open.
	addEventListener("scroll", () => {
		if (place) {
			const p = place.getBoundingClientRect();
			if (p.bottom < 0 || p.top > innerHeight || p.right < 0 || p.left > innerWidth) dropPlace();
		}
		if (closeOutOfSight()) return;
		if (!focused) return;
		const r = live.get(focused);
		const rect = r && r.getBoundingClientRect();
		if (!rect || rect.bottom < 0 || rect.top > innerHeight) {
			if (openMark && openMark.uid === focused && cardMode === "view") return closeNote();
			focused = null;
			paintFills();
		}
	}, { passive: true });
	const TICK = 9; // px a tick's button takes, and the least gap between two
	// A first click on a tick jumps there and selects it; a click on the one
	// whose card is showing edits its note, the way in for a highlight
	// inside a link. Its noted and current states are paintFills'.
	const tick = (className, top, title, onClick) => {
		const t = el("button", "marks-tick" + className);
		t.type = "button";
		t.style.top = top + "px";
		t.title = title;
		t.addEventListener("click", (event) => {
			onClick();
			if (event.detail) t.blur();
		});
		return t;
	};
	const renderTicks = () => {
		if (!marks.length && !ticks.childElementCount) return;
		// Beside a classic scrollbar, which takes a gutter; clear of an
		// overlay one (the macOS default), which takes none and would paint
		// over them.
		const gutter = innerWidth - document.documentElement.clientWidth;
		ticks.style.right = (gutter || 12) + "px";
		const height = document.documentElement.scrollHeight;
		const list = ordered();
		// Not in this render, or found but not to be seen (text a diagram or
		// a script hides): hollow, so each can still be opened and removed.
		const shown = new Set(list.map((x) => x.m.uid));
		const lost = marks.filter((m) => !shown.has(m.uid));
		// Each where it sits in the document; two that would meet (marks on
		// one line) stack, and a stack is kept above the hollow ones at the
		// foot, so every tick stays on screen and clickable.
		const tops = [];
		let last = -Infinity;
		for (const item of list) tops.push((last = Math.max(52 + (item.top / height) * (innerHeight - 64), last + TICK)));
		let floor = innerHeight - 20 - lost.length * TICK;
		for (let i = tops.length - 1; i >= 0; i--) floor = (tops[i] = Math.min(tops[i], floor)) - TICK;
		ticks.replaceChildren(
			...list.map((item, i) => {
				// The one selected and in sight: its note. A note being typed
				// out of sight: back to it, still typing.
				const t = tick("", tops[i], clip(item.m.quote, 80), () => {
					const mine = openMark && openMark.uid === item.m.uid;
					if (mine && focused === item.m.uid && ringInSight()) return setMode("edit");
					const typing = mine && cardMode === "edit";
					jump(item, list);
					if (typing) setMode("edit");
				});
				t.dataset.uid = item.m.uid;
				t.setAttribute("aria-label", "Go to highlight: " + t.title);
				return t;
			}),
			// The lost, hollow at the foot of the column. Clicking one shows
			// its card, the only way to one, so a reworded passage can be
			// removed and does not linger forever.
			...lost.map((m, i) => {
				// Opened again where it can be seen, as the note if it was.
				const t = tick(" gone", innerHeight - 20 - i * TICK, `No longer ${WHERE}: ` + clip(m.quote, 60), () => {
					openNote(m, openMark && openMark.uid === m.uid ? "edit" : "view");
				});
				t.setAttribute("aria-label", t.title);
				return t;
			}),
		);
	};
	// A resize and the body's resizing come together; laid out once a frame.
	let layoutQueued = false;
	const relayout = () => {
		if (layoutQueued) return;
		layoutQueued = true;
		requestAnimationFrame(() => {
			layoutQueued = false;
			renderTicks();
			paintFills();
			closeOutOfSight();
		});
	};
	addEventListener("resize", relayout);
	// A code block or wide table scrolled sideways moves the text under the
	// ring without a scroll of the window.
	// And the place ] goes on from is let go of once scrolled out of its box.
	document.addEventListener("scroll", (event) => {
		const box = event.target;
		if (box === document) return;
		if (place && box.contains(placeNode)) {
			const p = place.getBoundingClientRect(), c = box.getBoundingClientRect();
			if (p.left < c.left || p.left > c.right) dropPlace();
		}
		if (openMark) relayout();
	}, { capture: true, passive: true });
	new ResizeObserver(relayout).observe(document.body);
	// The card is outside the body: the note box resized by hand, or a note
	// grown, lays it out again, so a card above its highlight never grows
	// down over it.
	new ResizeObserver(() => { if (openMark) layoutCard(); }).observe(card);

	// ---------------------------------------------------------- Keys
	// Not from a field, and not from a dialog: the image viewer closes on
	// any key without stopping it, and the key that closed it is not an
	// instruction to the page behind.
	//
	// With a card being read: Backspace or Delete removes its highlight,
	// Enter edits the note, Escape closes the card, and any other character
	// starts the note with itself, as typing into a spreadsheet cell does;
	// letters too, M and H among them, since with a card showing the reader
	// is at that highlight. Not Space, which scrolls, nor [ and ], which
	// step on; and none of it while text is selected, where H highlights
	// the selection as ever. Enter or Space on a focused link, summary or button keeps its
	// own action. Cmd/Ctrl+Z takes back the last removal while its Undo
	// shows, and otherwise the highlight just made (unmake); in the note box
	// it is the box's own undo.
	document.addEventListener("keydown", (event) => {
		if (event.defaultPrevented) return;
		// Where the key was pressed: in a host's shadow root, event.target is
		// only the root's element, not the note box inside it.
		const at = (event.composedPath && event.composedPath()[0]) || event.target;
		if (at.closest && at.closest("input, textarea, select, [contenteditable], dialog")) return;
		if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "z") {
			if (undo() || unmake()) event.preventDefault();
			return;
		}
		const plain = !event.metaKey && !event.ctrlKey && !event.altKey;
		// A character typed with Option on a Mac, or AltGr (Ctrl+Alt) on
		// Windows, is still typing; Cmd or Ctrl alone is a shortcut.
		const typed = !event.metaKey && (!event.ctrlKey || event.altKey);
		const native = (event.key === "Enter" || event.key === " ") && at.closest && at.closest("a, summary, button");
		if (event.key === "Escape" && openMark && plain) {
			closeNote();
			return event.preventDefault();
		}
		if (openMark && cardMode === "view" && !native && getSelection().isCollapsed) {
			const k = event.key;
			if (plain && (k === "Backspace" || k === "Delete")) {
				removeMark(openMark.uid);
				return event.preventDefault();
			}
			if (plain && k === "Enter") {
				setMode("edit");
				return event.preventDefault();
			}
			// No preventDefault: the key lands in the box focused here.
			if (typed && [...k].length === 1 && !/^[\s[\]]$/.test(k)) return setMode("edit");
		}
		if (!plain) return;
		// M and H are the viewer's: a web page has its own use for letters,
		// and a host gives the two their own shortcuts (host.letters false).
		const letters = host.letters !== false;
		if (letters && (event.key === "m" || event.key === "M")) setMarking(!marking);
		else if (letters && (event.key === "h" || event.key === "H") && selectionRange()) create();
		else if (event.key === "]" || event.key === "[") step(event.key === "]" ? 1 : -1);
		else if (event.key === "Escape" && marking) setMarking(false);
		else return;
		event.preventDefault();
	});

	// ---------------------------------------------------------- Export
	// Markdown in document order, each quote under the heading it sits
	// under, its note below it; marks no longer in the file come last. The
	// file's name, not its path: the export is meant to be pasted elsewhere.
	// The document's words go in as text: what would make a link, an image
	// or HTML is escaped, so pasting the export cannot fetch anything. The
	// reader's own notes go in as written.
	const literal = (text) =>
		text
			.replace(/[\\`[\]<]/g, "\\$&")
			// Nor a bare address, which a renderer would make a link.
			.replace(/\/\//g, "\\/\\/")
			.replace(/\bwww\./gi, (w) => w.slice(0, 3) + "\\.");
	// One highlight: its passage as a quote, its note below. Words typed
	// and not yet written count, as everywhere.
	const entryOf = (m) => {
		const out = m.quote.split("\n").map((l) => "> " + literal(l));
		const note = noteOf(m).trim();
		return note ? [...out, "", note] : out;
	};
	const exportMarkdown = () => {
		const root = main();
		const headings = root ? [...root.querySelectorAll("h1, h2, h3, h4, h5, h6")] : [];
		const file = decodeURIComponent(location.pathname.split("/").pop());
		const inFile = marks.filter((m) => live.has(m.uid))
			.sort((a, b) => live.get(a.uid).compareBoundaryPoints(Range.START_TO_START, live.get(b.uid)));
		const gone = marks.filter((m) => !live.has(m.uid));
		const date = new Date().toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
		const from = host.from ? host.from() : `\`${file.replace(/`/g, "")}\``;
		const lines = [`# Highlights: ${literal(document.title || file)}`, "", `From ${from}, ${date}.`];
		const entry = (m) => lines.push("", ...entryOf(m));
		let section;
		for (const m of inFile) {
			const r = live.get(m.uid);
			const h = headings.filter((x) => r.comparePoint(x, 0) < 0).pop();
			const name = h ? h.textContent.trim() : "";
			if (name && name !== section) lines.push("", "## " + literal(name));
			section = name;
			entry(m);
		}
		if (gone.length) {
			lines.push("", "## No longer " + WHERE);
			gone.forEach(entry);
		}
		return lines.join("\n") + "\n";
	};

	// ---------------------------------------------------------- Start
	// Every render replaces the body's children; find the marks again then.
	new MutationObserver(() => paint(true)).observe(document.body, { childList: true });
	// For a host: what its toolbar button and shortcuts do, a fresh look for
	// the marks in a page that changed under them, and the page's address
	// having changed without a load, which makes it another page with its
	// own marks.
	// The first read: what a host asks for as it starts waits for it, so
	// "all the highlights" is never the none of a list not yet read.
	const first = reread();
	if (host.ready) {
		host.ready({
			toggle() {
				closeNote();
				setMarking(!marking);
			},
			highlight: create,
			removeAll: () => first.then(removeAll),
			refresh: () => paint(true),
			moved() {
				const key = keyOf(location.href);
				if (key === KEY) return;
				closeNote();
				hideToast();
				KEY = key;
				confirmed = [];
				outstanding.length = 0;
				unsaved.clear();
				lastMade = null;
				reread();
			},
		});
	}
})();
