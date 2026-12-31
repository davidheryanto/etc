// Runs inside Libby's reader: the reader frame itself, and the small frame each
// book page has inside it. It reports and relays; shell.js, in the page around
// the reader, decides and does all the resizing. See README.md, "How it works".
//
// Reader frame:  what mode Libby is in, where the pages are, where their ink is;
//                and the page pictures, drawn again sharply at the size they get.
// Every frame:   the keys, because focus is in here and not in the outer page.
(() => {
  const SHELL = "https://libbyapp.com";
  if (window === window.top) return;
  const isReader = window.parent === window.top;
  let reader; // the reader frame's document, from whichever frame this is
  try { reader = isReader ? document : window.parent.document; } catch { return; }

  const tell = (type, data) => window.top.postMessage({ libbyComfort: type, ...data }, SHELL);
  // Libby keeps its state as classes on <html>: data-mode_reading, data-dir_rtl...
  const flag = (name) => reader.documentElement.className.match(new RegExp(`(?:^|\\s)data-${name}_(\\S+)`))?.[1];

  // --- Keys -----------------------------------------------------------------
  // The shell keeps its status in an attribute here, because whether a key is
  // ours or Libby's must be settled inside the event: "on", "whole" when the
  // page fits the window, "down"/"up" when there is more of it that way.
  const FORWARD = new Set(["PageDown", " "]);
  const BACK = new Set(["PageUp"]);

  const actionFor = (e) => {
    const status = reader.documentElement.dataset.libbyComfort;
    if (status === undefined || flag("mode") !== "reading" || e.altKey) return null;
    if (e.target.closest?.("input, textarea, select, [contenteditable]")) return null;
    const has = (word) => status.split(" ").includes(word);
    const command = e.metaKey || e.ctrlKey;

    // Cmd/Ctrl too: it is what a hand reaches for to get bigger text, and the
    // browser's own zoom does nothing here since Libby refits the page to it.
    // It stays the browser's where we have nothing left to do with it.
    if (e.key === "+" || e.key === "=") return "bigger";
    if (e.key === "-" || e.key === "_") return command && !has("on") ? null : "smaller";
    if (e.key === "0") return command && (!has("on") || has("whole")) ? null : "whole";
    if (command || !has("on")) return null;

    const [next, previous] = flag("dir") === "rtl" ? ["ArrowLeft", "ArrowRight"] : ["ArrowRight", "ArrowLeft"];
    if (e.key === previous || BACK.has(e.key) || (e.key === " " && e.shiftKey)) return has("up") ? "back" : null;
    if (e.key === next || FORWARD.has(e.key)) return has("down") ? "forward" : null;
    // Ours even with nowhere left to go: Libby's ↑ opens its menu, and holding ↑
    // to get to the top of the page should end there.
    if (e.key === "ArrowDown" && !has("whole")) return "line-down";
    if (e.key === "ArrowUp" && !has("whole")) return "line-up";
    return null;
  };

  addEventListener("keydown", (e) => {
    const action = actionFor(e);
    // Held down, → scrolls to the end of the page and stops there. Turning takes a
    // fresh press, or a page's last lines could go by unread.
    if (!action && e.repeat && taken.has(e.code)) {
      e.preventDefault();
      return e.stopImmediatePropagation();
    }
    if (!action) return void taken.delete(e.code); // Libby's: at the end of a page, → turns it as always
    taken.add(e.code);
    e.preventDefault();
    e.stopImmediatePropagation();
    tell("key", { action });
  }, true);

  // Libby acts on some keys as they come up, so a key we took is ours until then.
  const taken = new Set();
  addEventListener("keyup", (e) => {
    if (taken.delete(e.code)) e.stopImmediatePropagation();
  }, true);

  if (!isReader) return;
  tell("hello");

  // --- Ink: where a page's content is, as fractions of the page ---------------
  const WHOLE = [0, 1, 0, 1]; // top, bottom, left, right
  const inks = new Map(); // sheet id -> ink

  // Fixed-layout pages made from a PDF are one picture with an invisible text
  // layer over it. The layer's boxes are not trustworthy (its lines run past the
  // edge of the page), so look at the picture: small, and only for not-paper.
  const inkOfPicture = (img) => {
    const w = 252, h = Math.round((w * img.naturalHeight) / img.naturalWidth);
    const canvas = document.createElement("canvas");
    canvas.width = w; canvas.height = h;
    const g = canvas.getContext("2d", { willReadFrequently: true });
    g.fillStyle = "#fff"; g.fillRect(0, 0, w, h);
    g.drawImage(img, 0, 0, w, h);
    const px = g.getImageData(0, 0, w, h).data;
    const at = (x, y) => (y * w + x) * 4;
    const differs = (i, j) => Math.abs(px[i] - px[j]) + Math.abs(px[i + 1] - px[j + 1]) + Math.abs(px[i + 2] - px[j + 2]) > 60;
    const paper = at(1, 1);
    // Corners that disagree: art that runs off the page, so there is no margin.
    if ([at(w - 2, 1), at(1, h - 2), at(w - 2, h - 2)].some((c) => differs(paper, c))) return WHOLE;
    let t = h, b = -1, l = w, r = -1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (!differs(paper, at(x, y))) continue;
      if (y < t) t = y; if (y > b) b = y; if (x < l) l = x; if (x > r) r = x;
    }
    return b < 0 ? null : [t / h, (b + 1) / h, l / w, (r + 1) / w];
  };

  // Pages set as real HTML: the union of their text and pictures.
  const inkOfElements = (doc, w, h) => {
    let t = 1, b = 0, l = 1, r = 0;
    const add = (box) => {
      if (box.width < 1 || box.height < 1) return;
      t = Math.min(t, box.top / h); b = Math.max(b, box.bottom / h);
      l = Math.min(l, box.left / w); r = Math.max(r, box.right / w);
    };
    const texts = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
    const range = doc.createRange();
    while (texts.nextNode()) if (texts.currentNode.data.trim()) { range.selectNodeContents(texts.currentNode); add(range.getBoundingClientRect()); }
    for (const el of doc.querySelectorAll("img, svg, canvas, video")) add(el.getBoundingClientRect());
    return b <= t ? null : [t, b, l, r].map((v) => Math.min(1, Math.max(0, v)));
  };

  // Null until there is something to measure. That is never kept: a page still
  // loading looks just like a blank one, and a blank one costs nothing to ask again.
  const inkOf = (sheet) => {
    if (inks.has(sheet.id)) return inks.get(sheet.id);
    const frame = sheet.querySelector("iframe");
    const doc = frame?.contentDocument;
    if (!doc?.body || doc.readyState !== "complete" || [...doc.images].some((img) => !img.complete)) return null;
    const w = frame.clientWidth, h = frame.clientHeight;
    const picture = pictureOf(frame);
    let ink;
    if (picture) {
      try { ink = picture.naturalWidth ? inkOfPicture(picture) : WHOLE; } catch { ink = WHOLE; }
    } else ink = inkOfElements(doc, w, h);
    if (ink) inks.set(sheet.id, ink);
    return ink;
  };

  // The one picture a page made from a PDF consists of.
  const pictureOf = (frame) => {
    const doc = frame?.contentDocument;
    return doc && [...doc.images].find((img) => img.clientWidth > frame.clientWidth * 0.95 && img.clientHeight > frame.clientHeight * 0.95);
  };

  // --- Sharper pictures ---------------------------------------------------------
  // The pictures are about 1000 pixels wide, and a dense screen draws them over
  // twice that. The browser fills in by averaging neighbours, which is the blur. So
  // each is drawn again at exactly the size it has on screen: enlarged with a filter
  // that keeps edges (Lanczos), then sharpened. Sharpening stays within the darkest
  // and lightest pixel nearby; going past those is what puts halos around letters.
  const SHARPEN = 1; // 0: only the better enlarging. From about 1.5 edges turn jagged.
  const LARGEST = 2.5; // times the picture. More takes memory and shows nothing new.

  const ENLARGE = `#version 300 es
    precision highp float;
    uniform sampler2D image; uniform vec2 size; out vec4 color;
    float lanczos(float x) {
      x = abs(x) * 3.14159265;
      return x < 1e-4 ? 1. : x >= 3. * 3.14159265 ? 0. : 3. * sin(x) * sin(x / 3.) / (x * x);
    }
    void main() {
      ivec2 last = textureSize(image, 0) - 1;
      vec2 at = vec2(gl_FragCoord.x, size.y - gl_FragCoord.y) / size * vec2(last + 1) - .5;
      vec2 base = floor(at), part = at - base;
      vec3 sum = vec3(0); float weights = 0.;
      for (int y = -2; y <= 3; y++) for (int x = -2; x <= 3; x++) {
        float weight = lanczos(float(x) - part.x) * lanczos(float(y) - part.y);
        sum += weight * texelFetch(image, clamp(ivec2(base) + ivec2(x, y), ivec2(0), last), 0).rgb;
        weights += weight;
      }
      color = vec4(sum / weights, 1);
    }`;
  const SHARPER = `#version 300 es
    precision highp float;
    uniform sampler2D image; uniform vec2 size; uniform float amount, reach; out vec4 color;
    void main() {
      vec3 here = texelFetch(image, ivec2(gl_FragCoord.xy), 0).rgb, sum = here * 4., low = here, high = here;
      for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
        if (x == 0 && y == 0) continue;
        vec3 near = texture(image, (gl_FragCoord.xy + vec2(x, y) * reach) / size).rgb;
        sum += near * (x == 0 || y == 0 ? 2. : 1.);
        low = min(low, near); high = max(high, near);
      }
      color = vec4(clamp(here + (here - sum / 16.) * amount, low, high), 1);
    }`;

  // One for all pages: a browser allows only a few of these. Without WebGL, or if it
  // is taken away, the pictures are simply the browser's again.
  let gl, enlarge, sharper;
  const start = () => {
    gl = new OffscreenCanvas(1, 1).getContext("webgl2", { alpha: false, antialias: false });
    if (!gl) return;
    const program = (source) => {
      const made = gl.createProgram();
      for (const [type, code] of [
        [gl.VERTEX_SHADER, "#version 300 es\nvoid main() { gl_Position = vec4(vec2((gl_VertexID << 1) & 2, gl_VertexID & 2) * 2. - 1., 0, 1); }"],
        [gl.FRAGMENT_SHADER, source],
      ]) {
        const shader = gl.createShader(type);
        gl.shaderSource(shader, code);
        gl.compileShader(shader);
        gl.attachShader(made, shader);
      }
      gl.linkProgram(made);
      return made;
    };
    enlarge = program(ENLARGE);
    sharper = program(SHARPER);
  };
  const redraw = (img, width, height) => {
    if (gl === undefined) start();
    if (!gl || gl.isContextLost()) return null;
    gl.canvas.width = width; gl.canvas.height = height;
    gl.viewport(0, 0, width, height);
    const texture = () => {
      const made = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, made);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return made;
    };
    const run = (program, from, numbers) => {
      gl.useProgram(program);
      gl.uniform2f(gl.getUniformLocation(program, "size"), width, height);
      for (const name in numbers) gl.uniform1f(gl.getUniformLocation(program, name), numbers[name]);
      gl.bindTexture(gl.TEXTURE_2D, from);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    const larger = texture();
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    const picture = texture();
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    const buffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, larger, 0);
    run(enlarge, picture);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    run(sharper, larger, { amount: SHARPEN, reach: Math.max(1, (0.6 * width) / img.naturalWidth) });
    const fine = gl.getError() === gl.NO_ERROR;
    gl.deleteFramebuffer(buffer); gl.deleteTexture(larger); gl.deleteTexture(picture);
    return fine ? gl.canvas.transferToImageBitmap() : null;
  };

  let density = 0; // screen pixels to one of ours, from the shell; 0: leave the pictures alone
  const drawn = new Map(); // picture -> the canvas over it

  // The pages on screen now, and the ones a turn away when there is time.
  const sharpen = () => {
    const portal = reader.querySelector(".book-portal")?.getBoundingClientRect();
    if (!portal) return;
    const wanted = [];
    if (density) for (const sheet of reader.querySelectorAll(".sheet.pre-paginated")) {
      const frame = sheet.querySelector("iframe"), box = frame?.getBoundingClientRect();
      if (!box?.width) continue;
      const middle = box.left + box.width / 2, width = portal.width;
      if (middle < portal.left - width || middle > portal.right + width) continue;
      const img = pictureOf(frame);
      if (!img?.complete || !img.naturalWidth) continue;
      const times = Math.min(LARGEST, (box.width * density) / img.naturalWidth);
      if (times > 1.02) wanted.push({ img, times, visible: middle > portal.left && middle < portal.right });
    }
    for (const [img, canvas] of drawn) if (!wanted.some((w) => w.img === img)) { canvas.remove(); drawn.delete(img); }
    const todo = wanted.filter(({ img, times }) => drawn.get(img)?.width !== Math.round(img.naturalWidth * times));
    for (const page of todo) if (page.visible) draw(page);
    const next = todo.find((page) => !page.visible);
    if (next) requestIdleCallback(() => { if (draw(next)) sharpen(); });
  };
  const draw = ({ img, times }) => {
    if (!img.isConnected) return false;
    let bitmap = null;
    try { bitmap = redraw(img, Math.round(img.naturalWidth * times), Math.round(img.naturalHeight * times)); } catch { /* not ours to read */ }
    const canvas = drawn.get(img) ?? img.ownerDocument.createElement("canvas");
    if (!bitmap) { canvas.remove(); drawn.delete(img); return false; }
    canvas.width = bitmap.width; canvas.height = bitmap.height;
    canvas.getContext("bitmaprenderer").transferFromImageBitmap(bitmap);
    // Right on the picture, and so under Libby's text, links and highlights.
    canvas.style.cssText = `position: absolute; left: ${img.offsetLeft}px; top: ${img.offsetTop}px; width: ${img.clientWidth}px; height: ${img.clientHeight}px; pointer-events: none`;
    if (!canvas.isConnected) img.after(canvas);
    drawn.set(img, canvas);
    return true;
  };

  // --- Report -----------------------------------------------------------------
  let sent = "", queued = 0, settled = 0;

  const report = () => {
    queued = 0;
    const portal = reader.querySelector(".book-portal")?.getBoundingClientRect();
    // "pre-paginated" is EPUB's word for fixed layout. Other books reflow, have
    // Libby's own text size control, and are left alone.
    const sheets = [...reader.querySelectorAll(".sheet.pre-paginated")];
    if (!portal || !sheets.length) return;
    // Mid-slide, positions mean nothing; transitionend brings us back.
    // (Not "until its offset is 0": Libby may leave the strip where it stopped.)
    if (reader.querySelector("#spool")?.getAnimations().some((a) => a.playState === "running")) return;

    const pages = [];
    for (const sheet of sheets) {
      const box = sheet.querySelector("iframe")?.getBoundingClientRect();
      if (!box || box.width < 1) continue;
      const middle = box.left + box.width / 2;
      if (middle < portal.left || middle > portal.right) continue;
      pages.push({ id: sheet.id, box: [box.left, box.top, box.width, box.height], ink: inkOf(sheet) });
    }
    if (!pages.length) return;
    pages.sort((a, b) => a.box[0] - b.box[0]);
    const state = {
      mode: flag("mode"),
      background: getComputedStyle(reader.body).backgroundColor,
      surface: getComputedStyle(reader.documentElement).backgroundColor,
      pages,
      inks: [...inks],
    };
    const json = JSON.stringify(state);
    if (json !== sent) { sent = json; tell("state", { state }); }
    if (sheets.some((s) => !inks.has(s.id))) requestIdleCallback(measureOne);
    sharpen();
  };

  // The neighbours are loaded ahead; measure them before they are turned to.
  const measureOne = () => {
    if ([...reader.querySelectorAll(".sheet.pre-paginated")].find((s) => !inks.has(s.id) && inkOf(s))) look();
  };

  const look = () => { queued ||= setTimeout(report, 0); };
  new MutationObserver(look).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["class", "style"] });
  for (const type of ["transitionend", "load", "resize"]) addEventListener(type, look, true);

  addEventListener("message", (e) => {
    const type = e.data?.libbyComfort;
    if (e.origin !== SHELL || e.source !== window.parent || !type) return;
    e.stopImmediatePropagation(); // not for Libby, which listens here too
    if (type === "status") {
      reader.documentElement.dataset.libbyComfort = e.data.status;
      if ((e.data.density ?? density) !== density) {
        density = e.data.density;
        clearTimeout(settled);
        settled = setTimeout(sharpen, 220); // after the glide to the new size, not in it
      }
    }
    // The invisible button Libby lays over the page while its controls are up.
    if (type === "dismiss") reader.querySelector(".navigation > .shibui-shield")?.click();
  }, true);
})();
