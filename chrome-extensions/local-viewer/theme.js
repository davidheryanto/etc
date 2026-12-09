// Light or dark (theme.css, "Graphite"). The page follows the OS until the
// reader picks a side with the button content.js builds; the pick is kept
// in chrome.storage.local, and every open tab follows it. The only other
// thing stored there is a document's highlights (marks.js). Runs at document_start, ahead of the renderers, so
// the choice is on <html> before the first render paints where Chrome
// answers in time. Not loaded for an email draft, which is always light,
// nor carried by an export, which md2html.mjs pins light.
//
// All the CSS needs is <html data-theme="light|dark">, or neither for the
// OS setting. window.viewerTheme is for the scripts: the button, and
// mermaid.js, whose drawings have their colours baked in and so are drawn
// again when the scheme under them changes.
(() => {
	// Without light-dark() theme.css has no dark side to switch to.
	const supported = !!(window.CSS && CSS.supports("color", "light-dark(#000, #fff)"));
	const os = matchMedia("(prefers-color-scheme: dark)");
	const store = typeof chrome !== "undefined" && chrome.storage ? chrome.storage.local : null;
	const listeners = new Set();
	let choice = "auto";

	const dark = () => supported && (choice === "auto" ? os.matches : choice === "dark");
	const notify = () => {
		for (const listener of listeners) listener();
	};
	const apply = (next) => {
		next = next === "light" || next === "dark" ? next : "auto";
		if (next === choice) return;
		choice = next;
		// At document_start <html> is there already; the attribute is all
		// the stylesheet reads.
		if (choice === "auto") delete document.documentElement.dataset.theme;
		else document.documentElement.dataset.theme = choice;
		notify();
	};

	if (supported && store) {
		store.get("theme").then(({ theme }) => apply(theme), () => {});
		chrome.storage.onChanged.addListener((changes, area) => {
			if (area === "local" && changes.theme) apply(changes.theme.newValue);
		});
	}
	os.addEventListener("change", () => {
		if (choice === "auto") notify();
	});

	window.viewerTheme = {
		supported,
		choice: () => choice,
		dark,
		set: (next) => {
			apply(next);
			if (!store) return;
			// "auto" is stored as nothing at all.
			(choice === "auto" ? store.remove("theme") : store.set({ theme: choice })).catch(() => {});
		},
		onChange: (listener) => listeners.add(listener),
	};
})();
