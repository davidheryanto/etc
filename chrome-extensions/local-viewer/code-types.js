// Which files open as code (code-file.js), and as what language. Shared by
// content.js, which draws them, and worker.js, which re-reads them. The
// manifest's globs and sublime-packages/User/side_bar_extras.py repeat the
// list; test/run.mjs fails when they differ.
//
// Not here: .html, .svg and .xml, which Chrome shows as pages of their own,
// and .yaml, .yml and .csv, which it downloads.
(() => {
	// A language of highlight.js's common build. "" is code in a language it
	// lacks: line numbers, no colours. "text" is prose: no numbers, and long
	// lines wrap.
	const EXTENSIONS = {
		py: "python", pyi: "python",
		sh: "bash", bash: "bash", zsh: "bash",
		js: "javascript", mjs: "javascript", cjs: "javascript", jsx: "javascript",
		ts: "typescript", mts: "typescript", tsx: "typescript",
		css: "css", scss: "scss", less: "less",
		toml: "ini", ini: "ini", cfg: "ini", conf: "ini", lock: "ini",
		sql: "sql", graphql: "graphql", tf: "",
		go: "go", rs: "rust", rb: "ruby", php: "php", pl: "perl", lua: "lua", r: "r", R: "r",
		java: "java", kt: "kotlin", kts: "kotlin", gradle: "", swift: "swift",
		c: "c", h: "c", cc: "cpp", cpp: "cpp", hpp: "cpp", cs: "csharp",
		diff: "diff", patch: "diff", mk: "makefile",
		txt: "text",
	};
	const NAMES = {
		Makefile: "makefile",
		Dockerfile: "",
		".gitignore": "ini",
		".dockerignore": "ini",
		".editorconfig": "ini",
	};
	const own = (map, key) => (Object.hasOwn(map, key) ? map[key] : null);
	// null for a file that does not open as code.
	const language = (pathname) => {
		const name = pathname.split("/").pop();
		const dot = name.lastIndexOf(".");
		return own(NAMES, name) ?? (dot < 0 ? null : own(EXTENSIONS, name.slice(dot + 1)));
	};
	self.codeTypes = { EXTENSIONS, NAMES, language };
})();
