// A page's address as its highlights are stored under: without the fragment,
// and without the parameters that only say where a link was clicked, so a
// page opened from a newsletter is the same page as the one opened plainly
// and shows the same highlights. Every other parameter stays, as written:
// a search, a video's id, a page number are part of which page it is.
// Shared by worker.js, host.js and list.js.
(() => {
	const TRACKING = /^(utm_\w+|fbclid|gclid|gbraid|wbraid|dclid|msclkid|yclid|twclid|ttclid|igshid|mc_cid|mc_eid|_hsenc|_hsmi|mkt_tok|vero_id|oly_anon_id|oly_enc_id|ref_src)$/i;
	const name = (part) => {
		const raw = part.split("=")[0];
		try {
			return decodeURIComponent(raw);
		} catch {
			return raw;
		}
	};
	const address = (url) => {
		try {
			const u = new URL(url);
			const kept = u.search.slice(1).split("&").filter((part) => part && !TRACKING.test(name(part)));
			// Not u.origin, which is "null" for a file.
			return u.protocol + "//" + u.host + u.pathname + (kept.length ? "?" + kept.join("&") : "");
		} catch {
			return String(url).split("#")[0];
		}
	};
	self.pageAddress = address;
	self.pageKey = (url) => "marks:" + address(url);
	// The title and date kept beside a page's highlights, for the list.
	self.pageMeta = (url) => "page:" + address(url);
})();
