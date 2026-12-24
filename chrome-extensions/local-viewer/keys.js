// The ? key: what the keys do on the page you are looking at. The keys
// themselves live where they act (lines.js, marks.js, json.js, folder.js);
// this is the one list of them, and the keys* cases in test/run.mjs press
// every key listed here, so an entry that stops being true fails there.
(() => {
	const MAC = /Mac/.test(navigator.platform);
	const cmd = (letter) => (MAC ? "⌘" + letter : "Ctrl+" + letter);
	const LINE = [["L"], "Go to a line"];
	// By what the page has: [keys, what they do], or a heading for those after.
	const PAGES = {
		"main.prose:not(.jsn)": [
			LINE,
			[["M"], "Marker mode: select text to highlight it"],
			[["H"], "Highlight the selected text"],
			[["[", "]"], "Previous / next highlight"],
			[[cmd("Z")], "Undo the last highlight or removal"],
			"With a highlight open",
			[["Enter"], "Edit its note"],
			[["Backspace"], "Remove it"],
		],
		"main.code-file": [LINE],
		"main.jsn .find input": [
			[["/", cmd("F")], "Find in the file"],
			"In the find box",
			[["Enter", "Shift+Enter"], "Next / previous match"],
			[["Esc"], "Clear"],
		],
		"main.folder": [
			[["/"], "Find files by name"],
			[["↑", "↓"], "Move through the list"],
			[["←", "→"], "Close / open a folder"],
			[["Enter"], "Open"],
			[["Esc"], "Clear the search"],
		],
	};
	const rows = () => {
		const page = Object.keys(PAGES).find((selector) => document.querySelector(selector));
		return page ? PAGES[page] : null;
	};
	const el = (tag, text, className) => {
		const node = document.createElement(tag);
		if (text) node.textContent = text;
		if (className) node.className = className;
		return node;
	};

	const show = () => {
		const list = rows();
		if (!list) return;
		const dialog = el("dialog", "", "keys");
		dialog.setAttribute("aria-label", "Keyboard shortcuts");
		dialog.append(el("h2", "Keyboard shortcuts"));
		let dl = null;
		for (const row of list) {
			if (typeof row === "string") {
				dialog.append(el("h3", row));
				dl = null;
				continue;
			}
			if (!dl) dialog.append((dl = el("dl")));
			const dt = el("dt");
			dt.append(...row[0].map((key) => el("kbd", key)));
			dl.append(dt, el("dd", row[1]));
		}
		const shut = () => {
			dialog.close(); // gives the focus back
			dialog.remove();
		};
		dialog.addEventListener("keydown", (event) => {
			// Not the page's while this is over it.
			event.stopPropagation();
			if (event.key !== "Escape" && event.key !== "?") return;
			event.preventDefault();
			shut();
		});
		// Around it: the backdrop is the dialog's own, outside its box.
		dialog.addEventListener("click", (event) => {
			const box = dialog.getBoundingClientRect();
			const inside = event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom;
			if (!inside) shut();
		});
		dialog.addEventListener("close", () => dialog.remove()); // closed by the browser
		// Not in <body>, whose children a live refresh replaces.
		document.documentElement.append(dialog);
		dialog.showModal();
	};

	// On window, after the page's own handlers on document: on an open note
	// card, marks.js has by then moved the focus to the note, where the ?
	// belongs.
	window.addEventListener("keydown", (event) => {
		if (event.key !== "?" || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
		const field = "input, textarea, select, [contenteditable], dialog";
		if ([event.target, document.activeElement].some((at) => at && at.closest && at.closest(field))) return;
		if (!rows()) return;
		event.preventDefault();
		show();
	});

	window.viewerKeys = { show, any: () => rows() !== null };
})();
