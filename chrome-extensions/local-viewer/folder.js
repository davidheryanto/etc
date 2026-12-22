// A folder opened in Chrome (file:///…/): its bare listing is replaced by a
// tree that opens in place and a box that finds files by name in every
// folder below. A file is an ordinary link, so it opens in its own viewer
// and Back returns here, with the same folders open and the same search.
(() => {
	const listing = window.folderListing;
	const first = listing.parse(document.documentElement.outerHTML);
	if (!first) return; // not Chrome's listing after all

	// Shown in the tree but not searched: thousands of files nobody wrote.
	const SKIP = new Set([".git", ".venv", "venv", "node_modules", "__pycache__"]);
	const MAX_FILES = 20000;
	const MAX_FOLDERS = 5000;
	const MAX_SHOWN = 200;

	const base = new URL("./", location.href).href;
	const decode = (text) => {
		try {
			return decodeURIComponent(text);
		} catch {
			return text;
		}
	};
	const el = (tag, className, text) => {
		const node = document.createElement(tag);
		if (className) node.className = className;
		if (text !== undefined) node.textContent = text;
		return node;
	};
	const sorted = (rows) =>
		[...rows].sort((a, b) => b.dir - a.dir || a.name.localeCompare(b.name, undefined, { numeric: true }));

	// Every folder read so far: its path below this one ("" is this one) →
	// its rows, or null when it could not be read.
	const folders = new Map([["", sorted(first)]]);
	const read = async (path) => {
		if (folders.has(path)) return folders.get(path);
		let rows = null;
		try {
			rows = await chrome.runtime.sendMessage({ type: "list", path: "./" + path });
		} catch (error) {
			// The extension was reloaded under this tab; a page reload mends it.
			console.debug("local-viewer: folder not read —", String(error));
		}
		rows = rows && sorted(rows);
		folders.set(path, rows);
		return rows;
	};

	// Kept in this tab's history entry, for Back and reload.
	const saved = (history.state && history.state.localViewerFolder) || {};
	const opened = new Set(Array.isArray(saved.opened) ? saved.opened : []);

	// ------------------------------------------------------------ The page
	const parts = new URL(base).pathname.split("/").filter(Boolean);
	const title = parts.length ? decode(parts[parts.length - 1]) : "/";
	document.head.textContent = "";
	document.title = title;
	const viewport = document.createElement("meta");
	viewport.name = "viewport";
	viewport.content = "width=device-width, initial-scale=1";
	// SF Pro or, where there is none, the bundled Inter (see content.js).
	const font = el(
		"style",
		"",
		`@font-face{font-family:"Inter";font-weight:100 900;src:url("${chrome.runtime.getURL("fonts/inter-latin.woff2")}") format("woff2");}`,
	);
	document.head.append(viewport, font);

	const main = el("main", "folder");
	const crumbs = el("nav", "folder-crumbs");
	crumbs.setAttribute("aria-label", "Parent folders");
	parts.slice(0, -1).forEach((part, i) => {
		const link = el("a", "", decode(part));
		link.href = "file:///" + parts.slice(0, i + 1).join("/") + "/";
		crumbs.append(link, el("span", "", "/"));
	});
	const search = el("input", "folder-search");
	search.type = "search";
	search.placeholder = "Find files by name";
	search.setAttribute("aria-label", "Find files by name");
	search.autocomplete = "off";
	search.spellcheck = false;
	search.value = typeof saved.query === "string" ? saved.query : "";
	const status = el("p", "folder-status");
	status.setAttribute("role", "status");
	const list = el("div", "folder-list");
	main.append(crumbs, el("h1", "", title), search, status, list);
	document.body.replaceChildren(main);

	const day = new Intl.DateTimeFormat(undefined, { year: "numeric", month: "short", day: "numeric" });
	const link = (row, path) => {
		const a = el("a", row.dir ? "folder-dir" : "folder-file");
		a.href = base + path;
		a.dataset.path = path;
		a.append(el("span", "folder-name", row.name));
		return a;
	};
	const branch = (path) => {
		const rows = folders.get(path);
		if (!rows) return el("p", "folder-note", "This folder could not be read.");
		if (!rows.length) return el("p", "folder-note", "This folder is empty.");
		const ul = el("ul");
		for (const row of rows) {
			const at = path + row.url;
			const li = el("li");
			const a = link(row, at);
			li.append(a);
			if (row.dir) {
				const open = opened.has(at) && folders.has(at);
				a.setAttribute("aria-expanded", String(open));
				if (SKIP.has(row.name)) a.classList.add("folder-skipped");
				if (open) li.append(branch(at));
			} else {
				a.append(el("span", "folder-size", row.size), el("time", "", day.format(row.modified * 1000)));
			}
			ul.append(li);
		}
		return ul;
	};

	// ---------------------------------------------------------- The search
	// Built on the first search, not on opening the folder. Breadth first,
	// so a limit cuts the deepest files off, not the nearest.
	let index = null;
	const scan = async (mine) => {
		const queue = [{ path: "", label: "", above: [] }];
		let seen = 0;
		const visit = async ({ path, label, above }) => {
			const rows = await read(path);
			if (mine !== index) return;
			if (!rows) {
				mine.unread++;
				return;
			}
			// A link to a folder above it lists as an ordinary folder, and
			// would be followed forever: it shows up as the same rows again.
			const print = JSON.stringify(rows);
			if (rows.length && above.includes(print)) return;
			for (const row of rows) {
				if (!row.dir) {
					if (mine.files.length >= MAX_FILES) mine.capped = true;
					else mine.files.push({ row, path: path + row.url, label, lower: (label + row.name).toLowerCase() });
				} else if (!SKIP.has(row.name)) {
					queue.push({ path: path + row.url, label: label + row.name + "/", above: [...above, print] });
				}
			}
		};
		while (queue.length && mine === index && !mine.capped) {
			if (seen >= MAX_FOLDERS) {
				mine.capped = true;
				break;
			}
			const batch = queue.splice(0, 16);
			seen += batch.length;
			await Promise.all(batch.map(visit));
			if (mine === index) render();
		}
		mine.done = true;
		if (mine === index) render();
	};

	// Every word must be somewhere in the path. A name that starts with the
	// search comes first, then names holding every word, then the rest.
	const find = (query) => {
		const words = query.toLowerCase().split(/\s+/).filter(Boolean);
		const rank = ({ row }) => {
			const name = row.name.toLowerCase();
			return name.startsWith(words.join(" ")) ? 0 : words.every((w) => name.includes(w)) ? 1 : 2;
		};
		return index.files
			.filter((file) => words.every((w) => file.lower.includes(w)))
			.map((file) => ({ file, rank: rank(file) }))
			.sort((a, b) => a.rank - b.rank || a.file.lower.length - b.file.lower.length || (a.file.lower < b.file.lower ? -1 : 1))
			.map(({ file }) => file);
	};
	const results = (query) => {
		const found = find(query);
		const count = found.length === 1 ? "1 file" : `${found.length.toLocaleString()} files`;
		const notes = [index.done ? count : `Searching… ${count} so far`];
		if (found.length > MAX_SHOWN) notes.push(`first ${MAX_SHOWN} shown`);
		if (index.capped) notes.push("this folder is too large to search in full");
		if (index.unread) notes.push(`${index.unread} ${index.unread === 1 ? "folder" : "folders"} could not be read`);
		status.textContent = notes.join(" · ");
		const ul = el("ul");
		for (const { row, path, label } of found.slice(0, MAX_SHOWN)) {
			const li = el("li");
			const a = link(row, path);
			a.append(el("span", "folder-where", label));
			li.append(a);
			ul.append(li);
		}
		return ul;
	};

	const render = () => {
		const active = document.activeElement;
		const focused = list.contains(active) ? active.dataset.path : null;
		const query = search.value.trim();
		if (query && !index) {
			index = { files: [], done: false, capped: false, unread: 0 };
			scan(index);
		}
		status.textContent = "";
		list.replaceChildren(query ? results(query) : branch(""));
		if (focused !== null) {
			const again = [...list.querySelectorAll("a")].find((a) => a.dataset.path === focused);
			if (again) again.focus({ preventScroll: true });
		}
	};
	const save = () => {
		const state = { opened: [...opened], query: search.value, y: window.scrollY };
		history.replaceState({ ...history.state, localViewerFolder: state }, "");
	};

	// -------------------------------------------------------------- Events
	const toggle = async (a, open) => {
		const { path } = a.dataset;
		if (open === opened.has(path)) return;
		if (open) opened.add(path);
		else opened.delete(path);
		if (open) await read(path);
		render();
	};
	list.addEventListener("click", (event) => {
		const a = event.target.closest("a.folder-dir");
		// With a modifier it stays a link: the folder in a tab of its own.
		if (!a || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
		event.preventDefault();
		toggle(a, !opened.has(a.dataset.path));
	});
	search.addEventListener("input", render);
	document.addEventListener("keydown", (event) => {
		if (event.isComposing || event.metaKey || event.ctrlKey || event.altKey) return;
		const links = [...list.querySelectorAll("a")];
		const at = links.indexOf(document.activeElement);
		const inSearch = document.activeElement === search;
		if (event.key === "/" && !inSearch) search.select();
		else if (event.key === "Escape" && search.value) {
			search.value = "";
			search.focus();
			render();
		} else if (event.key === "Enter" && inSearch) {
			if (search.value.trim() && links.length) links[0].click();
		} else if (event.key === "ArrowDown" && (inSearch || at >= 0)) {
			if (links[at + 1]) links[at + 1].focus();
		} else if (event.key === "ArrowUp" && at >= 0) (links[at - 1] || search).focus();
		else if (event.key === "ArrowRight" && at >= 0 && links[at].matches(".folder-dir")) toggle(links[at], true);
		else if (event.key === "ArrowLeft" && at >= 0 && links[at].matches(".folder-dir")) toggle(links[at], false);
		else return;
		event.preventDefault();
	});
	window.addEventListener("pagehide", save);

	// Coming back to the tab: read again what is on show, and forget the
	// rest, so a file made meanwhile is listed and found.
	document.addEventListener("visibilitychange", async () => {
		if (document.visibilityState !== "visible") return;
		const before = new Map(folders);
		folders.clear();
		const shown = ["", ...opened];
		await Promise.all(shown.map(read));
		// A root that cannot be read now (extension reloaded) keeps its rows.
		if (!folders.get("")) folders.set("", before.get(""));
		index = null;
		const changed = shown.some((path) => JSON.stringify(folders.get(path)) !== JSON.stringify(before.get(path)));
		if (changed || search.value.trim()) render();
	});

	(async () => {
		render();
		search.focus({ preventScroll: true });
		if (!opened.size && !saved.y) return;
		await Promise.all([...opened].map(read));
		render();
		window.scrollTo(0, saved.y || 0);
	})();
})();
