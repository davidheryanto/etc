// Runs in libbyapp.com's outer page, which holds the reader in an iframe. It
// enlarges that iframe so the book's text fills the window: Libby's toolbar and
// the page's blank margins end up outside it. The reader keeps its size, so Libby
// never has to lay the book out again. See README.md, "How it works".
(() => {
  const READER = /^https:\/\/[^/]+\.read\.libbyapp\.com$/;
  const STEP = 1.15;
  const GLIDE = matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 200;

  let iframe, frame, scroller; // the reader, its wrapper, and what scrolls it
  let state; // the reader's last report
  let layout; // what we made of it
  let showing; // page ids on screen, to notice a turn

  // --- What is remembered -------------------------------------------------------
  // Per book: the size, and the ink of the pages seen. In libbyapp.com's own
  // storage, so the extension needs no permissions.
  // The title, from /open/loan/<card>/<title>. On the shelf there is none: the last
  // book's reader lives on there, unseen.
  const bookInAddress = () => location.pathname.match(/^\/open\/[^/]+\/[^/]+\/([^/]+)/)?.[1];
  const load = (key, otherwise) => { try { return JSON.parse(localStorage.getItem(key)) ?? otherwise; } catch { return otherwise; } };
  const save = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* full or blocked: forget */ } };
  let book, size, inks;
  const openBook = () => {
    // Once known it stays: the address changes before the old reader is gone, and
    // each book gets a reader of its own ("hello", below).
    if (inks && (book || !bookInAddress())) return;
    book = bookInAddress();
    // 0: Libby's own layout. 1: the whole page in the window. Above: that much larger.
    size = load(`libby-comfort:size:${book}`, load("libby-comfort:size", 1));
    inks = new Map(load(`libby-comfort:ink:${book}`, []));
    learn();
    block = undefined;
  };
  const learn = () => {
    const known = inks.size;
    for (const [id, ink] of state.inks) inks.set(id, ink.map((v) => Math.round(v * 1000) / 1000));
    if (book && inks.size !== known) save(`libby-comfort:ink:${book}`, [...inks].slice(-300));
  };
  const setSize = (value) => {
    size = value;
    if (book) save(`libby-comfort:size:${book}`, size);
    save("libby-comfort:size", size); // where the next book starts
  };

  // --- Layout ---------------------------------------------------------------------
  // The text block all pages of the book share, as [top, bottom, left, right]
  // fractions of the page. Text must not change size from page to page, so this is
  // the book's margin and not each page's; and the 10% of pages that stick out
  // furthest do not get to shrink the rest. Those are shown whole, by themselves.
  const SLACK = 0.008; // less than the air around the text: not worth a change
  let block;
  const textBlock = () => {
    // Art to the edge of the paper, like a cover, says nothing about margins.
    const all = [...inks.values()].filter(([t, b, l, r]) => b - t < 0.98 && r - l < 0.98);
    if (!all.length) return null;
    const drop = all.length < 10 ? 0 : Math.floor(all.length / 10);
    const edge = (i, sign) => all.map((ink) => ink[i]).sort((a, b) => sign * (a - b))[drop];
    // Left and right alike: facing pages often have mirrored margins.
    const side = Math.min(edge(2, 1), 1 - edge(3, -1));
    const fresh = [edge(0, 1), edge(1, -1), side, 1 - side];
    block = fresh.map((v, i) => (block && Math.abs(v - block[i]) <= SLACK ? block[i] : v));
    return block;
  };
  const around = (shared, ink) => {
    if (!shared || !ink) return shared ?? ink ?? [0, 1, 0, 1];
    return shared.map((v, i) => (Math.abs(ink[i] - v) <= SLACK ? v : i % 2 ? Math.max(v, ink[i]) : Math.min(v, ink[i])));
  };

  const computeLayout = () => {
    const W = document.documentElement.clientWidth, H = innerHeight;
    const shared = textBlock();
    let top = Infinity, bottom = -Infinity, left = Infinity, right = -Infinity;
    for (const { box: [x, y, w, h], ink } of state.pages) {
      const [t, b, l, r] = around(shared, ink);
      top = Math.min(top, y + t * h); bottom = Math.max(bottom, y + b * h);
      left = Math.min(left, x + l * w); right = Math.max(right, x + r * w);
    }
    const air = Math.max(10, H * 0.012); // px left clear around the text, on screen
    const byHeight = (H - 2 * air) / (bottom - top);
    const byWidth = (W - 4 * air) / (right - left);
    const whole = Math.min(byHeight, byWidth);
    // Two pages taller than the window would read down, all the way back up, and
    // down again. So a spread is shown whole at most; one page can go wider.
    const spread = state.pages.length > 1;
    const widest = spread ? whole : byWidth;
    // The page's edges on whole screen pixels, or every stroke smears over two.
    const [pageLeft, pageTop, pageWidth] = state.pages[0].box;
    const snap = (v) => Math.round(v * devicePixelRatio) / devicePixelRatio;
    const scale = snap(Math.min(whole * Math.max(size, 1), widest) * pageWidth) / pageWidth;
    const height = Math.max(H, (bottom - top) * scale + 2 * air);
    return {
      W, H, whole, widest, spread, scale, height,
      x: snap(W / 2 - ((left + right) / 2 - pageLeft) * scale) - pageLeft * scale,
      // Shorter than the window (a wide spread): centred.
      y: snap((height - (bottom - top) * scale) / 2 - (top - pageTop) * scale) - pageTop * scale,
      textLeft: W / 2 - ((right - left) / 2) * scale,
      on: size > 0 && state.mode === "reading",
    };
  };

  const matrix = ({ x, y, scale }) => `matrix(${scale}, 0, 0, ${scale}, ${x}, ${y})`;
  const own = { x: 0, y: 0, scale: 1 }; // Libby's layout, as one of ours

  const apply = ({ glide = 0 } = {}) => {
    openBook();
    const next = computeLayout();
    // Most reports change nothing here; do not stop a scroll under way for them.
    if (layout && layout.on === next.on && layout.height === next.height && layout.H === next.H && matrix(layout) === matrix(next)) {
      layout = next;
      return drawBar();
    }
    // What is on screen now, which may be halfway through the last change.
    const m = new DOMMatrix(getComputedStyle(iframe).transform);
    const before = { scale: m.a, x: m.e, y: m.f - scroller.scrollTop };
    layout = next;
    frame.toggleAttribute("data-libby-comfort", layout.on);
    scroller.toggleAttribute("data-libby-comfort-scroller", layout.on);
    frame.style.setProperty("--comfort-height", `${layout.height}px`);
    frame.style.setProperty("--comfort-transform", matrix(layout));
    const solid = [state.background, state.surface].find((c) => !/^rgba\(.*, 0\)$|^transparent$/.test(c));
    frame.style.setProperty("--comfort-surface", solid ?? "#000");
    goToPlace();
    for (const old of iframe.getAnimations()) old.cancel();
    if (glide) {
      const top = scroller.scrollTop;
      const after = layout.on ? layout : own;
      iframe.animate(
        // The scroll has already jumped to where it ends; start from what was seen.
        [{ ...before, y: before.y + top }, after].map((at) => ({ transform: matrix(at), transformOrigin: "0 0" })),
        { duration: glide, easing: "cubic-bezier(.2, 0, 0, 1)" },
      );
    }
    drawBar();
  };

  // --- Your place on the page ---------------------------------------------------
  // Kept apart from the scroll position, which is lost each time Libby's controls
  // come up and means something else at another size: how far down the page the top
  // of the window is. Or its bottom, which stays the bottom if the page turns out
  // taller once its picture has loaded.
  let place = { at: 0, bottom: false };
  const farthest = () => (layout.on ? Math.max(0, layout.height - layout.H) : 0);
  const pageBox = () => state.pages[0].box;
  const keepPlace = (y) => {
    const [, top, , height] = pageBox();
    place = { at: ((y - layout.y) / layout.scale - top) / height, bottom: farthest() > 1 && y > farthest() - 2 };
  };
  const goToPlace = () => {
    stopGliding();
    const [, top, , height] = pageBox();
    const y = place.bottom ? farthest() : (top + place.at * height) * layout.scale + layout.y;
    scroller.scrollTop = written = Math.min(farthest(), Math.max(0, y));
    tellStatus();
  };
  const TOP = { at: 0, bottom: false }, BOTTOM = { at: 1, bottom: true };

  // --- Moving through a page taller than the window ------------------------------
  let gliding = 0, target = 0; // an animated scroll under way, and where to
  let written = 0; // the last position set from here; any other is the reader's own
  const here = () => (gliding ? target : scroller.scrollTop);
  const stopGliding = () => { cancelAnimationFrame(gliding); gliding = 0; };
  const glideTo = (y, duration = GLIDE) => {
    stopGliding();
    target = Math.min(farthest(), Math.max(0, y));
    const from = scroller.scrollTop, start = performance.now();
    written = from;
    const tick = (now) => {
      // A wheel turned the other way wins over the rest of the glide.
      if (Math.abs(scroller.scrollTop - written) > 2) {
        gliding = 0;
        ui.place.getAnimations().forEach((a) => a.cancel());
        return settle();
      }
      const p = duration ? Math.min(1, Math.max(0, (now - start) / duration)) : 1;
      scroller.scrollTop = from + (target - from) * (1 - (1 - p) ** 3);
      written = scroller.scrollTop; // as the browser rounded it
      gliding = p < 1 ? requestAnimationFrame(tick) : 0;
      if (!gliding) settle();
    };
    gliding = requestAnimationFrame(tick);
    keepPlace(target);
    tellStatus();
  };
  const settle = () => {
    if (!layout?.on || gliding) return;
    if (Math.abs(scroller.scrollTop - written) > 1) keepPlace(written = scroller.scrollTop);
    tellStatus();
  };

  const move = (action) => {
    const from = here();
    const screen = layout.H * 0.85; // the rest is overlap, a few lines
    if (action === "forward") {
      glideTo(from + screen);
      markPlace(layout.H - (scroller.scrollTop - from), layout.H - (target - from));
    } else if (action === "back") glideTo(from - screen);
    else glideTo(from + (action === "line-down" ? 1 : -1) * layout.H * 0.12, GLIDE / 2);
  };

  // --- Talking to the reader -------------------------------------------------------
  let told;
  const tellStatus = () => {
    let status = "";
    if (layout.on) {
      const y = here();
      status = ["on", farthest() < 1 && "whole", farthest() - y > 2 && "down", y > 2 && "up"].filter(Boolean).join(" ");
    }
    // How many screen pixels the reader's are drawn over, for the pictures to match.
    // Behind Libby's menus they stay as they are; at Libby's own size they are Libby's.
    const density = layout.on ? layout.scale * devicePixelRatio : size ? undefined : 0;
    if (`${status} ${density}` === told) return;
    told = `${status} ${density}`;
    ask("status", { status, density });
  };
  const ask = (type, data) => iframe.contentWindow.postMessage({ libbyComfort: type, ...data }, readerOrigin);

  const steps = () => { // every size from "whole" up to where the text is as wide as the window
    const widest = layout.widest / layout.whole, list = [1];
    while (list.at(-1) * STEP < widest * 0.97) list.push(list.at(-1) * STEP);
    if (widest > 1.03) list.push(widest);
    return list;
  };
  const change = (direction) => {
    const list = steps(), now = size && Math.min(size, list.at(-1));
    const wanted = direction === "whole" ? 1
      : direction === "smaller" ? ([...list].reverse().find((s) => s < now * 0.99) ?? 0)
      : size === 0 ? 1 : list.find((s) => s > now * 1.01);
    if (wanted === undefined) { // as large as it gets here, which may be less than was chosen elsewhere
      showBar();
      if (layout.spread) tip("Two pages fill the window. For larger text, use Libby’s one-page view.");
      return;
    }
    place.bottom = false; // the line at the top of the window stays there
    setSize(wanted);
    apply({ glide: GLIDE });
    showBar();
    if (size > 1 && farthest() > 1 && teach("scrolling")) tip("→ or Space moves down the page, then turns it.");
  };

  let readerOrigin;
  addEventListener("message", (e) => {
    const type = e.data?.libbyComfort;
    if (!type || !READER.test(e.origin)) return;
    e.stopImmediatePropagation(); // not for Libby, which listens here too
    if (type === "key" && layout) {
      if (["bigger", "smaller", "whole"].includes(e.data.action)) change(e.data.action);
      else if (layout.on) move(e.data.action);
    }
    if (type === "hello") close(); // another book, which may not be one for us
    if (type === "state") {
      if (iframe?.contentWindow !== e.source) {
        close();
        iframe = [...document.querySelectorAll("iframe")].find((f) => f.contentWindow === e.source);
        if (!iframe) return;
        frame = iframe.parentElement;
        scroller = frame.parentElement;
        scroller.addEventListener("scroll", settle, { passive: true });
      }
      readerOrigin = e.origin;
      receive(e.data.state);
    }
  }, true);

  const close = () => {
    if (!iframe) return;
    stopGliding();
    clearTimeout(hideTimer);
    clearTimeout(tipTimer);
    scroller.removeEventListener("scroll", settle);
    scroller.removeAttribute("data-libby-comfort-scroller");
    frame.removeAttribute("data-libby-comfort");
    ui?.host.remove();
    iframe = ui = state = layout = told = inks = book = showing = undefined;
  };

  const receive = (next) => {
    const wasMode = state?.mode;
    state = next;
    openBook();
    learn();
    const pages = next.pages.map((p) => p.id).join();
    if (pages !== showing) {
      // One page back lands at its bottom, where you came from. A jump lands at the top.
      place = showing && order(pages) === order(showing) - 1 ? BOTTOM : TOP;
      showing = pages;
      stopGliding();
      ui?.place.getAnimations().forEach((a) => a.cancel());
      if (layout) goToPlace();
    }
    apply({ glide: wasMode && wasMode !== next.mode ? GLIDE : 0 });
    if (wasMode !== next.mode && next.mode === "reading") {
      if (performance.now() - pressed < 1000) showBar(); // and may be pressed again
      else {
        hideBar();
        if (layout.on && teach("menu")) { showBar(); tip("Click the middle of the page for Libby’s menu.  + and − change the text size.", 6000); }
      }
    }
  };
  const order = (ids) => Number(ids.match(/\d+/)?.[0] ?? 0);

  addEventListener("resize", () => { if (layout) apply(); });

  // --- The size bar, and the mark where you left off --------------------------------
  let ui, hideTimer, tipTimer, pressed = -Infinity;
  const buildUi = () => {
    const host = document.createElement("div");
    host.id = "libby-comfort";
    const root = host.attachShadow({ mode: "open" });
    root.innerHTML = `
      <style>
        :host { all: initial; }
        .bar { position: fixed; z-index: 2147483000; top: 14px; left: 50%; transform: translateX(-50%);
          display: flex; align-items: center; height: 44px; border-radius: 22px; background: #262626f2; color: #e8e8e8;
          font: 14px/1 system-ui, sans-serif; box-shadow: 0 2px 12px #0006; opacity: 0; visibility: hidden;
          transition: opacity .15s, visibility .15s; user-select: none; }
        @media (max-width: 760px) { .bar { top: 84px; } } /* no gap in the toolbar: go below it */
        .bar.low { top: auto; bottom: 18px; } /* reading starts at the top: stay off it */
        .low .tip { top: auto; bottom: 52px; }
        .bar.show { opacity: 1; visibility: visible; }
        button { all: unset; box-sizing: border-box; width: 44px; height: 44px; border-radius: 22px; text-align: center;
          font-size: 22px; line-height: 42px; cursor: pointer; }
        button:hover { background: #ffffff1f; }
        button:focus-visible { outline: 2px solid #9ecbff; outline-offset: -3px; }
        button:disabled { opacity: .3; cursor: default; background: none; }
        output { min-width: 132px; text-align: center; font-variant-numeric: tabular-nums; }
        .tip { position: absolute; top: 52px; left: 50%; transform: translateX(-50%); white-space: nowrap; padding: 9px 14px;
          border-radius: 10px; background: #262626f2; color: #cfcfcf; font-size: 13px; }
        .tip:empty { display: none; }
        .place { position: fixed; z-index: 2147482999; height: 2px; width: 28px; border-radius: 1px; background: #d9822b; opacity: 0; pointer-events: none; }
      </style>
      <div class="bar" role="group" aria-label="Text size">
        <button class="smaller" aria-label="Smaller text" title="Smaller (−)">−</button>
        <output></output>
        <button class="bigger" aria-label="Larger text" title="Larger (+)">+</button>
        <div class="tip"></div>
      </div>
      <div class="place"></div>`;
    ui = { host, bar: root.querySelector(".bar"), label: root.querySelector("output"), tip: root.querySelector(".tip"),
      smaller: root.querySelector(".smaller"), bigger: root.querySelector(".bigger"), place: root.querySelector(".place") };
    // From Libby's controls, go back to the page to see what it did.
    const press = (direction) => { pressed = performance.now(); change(direction); if (state.mode === "navigating") ask("dismiss"); };
    ui.smaller.onclick = () => press("smaller");
    ui.bigger.onclick = () => press("bigger");
    // The arrow keys only work while the reader has focus, so do not take it.
    ui.bar.addEventListener("mousedown", (e) => e.preventDefault());
    ui.bar.addEventListener("mouseenter", () => clearTimeout(hideTimer));
    ui.bar.addEventListener("mouseleave", () => { if (state.mode === "reading") hideBar(1200); });
    scroller.append(host); // so that it leaves with the book
  };

  // With Libby's controls it sits in the gap in the toolbar. While reading it only
  // comes up for a moment after the size changed.
  const drawBar = () => {
    if (!ui) buildUi();
    const widest = steps().at(-1);
    const percent = `${Math.round((size ? layout.scale : 1) * 100)}%`;
    ui.label.textContent = size === 0 ? `${percent} · Libby’s size` : size >= widest * 0.99 && widest > 1 ? `${percent} · full width` : size === 1 || widest === 1 ? `${percent} · whole page` : percent;
    ui.smaller.disabled = size === 0;
    ui.bigger.disabled = size >= widest * 0.99 && !layout.spread; // there it explains
    if (state.mode === "navigating") showBar(true);
    else if (state.mode !== "reading") hideBar();
  };
  const showBar = (stay = state.mode === "navigating") => {
    clearTimeout(hideTimer);
    // Where it was pressed it stays, to be pressed again.
    ui.bar.classList.toggle("low", state.mode === "reading" && performance.now() - pressed > 5000);
    ui.bar.classList.add("show");
    if (!stay) hideBar(2000);
  };
  const hideBar = (after = 0) => {
    clearTimeout(hideTimer);
    const hide = () => ui.bar.classList.remove("show");
    if (after) hideTimer = setTimeout(hide, after); else hide();
  };
  const tip = (text, ms = 4000) => {
    ui.tip.textContent = text;
    clearTimeout(tipTimer);
    tipTimer = setTimeout(() => { ui.tip.textContent = ""; }, ms);
    if (state.mode === "reading") hideBar(ms);
  };
  const teach = (lesson) => { // the first few times
    const times = load(`libby-comfort:taught:${lesson}`, 0);
    if (times < 3) save(`libby-comfort:taught:${lesson}`, times + 1);
    return times < 3;
  };

  // After a screenful, a tick in the margin at the line you had got to.
  // It rides up with the text, for the eye to follow.
  const markPlace = (from, to) => {
    ui.place.style.left = `${Math.max(2, layout.textLeft - 40)}px`;
    ui.place.style.top = `${to}px`;
    ui.place.getAnimations().forEach((a) => a.cancel());
    ui.place.animate([{ transform: `translateY(${from - to}px)` }, { transform: "none" }], { duration: GLIDE, easing: "cubic-bezier(.215, .61, .355, 1)" });
    ui.place.animate([{ opacity: 0 }, { opacity: 1, offset: 0.15 }, { opacity: 1, offset: 0.6 }, { opacity: 0 }], { duration: 1600 });
  };
})();
