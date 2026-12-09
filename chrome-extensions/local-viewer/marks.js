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
// list nested in it, so a quote never glues two together. Clicking a
// highlight opens its note, which saves as you type; Escape, Cmd/Ctrl+Enter
// or a click elsewhere closes it.
//
// Painting: the CSS Custom Highlight API, so the rendered DOM is never
// touched and nothing content.js builds has to know. A live re-render
// replaces <main>; each mark is found again by its quote, with the words
// either side, then its old position, to choose between repeats. One that
// is no longer there stays stored, with a hollow tick that opens its card,
// and is listed at the end of the export: never silently dropped.
//
// Saving: each change (add, remove, set a note; marks-store.js) is sent to
// worker.js, which applies it to the list as stored, one at a time per
// file, so two tabs never write over each other and a note sent as the tab
// closes is still written. The change shows here at once, and is undone if
// the worker could not write it.
//
// Finding them: a tick per highlight on the window's right edge, and [ / ]
// to step through them in order. Steps do not wrap: at either end the
// counter says so, where a jump back to the top read as a glitch.
(() => {
	// Loaded before content.js, so <main> is not built yet: the observer at
	// the end paints once it is, and again after every re-render.
	if (!window.CSS || !CSS.highlights || !self.marksStore) return;
	const store = typeof chrome !== "undefined" && chrome.storage ? chrome.storage.local : null;
	if (!store) return;
	const { normal, apply, is } = self.marksStore;
	const KEY = "marks:" + location.href.split("#")[0];

	let marks = []; // as stored (marks-store.js), plus changes still on their way
	const live = new Map(); // uid → Range, for the marks found in this render
	const spans = new Map(); // uid → { start, end } in the text, the same marks
	const byUid = (uid) => marks.find((m) => is(m, uid));

	// ---------------------------------------------------------- Text
	// The text a reader sees in <main>, as one string over its text nodes.
	// Controls the viewer adds are not text: a copy button's label or a
	// diagram's SVG labels would otherwise land inside a quote.
	// Nor is a drawn diagram's source, which stays in the page hidden.
	const SKIP = "button, .copy, svg, .toc, script, style, .marks-ui, .diagram > pre";
	const textNodes = () => {
		const main = document.querySelector("main.prose");
		if (!main) return [];
		const walker = document.createTreeWalker(main, NodeFilter.SHOW_TEXT, {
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
	// What the ranges were found for: marks are looked for again only when
	// the document was re-rendered or a mark came or went, not for a note.
	const anchors = () => JSON.stringify(marks.map((m) => [m.uid, m.quote, m.prefix, m.suffix, m.start]));
	let found = null;
	const paint = (rendered = false) => {
		if (rendered || anchors() !== found) {
			found = anchors();
			live.clear();
			spans.clear();
			// No walk over a long document for a reader who has no marks in it.
			if (marks.length) {
				const nodes = textNodes(), text = joined(nodes);
				for (const m of marks) {
					const at = find(m, text);
					const r = at < 0 ? null : rangeAt(at, at + m.quote.length, nodes);
					if (r) {
						live.set(m.uid, r);
						spans.set(m.uid, { start: at, end: at + m.quote.length });
					}
				}
			}
		}
		if (focused && !live.has(focused)) focused = null;
		paintFills();
		renderTicks();
		copyButton.hidden = !marks.length;
	};
	// A note being typed counts as the mark's note for what is drawn.
	const noteOf = (m) => (dirty && openMark && openMark.uid === m.uid ? area.value : m.note);
	// The focused highlight is painted instead of the plain fill, not over
	// it: stacked, the two darkened dark mode's to 4.7:1 against its text.
	const paintFills = () => {
		const ranges = (keep) => [...live].filter(([uid]) => keep(uid)).map(([, r]) => r);
		const noted = new Set(marks.filter((m) => noteOf(m).trim()).map((m) => m.uid));
		CSS.highlights.set("lv-mark", new Highlight(...ranges((uid) => uid !== focused)));
		const current = new Highlight(...ranges((uid) => uid === focused));
		current.priority = 1;
		CSS.highlights.set("lv-mark-current", current);
		CSS.highlights.set("lv-mark-noted", new Highlight(...ranges((uid) => noted.has(uid))));
		for (const t of ticks.children) t.classList.toggle("current", t.dataset.uid === focused);
	};

	// ---------------------------------------------------------- Storage
	// This tab's marks are always the list last known stored, with the
	// changes still on their way applied over it: so a change that fails is
	// dropped alone, without restoring or losing any other, and a list read
	// from storage mid-flight still shows them.
	let confirmed = [];
	const outstanding = [];
	// An open card stays bound to its mark by uid: untouched, with no note
	// of its own on the way, it shows the note as it now stands; otherwise
	// it keeps what is in the box. A mark removed elsewhere shuts it.
	const rebuild = () => {
		marks = outstanding.reduce(apply, confirmed);
		if (openMark) {
			const m = byUid(openMark.uid);
			if (!m) closeNote(false);
			else {
				openMark = m;
				const sending = outstanding.some((op) => op.kind === "note" && is(m, op.uid));
				if (!dirty && !sending && area.value !== m.note) area.value = m.note;
			}
		}
		paint();
	};
	// The one way a stored list comes in: read from storage, never taken
	// from a worker's answer or a change event, and a read started earlier
	// never replaces one started later (reads are answered in order), so
	// no snapshot can roll back a newer one. finish runs once the read has
	// landed, before the redraw: a written change leaves outstanding only
	// then, so it never blinks out between its answer and the read.
	let reads = 0, landed = 0;
	const reread = (finish) => {
		const n = ++reads;
		return store.get(KEY).then((items) => {
			if (n > landed) {
				landed = n;
				confirmed = normal(items && items[KEY]);
			}
		}, () => {}).then(() => {
			if (finish) finish();
			rebuild();
		});
	};
	// Sent at once, inside the caller's event, so a change made as the page
	// closes leaves before it does. Resolves false if it was not written, as
	// once the extension was reloaded under this tab: the change is undone,
	// so the page never shows a mark that will not be there next time.
	// onFail runs before the page is redrawn without the change.
	const commit = (op, onFail) => {
		outstanding.push(op);
		rebuild();
		const done = () => outstanding.splice(outstanding.indexOf(op), 1);
		let sent;
		try {
			sent = chrome.runtime.sendMessage({ type: "marks", op });
		} catch (error) {
			sent = Promise.reject(error);
		}
		return Promise.resolve(sent)
			.then((list) => {
				if (!Array.isArray(list)) throw new Error("not written");
			})
			.then(
				() => reread(done).then(() => true),
				(error) => {
					console.debug("local-viewer: highlights not saved —", String(error));
					say("Not saved: reload the page");
					done();
					if (onFail) onFail();
					rebuild();
					return false;
				},
			);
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
		const main = document.querySelector("main.prose");
		return main && main.contains(r.commonAncestorContainer) ? r : null;
	};
	const create = () => {
		const r = selectionRange();
		if (!r) return;
		// Marks found again first: a diagram drawn since the last render
		// takes its source out of the text and moves every offset after it.
		paint(true);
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
			let lo = at, hi = at;
			while (lo > 0 && blockOf(nodes[lo - 1].node) === block) lo--;
			while (hi < nodes.length - 1 && blockOf(nodes[hi + 1].node) === block) hi++;
			o.start = Math.max(o.start, nodes[lo].base);
			o.end = Math.min(o.end, nodes[hi].base + nodes[hi].node.data.length);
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
		// would then seem to do nothing.
		for (const x of spans.values()) {
			if (x.start < o.end && o.start < x.end) return say("Already highlighted");
		}
		const id = crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2);
		commit({
			kind: "add",
			mark: {
				uid: id,
				quote: text.slice(o.start, o.end),
				prefix: text.slice(Math.max(0, o.start - 32), o.start),
				suffix: text.slice(o.end, o.end + 32),
				start: o.start,
				note: "",
				created: Date.now(),
			},
		});
	};

	// ---------------------------------------------------------- UI
	// On <html>, outside the <body> every render replaces, so a note being
	// typed survives a save in the editor.
	const ui = document.createElement("div");
	ui.className = "marks-ui";
	document.documentElement.appendChild(ui);
	const el = (tag, className, html) => {
		const e = document.createElement(tag);
		if (className) e.className = className;
		if (html) e.innerHTML = html;
		return e;
	};
	const svg = (paths) =>
		'<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" ' +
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
	ui.append(corner);

	let marking = false;
	const setMarking = (on) => {
		marking = on;
		pen.setAttribute("aria-pressed", String(on));
		document.documentElement.classList.toggle("marking", on);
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
	ui.append(counter);
	const say = (text) => {
		counter.textContent = text;
		counter.classList.add("show");
		clearTimeout(counter.timer);
		counter.timer = setTimeout(() => counter.classList.remove("show"), 1400);
	};

	// In marker mode a finished selection becomes a highlight.
	document.addEventListener("mouseup", (event) => {
		if (!marking || event.button !== 0 || event.target.closest?.(".marks-ui")) return;
		setTimeout(() => { if (selectionRange()) create(); }, 0);
	});

	// ---------------------------------------------------------- Note
	const card = el("div", "marks-note");
	card.hidden = true;
	const cardQuote = el("div", "marks-quote");
	const area = el("textarea");
	area.placeholder = "Note to self";
	area.rows = 3;
	area.setAttribute("aria-label", "Note");
	const row = el("div", "marks-row");
	const remove = el("button", "marks-text", "Remove highlight");
	remove.type = "button";
	const done = el("button", "marks-text", "Done " + (/Mac|iPhone|iPad/.test(navigator.platform) ? "<kbd>⌘↵</kbd>" : "<kbd>Ctrl+↵</kbd>"));
	done.type = "button";
	row.append(remove, done);
	card.append(cardQuote, area, row);
	ui.append(card);
	let openMark = null;
	let dirty = false; // the box holds words not yet written
	// Words whose write failed, by uid, offered again when the card reopens:
	// the mark itself goes back to what is stored.
	const drafts = new Map();
	const right = () => {
		const main = document.querySelector("main.prose");
		return main ? main.getBoundingClientRect().right : innerWidth;
	};
	// In the margin beside the highlight where there is room for it, else
	// under it; for a mark no longer in the file, in the bottom right corner
	// by its hollow tick.
	const openNote = (m) => {
		closeNote();
		openMark = m;
		const draft = [m.uid, ...(m.also || [])].map((u) => drafts.get(u)).find((d) => d !== undefined);
		dirty = draft !== undefined;
		cardQuote.textContent = m.quote.length > 140 ? m.quote.slice(0, 139) + "…" : m.quote;
		area.value = dirty ? draft : m.note;
		const r = live.get(m.uid);
		card.hidden = false;
		const x = right() + 24;
		const width = document.documentElement.clientWidth;
		if (!r) {
			card.style.left = width - card.offsetWidth - 32 + scrollX + "px";
			card.style.top = innerHeight - card.offsetHeight - 24 + scrollY + "px";
		} else if (x + card.offsetWidth + 16 <= width) {
			const rect = r.getBoundingClientRect();
			card.style.left = x + scrollX + "px";
			card.style.top = rect.top + scrollY - 8 + "px";
		} else {
			const rect = r.getBoundingClientRect();
			card.style.left = Math.max(8, Math.min(rect.left, width - card.offsetWidth - 8)) + scrollX + "px";
			card.style.top = rect.bottom + scrollY + 8 + "px";
		}
		area.focus({ preventScroll: true });
	};
	let typing = 0;
	// Writes the box's words, if it holds any not yet written. A card closed
	// untouched writes nothing.
	const flush = () => {
		clearTimeout(typing);
		if (!openMark || !dirty) return;
		const id = openMark.uid, note = area.value;
		dirty = false;
		// These words supersede any earlier draft for the mark.
		for (const u of [id, ...(openMark.also || [])]) drafts.delete(u);
		// Failed while still open on it: the box's words (and any typed since)
		// are unwritten again, and stay in the box through the rollback;
		// closed by then, they wait as a draft for the card's next opening.
		commit({ kind: "note", uid: id, note }, () => {
			if (openMark && openMark.uid === id) dirty = true;
			else drafts.set(id, note);
		});
	};
	const closeNote = (save = true) => {
		if (!openMark) return;
		if (save) flush();
		clearTimeout(typing);
		card.hidden = true;
		openMark = null;
		dirty = false;
	};
	area.addEventListener("input", () => {
		if (!openMark) return;
		const was = !!noteOf(openMark).trim();
		dirty = true;
		// Only crossing between empty and not changes anything drawn.
		if (was !== !!area.value.trim()) {
			paintFills();
			const t = [...ticks.children].find((x) => x.dataset.uid === openMark.uid);
			if (t) t.classList.toggle("noted", !was);
		}
		clearTimeout(typing);
		typing = setTimeout(flush, 300);
	});
	// From the box or either button.
	card.addEventListener("keydown", (event) => {
		if (event.key === "Escape" || (event.key === "Enter" && (event.metaKey || event.ctrlKey))) {
			event.preventDefault();
			event.stopPropagation();
			closeNote();
		}
	});
	done.addEventListener("click", () => closeNote());
	remove.addEventListener("click", () => {
		const id = openMark.uid;
		closeNote(false);
		drafts.delete(id);
		commit({ kind: "remove", uid: id });
	});
	// Leaving the tab or the page within the save delay keeps the last words:
	// the change is handed to the worker before the page goes.
	document.addEventListener("visibilitychange", () => { if (document.hidden) flush(); });
	addEventListener("pagehide", flush);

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
	// A plain click on highlighted text opens its note. A click that ends a
	// drag, or lands on a link, a summary or a button, does what it always
	// did; a highlight there opens from its tick instead. The pen, the copy
	// button and the ticks close a card themselves.
	document.addEventListener("click", (event) => {
		if (event.target.closest(".marks-ui")) return;
		if (openMark) {
			closeNote();
			return;
		}
		if (!getSelection().isCollapsed || event.target.closest("a, summary, button, input")) return;
		const m = markAt(event.clientX, event.clientY);
		if (m) openNote(m);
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
	ui.append(ticks);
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
	// Opens any fold around the highlight first, so the jump lands on it.
	const jump = (item, list) => {
		focused = item.m.uid;
		for (let d = foldOf(item.r.startContainer); d; d = foldOf(item.r.startContainer)) d.open = true;
		const top = item.r.getBoundingClientRect().top + scrollY;
		scrollTo({ top: top - innerHeight / 3, behavior: "instant" });
		paintFills();
		say(`${list.findIndex((x) => x.m.uid === item.m.uid) + 1} / ${list.length}`);
	};
	const step = (dir) => {
		const list = ordered();
		if (!list.length) return;
		const at = focused ? list.findIndex((x) => x.m.uid === focused) : -1;
		let target;
		if (at >= 0) target = list[at + dir];
		// Nothing landed on yet, or scrolled away from it: ] takes the first
		// highlight from the window's top edge down, [ the last one above it.
		else target = dir > 0 ? list.find((x) => x.top >= scrollY) : [...list].reverse().find((x) => x.top < scrollY);
		if (!target) return say(dir > 0 ? `${list.length} / ${list.length}, last` : `1 / ${list.length}, first`);
		jump(target, list);
	};
	// Focus lasts while the highlight is on screen; scrolled away, the next
	// step starts from where the reader now is.
	addEventListener("scroll", () => {
		if (!focused) return;
		const r = live.get(focused);
		const rect = r && r.getBoundingClientRect();
		if (!rect || rect.bottom < 0 || rect.top > innerHeight) {
			focused = null;
			paintFills();
		}
	}, { passive: true });
	const TICK = 9; // px a tick's button takes, and the least gap between two
	const renderTicks = () => {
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
		ticks.replaceChildren(...list.map((item, i) => {
			const t = el("button", "marks-tick" + (noteOf(item.m).trim() ? " noted" : ""));
			t.type = "button";
			t.dataset.uid = item.m.uid;
			t.style.top = tops[i] + "px";
			t.title = item.m.quote.length > 80 ? item.m.quote.slice(0, 79) + "…" : item.m.quote;
			t.setAttribute("aria-label", "Go to highlight: " + t.title);
			// A first click jumps there; a click on the one already landed on
			// opens its note, the way in for a highlight inside a link.
			t.addEventListener("click", (event) => {
				const again = focused === item.m.uid && !openMark;
				closeNote();
				if (again) openNote(item.m);
				else jump(item, list);
				if (event.detail) t.blur();
			});
			return t;
		}));
		// Marks whose passage is no longer in the file: hollow ticks at the
		// foot of the column. Clicking one opens its card, the only place
		// one can be removed, so a reworded passage does not linger forever.
		lost.forEach((m, i) => {
			const t = el("button", "marks-tick gone");
			t.type = "button";
			t.style.top = innerHeight - 20 - i * TICK + "px";
			t.title = "No longer in the file: " + (m.quote.length > 60 ? m.quote.slice(0, 59) + "…" : m.quote);
			t.setAttribute("aria-label", t.title);
			t.addEventListener("click", (event) => {
				openNote(m);
				if (event.detail) t.blur();
			});
			ticks.append(t);
		});
		for (const t of ticks.children) t.classList.toggle("current", t.dataset.uid === focused);
	};
	addEventListener("resize", renderTicks);
	new ResizeObserver(renderTicks).observe(document.body);

	// ---------------------------------------------------------- Keys
	// Not from a field, and not from a dialog: the image viewer closes on
	// any key without stopping it, and the key that closed it is not an
	// instruction to the page behind.
	document.addEventListener("keydown", (event) => {
		if (event.metaKey || event.ctrlKey || event.altKey || event.defaultPrevented) return;
		if (event.target.closest && event.target.closest("input, textarea, select, [contenteditable], dialog")) return;
		if (event.key === "m" || event.key === "M") setMarking(!marking);
		else if ((event.key === "h" || event.key === "H") && selectionRange()) create();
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
	const exportMarkdown = () => {
		const main = document.querySelector("main.prose");
		const headings = main ? [...main.querySelectorAll("h1, h2, h3, h4, h5, h6")] : [];
		const file = decodeURIComponent(location.pathname.split("/").pop());
		const inFile = marks.filter((m) => live.has(m.uid))
			.sort((a, b) => live.get(a.uid).compareBoundaryPoints(Range.START_TO_START, live.get(b.uid)));
		const gone = marks.filter((m) => !live.has(m.uid));
		const date = new Date().toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
		const lines = [`# Highlights: ${literal(document.title || file)}`, "", `From \`${file.replace(/`/g, "")}\`, ${date}.`];
		const entry = (m) => {
			lines.push("", ...m.quote.split("\n").map((l) => "> " + literal(l)));
			if (m.note.trim()) lines.push("", m.note.trim());
		};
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
			lines.push("", "## No longer in the file");
			gone.forEach(entry);
		}
		return lines.join("\n") + "\n";
	};

	// ---------------------------------------------------------- Start
	// Every render replaces the body's children; find the marks again then.
	new MutationObserver(() => paint(true)).observe(document.body, { childList: true });
	reread();
})();
