#!/usr/bin/env node
// Runs the installed extension for real: the manifest's content-script
// matching, the service worker, its file:// fetch and the live-refresh loop —
// everything test/run.mjs has to stub. Needs only Node and a Chromium.
//
//   node test/e2e.mjs              # render + live refresh, ~10 s
//   node test/e2e.mjs coldstart    # also let the worker unload and wake it, ~1 min
//
// Why a second harness: headless Chrome will not grant an unpacked extension
// file:// access, but a headed Chromium with --load-extension does, and
// branded Google Chrome (137+) silently ignores --load-extension. So this
// wants the Playwright Chromium (found in ~/.cache/ms-playwright) or a
// Chrome for Testing build; CHROME=/path overrides. It opens a window.
//
// The browser is driven over raw CDP. A chrome://extensions tab gives access
// to chrome.developerPrivate, which is how the extension's own Errors list
// (what the card's "Errors" button shows) is switched on and read back — so
// a worker error that the content script swallows still fails the run.

import { writeFileSync, readFileSync, mkdtempSync, rmSync, readdirSync, existsSync, copyFileSync, mkdirSync, symlinkSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir, homedir } from "node:os";
import { fileURLToPath } from "node:url";
import { spawn, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..");
const PORT = 9333 + Math.floor(Math.random() * 500);
const CASE = process.argv[2] || "refresh";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString().slice(11, 23), ...a);

const chromium = () => {
	if (process.env.CHROME) return process.env.CHROME;
	const cache = join(homedir(), ".cache", "ms-playwright");
	const builds = existsSync(cache)
		? readdirSync(cache).filter((d) => /^chromium-\d+$/.test(d)).sort((a, b) => +b.slice(9) - +a.slice(9))
		: [];
	for (const b of builds) {
		const bin = join(cache, b, "chrome-linux64", "chrome");
		if (existsSync(bin)) return bin;
	}
	throw new Error("no Playwright Chromium in ~/.cache/ms-playwright; set CHROME=/path/to/chromium");
};

// Chrome derives an unpacked extension's id from its absolute path.
const ID = [...createHash("sha256").update(ROOT).digest("hex").slice(0, 32)]
	.map((c) => String.fromCharCode(97 + parseInt(c, 16))).join("");

// Minimal CDP client over Node's built-in WebSocket. Flat sessions: every
// message carries a sessionId, and events fan out to one handler.
class CDP {
	constructor(ws) { this.ws = ws; this.n = 0; this.pending = new Map(); this.handlers = []; ws.onmessage = (e) => this.receive(JSON.parse(e.data)); }
	static async open(url) { const ws = new WebSocket(url); await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; }); return new CDP(ws); }
	receive(m) {
		if (m.id) { const p = this.pending.get(m.id); if (!p) return; this.pending.delete(m.id); m.error ? p.rej(new Error(m.error.message)) : p.res(m.result); }
		else for (const f of this.handlers) f(m);
	}
	send(method, params = {}, sessionId) {
		const id = ++this.n;
		this.ws.send(JSON.stringify({ id, method, params, sessionId }));
		return new Promise((res, rej) => {
			this.pending.set(id, { res, rej });
			setTimeout(() => { if (this.pending.delete(id)) rej(new Error(`CDP timeout: ${method}`)); }, 10000);
		});
	}
	on(f) { this.handlers.push(f); }
	async attach(targetId) { const { sessionId } = await this.send("Target.attachToTarget", { targetId, flatten: true }); await this.send("Runtime.enable", {}, sessionId); return sessionId; }
	async eval(sessionId, expression) {
		const { result, exceptionDetails } = await this.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sessionId);
		if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
		return result.value;
	}
}

// ---------------------------------------------------------------- Run
const work = mkdtempSync(join(tmpdir(), "local-viewer-e2e-"));
const profile = join(work, "profile");
// One record, so the tree opens it and its value is in the page text; each
// write changes that value and returns the marker to look for.
const file = join(work, "data.jsonl");
let n = 0;
const write = () => { n++; writeFileSync(file, JSON.stringify({ id: n, msg: `write${n}` }) + "\n"); return `write${n}`; };
write();

