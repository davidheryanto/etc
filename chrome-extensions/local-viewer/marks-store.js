// A document's highlights as stored, and the three changes made to them.
// Shared by worker.js, which applies every change (one at a time per file,
// so two tabs never write over each other, and to the end even when the
// tab that asked is gone), and by marks.js, which shows a change at once
// before the worker's answer arrives.
//
// Stored under "marks:<file URL without fragment>" as a list of
// { uid, quote, prefix, suffix, start, note, created }. The uid names a mark
// across tabs and reloads; start is its offset in the text when made, the
// last word between identical passages.
(() => {
	const str = (v) => (typeof v === "string" ? v : "");
	// Checked on the way in: a mark from before uids existed gets one every
	// tab derives the same way.
	const normal = (value) =>
		(Array.isArray(value) ? value : [])
			.filter((m) => m && typeof m === "object" && str(m.quote))
			.map((m) => ({
				uid: str(m.uid) || `legacy:${Number(m.created) || 0}:${m.quote}`,
				quote: m.quote,
				prefix: str(m.prefix),
				suffix: str(m.suffix),
				start: Number.isFinite(m.start) ? m.start : 0,
				note: str(m.note),
				created: Number(m.created) || 0,
			}));
	// { kind: "add", mark } | { kind: "remove", uid } | { kind: "note", uid, note }
	const apply = (list, op) => {
		list = normal(list);
		if (!op) return list;
		if (op.kind === "add") {
			const [mark] = normal([op.mark]);
			// Not twice: by uid for a resend, and by anchor for the same
			// passage marked in two tabs before either heard of the other's.
			const twin = (m) =>
				m.uid === mark.uid ||
				(m.quote === mark.quote && m.prefix === mark.prefix && m.suffix === mark.suffix && m.start === mark.start);
			return mark && !list.some(twin) ? [...list, mark] : list;
		}
		if (op.kind === "remove") return list.filter((m) => m.uid !== op.uid);
		if (op.kind === "note") return list.map((m) => (m.uid === op.uid ? { ...m, note: str(op.note) } : m));
		return list;
	};
	self.marksStore = { normal, apply };
})();
