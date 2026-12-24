// Source lines in a rendered page: #L197 or #L10-L20 in the address, as on
// GitHub, scrolls to what those lines became and flashes it, and the L key
// asks for a line. The key is there because a click in a terminal cannot
// carry the line: macOS hands an app a file: URL with its fragment and query
// cut off (checked 2026-12-24). Markdown documents and source files only; a
// notebook's or a JSON tree's page has no use for its file's line numbers.
(() => {
	// Element → [first, last], 1-based. Off the DOM, so that no copy, export
	// or stylesheet meets an attribute that is only for this file.
	const spans = new WeakMap();

	const plugin = (md) => {
		md.core.ruler.push("source_lines", (state) => {
			for (const token of state.tokens) {
				if (token.map && token.nesting >= 0 && token.type !== "inline") {
					token.attrSet("data-lines", token.map[0] + 1 + "-" + token.map[1]);
				}
			}
		});
	};

	const collect = (root) => {
		for (const el of root.querySelectorAll("[data-lines]")) {
			spans.set(el, el.dataset.lines.split("-").map(Number));
			el.removeAttribute("data-lines");
		}
	};

	const parse = (hash) => {
		const match = /^#L(\d+)(?:C\d+)?(?:-L?(\d+)(?:C\d+)?)?$/.exec(hash);
		if (!match) return null;
		const from = Number(match[1]), to = Number(match[2] || match[1]);
		return [Math.min(from, to), Math.max(from, to)];
	};

	// The smallest block holding the line, the innermost of equals; for a
	// line that rendered as nothing (blank, a comment), the nearest block.
	const blockAt = (main, line) => {
		let best = null, bestAway = Infinity, bestSize = Infinity;
		for (const el of main.querySelectorAll("*")) {
			const span = spans.get(el);
			if (!span) continue;
			const away = Math.max(span[0] - line, line - span[1], 0);
			const size = span[1] - span[0];
			if (away < bestAway || (away === bestAway && size <= bestSize)) {
				best = el;
				bestAway = away;
				bestSize = size;
			}
		}
		return best;
	};

	// Where one line of a code element is, wrapped or not.
	const lineRect = (code, index) => {
		const lines = code.textContent.replace(/\n$/, "").split("\n");
		const at = Math.max(0, Math.min(index, lines.length - 1));
		let start = 0;
		for (let i = 0; i < at; i++) start += lines[i].length + 1;
		const end = start + lines[at].length + 1; // with its newline, so a blank line has a box
		const range = document.createRange();
		const walker = document.createTreeWalker(code, NodeFilter.SHOW_TEXT);
		let offset = 0, begun = false;
		for (let node = walker.nextNode(); node; node = walker.nextNode()) {
			const next = offset + node.length;
			if (!begun && start < next) {
				range.setStart(node, start - offset);
				begun = true;
			}
			if (begun) range.setEnd(node, Math.min(node.length, end - offset));
			if (end <= next) break;
			offset = next;
		}
		return range.getBoundingClientRect();
	};

	// { box, rect }: the element whose width the flash takes, and the rect
	// whose height it takes.
	const place = (main, line) => {
		const file = main.matches(".code-file");
		const block = file ? main.querySelector("pre code") : blockAt(main, line);
		if (!block) return null;
		const pre = block.closest("pre");
		if (pre) {
			// A fence's attributes are on its <code>, and its first line is
			// the ``` itself; an indented block's are on its <pre>.
			const index = file ? line - 1 : line - spans.get(block)[0] - (block === pre ? 0 : 1);
			const rect = lineRect(pre.querySelector("code") || pre, index);
			if (rect.height) return { box: pre, rect };
		}
		// A fence drawn as a diagram keeps its code hidden: its panel, then.
		let box = block;
		while (box !== main && !box.getBoundingClientRect().height) box = box.parentElement;
		return { box, rect: box.getBoundingClientRect() };
	};

	let flash = null;
	const go = ([from, to]) => {
		const main = document.querySelector("main");
		if (!main) return;
		if (!main.matches(".code-file")) {
			for (const line of [from, to]) {
				for (let el = blockAt(main, line); el && el !== main; el = el.parentElement) {
					if (el.tagName === "DETAILS") el.open = true;
				}
			}
		}
		const first = place(main, from);
		if (!first) return;
		window.scrollTo({ top: first.rect.top + scrollY - innerHeight * 0.3, behavior: "instant" });

		if (flash) flash();
		const band = document.createElement("div");
		band.className = "line-flash";
		const lay = () => {
			const a = place(main, from), b = place(main, to);
			const box = a.box.getBoundingClientRect();
			const top = Math.min(a.rect.top, b.rect.top), bottom = Math.max(a.rect.bottom, b.rect.bottom);
			band.style.cssText =
				`left:${box.left + scrollX - 6}px;top:${top + scrollY - 2}px;` +
				`width:${box.width + 12}px;height:${bottom - top + 4}px`;
		};
		lay();
		document.body.appendChild(band);
		// Fonts and images landing meanwhile move the block.
		const watch = new ResizeObserver(() => (main.isConnected ? lay() : flash && flash()));
		watch.observe(main);
		flash = () => {
			watch.disconnect();
			band.remove();
			flash = null;
		};
		band.addEventListener("animationend", () => flash && flash());
	};

	const start = (count) => {
		const follow = () => {
			const lines = parse(location.hash);
			// An author's own id="L10" is Chrome's to jump to.
			if (lines && !document.getElementById(location.hash.slice(1))) go(lines);
		};
		window.addEventListener("hashchange", follow);

		const form = document.createElement("form");
		form.className = "goto-line";
		const input = document.createElement("input");
		input.type = "text";
		input.inputMode = "numeric";
		input.autocomplete = "off";
		input.setAttribute("aria-label", "Go to line");
		form.append(input);
		// Removing the focused box blurs it, which asks to close it again.
		let open = false;
		const close = () => {
			if (!open) return;
			open = false;
			form.remove();
		};
		form.addEventListener("submit", (event) => {
			event.preventDefault();
			// 197, 10-20, or a whole reference pasted: tailscale.md:197.
			const match = /(\d+)(?:-L?(\d+))?\s*$/.exec(input.value);
			close();
			if (!match) return;
			// Through the address: Back returns, and it can be copied.
			const hash = "#L" + match[1] + (match[2] ? "-L" + match[2] : "");
			if (location.hash === hash) follow();
			else location.hash = hash;
		});
		input.addEventListener("keydown", (event) => {
			if (event.key !== "Escape") return;
			event.preventDefault();
			close();
		});
		input.addEventListener("blur", close);

		document.addEventListener("keydown", (event) => {
			if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
			if (event.key !== "l" && event.key !== "L") return;
			const field = "input, textarea, select, [contenteditable], dialog";
			// The focus too: on an open note card, marks.js has just moved it
			// to the note box, where this letter is about to land.
			if ([event.target, document.activeElement].some((el) => el && el.closest && el.closest(field))) return;
			event.preventDefault();
			input.value = "";
			input.placeholder = `Go to line (1–${count()})`;
			open = true;
			document.body.appendChild(form);
			input.focus();
		});
		follow();
	};

	window.sourceLines = { plugin, collect, start };
})();