const bin = chromium();
log("chromium:", bin);
const chrome = spawn(bin, [
	`--user-data-dir=${profile}`, `--load-extension=${ROOT}`, `--remote-debugging-port=${PORT}`,
	"--no-first-run", "--no-default-browser-check", "--window-size=900,700", "about:blank",
], { stdio: "ignore" });
const failures = [];
try {
	let wsUrl;
	for (let i = 0; i < 50 && !wsUrl; i++) {
		try { wsUrl = (await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json()).webSocketDebuggerUrl; }
		catch { await sleep(200); }
	}
	assert(wsUrl, "Chromium did not open its debugging port");
	const cdp = await CDP.open(wsUrl);

	// Watch the worker: attach to every service worker of ours as it starts
	// (paused, so nothing is missed) and log what it does. Detaching later
	// lets Chrome unload it again.
	const workers = new Map();
	const workerEvents = [];
	let starts = 0;
	cdp.on((m) => {
		if (m.method === "Target.attachedToTarget") {
			const { sessionId, targetInfo, waitingForDebugger } = m.params;
			if (targetInfo.type !== "service_worker" || !targetInfo.url.includes(ID)) {
				// A tab that changes process as it follows a link is paused
				// here too, and would never load its new page.
				if (waitingForDebugger) cdp.send("Runtime.runIfWaitingForDebugger", {}, sessionId).catch(() => {});
				return;
			}
			workers.set(sessionId, targetInfo);
			starts++;
			log("worker started");
			(async () => {
				await cdp.send("Runtime.enable", {}, sessionId);
				await cdp.send("Network.enable", {}, sessionId).catch(() => {});
				if (waitingForDebugger) await cdp.send("Runtime.runIfWaitingForDebugger", {}, sessionId);
			})().catch(() => {});
		}
		if (m.method === "Target.detachedFromTarget") workers.delete(m.params.sessionId);
		if (!workers.has(m.sessionId)) return;
		if (m.method === "Runtime.exceptionThrown") workerEvents.push("exception: " + (m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text));
		if (m.method === "Network.loadingFailed") workerEvents.push("fetch failed: " + m.params.errorText);
	});
	// The extension's isolated world in each tab, where content.js runs and
	// where worker.js injects Mermaid: only there can a probe see whether a
	// page was given the bundle.
	const isolated = new Map(); // CDP session → execution context id
	cdp.on((m) => {
		if (m.method !== "Runtime.executionContextCreated") return;
		const { id, origin, auxData } = m.params.context;
		if (auxData?.type === "isolated" && origin === `chrome-extension://${ID}`) isolated.set(m.sessionId, id);
	});
	const inWorld = async (session, expression) =>
		(await cdp.send("Runtime.evaluate", { expression, contextId: isolated.get(session), returnByValue: true }, session)).result.value;
	await cdp.send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: true, flatten: true });
	const detachWorkers = async () => { for (const sid of [...workers.keys()]) await cdp.send("Target.detachFromTarget", { sessionId: sid }).catch(() => {}); };

	// chrome://extensions: turn on developer mode and error collection, then
	// read the extension's Errors list on demand.
	const { targetId: extTarget } = await cdp.send("Target.createTarget", { url: `chrome://extensions/?id=${ID}` });
	const ext = await cdp.attach(extTarget);
	await sleep(1500);
	await cdp.eval(ext, `new Promise((r) => chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true }, r))`);
	await cdp.eval(ext, `new Promise((r) => chrome.developerPrivate.updateExtensionConfiguration({ extensionId: ${JSON.stringify(ID)}, fileAccess: true, errorCollection: true }, r))`);
	const info = async () => {
		const i = await cdp.eval(ext, `new Promise((r) => chrome.developerPrivate.getExtensionInfo(${JSON.stringify(ID)}, r)).then((i) => JSON.stringify({ name: i.name, fileAccess: i.fileAccess.isActive, errorCollection: i.errorCollection.isActive, errors: i.runtimeErrors.map((e) => e.message + " @" + e.source.split("/").pop() + " x" + e.occurrences) }))`);
		return JSON.parse(i);
	};
	const state = await info();
	assert.equal(state.name, "Local Viewer", "extension not loaded — is this a Chromium that honours --load-extension?");
	assert(state.fileAccess && state.errorCollection, "file access / error collection not on");

	// The fixture over file://, rendered by the real content script.
	const { targetId: tabTarget } = await cdp.send("Target.createTarget", { url: "file://" + file });
	const tab = await cdp.attach(tabTarget);
	const text = () => cdp.eval(tab, "document.body.innerText");
	const rendered = async (marker, ms) => {
		const t0 = Date.now();
		while (Date.now() - t0 < ms) { if ((await text()).includes(marker)) return Date.now() - t0; await sleep(200); }
		return null;
	};
	await sleep(1500);
	assert(await cdp.eval(tab, "!!document.querySelector('main.jsn')"), "tab was not taken over by the extension");
	log("rendered");

	const check = async (label, budget) => {
		const marker = write();
		const took = await rendered(marker, budget);
		if (took === null) failures.push(`${label}: not re-rendered within ${budget} ms`);
		log(label, took === null ? "NOT re-rendered" : `re-rendered in ${took} ms`);
	};
	await check("live refresh", 6000);
	await check("live refresh again", 6000);

	// A markdown file too, for the one assertion the headless harness cannot
	// make: the rail's scroll-spy runs on requestAnimationFrame, which never
	// fires there. A heading inside a closed <details> is laid out — Chrome
	// hides the contents with content-visibility rather than dropping them —
	// so the spy must skip it by visibility, or it lights an entry the
	// reader cannot see.
	const mdFile = join(work, "details.md");
	writeFileSync(mdFile, readFileSync(join(HERE, "fixtures", "details.md"), "utf8").replace("## After", '<a id="old-after"></a>\n\n## After'));
	const { targetId: mdTarget } = await cdp.send("Target.createTarget", { url: "file://" + mdFile });
	const md = await cdp.attach(mdTarget);
	await sleep(1500);
	assert(await cdp.eval(md, "!!document.querySelector('main.prose details')"), "markdown tab was not taken over, or has no <details>");
	// The bundled Inter, which only a real chrome-extension:// URL can serve:
	// a wrong path in content.js's FONTS falls back to a system sans silently.
	// Linux has no SF Pro, so the body must be Inter and data-sf unset.
	const inter = JSON.parse(await cdp.eval(md, `document.fonts.load("17px Inter").then(() => JSON.stringify({
		loaded: [...document.fonts].filter((f) => f.family === "Inter" && f.status === "loaded").map((f) => f.style),
		sf: document.documentElement.hasAttribute("data-sf"),
	}))`));
	assert.ok(inter.loaded.includes("normal"), `bundled Inter did not load: ${JSON.stringify(inter)}`);
	assert.equal(inter.sf, process.platform === "darwin", "SF Pro on a Mac only");
	log("fonts", `Inter loaded (${inter.loaded.join(", ")})`);
	const lit = await cdp.eval(md, `(async () => {
		// The summary just scrolled off the top: the heading inside sits
		// laid out ~70px below it, above the spy's 120px line, and being
		// the last heading it would win by document order.
		const outer = document.getElementById("inside-a-toggle").closest("details");
		window.scrollTo(0, outer.getBoundingClientRect().top + window.scrollY + 65);
		await new Promise((r) => setTimeout(r, 300));
		const de = document.documentElement;
		return {
			lit: document.querySelector(".toc a.active").dataset.href,
			left: de.scrollHeight - window.innerHeight - window.scrollY,
			hiddenTop: document.getElementById("inside-a-toggle").getBoundingClientRect().top,
		};
	})()`);
	// Not the spy's at-bottom mode, where the last entry wins by design.
	if (lit.left < 100) failures.push(`spy fixture too short: ${lit.left}px of page left below the toggle`);
	if (lit.hiddenTop > 120) failures.push(`hidden heading at ${lit.hiddenTop}px, not above the spy line; the scroll target is off`);
	if (lit.lit !== "#after") failures.push(`spy lit ${lit.lit} beside a closed <details>; expected #after`);
	log("closed-toggle spy", JSON.stringify(lit));
	// At the bottom the last heading wins by position, so the same skip has
	// to apply there; and opening or shutting the toggle must re-run the
	// spy on its own, with no scroll to prompt it.
	const toggled = await cdp.eval(md, `(async () => {
		const outer = document.getElementById("inside-a-toggle").closest("details");
		const settle = () => new Promise((r) => setTimeout(r, 300));
		const lit = () => document.querySelector(".toc a.active").dataset.href;
		window.scrollTo(0, document.documentElement.scrollHeight);
		await settle();
		const atBottomShut = lit();
		outer.open = true;
		await settle();
		const atBottomOpen = lit();
		outer.open = false;
		await settle();
		return { atBottomShut, atBottomOpen, atBottomShutAgain: lit() };
	})()`);
	if (toggled.atBottomShut !== "#after") failures.push(`spy lit ${toggled.atBottomShut} at the bottom with the last heading shut; expected #after`);
	if (toggled.atBottomOpen !== "#inside-a-toggle") failures.push(`spy lit ${toggled.atBottomOpen} after opening the toggle at the bottom; expected #inside-a-toggle`);
	if (toggled.atBottomShutAgain !== "#after") failures.push(`spy lit ${toggled.atBottomShutAgain} after shutting it again; expected #after`);
	log("toggle spy", JSON.stringify(toggled));
	// The export carries a copy of that spy. Same page, same probe.
	const exported = join(work, "details.html");
	execFileSync(process.execPath, [join(ROOT, "md2html.mjs"), mdFile, exported], { stdio: "ignore" });
	const { targetId: htmlTarget } = await cdp.send("Target.createTarget", { url: "file://" + exported });
	const html = await cdp.attach(htmlTarget);
	await sleep(1500);
	const exportToggled = await cdp.eval(html, `(async () => {
		const outer = document.getElementById("inside-a-toggle").closest("details");
		const settle = () => new Promise((r) => setTimeout(r, 300));
		const lit = () => document.querySelector(".toc a.active").dataset.href;
		window.scrollTo(0, document.documentElement.scrollHeight);
		await settle();
		const atBottomShut = lit();
		outer.open = true;
		await settle();
		const atBottomOpen = lit();
		outer.open = false;
		await settle();
		return { atBottomShut, atBottomOpen, atBottomShutAgain: lit() };
	})()`);
	if (JSON.stringify(exportToggled) !== JSON.stringify(toggled)) failures.push(`the export's spy disagrees with the extension's: ${JSON.stringify(exportToggled)}`);
	log("export toggle spy", JSON.stringify(exportToggled));


	// A legacy fragment works in both the extension and standalone export.
	for (const [label, session] of [["extension", md], ["export", html]]) {
		const target = await cdp.eval(session, `(async () => {
			location.hash = "old-after";
			await new Promise(r => setTimeout(r, 300));
			const a = document.getElementById("old-after");
			return { hash: location.hash, top: a.getBoundingClientRect().top,
				height: a.getBoundingClientRect().height, text: a.textContent };
		})()`);
		assert.equal(target.hash, "#old-after");
		assert.equal(target.height, 0);
		assert.equal(target.text, "");
		assert.ok(target.top >= 0 && target.top <= 20, `${label}: fragment target at ${target.top}`);
		log(label + " legacy fragment", JSON.stringify(target));
	}

	// A link to its own image opens the zoom viewer in place, in the
	// extension and in an export, in either spelling; a link elsewhere keeps
	// its click. Only here: in test/run.mjs every image is data: or remote,
	// and content.js unwraps a data: link and turns a remote image into one.
	const linkedFile = join(work, "linked.md");
	copyFileSync(join(ROOT, "icons", "128.png"), join(work, "shot.png"));
	writeFileSync(linkedFile, [
		"# Linked", "",
		"| HTML | Markdown | Elsewhere |", "|---|---|---|",
		'| <a href="shot.png"><img src="shot.png" alt="html" width="40"></a> | [<img src="shot.png" alt="markdown" width="40">](shot.png) | <a href="details.md"><img src="shot.png" alt="elsewhere" width="40"></a> |', "",
	].join("\n"));
	const linkedExport = join(work, "linked.html");
	execFileSync(process.execPath, [join(ROOT, "md2html.mjs"), linkedFile, linkedExport], { stdio: "ignore" });
	for (const [label, path] of [["extension", linkedFile], ["export", linkedExport]]) {
		const { targetId } = await cdp.send("Target.createTarget", { url: "file://" + path });
		const session = await cdp.attach(targetId);
		await sleep(1500);
		const zoom = await cdp.eval(session, `(async () => {
			const main = document.querySelector("main");
			const img = (alt) => main.querySelector('img[alt="' + alt + '"]');
			await Promise.all([...main.querySelectorAll("img")].map((i) => i.decode().catch(() => {})));
			const offered = (alt) => {
				img(alt).dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
				return img(alt).classList.contains("zoom");
			};
			const opened = (alt) => {
				img(alt).click();
				const dialog = document.querySelector("dialog.viewer");
				const shown = dialog && dialog.open ? dialog.querySelector("img").src === img(alt).src : false;
				if (dialog) dialog.close();
				return shown;
			};
			return { offered: ["html", "markdown", "elsewhere"].map(offered), opened: ["html", "markdown"].map(opened) };
		})()`);
		// A navigation the click failed to stop would land after it.
		await sleep(700);
		const stayed = await cdp.eval(session, "location.pathname");
		if (JSON.stringify(zoom.offered) !== "[true,true,false]") failures.push(`${label}: zoom offered ${JSON.stringify(zoom.offered)}; expected own-image links only`);
		if (JSON.stringify(zoom.opened) !== "[true,true]") failures.push(`${label}: a link to its own image did not open the viewer: ${JSON.stringify(zoom.opened)}`);
		if (stayed !== path) failures.push(`${label}: clicking a linked image left the page for ${stayed}`);
		log(label + " linked-image zoom", JSON.stringify({ ...zoom, stayed: stayed === path }));
	}

	// Diagrams, through the real worker: mermaid.js asks, worker.js injects
	// Mermaid's bundle into the tab with chrome.scripting, and only a page
	// with a diagram gets it. details.md, open above, has none.
	if (!isolated.has(md)) failures.push("no isolated world seen for the markdown tab");
	const plainWorld = await inWorld(md, "typeof mermaid");
	if (plainWorld !== "undefined") failures.push(`a page with no diagram was given Mermaid (typeof mermaid: ${plainWorld})`);
	const diagramFile = join(work, "diagrams.md");
	const diagramSource = readFileSync(join(HERE, "fixtures", "diagrams.md"), "utf8");
	writeFileSync(diagramFile, diagramSource);
	const { targetId: diagramTarget } = await cdp.send("Target.createTarget", { url: "file://" + diagramFile });
	const diagrams = await cdp.attach(diagramTarget);
	const drawnIn = async (session, ms) => {
		const t0 = Date.now();
		while (Date.now() - t0 < ms) {
			const n = await cdp.eval(session, "document.querySelectorAll('.diagram > svg').length").catch(() => 0);
			if (n >= 7) return Date.now() - t0;
			await sleep(200);
		}
		return null;
	};
	const firstDrawn = await drawnIn(diagrams, 10000);
	if (firstDrawn === null) failures.push("diagrams: not drawn within 10 s of opening the file");
	log("diagrams", firstDrawn === null ? "NOT drawn" : `drawn in ${firstDrawn} ms`);
	const diagramWorld = await inWorld(diagrams, "typeof mermaid");
	if (diagramWorld !== "object") failures.push(`a page with diagrams has no Mermaid in its world (typeof mermaid: ${diagramWorld})`);
	const brokenNote = await cdp.eval(diagrams, "(document.querySelector('.diagram-error') || {}).textContent || null");
	if (!/^Mermaid: Parse error on line 3:/.test(brokenNote || "")) failures.push(`diagrams: the broken fence shows ${JSON.stringify(brokenNote)}`);
	// On file:// every spelling of a far image resolves to file://evilhost,
	// the scheme-relative one included, and each is refused before loading.
	const farNotes = await cdp.eval(diagrams, "[...document.querySelectorAll('.diagram-error')].filter((p) => p.textContent.includes('a file on another computer')).length");
	if (farNotes !== 4) failures.push(`diagrams: ${farNotes} of 4 far images refused`);
	// An edit to a diagram reaches the page through the live refresh.
	writeFileSync(diagramFile, diagramSource.replace("Adobe sign-in, encrypted", "Adobe sign-in, edited"));
	const t0 = Date.now();
	let redrawn = null;
	while (Date.now() - t0 < 8000 && redrawn === null) {
		if ((await cdp.eval(diagrams, "(document.querySelector('.diagram > svg') || {}).textContent || ''")).includes("Adobe sign-in, edited")) redrawn = Date.now() - t0;
		else await sleep(200);
	}
	if (redrawn === null) failures.push("diagrams: an edited diagram was not redrawn within 8 s");
	log("diagram edit", redrawn === null ? "NOT redrawn" : `redrawn in ${redrawn} ms`);
	// The export draws the same diagrams with the bundle inline.
	const diagramExport = join(work, "diagrams.html");
	execFileSync(process.execPath, [join(ROOT, "md2html.mjs"), diagramFile, diagramExport], { stdio: "ignore" });
	const { targetId: diagramExportTarget } = await cdp.send("Target.createTarget", { url: "file://" + diagramExport });
	const exportedDiagrams = await cdp.attach(diagramExportTarget);
	const exportDrawn = await drawnIn(exportedDiagrams, 10000);
	if (exportDrawn === null) failures.push("diagrams: the export did not draw them within 10 s");
	log("export diagrams", exportDrawn === null ? "NOT drawn" : `drawn in ${exportDrawn} ms`);

	// A folder, through Chrome's own listing and the real worker: the tree,
	// the search with a link back to a parent, and Back from a file.
	const project = join(work, "a project");
	mkdirSync(join(project, "sub #1", "deep"), { recursive: true });
	writeFileSync(join(project, "sub #1", "deep", "100% target.md"), "# Target\n");
	symlinkSync(project, join(project, "sub #1", "loop"));
	const { targetId: folderTarget } = await cdp.send("Target.createTarget", { url: "file://" + encodeURI(project) });
	const folder = await cdp.attach(folderTarget);
	const until = async (label, expression) => {
		for (const t0 = Date.now(); Date.now() - t0 < 8000; await sleep(100)) if (await cdp.eval(folder, expression).catch(() => false)) return;
		failures.push(`folder: ${label}; the page shows ${JSON.stringify(await text2())}`);
	};
	const text2 = () => cdp.eval(folder, "location.href + ' ' + document.body.innerText").catch(String);
	await until("not taken over", "document.querySelectorAll('.folder-list a').length === 1");
	await cdp.eval(folder, "document.querySelector('.folder-list a').click()");
	await until("subfolder not opened", "document.querySelectorAll('.folder-list a').length === 3");
	await cdp.eval(folder, "(() => { const s = document.querySelector('.folder-search'); s.value = 'target'; s.dispatchEvent(new Event('input')); })()");
	await until("deep file not found, once", "document.querySelector('.folder-status').textContent === '1 file'");
	await cdp.eval(folder, "document.querySelector('.folder-list a').click()");
	await until("found file not opened", "document.querySelector('main.prose h1')?.textContent === 'Target'");
	await cdp.eval(folder, "history.back()");
	await until("search lost on Back", "document.querySelector('.folder-search')?.value === 'target' && document.querySelectorAll('.folder-list a').length === 1");
	log("folder", "opened, searched, and restored on Back");
	// A source file, and the link from it to its folder.
	const script = join(project, "tool.py");
	writeFileSync(script, "a = 1\n");
	await cdp.send("Page.navigate", { url: "file://" + encodeURI(script) }, folder);
	await until("source file not drawn", "document.querySelector('.code-file code')?.textContent === 'a = 1'");
	writeFileSync(script, "b = 2\n");
	await until("source file not refreshed", "document.querySelector('.code-file code')?.textContent === 'b = 2'");
	await cdp.eval(folder, "document.querySelector('.folder-link').click()");
	await until("folder link", "document.querySelector('.folder h1')?.textContent === 'a project'");
	log("code", "drawn, refreshed, and back to its folder");
	// A local web page whose address only ends in a slash is not a folder.
	writeFileSync(join(work, "app.html"), "<p>app</p>");
	for (const end of ["#/", "?p=/"]) {
		const { targetId } = await cdp.send("Target.createTarget", { url: "file://" + join(work, "app.html") + end });
		const session = await cdp.attach(targetId);
		await sleep(500);
		const margin = await cdp.eval(session, "getComputedStyle(document.body).paddingTop");
		if (margin !== "0px") failures.push(`folder: app.html${end} was given the viewer's styles`);
	}

	if (CASE === "coldstart") {
		// Hide the tab so it stops polling, let the worker idle out (~30 s),
		// then bring the tab back: its visibilitychange poll wakes the worker
		// and that first read after a cold start is the one under test.
		await detachWorkers();
		const { targetId: blank } = await cdp.send("Target.createTarget", { url: "about:blank" });
		await cdp.send("Target.activateTarget", { targetId: blank });
		assert.equal(await cdp.eval(tab, "document.visibilityState"), "hidden");
		log("tab hidden; waiting 45 s for the worker to unload");
		await sleep(45000);
		const before = starts;
		const marker = write();
		await cdp.send("Target.activateTarget", { targetId: tabTarget });
		const took = await rendered(marker, 10000);
		if (took === null) failures.push("cold start: not re-rendered within 10 s");
		if (starts === before) failures.push("worker never unloaded, so this was not a cold start");
		log("cold start", took === null ? "NOT re-rendered" : `re-rendered in ${took} ms`);
	}

	const { errors } = await info();
	if (errors.length) failures.push("extension Errors list: " + JSON.stringify(errors));
	if (workerEvents.length) failures.push("worker: " + JSON.stringify(workerEvents));
	await cdp.send("Browser.close").catch(() => {});
} catch (error) {
	failures.push(String(error.stack || error));
} finally {
	chrome.kill();
	await sleep(500);
	rmSync(work, { recursive: true, force: true });
}

if (failures.length) { for (const f of failures) console.log("FAIL", f); process.exit(1); }
console.log("ok", CASE);
