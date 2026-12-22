// The main job of this worker: read the markdown file a tab already has open
// and hand the text back, so the content script can re-render without a
// reload. The others are at the bottom: listing the folders below one a tab
// shows, putting Mermaid into a tab that has a diagram to draw, and writing a
// document's highlights. Nothing else lives
// here — no stored state, and no timer but the
// one-off hold at start-up below — so Chrome is free to unload it between
// reads and the content script's loop is the only clock. The URL is taken from the sender, which Chrome fills in from
// the tab and a message cannot forge; a read's message carries no URL at
// all, and a folder request's path is held to the sender's own folder. Anything that isn't a tab showing a supported file:// URL gets null,
// as does a file that cannot be read (mid-save, deleted), and the content
// script keeps its last good render.

// Chrome lets this worker read file:// only once it has activated the
// extension in the worker's process, and it does that a moment after the
// worker starts, on another thread, with nothing ordering the two. A read
// sent in that moment is refused, and Chrome logs "Not allowed to load local
// resource" to the Errors panel before fetch() even rejects, so a retry
// cannot keep the panel clean. Instead no read is sent until the worker is
// half a second old: a wait once per worker start, on a loop that polls once
// a second and never paints the first render. Every read waits, not only the
// first: two visible tabs can both poll inside that half second. See
// "Holding the first read" in docs/file-access-error.md.
const ready = new Promise((resolve) => setTimeout(resolve, 500));

// DIAGNOSTIC, temporary: Chrome intermittently refuses this worker's read
// with "Not allowed to load local resource" (see docs/file-access-error.md).
// Its Errors entry carries no time, so a failed read also logs the timing
// that separates the hypotheses (console.error, not warn: chrome://extensions
// Errors does not collect warnings) — a cold start fails on a young
// worker's first reads, a sleep/wake or hidden tab shows a long gap before
// the read. Timing is kept per tab and URL, so one tab cannot hide another's
// gap or reset its run of failures. A run of failures logs at its 1st, 2nd,
// 4th, 8th… read: a file renamed under an open tab fails every second for
// as long as the tab stays open, and logging each one buried the race this
// is here to catch (see "False positive" in the doc). In-memory only; it
// resets whenever Chrome unloads the worker, and an entry for a closed tab
// lives until then.
const started = Date.now();
let reads = 0;
const tabs = new Map(); // "tabId url" → { lastRead, lastOk, failing }

const seconds = (ms) => (ms / 1000).toFixed(1) + " s";

importScripts("marks-store.js", "listing.js", "code-types.js");

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
	if (!message || !sender.tab || !sender.url) return;
	if (message.type === "mermaid") return inject(sender, sendResponse);
	if (message.type === "marks") return mark(message.op, sender, sendResponse);
	if (message.type === "list") return list(message.path, sender, sendResponse);
	if (message.type !== "read") return;
	const url = sender.url.split("#")[0];
	if (!/^file:\/\/\//.test(url) || !(/\.(md|markdown|ipynb|json|jsonl)$/i.test(url) || self.codeTypes.language(url) !== null)) {
		sendResponse(null);
		return;
	}
	const key = sender.tab.id + " " + url;
	const tab = tabs.get(key) || { lastRead: 0, lastOk: 0, failing: 0 };
	tabs.set(key, tab);
	const now = Date.now();
	const gap = tab.lastRead ? seconds(now - tab.lastRead) : "none (first read)";
	const read = ++reads;
	tab.lastRead = now;
	// When the read actually goes out, after the hold: the worker's age then
	// is what says whether half a second was long enough.
	let sent = now;
	ready
		.then(() => {
			sent = Date.now();
			return fetch(url, { cache: "no-store" });
		})
		.then((response) => response.text())
		.then(
			(text) => {
				tab.lastOk = Date.now();
				tab.failing = 0;
				sendResponse(text);
			},
			(error) => {
				tab.failing += 1;
				// Powers of two: 1, 2, 4, 8…
				if ((tab.failing & (tab.failing - 1)) === 0) {
					console.error(
						`local-viewer read failed at ${new Date(now).toISOString()}: ` +
							`worker up ${seconds(sent - started)} when sent, read #${read}, ` +
							`failure ${tab.failing} in a row for this tab, ` +
							`gap since this tab's previous read ${gap}, ` +
							`last success ${tab.lastOk ? seconds(now - tab.lastOk) + " ago" : "none"}, ` +
							`${error}, ${url}`,
					);
				}
				sendResponse(null);
			},
		);
	return true;
});

// The rows of a folder at or below the one the sender's tab shows, for its
// tree and its search (folder.js). The path is the one thing here a message
// chooses, so listing.js checks it against the sender's own URL. A listing
// comes back with status 0, so what it is is told from its text. null for a
// folder that cannot be read.
const list = (path, sender, sendResponse) => {
	const url = self.folderListing.below(sender.url, path);
	if (!url) {
		sendResponse(null);
		return;
	}
	ready
		.then(() => fetch(url, { cache: "no-store" }))
		.then((response) => response.text())
		.then(
			(text) => sendResponse(self.folderListing.parse(text)),
			() => sendResponse(null),
		);
	return true;
};

// Mermaid's bundle, 5.5 MB, is no content script: a page with no diagram
// would parse it for nothing. mermaid.js asks for it, and it goes into the
// asking tab, in the extension's isolated world — the one content.js runs
// in, where it sets window.mermaid. Only for a Markdown or notebook page,
// taken from the sender as for a read; an email draft draws no diagrams.
// No hold as for a read: this is not a fetch from the worker, and Chrome
// reads the file from the extension itself.
const inject = (sender, sendResponse) => {
	const url = sender.url.split("#")[0];
	if (!/^file:\/\/\/.*\.(md|markdown|ipynb)$/i.test(url) || /\.email\.md$/i.test(url)) {
		sendResponse(false);
		return;
	}
	chrome.scripting.executeScript({ target: { tabId: sender.tab.id }, files: ["mermaid.min.js"] }).then(
		() => sendResponse(true),
		(error) => {
			console.error(`local-viewer could not load Mermaid: ${error}, ${url}`);
			sendResponse(false);
		},
	);
	return true;
};

// A document's highlights (marks.js): every change comes here, for the
// sender's own file only (from the sender, as for a read), and is applied to
// the list as stored, one change at a time per file. Two tabs on one file
// each reading the list and writing it back would lose one tab's change
// when the two overlap; here they queue. And a change sent as a tab closes
// is still written: the work no longer depends on the page being there.
// Answers with the list as written, or null if it could not be.
const chains = new Map(); // storage key → the last change queued for it
const mark = (op, sender, sendResponse) => {
	const url = sender.url.split("#")[0];
	if (!/^file:\/\/\/.*\.(md|markdown)$/i.test(url) || /\.email\.md$/i.test(url)) {
		sendResponse(null);
		return;
	}
	const key = self.marksStore.key(url);
	const run = (chains.get(key) || Promise.resolve()).then(async () => {
		const items = await chrome.storage.local.get(key);
		const list = self.marksStore.apply(items[key], op);
		if (list.length) await chrome.storage.local.set({ [key]: list });
		else await chrome.storage.local.remove(key);
		return list;
	});
	const tail = run.then(() => {}, () => {});
	chains.set(key, tail);
	tail.then(() => { if (chains.get(key) === tail) chains.delete(key); });
	run.then(
		(list) => sendResponse(list),
		(error) => {
			console.error(`local-viewer could not save highlights: ${error}, ${url}`);
			sendResponse(null);
		},
	);
	return true;
};
