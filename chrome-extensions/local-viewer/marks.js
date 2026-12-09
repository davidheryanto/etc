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
// the block (paragraph, item, cell) the selection began in, so a quote
// never glues two together. Clicking a highlight opens its note, which
// saves as you type; Escape, Cmd/Ctrl+Enter or a click elsewhere closes it.
//
// Painting: the CSS Custom Highlight API, so the rendered DOM is never
// touched and nothing content.js builds has to know. A live re-render
// replaces <main>; each mark is found again by its quote, with the words
// either side, then its old position, to choose between repeats. One that
// is no longer there stays stored, with a hollow tick that opens its card,
// and is listed at the end of the export: never silently dropped.
//
// Saving: each change is one operation (add, remove, set a note) applied
// to the list as stored, one at a time, never this tab's copy written over
// it, so two tabs on one file cannot erase each other's marks.
//
// Finding them: a tick per highlight on the window's right edge, and [ / ]
// to step through them in order. Steps do not wrap: at either end the
// counter says so, where a jump back to the top read as a glitch.
(() => {
	// Loaded before content.js, so <main> is not built yet: the observer at
	// the end paints once it is, and again after every re-render.
	if (!window.CSS || !CSS.highlights) return;
	const store = typeof chrome !== "undefined" && chrome.storage ? chrome.storage.local : null;
	if (!store) return;
	const KEY = "marks:" + location.href.split("#")[0];

	// As stored: { uid, quote, prefix, suffix, start, note, created }. The
	// uid names a mark across tabs and reloads; start is its offset in the
	// text when made, the last word between identical passages.
	let marks = [];
	const live = new Map(); // uid → Range, for the marks found in this render
	const byUid = (uid) => marks.find((m) => m.uid === uid);

	// ---------------------------------------------------------- Text
	// The text a reader sees in <main>, as one string over its text nodes.
	// Controls the viewer adds are not text: a copy button's label or a
	// diagram's SVG labels would otherwise land inside a quote.
	const SKIP = "button, .copy, svg, .toc, script, style, .marks-ui";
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
	// Every exact occurrence of the quote, scored by how much of the stored
	// context matches on each side; between equals, the one nearest where
	// the mark was made. No fuzzy matching: a passage that was reworded is
	// reported as gone rather than guessed at.
	const find = (m, nodes, text) => {
		let best = -1, bestScore = -1, bestGap = Infinity;
		for (let i = text.indexOf(m.quote); i >= 0; i = text.indexOf(m.quote, i + 1)) {
			const before = text.slice(Math.max(0, i - m.prefix.length), i);
			const after = text.slice(i + m.quote.length, i + m.quote.length + m.suffix.length);
			const score = (before === m.prefix) + (after === m.suffix);
			const gap = Math.abs(i - m.start);
			if (score > bestScore || (score === bestScore && gap < bestGap)) { best = i; bestScore = score; bestGap = gap; }
		}
		return best < 0 ? null : rangeAt(best, best + m.quote.length, nodes);
	};

	// ---------------------------------------------------------- Paint
	let focused = null; // uid of the highlight [ or ] last landed on
	const paint = () => {
		live.clear();
		// No walk over a long document for a reader who has no marks in it.
		if (marks.length) {
			const nodes = textNodes(), text = joined(nodes);
			for (const m of marks) {
				const r = find(m, nodes, text);
				if (r) live.set(m.uid, r);
			}
		}
		if (focused && !live.has(focused)) focused = null;
		paintFills();
		renderTicks();
		copyButton.hidden = !marks.length;
	};
	// The focused highlight is painted instead of the plain fill, not over
	// it: stacked, the two darkened dark mode's to 4.7:1 against its text.
	const paintFills = () => {
		const ranges = (keep) => [...live].filter(([uid]) => keep(uid)).map(([, r]) => r);
		const noted = new Set(marks.filter((m) => m.note.trim()).map((m) => m.uid));
		CSS.highlights.set("lv-mark", new Highlight(...ranges((uid) => uid !== focused)));
		const current = new Highlight(...ranges((uid) => uid === focused));
		current.priority = 1;
		CSS.highlights.set("lv-mark-current", current);
		CSS.highlights.set("lv-mark-noted", new Highlight(...ranges((uid) => noted.has(uid))));
		for (const t of ticks.children) t.classList.toggle("current", t.dataset.uid === focused);
	};

	// ---------------------------------------------------------- Storage
	const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
	// Stored marks, checked: the value is this extension's own, but a mark
	// from before uids existed gets one every tab derives the same way.
	const normal = (value) =>
		(Array.isArray(value) ? value : [])
			.map((m) => ({
				uid: String(m.uid || `legacy:${m.created || 0}:${m.quote}`),
				quote: String(m.quote || ""),
				prefix: String(m.prefix || ""),
				suffix: String(m.suffix || ""),
				start: Number.isFinite(m.start) ? m.start : 0,
				note: String(m.note || ""),
				created: m.created || 0,
			}))
			.filter((m) => m.quote);
	const same = (a, b) => JSON.stringify(normal(a)) === JSON.stringify(normal(b));

	// Take a list as this tab's marks. An open card stays bound to its mark
	// by uid, and keeps what is in its box over what came in; a mark removed
	// elsewhere shuts it.
	const adopt = (value) => {
		marks = normal(value);
		if (openMark) {
			const m = byUid(openMark.uid);
			if (!m) closeNote(false);
			else {
				if (dirty) m.note = area.value;
				openMark = m;
			}
		}
		paint();
	};

	// Operations run one after another, each on the list as stored now.
	// While any is queued, other tabs' changes wait: the list is read again
	// once the queue empties, so an echo of an earlier write can never be
	// taken for the latest state.
	let queue = Promise.resolve();
	let pending = 0;
	let stale = false;
	const settle = () => {
		if (--pending || !stale) return;
		stale = false;
		store.get(KEY).then((items) => adopt(items && items[KEY]), () => {});
	};
	// The change is shown at once and undone if the write fails, as it does
	// once the extension was reloaded under this tab, so the page never shows
	// a mark that will not be there next time.
	const commit = (change) => {
		const before = marks;
		marks = change(marks);
		paint();
		pending++;
		const run = queue.then(async () => {
			const items = await store.get(KEY);
			const next = change(normal(items && items[KEY]));
			if (next.length) await store.set({ [KEY]: next });
			else await store.remove(KEY);
			return next;
		});
		queue = run.then(() => {}, () => {});
		return run.then(
			(next) => {
				if (pending === 1) adopt(next);
				settle();
				return true;
			},
			(error) => {
				console.debug("local-viewer: highlights not saved —", String(error));
				say("Not saved: reload the page");
				marks = before;
				adopt(marks);
				settle();
				return false;
			},
		);
	};
	// Another tab changed the file's marks, or this one's write echoes back.
	// The list is read afresh rather than taken from the event, so an echo
	// that arrives late cannot roll this tab back to an earlier state.
	if (chrome.storage.onChanged) {
		chrome.storage.onChanged.addListener((changes, area) => {
			if (area !== "local" || !(KEY in changes)) return;
			if (pending) { stale = true; return; }
			store.get(KEY).then((items) => {
				const value = items && items[KEY];
				if (!pending && !same(value, marks)) adopt(value);
			}, () => {});
		});
	}

	// ---------------------------------------------------------- Make
	const BLOCK = "p, li, td, th, h1, h2, h3, h4, h5, h6, dt, dd, pre, figcaption, summary";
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
		// One block, the one the drag began in (the anchor; a range's start
		// is only its earlier end): a selection that runs on is cut at that
		// block's edge, whichever way it ran.
		const anchor = getSelection().anchorNode;
		const anchorEl = anchor && (anchor.nodeType === 1 ? anchor : anchor.parentElement);
		const block = anchorEl && anchorEl.closest(BLOCK);
		const range = r.cloneRange();
		if (block) {
			if (!block.contains(range.startContainer)) range.setStart(block, 0);
			if (!block.contains(range.endContainer)) range.setEnd(block, block.childNodes.length);
		}
		const nodes = textNodes(), text = joined(nodes);
		const o = offsetsOf(range, nodes);
		getSelection().removeAllRanges();
		if (!o) return;
		while (o.start < o.end && /\s/.test(text[o.start])) o.start++;
		while (o.end > o.start && /\s/.test(text[o.end - 1])) o.end--;
		// Whole words, as an e-reader does: a quick drag that starts or ends
		// mid-word would otherwise keep "maining places across lan".
		const word = /[\p{L}\p{N}'’_-]/u;
		while (o.start > 0 && word.test(text[o.start - 1]) && word.test(text[o.start])) o.start--;
		while (o.end < text.length && word.test(text[o.end]) && word.test(text[o.end - 1])) o.end++;
		if (o.end <= o.start) return;
		// Not over another highlight: twins would paint as one, and Remove
		// would then seem to do nothing.
		for (const x of live.values()) {
			const at = offsetsOf(x, nodes);
			if (at && at.start < o.end && o.start < at.end) return say("Already highlighted");
		}
		const m = {
			uid: uid(),
			quote: text.slice(o.start, o.end),
			prefix: text.slice(Math.max(0, o.start - 32), o.start),
			suffix: text.slice(o.end, o.end + 32),
			start: o.start,
			note: "",
			created: Date.now(),
		};
		commit((list) => [...list, m]);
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
	let dirty = false; // the box holds text not yet written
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
		dirty = false;
		cardQuote.textContent = m.quote.length > 140 ? m.quote.slice(0, 139) + "…" : m.quote;
		area.value = m.note;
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
	// Writes the box's text, if it holds any not yet written. A card closed
	// untouched writes nothing.
	const flush = () => {
		clearTimeout(typing);
		if (!openMark || !dirty) return;
		const id = openMark.uid, note = area.value;
		dirty = false;
		commit((list) => list.map((m) => (m.uid === id ? { ...m, note } : m))).then((ok) => {
			if (!ok && openMark && openMark.uid === id) dirty = true;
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
		const was = !!openMark.note.trim();
		openMark.note = area.value;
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
	area.addEventListener("keydown", (event) => {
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
		commit((list) => list.filter((m) => m.uid !== id));
	});
	// Leaving the tab or the page within the save delay keeps the last words.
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
	// The marks found in this render that are on screen at all (a closed
	// <details> has no box), in document order.
	const ordered = () =>
		[...live]
			.map(([id, r]) => ({ m: byUid(id), r, rect: r.getBoundingClientRect() }))
			.filter((x) => x.rect.height > 0)
			.sort((a, b) => a.r.compareBoundaryPoints(Range.START_TO_START, b.r))
			.map((x) => ({ ...x, top: x.rect.top + scrollY }));
	const jump = (item, list) => {
		focused = item.m.uid;
		scrollTo({ top: item.top - innerHeight / 3, behavior: "instant" });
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
	const renderTicks = () => {
		// Beside a classic scrollbar, which takes a gutter; clear of an
		// overlay one (the macOS default), which takes none and would paint
		// over them.
		const gutter = innerWidth - document.documentElement.clientWidth;
		ticks.style.right = (gutter || 12) + "px";
		const height = document.documentElement.scrollHeight;
		const list = ordered();
		ticks.replaceChildren(...list.map((item) => {
			const t = el("button", "marks-tick" + (item.m.note.trim() ? " noted" : ""));
			t.type = "button";
			t.dataset.uid = item.m.uid;
			// Below the corner buttons, above the bottom edge.
			t.style.top = 52 + (item.top / height) * (innerHeight - 64) + "px";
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
		marks.filter((m) => !live.has(m.uid)).forEach((m, i) => {
			const t = el("button", "marks-tick gone");
			t.type = "button";
			t.style.top = innerHeight - 20 - i * 9 + "px";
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
	const exportMarkdown = () => {
		const main = document.querySelector("main.prose");
		const headings = main ? [...main.querySelectorAll("h1, h2, h3, h4, h5, h6")] : [];
		const file = decodeURIComponent(location.pathname.split("/").pop());
		const found = marks.filter((m) => live.has(m.uid))
			.sort((a, b) => live.get(a.uid).compareBoundaryPoints(Range.START_TO_START, live.get(b.uid)));
		const gone = marks.filter((m) => !live.has(m.uid));
		const date = new Date().toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
		const lines = [`# Highlights: ${document.title || file}`, "", `From \`${file}\`, ${date}.`];
		const entry = (m) => {
			lines.push("", ...m.quote.split("\n").map((l) => "> " + l));
			if (m.note.trim()) lines.push("", m.note.trim());
		};
		let section;
		for (const m of found) {
			const r = live.get(m.uid);
			const h = headings.filter((x) => r.comparePoint(x, 0) < 0).pop();
			const name = h ? h.textContent.trim() : "";
			if (name && name !== section) lines.push("", "## " + name);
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
	new MutationObserver(paint).observe(document.body, { childList: true });
	store.get(KEY).then((items) => adopt(items && items[KEY]), () => {});
})();
