// DUPLICATED: synced from local-viewer/marks-store.js by sync-marks.sh.
// Do not edit here: edit it there and re-run the script.

// A document's highlights as stored, and the four changes made to them.
// Shared by worker.js, which applies every change (one at a time per file,
// so two tabs never write over each other, and to the end even when the
// tab that asked is gone), and by marks.js, which shows a change at once
// before the worker's answer arrives.
//
// Stored under key(url) as a list of { uid, quote, prefix, suffix, start,
// note, created }. start is the mark's offset in the text when made, the
// last word between identical passages.
(() => {
	const str = (v) => (typeof v === "string" ? v : "");
	const key = (url) => "marks:" + url.split("#")[0];
	// A mark's uid comes from where it is: the same passage marked in two
	// tabs before either heard of the other's gets the same uid, so it is
	// stored once, and a note or a removal either tab sends lands on it.
	// (Two marks cannot share a place: a highlight over another is refused.)
	const uid = (m) => {
		const s = JSON.stringify([m.quote, m.prefix, m.suffix, m.start]);
		let a = 0xdeadbeef, b = 0x41c6ce57;
		for (let i = 0; i < s.length; i++) {
			const c = s.charCodeAt(i);
			a = Math.imul(a ^ c, 2654435761);
			b = Math.imul(b ^ c, 1597334677);
		}
		a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
		b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
		return "m:" + (b >>> 0).toString(36) + (a >>> 0).toString(36);
	};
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
	// | { kind: "restore", mark, onto }: the Undo of a removal, decided here
	// against the list as stored, so no tab's older copy overwrites another
	// tab's newer note. The mark already stored, under onto (the same words
	// highlighted again under another uid) or its own uid, takes the deleted
	// note if it has none of its own; with neither stored, the mark goes
	// back in.
	const apply = (list, op) => {
		list = normal(list);
		if (op.kind === "restore") {
			const [mark] = normal([op.mark]);
			if (!mark) return list;
			const there = list.find((m) => m.uid === str(op.onto)) || list.find((m) => m.uid === mark.uid);
			if (!there) return [...list, mark];
			if (there.note.trim() || !mark.note.trim()) return list;
			return list.map((m) => (m === there ? { ...m, note: mark.note } : m));
		}
		if (op.kind === "add") {
			const [mark] = normal([op.mark]);
			return mark && !list.some((m) => m.uid === mark.uid) ? [...list, mark] : list;
		}
		if (op.kind === "remove") return list.filter((m) => m.uid !== op.uid);
		if (op.kind === "note") return list.map((m) => (m.uid === op.uid ? { ...m, note: str(op.note) } : m));
		return list;
	};
	self.marksStore = { key, uid, normal, apply };
})();
