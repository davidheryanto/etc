// A source file as a page: its name, line numbers, and the text in
// highlight.js's colours. content.js calls it to draw and to redraw.
(() => {
	// Past this the highlighting itself takes seconds, on every save.
	const MAX_HIGHLIGHT = 500000;

	window.codeFile = {
		render: (source, { language, name, icons }) => {
			const el = (tag, className, text) => {
				const node = document.createElement(tag);
				if (className) node.className = className;
				if (text !== undefined) node.textContent = text;
				return node;
			};
			const main = el("main", "code-file");
			main.append(el("h1", "", name));
			if (!source) {
				main.append(el("p", "code-empty", "This file is empty."));
				return main;
			}
			// The newline that ends the last line starts no line of its own.
			const text = source.replace(/\r?\n$/, "");
			const block = el("div", "codeblock");
			const pre = el("pre", language === "text" ? "code-prose" : "");
			const code = el("code");
			if (language && language !== "text" && text.length <= MAX_HIGHLIGHT && hljs.getLanguage(language)) {
				// highlight.js escapes the source; its own spans are the only markup.
				code.innerHTML = hljs.highlight(text, { language, ignoreIllegals: true }).value;
			} else {
				code.textContent = text;
			}
			if (language !== "text") {
				// One column of its own, never selected, so a copy is the code alone.
				const count = text.split("\n").length;
				const gutter = el("span", "code-lines", Array.from({ length: count }, (_, i) => i + 1).join("\n"));
				gutter.setAttribute("aria-hidden", "true");
				pre.append(gutter);
			}
			pre.append(code);
			const copy = el("button", "copy");
			copy.type = "button";
			copy.title = "Copy";
			copy.setAttribute("aria-label", "Copy file");
			copy.innerHTML = icons.copy;
			copy.addEventListener("click", async () => {
				const done = await navigator.clipboard.writeText(source).then(() => true, () => false);
				copy.classList.add(done ? "done" : "failed");
				if (done) copy.innerHTML = icons.done;
				setTimeout(() => {
					copy.classList.remove("done", "failed");
					copy.innerHTML = icons.copy;
				}, 1500);
			});
			block.append(pre, copy);
			main.append(block);
			return main;
		},
	};
})();
