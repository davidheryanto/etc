// Every page that has highlights, straight from this extension's own
// storage: grouped by site, the page marked most recently first. No page is
// read for this, and nothing here needs a permission.
//
// Deleting goes through the worker, in the queue its other writes use, so a
// tab adding a highlight at that moment is not written over.
(() => {
	const $ = (id) => document.getElementById(id);
	const el = (tag, className, text) => {
		const e = document.createElement(tag);
		if (className) e.className = className;
		if (text !== undefined) e.textContent = text;
		return e;
	};
	const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
	const day = (at) => (at ? new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "");

	// Two clicks: the first asks, for three seconds, in the button itself.
	const confirmButton = (label, question, act) => {
		const b = el("button", "", label);
		b.type = "button";
		let timer = 0;
		b.addEventListener("click", () => {
			if (!b.classList.contains("sure")) {
				b.classList.add("sure");
				b.textContent = question;
				timer = setTimeout(() => {
					b.classList.remove("sure");
					b.textContent = label;
				}, 3000);
				return;
			}
			clearTimeout(timer);
			b.disabled = true;
			act();
		});
		return b;
	};
	const forget = (addresses) => chrome.runtime.sendMessage({ type: "forget", addresses }).catch(() => {});

	// [{ site, at, pages: [{ address, title, at, marks }] }]
	const read = async () => {
		const items = await chrome.storage.local.get(null);
		const sites = new Map();
		for (const [key, value] of Object.entries(items)) {
			if (!key.startsWith("marks:")) continue;
			const address = key.slice(6);
			const marks = self.marksStore.normal(value).sort((a, b) => a.start - b.start);
			if (!marks.length) continue;
			const meta = items[self.pageMeta(address)] || {};
			let site = address, link = false;
			try {
				const u = new URL(address);
				site = u.protocol === "file:" ? "Files on this computer" : u.host || address;
				link = /^(https?|file):$/.test(u.protocol);
			} catch {}
			const at = Number(meta.at) || Math.max(0, ...marks.map((m) => m.created));
			const page = { address, link, title: typeof meta.title === "string" && meta.title ? meta.title : address, at, marks };
			if (!sites.has(site)) sites.set(site, { site, at: 0, pages: [] });
			const s = sites.get(site);
			s.pages.push(page);
			s.at = Math.max(s.at, at);
		}
		const list = [...sites.values()].sort((a, b) => b.at - a.at);
		for (const s of list) s.pages.sort((a, b) => b.at - a.at);
		return list;
	};

	const matches = (page, words) => {
		if (!words.length) return true;
		const hay = [page.title, page.address, ...page.marks.flatMap((m) => [m.quote, m.note])].join("\n").toLowerCase();
		return words.every((w) => hay.includes(w));
	};
	let all = [];
	const draw = () => {
		const words = $("filter").value.toLowerCase().split(/\s+/).filter(Boolean);
		const pages = all.reduce((n, s) => n + s.pages.length, 0);
		const marks = all.reduce((n, s) => n + s.pages.reduce((k, p) => k + p.marks.length, 0), 0);
		$("summary").textContent = pages ? `${plural(marks, "highlight")} on ${plural(pages, "page")}, stored in Chrome on this computer.` : "";
		$("filter").hidden = !pages;
		const out = [];
		for (const s of all) {
			const shown = s.pages.filter((p) => matches(p, words));
			if (!shown.length) continue;
			const section = el("section", "site");
			const head = el("div", "site-head");
			head.append(el("h2", "", s.site));
			if (s.pages.length > 1) {
				head.append(confirmButton("Delete all", `Delete all ${plural(s.pages.length, "page")}?`, () => forget(s.pages.map((p) => p.address))));
			}
			section.append(head);
			for (const p of shown) {
				const page = el("article", "page");
				const top = el("div", "page-head");
				const a = el("a", "", p.title);
				if (p.link) {
					a.href = p.address;
					a.target = "_blank";
					a.rel = "noreferrer";
				}
				top.append(a, confirmButton("Delete", `Delete ${plural(p.marks.length, "highlight")}?`, () => forget([p.address])));
				page.append(top, el("div", "where", [p.title === p.address ? "" : p.address, day(p.at)].filter(Boolean).join(" · ")));
				for (const m of p.marks) {
					page.append(el("blockquote", "", m.quote));
					if (m.note.trim()) page.append(el("div", "note", m.note.trim()));
				}
				section.append(page);
			}
			out.push(section);
		}
		$("sites").replaceChildren(...out);
		$("empty").hidden = out.length > 0;
		$("empty").textContent = pages
			? "No page matches the filter."
			: "Nothing yet. On any page, click Marker's button and select a passage.";
	};
	const load = () => read().then((list) => {
		all = list;
		draw();
	});
	$("filter").addEventListener("input", draw);
	chrome.storage.onChanged.addListener((changes, area) => {
		if (area === "local") load();
	});
	load();
})();
