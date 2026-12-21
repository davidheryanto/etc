// Marker's service worker. It puts the highlighter into a tab when asked
// (the toolbar button, a shortcut, the right-click item), shows on the
// button what state that tab is in, and writes every change to a page's
// highlights.
//
// There is no access to any page until one of those three is used: each
// grants activeTab for that tab, which is what lets chrome.scripting in. So
// nothing here runs on a page the reader has not asked for, and a page's
// highlights from an earlier visit show again only after the button is
// clicked there.
importScripts("marks-store.js", "page-key.js");

// ---------------------------------------------------------------- Inject
const FILES = ["marks-store.js", "page-key.js", "host.js", "marks.js"];
// marks.css and ui.css as one text, for the shadow root host.js makes: a
// page cannot be given a link to them without making them web-accessible,
// which would let any site see that the extension is installed.
let css = null;
const styles = () => {
	if (!css) {
		css = Promise.all(["marks.css", "ui.css"].map((f) => fetch(chrome.runtime.getURL(f)).then((r) => r.text())))
			.then((parts) => parts.join("\n"));
		css.catch(() => { css = null; });
	}
	return css;
};
const ask = (tabId, what) => chrome.tabs.sendMessage(tabId, { type: "marker", what }, { frameId: 0 });
// what: "toggle" (marker mode on or off), "highlight" (the selection, once)
// or "clear" (every highlight of the page, with an Undo there).
// A tab that already has the highlighter answers; one that does not gets it
// first. Chrome's own pages, the Web Store and a file without "Allow access
// to file URLs" refuse the injection.
const run = async (tab, what) => {
	if (!tab || tab.id == null) return;
	try {
		if (typeof (await ask(tab.id, what)) === "boolean") return;
	} catch {}
	try {
		const target = { tabId: tab.id };
		await chrome.scripting.executeScript({ target, func: (text) => { self.markerCss = text; }, args: [await styles()] });
		// As the page's own styles are (the default origin), not the user's:
		// Chrome does not paint a ::highlight() rule that comes from a user
		// style sheet.
		await chrome.scripting.insertCSS({ target, files: ["page.css"] });
		await chrome.scripting.executeScript({ target, files: FILES });
		await ask(tab.id, what);
	} catch (error) {
		console.debug("marker: not on this page —", String(error));
		refuse(tab.id);
	}
};
const refuse = (tabId) => {
	const set = (text) => chrome.action.setBadgeText({ tabId, text }).catch(() => {});
	chrome.action.setBadgeBackgroundColor({ tabId, color: "#8a8b90" }).catch(() => {});
	set("✕");
	setTimeout(() => set(""), 1500);
};

chrome.action.onClicked.addListener((tab) => run(tab, "toggle"));
chrome.commands.onCommand.addListener((command, tab) => {
	if (command === "highlight") run(tab, "highlight");
});

chrome.runtime.onInstalled.addListener(() => {
	chrome.contextMenus.removeAll(() => {
		chrome.contextMenus.create({ id: "highlight", title: "Highlight selection", contexts: ["selection"] });
		chrome.contextMenus.create({ id: "clear", title: "Delete all highlights on this page", contexts: ["action"] });
		chrome.contextMenus.create({ id: "list", title: "Pages with highlights", contexts: ["action"] });
	});
});
chrome.contextMenus.onClicked.addListener((info, tab) => {
	if (info.menuItemId === "list") chrome.tabs.create({ url: chrome.runtime.getURL("list.html") });
	// A page not yet clicked on gets the highlighter first, as a click on the
	// button would give it: its highlights show, then go, with the Undo.
	else if (info.menuItemId === "clear") run(tab, "clear");
	// The page's own text only: a selection inside a frame is not reached.
	else if (info.menuItemId === "highlight" && !info.frameId) run(tab, "highlight");
});

// ---------------------------------------------------------------- Button
// Grey until the highlighter is in the tab, gold once it is, a filled
// yellow square in marker mode. Per tab, and Chrome puts it back to grey
// when the tab loads another page.
const show = (tabId, marking) => {
	const name = marking ? "icon" : "loaded";
	chrome.action.setIcon({ tabId, path: { 16: `icons/${name}-16.png`, 32: `icons/${name}-32.png` } }).catch(() => {});
	chrome.action.setTitle({ tabId, title: marking ? "Marker on: click to stop" : "Marker: click for marker mode" }).catch(() => {});
};

// ---------------------------------------------------------------- Store
// Every change to a page's highlights comes here and is applied to the list
// as stored, one at a time per page, as in local-viewer's worker: two tabs
// on one page never write over each other, and a note sent as a tab closes
// is still written. Answers with the list as written, or null.
//
// Stored: "marks:<address>" → the list (marks-store.js), and beside it
// "page:<address>" → { title, at }, for the list page. Both go when the
// last highlight does.
const chains = new Map(); // storage key → the last change queued for it
const queue = (key, work) => {
	const done = (chains.get(key) || Promise.resolve()).then(work);
	const tail = done.then(() => {}, () => {});
	chains.set(key, tail);
	tail.then(() => { if (chains.get(key) === tail) chains.delete(key); });
	return done;
};
// The page's address as the page gives it, if that is on the origin the
// message came from; otherwise the sender's own.
const addressOf = (message, sender) => {
	try {
		const given = new URL(message.url), from = new URL(sender.url);
		if (given.protocol === from.protocol && given.host === from.host) return given.href;
	} catch {}
	return sender.url;
};
const mark = (message, sender, sendResponse) => {
	const url = addressOf(message, sender);
	const key = self.pageKey(url), meta = self.pageMeta(url);
	const title = typeof message.title === "string" ? message.title.trim().slice(0, 300) : "";
	queue(key, async () => {
		const items = await chrome.storage.local.get(key);
		const list = self.marksStore.apply(items[key], message.op);
		if (list.length) await chrome.storage.local.set({ [key]: list, [meta]: { title, at: Date.now() } });
		else await chrome.storage.local.remove([key, meta]);
		return list;
	}).then(
		(list) => sendResponse(list),
		(error) => {
			console.error(`marker could not save highlights: ${error}, ${url}`);
			sendResponse(null);
		},
	);
	return true;
};
// The list page's Delete: whole pages, by address, in the same queue.
const forget = (addresses, sendResponse) => {
	const all = (Array.isArray(addresses) ? addresses : []).filter((a) => typeof a === "string");
	Promise.all(all.map((a) => queue(self.pageKey(a), () => chrome.storage.local.remove([self.pageKey(a), self.pageMeta(a)])))).then(
		() => sendResponse(true),
		() => sendResponse(false),
	);
	return true;
};

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
	if (!message || !sender.url) return;
	if (message.type === "forget") {
		if (sender.url.split(/[?#]/)[0] === chrome.runtime.getURL("list.html")) return forget(message.addresses, sendResponse);
		return;
	}
	// From the highlighter in a tab's page itself, never from a frame in it.
	if (!sender.tab || sender.frameId) return;
	if (message.type === "state") show(sender.tab.id, !!message.marking);
	else if (message.type === "marks" && message.op && typeof message.op === "object") return mark(message, sender, sendResponse);
});
