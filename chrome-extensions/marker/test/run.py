#!/usr/bin/env python3
"""Runs Marker's own files in headless Chrome and checks what they do.

    python3 test/run.py          # CHROME=/path/to/chrome to override
    python3 test/run.py icons    # regenerate icons/*.png from icons/make.html

Needs only Python and Chrome. Not the installed extension: each case is a
plain page that loads the real files and stubs the chrome.* calls they make,
as local-viewer's test/run.mjs does. So the manifest, the permissions and
the injection itself (activeTab, chrome.scripting) are not covered here;
those want the extension loaded by hand.

  page    host.js + marks.js on a page whose styles are hostile to them
  viewer  local-viewer's marks.js with no host: its defaults are the viewer's
  worker  worker.js: what a click injects, and what it stores
  list    list.html
  sync    the copies from local-viewer are up to date
"""
import base64
import html
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CHROME = os.environ.get("CHROME") or next(
    (c for c in ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", shutil.which("google-chrome"), shutil.which("chromium")] if c and Path(c).exists()),
    "google-chrome",
)


class Files(SimpleHTTPRequestHandler):
    """/case.html is the case being run; everything else is this folder's
    parent, so /marker/host.js and /local-viewer/marks.js are the real files.
    Over loopback and not file://, where a page may not change its address."""
    case = ""

    def do_GET(self):
        if self.path.split("?")[0] != "/case.html":
            return super().do_GET()
        body = Files.case.encode()
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


SERVER = ThreadingHTTPServer(("127.0.0.1", 0), partial(Files, directory=str(ROOT.parent)))
threading.Thread(target=SERVER.serve_forever, daemon=True).start()
BASE = f"http://127.0.0.1:{SERVER.server_port}"


def dump(page, budget=30000):
    """The page's <pre id="out"> after it has run, as JSON."""
    Files.case = page
    with tempfile.TemporaryDirectory() as tmp:
        dom = subprocess.run(
            [CHROME, "--headless=new", "--disable-gpu", f"--user-data-dir={tmp}/profile", "--window-size=1200,800",
             f"--virtual-time-budget={budget}", "--dump-dom", BASE + "/case.html"],
            capture_output=True, text=True, timeout=120,
        ).stdout
    found = re.search(r'<pre id="out"[^>]*>(.*?)</pre>', dom, re.S)
    assert found and found.group(1), "the page wrote nothing:\n" + dom[-2000:]
    return json.loads(html.unescape(found.group(1)))


def js(value):
    return json.dumps(value).replace("</", "<\\/")


PROBE = """
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const finish = (out) => { document.getElementById("out").textContent = JSON.stringify(out); };
const go = (steps) => (async () => { const out = {}; try { await steps(out); } catch (e) { out.error = String((e && e.stack) || e); } finish(out); })();
"""

# ------------------------------------------------------------------- page
PAGE = """<!doctype html>
<html><head><meta charset="utf-8"><base href="%(root)s/"><title>A hostile page</title>
<style>
	body { margin: 40px; background: #111; color: #eee; font: 20px/1.5 Georgia, serif; }
	div { color: red !important; font-family: Courier !important; text-transform: uppercase !important; }
	button { background: red !important; border: 5px solid blue !important; width: 200px !important; height: 90px !important; }
	textarea { background: lime !important; font-size: 40px !important; }
	[hidden] { display: block !important; }
	#out { display: none !important; }
</style>
<link rel="stylesheet" href="page.css">
</head><body>
<article>
	<h1>Title</h1>
	<p id="a">Alpha beta gamma delta epsilon zeta eta theta.</p>
	<p id="b">Second paragraph with more words to pick from here.</p>
	<textarea>field words</textarea>
</article>
<pre id="out"></pre>
<script>
window.__store = {}; window.__sent = []; window.__listeners = [];
window.chrome = {
	runtime: {
		sendMessage: (m) => {
			__sent.push(m);
			if (m.type !== "marks") return Promise.resolve();
			const key = self.pageKey(m.url);
			const list = self.marksStore.apply(__store[key], m.op);
			if (list.length) __store[key] = list; else delete __store[key];
			return Promise.resolve(list);
		},
		onMessage: { addListener: (f) => __listeners.push(f) },
	},
	storage: { local: { get: async (k) => ({ [k]: __store[k] }) }, onChanged: { addListener() {} } },
};
self.markerCss = %(css)s;
</script>
<script src="marks-store.js"></script>
<script src="page-key.js"></script>
<script src="host.js"></script>
<script src="marks.js"></script>
<script>
%(probe)s
const deliver = (what) => new Promise((r) => __listeners[0]({ type: "marker", what }, {}, r));
const select = (id, from, to) => {
	const p = document.getElementById(id), r = document.createRange();
	r.setStart(p.firstChild, from); r.setEnd(p.firstChild, to);
	getSelection().removeAllRanges(); getSelection().addRange(r);
	return p;
};
const painted = () => ["lv-mark", "lv-mark-current"].reduce((n, k) => n + [...(CSS.highlights.get(k) || [])].filter((r) => !r.collapsed).length, 0);
const key = (k, from = document.body) => from.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, composed: true, cancelable: true }));
const marking = () => document.documentElement.classList.contains("marking");
const quotes = () => Object.fromEntries(Object.entries(__store).map(([k, v]) => [k.replace(/^.*\\//, ""), v.map((m) => m.quote)]));
go(async (out) => {
	await wait(50);
	const ui = document.querySelector(".marks-ui"), sh = self.marksHost.shadow;
	out.start = { closed: ui.shadowRoot === null, pen: !!sh.querySelector(".marks-pen"), inPage: !!document.querySelector(".marks-pen"), dark: ui.classList.contains("dark"), states: __sent.map((m) => [m.type, m.marking]) };

	out.toggle = { answered: await deliver("toggle"), marking: marking(), state: __sent[__sent.length - 1] };
	select("a", 6, 16).dispatchEvent(new MouseEvent("mouseup", { bubbles: true, button: 0 }));
	await wait(100);
	const sent = __sent.find((m) => m.type === "marks");
	out.made = { stored: quotes(), painted: painted(), title: sent.title, url: sent.url === location.href };

	key("m");
	out.letterM = marking();
	// Cmd+Z takes back the highlight just made; again, and it is back; a
	// third does nothing, the Undo having been the last thing done.
	const z = () => { const e = new KeyboardEvent("keydown", { key: "z", metaKey: true, bubbles: true, cancelable: true }); document.body.dispatchEvent(e); return e.defaultPrevented; };
	const count = () => (Object.values(__store)[0] || []).length;
	out.undoMade = [];
	for (let i = 0; i < 3; i++) { const took = z(); await wait(100); out.undoMade.push([took, count(), !sh.querySelector(".marks-toast").hidden]); }
	// Not from a field of the page's, where the key is the field's own.
	select("b", 30, 34).dispatchEvent(new MouseEvent("mouseup", { bubbles: true, button: 0 }));
	await wait(100);
	const field = document.querySelector("article textarea");
	const inField = new KeyboardEvent("keydown", { key: "z", metaKey: true, bubbles: true, cancelable: true });
	field.dispatchEvent(inField);
	// Nor once it is scrolled out of sight.
	document.body.style.paddingTop = "3000px";
	const offScreen = z();
	document.body.style.paddingTop = "";
	await wait(100);
	out.undoKept = [inField.defaultPrevented, offScreen, count()];
	out.undoSeen = [z(), (await wait(100), count())];
	key("Escape");
	out.escape = marking();

	select("b", 0, 6);
	await deliver("highlight");
	await wait(100);
	out.command = { stored: quotes(), painted: painted(), marking: marking() };

	// A click on the first highlight: its card, in the shadow root, unstyled by the page.
	const card = sh.querySelector(".marks-note");
	out.hiddenCard = getComputedStyle(card).display;
	const r = document.createRange();
	r.setStart(document.getElementById("a").firstChild, 8); r.setEnd(document.getElementById("a").firstChild, 9);
	const box = r.getBoundingClientRect();
	getSelection().removeAllRanges();
	document.getElementById("a").dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: box.left + 2, clientY: box.top + box.height / 2, detail: 1 }));
	await wait(50);
	const css = (e) => getComputedStyle(e);
	const del = sh.querySelector(".marks-delete");
	out.card = {
		open: !card.hidden, quote: sh.querySelector(".marks-quote").textContent,
		background: css(card).backgroundColor, quoteColor: css(sh.querySelector(".marks-quote")).color,
		transform: css(sh.querySelector(".marks-quote")).textTransform, font: css(card).fontFamily.includes("Courier"),
		button: [css(del).backgroundColor, css(del).borderTopWidth, del.offsetHeight < 40],
		rings: sh.querySelectorAll(".marks-ring").length, ticks: sh.querySelectorAll(".marks-tick").length,
	};
	// Typing a note: letters typed in the box are the box's, not shortcuts.
	key("Enter");
	const area = sh.querySelector("textarea");
	out.editing = { box: !area.hidden, boxBackground: css(area).backgroundColor, boxSize: css(area).fontSize };
	area.value = "my note";
	area.dispatchEvent(new Event("input", { bubbles: true }));
	key("m", area); key("[", area); key("Backspace", area);
	await wait(400);
	out.note = { stored: Object.values(__store)[0].map((m) => m.note), stillOpen: !card.hidden, marking: marking(), count: Object.values(__store)[0].length };
	key("Escape", area);
	out.closed = card.hidden;

	// The page replaces the paragraph a highlight was found in: found again.
	document.getElementById("a").innerHTML = "Alpha beta gamma delta epsilon zeta eta theta.";
	out.replacedNow = painted();
	await wait(2600);
	out.replacedLater = painted();

	// The address changes with no load: another page, with its own highlights.
	try {
		history.pushState(null, "", "/case.html?page=2&utm_source=mail");
		document.getElementById("b").append(" ");
		await wait(2600);
		out.moved = { painted: painted() };
		select("b", 7, 16);
		await deliver("highlight");
		await wait(100);
		out.moved.stored = quotes();
		history.pushState(null, "", "/case.html");
		document.getElementById("b").append(" ");
		await wait(2600);
		out.back = painted();
	} catch (e) { out.moved = "pushState refused: " + e.name; }

	// Every highlight of the page at once, and one Undo for them all.
	const here = () => (__store[self.pageKey(location.href)] || []).map((m) => [m.quote, m.note]);
	const before = here();
	await deliver("clear");
	await wait(200);
	const toast = sh.querySelector(".marks-toast");
	out.cleared = { before, after: here(), painted: painted(), toast: !toast.hidden && toast.firstChild.textContent };
	document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "z", metaKey: true, bubbles: true, cancelable: true }));
	await wait(200);
	out.restored = { same: JSON.stringify(here().sort()) === JSON.stringify(before.sort()), painted: painted(), toast: !toast.hidden };
	await deliver("clear");
	await wait(200);
	await deliver("clear");
	await wait(50);
	out.nothing = sh.querySelector(".marks-counter").textContent;
});
</script>
</body></html>
"""

# ----------------------------------------------------------------- viewer
VIEWER_PAGE = """<!doctype html>
<html data-theme="light"><head><meta charset="utf-8"><base href="%(viewer)s/"><title>Viewer</title>
<link rel="stylesheet" href="theme.css">
</head><body>
<main class="prose"><p id="a">Alpha beta gamma delta epsilon zeta eta theta.</p><p id="b">Second paragraph with more words.</p></main>
<pre id="out" style="display:none"></pre>
<script>
window.__store = {}; window.__sent = [];
window.chrome = {
	runtime: { sendMessage: (m) => { __sent.push(m); const key = "marks:" + location.href.split("#")[0]; const list = self.marksStore.apply(__store[key], m.op); __store[key] = list; return Promise.resolve(list); } },
	storage: { local: { get: async (k) => ({ [k]: __store[k] }) }, onChanged: { addListener() {} } },
};
</script>
<script src="marks-store.js"></script>
<script src="marks.js"></script>
<script>
%(probe)s
const select = (id, from, to) => { const p = document.getElementById(id), r = document.createRange(); r.setStart(p.firstChild, from); r.setEnd(p.firstChild, to); getSelection().removeAllRanges(); getSelection().addRange(r); return p; };
const key = (k) => document.body.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));
go(async (out) => {
	await wait(50);
	out.ui = { pen: !!document.querySelector(".marks-ui > .marks-corner .marks-pen"), shadow: !!document.querySelector(".marks-ui").shadowRoot, title: document.querySelector(".marks-pen").title };
	key("m");
	out.m = document.documentElement.classList.contains("marking");
	select("a", 6, 16).dispatchEvent(new MouseEvent("mouseup", { bubbles: true, button: 0 }));
	await wait(100);
	key("m");
	select("b", 0, 6);
	key("h");
	await wait(100);
	const list = Object.values(__store)[0];
	out.stored = list.map((m) => m.quote);
	out.key = Object.keys(__store)[0] === "marks:" + location.href;
	out.message = Object.keys(__sent[0]).sort();
	out.painted = CSS.highlights.get("lv-mark").size;
	out.ticks = document.querySelectorAll(".marks-ui .marks-tick").length;
});
</script>
</body></html>
"""

# ----------------------------------------------------------------- worker
WORKER_PAGE = """<!doctype html>
<html><head><meta charset="utf-8"><base href="%(root)s/"></head><body><pre id="out"></pre>
<script>
const calls = [], L = {}, store = {};
const ev = (name) => ({ addListener: (f) => { L[name] = f; } });
let receiver = false, blocked = false;
window.importScripts = () => {};
window.fetch = async (u) => ({ text: async () => "/* " + u.split("/").pop() + " */" });
window.chrome = {
	runtime: { getURL: (p) => "chrome-extension://x/" + p, onInstalled: ev("installed"), onMessage: ev("message") },
	action: {
		onClicked: ev("clicked"), setTitle: async () => {}, setBadgeBackgroundColor: async () => {},
		setIcon: async (o) => { calls.push(["icon", o.tabId, o.path[16]]); }, setBadgeText: async (o) => { calls.push(["badge", o.text]); },
	},
	commands: { onCommand: ev("command") },
	contextMenus: { removeAll: (f) => f(), create: (o) => calls.push(["menu", o.id, o.contexts.join()]), onClicked: ev("menu") },
	tabs: {
		sendMessage: async (id, m, o) => { calls.push(["send", m.what, o.frameId]); if (!receiver) throw new Error("Receiving end does not exist."); return true; },
		create: (o) => calls.push(["tab", o.url]),
	},
	scripting: {
		executeScript: async (o) => { if (blocked) throw new Error("Cannot access a chrome:// URL"); calls.push(["exec", o.files ? o.files.join() : "css text: " + o.args[0]]); if (o.files) receiver = true; },
		insertCSS: async (o) => { calls.push(["css", o.files.join(), o.origin]); },
	},
	storage: { local: {
		get: async (k) => ({ [k]: store[k] }), set: async (o) => { Object.assign(store, o); },
		remove: async (ks) => { for (const k of [].concat(ks)) delete store[k]; },
	} },
};
</script>
<script src="marks-store.js"></script>
<script src="page-key.js"></script>
<script src="worker.js"></script>
<script>
%(probe)s
const take = () => calls.splice(0);
const made = (quote) => ({ uid: "u:" + quote, quote, prefix: "", suffix: "", start: 1, note: "", created: 1 });
const message = (m, sender) => new Promise((r) => { const kept = L.message(m, sender, r); if (kept !== true) r("ignored"); });
const page = { tab: { id: 7 }, frameId: 0, url: "https://a.example/x" };
go(async (out) => {
	L.installed();
	out.menus = take();
	L.clicked({ id: 7 });
	await wait(50);
	out.firstClick = take();
	L.clicked({ id: 7 });
	await wait(50);
	out.secondClick = take();
	L.command("highlight", { id: 7 });
	await wait(50);
	out.command = take();
	L.menu({ menuItemId: "highlight", frameId: 0 }, { id: 7 });
	L.menu({ menuItemId: "highlight", frameId: 3 }, { id: 7 });
	L.menu({ menuItemId: "list" }, { id: 7 });
	L.menu({ menuItemId: "clear" }, { id: 7 });
	await wait(50);
	out.menu = take();
	receiver = false; blocked = true;
	L.clicked({ id: 8 });
	await wait(50);
	out.refused = take();

	await message({ type: "state", marking: true }, page);
	await message({ type: "state", marking: false }, page);
	out.icons = take();

	const add = (quote, url, sender = page) => message({ type: "marks", op: { kind: "add", mark: made(quote) }, url, title: "  A title  " }, sender);
	out.added = (await add("one", "https://a.example/x?utm_source=n&id=3#frag")).length;
	out.sameQueue = (await Promise.all([add("two", "https://a.example/x?id=3"), add("three", "https://a.example/x?id=3&fbclid=9")])).map((l) => l.length);
	await add("elsewhere", "https://evil.example/steal");
	out.fromFrame = await add("frame", "https://a.example/x", { ...page, frameId: 2 });
	out.keys = Object.keys(store).sort();
	out.meta = store["page:https://a.example/x?id=3"].title;
	out.notList = await message({ type: "forget", addresses: ["https://a.example/x?id=3"] }, page);
	out.afterNotList = Object.keys(store).length;
	out.forgot = await message({ type: "forget", addresses: ["https://a.example/x?id=3"] }, { tab: { id: 9 }, frameId: 0, url: "chrome-extension://x/list.html" });
	out.afterForget = Object.keys(store).sort();
	out.lastGone = (await message({ type: "marks", op: { kind: "remove", uid: "u:elsewhere" }, url: "https://a.example/x" }, page)).length;
	out.empty = Object.keys(store);
});
</script>
</body></html>
"""

# ------------------------------------------------------------------- list
LIST_STUB = """<script>
const mark = (quote, start, note = "") => ({ uid: "u:" + quote, quote, prefix: "", suffix: "", start, note, created: 5 });
window.__store = {
	"marks:https://a.example/old": [mark("an old passage", 3)],
	"page:https://a.example/old": { title: "Old page", at: 1000 },
	"marks:https://a.example/new": [mark("second in the page", 90), mark("first in the page", 10, "a note about it")],
	"page:https://a.example/new": { title: "New page", at: 3000 },
	"marks:https://b.example/": [mark("on another site", 1)],
	"page:https://b.example/": { title: "<b>Not markup</b>", at: 2000 },
	"marks:javascript:alert(1)": [mark("never a link", 1)],
	"marks:https://c.example/gone": [],
};
window.__forgot = []; window.__changed = [];
window.chrome = {
	runtime: { sendMessage: async (m) => { __forgot.push(m.addresses); for (const a of m.addresses) { delete __store["marks:" + a]; delete __store["page:" + a]; } for (const f of __changed) f({}, "local"); } },
	storage: { local: { get: async () => ({ ...__store }) }, onChanged: { addListener: (f) => __changed.push(f) } },
};
</script>"""
LIST_PROBE = """<pre id="out" hidden></pre><script>
%(probe)s
go(async (out) => {
	await wait(50);
	const sites = () => [...document.querySelectorAll(".site")].map((s) => [s.querySelector("h2").textContent, [...s.querySelectorAll(".page-head a")].map((a) => a.textContent)]);
	out.sites = sites();
	out.summary = document.getElementById("summary").textContent;
	out.order = [...document.querySelectorAll(".site")[0].querySelector(".page").querySelectorAll("blockquote, .note")].map((e) => e.textContent);
	out.markup = document.querySelectorAll("main b").length;
	out.links = [...document.querySelectorAll(".page-head a")].map((a) => a.getAttribute("href"));
	const filter = document.getElementById("filter");
	filter.value = "NOTE about";
	filter.dispatchEvent(new Event("input"));
	out.filtered = sites();
	filter.value = "";
	filter.dispatchEvent(new Event("input"));
	const del = document.querySelector(".page-head button");
	del.click();
	out.asked = [del.textContent, __forgot.length];
	del.click();
	await wait(50);
	out.deleted = { forgot: __forgot, sites: sites() };
	const all = document.querySelector(".site-head button");
	out.deleteAll = all ? all.textContent : null;
});
</script>"""


def case_page():
    css = (ROOT / "marks.css").read_text() + "\n" + (ROOT / "ui.css").read_text()
    out = dump(PAGE % {"root": BASE + "/marker", "css": js(css), "probe": PROBE})
    assert "error" not in out, out["error"]
    assert out["start"] == {"closed": True, "pen": True, "inPage": False, "dark": True, "states": [["state", False]]}, out["start"]
    assert out["toggle"] == {"answered": True, "marking": True, "state": {"type": "state", "marking": True}}, out["toggle"]
    assert out["made"] == {"stored": {"case.html": ["beta gamma"]}, "painted": 1, "title": "A hostile page", "url": True}, out["made"]
    assert out["letterM"] is True and out["escape"] is False, (out["letterM"], out["escape"])
    assert out["undoMade"] == [[True, 0, True], [True, 1, False], [False, 1, False]], out["undoMade"]
    assert out["undoKept"] == [False, False, 2] and out["undoSeen"] == [True, 1], (out["undoKept"], out["undoSeen"])
    assert out["command"] == {"stored": {"case.html": ["beta gamma", "Second"]}, "painted": 2, "marking": False}, out["command"]
    assert out["hiddenCard"] == "none", out["hiddenCard"]
    card = out["card"]
    assert card["open"] and card["quote"] == "beta gamma" and card["rings"] == 1 and card["ticks"] == 2, card
    # The dark card, and nothing of the page's: not its red, its capitals, its font, its buttons.
    assert card["background"] == "rgb(29, 29, 31)" and card["quoteColor"] == "rgb(161, 161, 166)", card
    assert card["transform"] == "none" and card["font"] is False, card
    assert card["button"] == ["rgba(0, 0, 0, 0)", "0px", True], card
    assert out["editing"] == {"box": True, "boxBackground": "rgb(41, 41, 44)", "boxSize": "13px"}, out["editing"]
    assert out["note"] == {"stored": ["my note", ""], "stillOpen": True, "marking": False, "count": 2}, out["note"]
    assert out["closed"] is True, out["closed"]
    assert out["replacedNow"] == 1 and out["replacedLater"] == 2, (out["replacedNow"], out["replacedLater"])
    assert out["moved"] == {"painted": 0, "stored": {"case.html": ["beta gamma", "Second"], "case.html?page=2": ["paragraph"]}}, out["moved"]
    assert out["back"] == 2, out["back"]
    assert out["cleared"] == {"before": [["Second", ""], ["beta gamma", "my note"]], "after": [], "painted": 0, "toast": "2 highlights deleted"}, out["cleared"]
    assert out["restored"] == {"same": True, "painted": 2, "toast": False}, out["restored"]
    assert out["nothing"] == "No highlights here", out["nothing"]


def case_viewer():
    out = dump(VIEWER_PAGE % {"viewer": BASE + "/local-viewer", "probe": PROBE})
    assert "error" not in out, out["error"]
    assert out == {"ui": {"pen": True, "shadow": False, "title": "Marker (M)"}, "m": True, "stored": ["beta gamma", "Second"],
                   "key": True, "message": ["op", "type"], "painted": 2, "ticks": 2}, out


def case_worker():
    out = dump(WORKER_PAGE % {"root": BASE + "/marker", "probe": PROBE})
    assert "error" not in out, out["error"]
    assert out["menus"] == [["menu", "highlight", "selection"], ["menu", "clear", "action"], ["menu", "list", "action"]], out["menus"]
    assert out["firstClick"] == [
        ["send", "toggle", 0],
        ["exec", "css text: /* marks.css */\n/* ui.css */"],
        ["css", "page.css", None],
        ["exec", "marks-store.js,page-key.js,host.js,marks.js"],
        ["send", "toggle", 0],
    ], out["firstClick"]
    assert out["secondClick"] == [["send", "toggle", 0]], out["secondClick"]
    assert out["command"] == [["send", "highlight", 0]], out["command"]
    assert out["menu"] == [["send", "highlight", 0], ["tab", "chrome-extension://x/list.html"], ["send", "clear", 0]], out["menu"]
    assert out["refused"] == [["send", "toggle", 0], ["badge", "✕"]], out["refused"]
    assert out["icons"] == [["icon", 7, "icons/icon-16.png"], ["icon", 7, "icons/loaded-16.png"]], out["icons"]
    assert out["added"] == 1 and out["sameQueue"] == [2, 3], (out["added"], out["sameQueue"])
    assert out["fromFrame"] == "ignored", out["fromFrame"]
    # A tracking parameter and the fragment are not part of the page; an
    # address on another origin is not believed.
    assert out["keys"] == ["marks:https://a.example/x", "marks:https://a.example/x?id=3", "page:https://a.example/x", "page:https://a.example/x?id=3"], out["keys"]
    assert out["meta"] == "A title", out["meta"]
    assert out["notList"] == "ignored" and out["afterNotList"] == 4, (out["notList"], out["afterNotList"])
    assert out["forgot"] is True and out["afterForget"] == ["marks:https://a.example/x", "page:https://a.example/x"], out["afterForget"]
    assert out["lastGone"] == 0 and out["empty"] == [], (out["lastGone"], out["empty"])


def case_list():
    page = (ROOT / "list.html").read_text()
    page = page.replace("<head>", f'<head><base href="{BASE}/marker/">', 1)
    page = page.replace('<script src="marks-store.js">', LIST_STUB + '<script src="marks-store.js">', 1)
    page = page.replace("</body>", LIST_PROBE % {"probe": PROBE} + "</body>", 1)
    out = dump(page)
    assert "error" not in out, out["error"]
    assert out["sites"] == [["a.example", ["New page", "Old page"]], ["b.example", ["<b>Not markup</b>"]], ["javascript:alert(1)", ["javascript:alert(1)"]]], out["sites"]
    assert out["summary"] == "5 highlights on 4 pages, stored in Chrome on this computer.", out["summary"]
    assert out["order"] == ["first in the page", "a note about it", "second in the page"], out["order"]
    assert out["markup"] == 0, out["markup"]
    assert out["links"] == ["https://a.example/new", "https://a.example/old", "https://b.example/", None], out["links"]
    assert out["filtered"] == [["a.example", ["New page"]]], out["filtered"]
    assert out["asked"] == ["Delete 2 highlights?", 0], out["asked"]
    assert out["deleted"]["forgot"] == [["https://a.example/new"]], out["deleted"]
    assert out["deleted"]["sites"][:2] == [["b.example", ["<b>Not markup</b>"]], ["a.example", ["Old page"]]], out["deleted"]
    assert out["deleteAll"] is None, out["deleteAll"]


def case_sync():
    done = subprocess.run([str(ROOT / "sync-marks.sh"), "--check"], capture_output=True, text=True)
    assert done.returncode == 0, done.stderr


def icons():
    out = dump((ROOT / "icons" / "make.html").read_text(), budget=1000)
    for name, data in out.items():
        (ROOT / "icons" / f"{name}.png").write_bytes(base64.b64decode(data))
    print("wrote", ", ".join(sorted(out)))


if __name__ == "__main__":
    if sys.argv[1:] == ["icons"]:
        icons()
        sys.exit()
    cases = {"sync": case_sync, "page": case_page, "viewer": case_viewer, "worker": case_worker, "list": case_list}
    failed = 0
    for name in sys.argv[1:] or cases:
        try:
            cases[name]()
            print("ok  ", name)
        except AssertionError as error:
            failed += 1
            print("FAIL", name, "\n     ", error)
    sys.exit(1 if failed else 0)
