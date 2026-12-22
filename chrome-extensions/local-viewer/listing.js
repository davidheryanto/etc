// Chrome's own page for a file:// folder, read back as data. Shared by
// folder.js, which reads the page it is on, and worker.js, which fetches the
// folders below it: both get the same HTML, a script of addRow() calls whose
// arguments are JSON.
(() => {
	// null for anything but a folder listing. A name is JSON with < escaped,
	// so </script> cannot occur inside a row. .DS_Store is Finder's, never a
	// file to read.
	const parse = (html) => {
		if (!/<script>start\(".*"\);<\/script>/.test(html)) return null;
		const rows = [];
		for (const [, args] of html.matchAll(/<script>addRow\((.*)\);<\/script>/g)) {
			let row;
			try {
				row = JSON.parse(`[${args}]`);
			} catch {
				continue;
			}
			const [name, url, dir, , size, modified] = row;
			if (name === "." || name === ".." || name === ".DS_Store") continue;
			// url comes percent-encoded, ":" and "/" included, so it cannot
			// be read as a scheme or a path.
			rows.push({ name, url: url + (dir ? "/" : ""), dir: !!dir, size, modified });
		}
		return rows;
	};

	// The folder a page may ask the worker for: at or below the folder the
	// page itself shows, on this computer. null for any other.
	const below = (page, path) => {
		const base = page.split("#")[0];
		if (!/^file:\/\/\/(?:[^?]*\/)?$/.test(base) || typeof path !== "string") return null;
		let url;
		try {
			url = new URL(path, base).href;
		} catch {
			return null;
		}
		return url.startsWith(base) && url.endsWith("/") && !/[?#]/.test(url) ? url : null;
	};

	self.folderListing = { parse, below };
})();
