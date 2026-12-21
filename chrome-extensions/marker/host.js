// What a web page needs the highlighter to do differently from the viewer it
// was written for (marks.js, a copy of local-viewer's: see sync-marks.sh).
// Injected before marks.js, which reads self.marksHost.
//
// The controls live in a closed shadow root, so the page's styles do not
// reach them and its scripts cannot read a note. The highlights themselves
// are painted with the CSS Custom Highlight API: the page's DOM is not
// changed.
(() => {
	if (self.marksHost) return;
	// The worker may be gone (the extension reloaded under this tab).
	const tell = (message) => {
		try {
			chrome.runtime.sendMessage(message).catch(() => {});
		} catch {}
	};
	// A page that is dark gets the dark card. By its painted background, the
	// body's or the document's; with neither painted, by its colour scheme.
	const dark = () => {
		for (const el of [document.body, document.documentElement]) {
			const c = el && getComputedStyle(el).backgroundColor.match(/[\d.]+/g);
			if (!c || c.length < 3 || (c[3] !== undefined && Number(c[3]) < 0.5)) continue;
			return (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255 < 0.4;
		}
		return matchMedia("(prefers-color-scheme: dark)").matches && getComputedStyle(document.documentElement).colorScheme.includes("dark");
	};

	let api = null, shell = null;
	self.marksHost = {
		root: () => document.body,
		key: self.pageKey,
		// Text that is not the page's reading text.
		skip: "noscript, textarea, select, template, iframe",
		where: "on the page",
		// M and H belong to the page; the two commands in the manifest
		// (Alt+M, Alt+H by default) stand in for them.
		letters: false,
		from: () => "<" + self.pageAddress(location.href) + ">",
		// The address as it is now: a page that changes it without a load
		// (history.pushState) is another page, and the worker checks it is
		// still on the sender's origin. The title is for the list page.
		send: (op) => chrome.runtime.sendMessage({ type: "marks", op, url: location.href, title: document.title }),
		layer(ui) {
			shell = ui;
			const root = ui.attachShadow({ mode: "closed" });
			// marks.css and ui.css as text, set by the worker before this file.
			const text = self.markerCss || "";
			try {
				const sheet = new CSSStyleSheet();
				sheet.replaceSync(text);
				root.adoptedStyleSheets = [sheet];
			} catch {
				const style = document.createElement("style");
				style.textContent = text;
				root.append(style);
			}
			ui.classList.toggle("dark", dark());
			// For this extension's own scripts (and its tests): the page's
			// scripts run in another world and do not see this object.
			self.marksHost.shadow = root;
			return root;
		},
		marking: (on) => tell({ type: "state", marking: on }),
		ready(made) {
			api = made;
			const pen = self.marksHost.shadow && self.marksHost.shadow.querySelector(".marks-pen");
			if (pen) pen.title = "Marker";
			tell({ type: "state", marking: false });
		},
	};

	// The toolbar button, the shortcuts and the right-click item, by way of
	// the worker. Answers false if the highlighter could not start here (a
	// browser without the Highlight API), so the worker does not inject twice.
	chrome.runtime.onMessage.addListener((message, sender, respond) => {
		if (!message || message.type !== "marker") return;
		if (api && message.what === "toggle") api.toggle();
		else if (api && message.what === "highlight") api.highlight();
		else if (api && message.what === "clear") api.removeAll();
		respond(!!api);
	});

	// A page keeps changing after it loads: text arrives late, a framework
	// replaces the nodes a highlight was found in, the address changes with
	// no load. Looked at again a moment after the page goes quiet, and no
	// more than every two seconds on one that never does.
	let timer = 0, last = 0;
	const look = () => {
		timer = 0;
		last = Date.now();
		if (!api) return;
		if (shell) shell.classList.toggle("dark", dark());
		api.moved();
		api.refresh();
	};
	const soon = () => {
		if (!timer) timer = setTimeout(look, Math.max(500, 2000 - (Date.now() - last)));
	};
	new MutationObserver(soon).observe(document.body, { childList: true, subtree: true, characterData: true });
	addEventListener("popstate", soon);
})();
