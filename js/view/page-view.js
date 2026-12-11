// Page view: every page stacked in one column that scrolls with the window,
// like a PDF viewer, with a strip of thumbnails beside it.
//
// Only pages near the screen are drawn. The page number box and the strip
// follow the scroll, zoom applies to every page, and the page tools (crop,
// sign, redact) work on whichever page the pointer is over.
//
// Each page on screen is a "record": { id, p (the page), i (its place),
// el (.pv), box (.pbox), img, tl (text layer), ov (overlay), near }.
import { state, snap, render, blankPage, pageKey } from "../core/state.js";
import { $, $$, undoToast, ICON } from "../core/dom.js";
import { t } from "../core/text.js";
import { drawPage } from "./render-page.js";
import { paintOverlay } from "./overlay.js";
import { fitSize, pageThumb, moveTo, duplicateAt, setDragId, getDragId, fileGroups } from "./grid.js";
import { touchType } from "./touch.js";

// 100% zoom makes a page fill the width of the view (up to 1100 px), so it
// can be read without zooming.
const MAX_WIDTH = 1100,
  SIDE = 22, // space beside the pages inside the scroller
  BIG_PX = 1400, // the normal picture; a sharper one is drawn when zoomed in
  READ_LINE = 0.35; // the page across this line of the view is "the current page"

let zoom = 1,
  fitMode = "whole", // "width", "whole", or "" after zooming by hand
  heldFit = false, // true while a tool is open, so its bar does not resize the pages
  curId = null, // id of the current page
  guardY = null, // scroll position we set ourselves (so it doesn't change the page)
  locked = false, // true while a tool drags, so the page can't change under it
  sharpTimer = 0,
  sharpRun = 0,
  sharpBusy = 0,
  io = null, // wakes pages near the screen
  vio = null; // tracks pages on the screen

const recs = new Map(), // page id -> record
  byEl = new Map(), // .pv element -> record
  visible = new Set(), // records on the screen now
  drawQueue = [],
  sharpCache = new Map(), // page id -> { px, fx, url }
  switchHooks = [];
let drawing = 0;

// Tools can draw extra things (like the box being dragged) on the overlay.
let extraPainter = null;
export function setExtraPainter(fn) {
  extraPainter = fn;
}
export let activeMark = -1;
export function setActiveMark(i) {
  activeMark = i;
}
// Called when another page becomes the current one.
export function onPageSwitch(fn) {
  switchHooks.push(fn);
}
export function lockCurrent(on) {
  locked = on;
}

export const currentPage = () => state.pages[state.cur];
const curRec = () => recs.get(curId);
const pagesEl = () => $("#pages");
// Height of the top bar when it stays pinned (on phones it scrolls away).
const stuckHeight = () =>
  getComputedStyle($("#ptop")).position === "sticky" ? $("#ptop").offsetHeight : 0;

// ---- Sizes

const availWidth = () => Math.max(120, Math.min(pagesEl().clientWidth - SIDE * 2, MAX_WIDTH));
const fitWidth = (p) => fitSize(p, availWidth(), Infinity);

// Height of the part of the window the pages can use.
function viewHeight() {
  const dock = $("#dock");
  return Math.max(
    240,
    window.innerHeight -
      stuckHeight() -
      $(".fbar").offsetHeight -
      (dock && !dock.hidden ? dock.offsetHeight : 0) -
      24,
  );
}

// The smallest zoom shows the whole page at once.
function minZoom(p) {
  const whole = fitSize(p, availWidth(), viewHeight() * 0.96);
  return Math.min(1, whole.w / fitWidth(p).w);
}

// Size of a page picture on screen, in device pixels (longest side).
function shownPx(p) {
  const d = fitWidth(p);
  return Math.max(d.w, d.h) * zoom * (window.devicePixelRatio || 1);
}
const needsSharp = (p) => shownPx(p) > BIG_PX * 1.1;

function bestPicture(p) {
  const e = sharpCache.get(p.id);
  return needsSharp(p) && e && e.fx === p.fx ? e.url : p.big || p.thumb;
}

// Tells the page how tall the bars around the pages are.
function syncDock() {
  const dock = $("#dock"),
    root = document.documentElement.style;
  root.setProperty("--dockh", (dock && !dock.hidden ? dock.offsetHeight : 0) + "px");
  root.setProperty("--ptop", stuckHeight() + "px");
}

function sizeRec(rec) {
  const p = rec.p,
    d = fitWidth(p),
    w = d.w * zoom,
    h = d.h * zoom,
    sideways = p.rot % 180 !== 0;
  rec.el.style.width = (sideways ? h : w) + "px";
  rec.el.style.height = (sideways ? w : h) + "px";
  rec.box.style.width = w + "px";
  rec.box.style.height = h + "px";
  rec.box.style.transform = "translate(-50%,-50%) rotate(" + p.rot + "deg)";
  rec.tl.style.width = p.w + "px";
  rec.tl.style.height = p.h + "px";
  rec.tl.style.transform = "scale(" + w / p.w + ")";
}

// Sizes every page for the current zoom.
function layoutAll() {
  syncDock();
  const p = (curRec() || {}).p || currentPage();
  if (p) {
    const least = minZoom(p);
    if (fitMode === "width") zoom = 1;
    else if (fitMode === "whole") zoom = least;
    zoom = Math.max(least, Math.min(5, zoom));
    $("#zfit").setAttribute("aria-pressed", Math.abs(zoom - 1) < 0.01);
    $("#zwhole").setAttribute("aria-pressed", Math.abs(zoom - least) < 0.01);
  }
  $("#zpct").textContent = Math.round(zoom * 100) + "%";
  recs.forEach(sizeRec);
}

// ---- Keeping your place while sizes change

// The line across the visible pages that decides which page is current.
function readY() {
  const top = Math.max(0, $("#ptop").getBoundingClientRect().bottom),
    bottom = Math.min(window.innerHeight, $(".fbar").getBoundingClientRect().top);
  return top + Math.max(0, bottom - top) * READ_LINE;
}

function captureAnchor() {
  const rec = curRec();
  if (!rec || !rec.el.isConnected || !rec.el.offsetHeight) return null;
  const r = rec.el.getBoundingClientRect();
  return { id: rec.id, frac: (readY() - r.top) / r.height };
}

function restoreAnchor(a) {
  const rec = a && recs.get(a.id);
  if (!rec) return;
  const r = rec.el.getBoundingClientRect(),
    dy = r.top + a.frac * r.height - readY();
  if (Math.abs(dy) > 0.5) window.scrollBy(0, dy);
  guardY = window.scrollY;
}

// Scrolls so a page starts just under the bars at the top. Without
// `force`, a page that is already well placed stays where it is.
function scrollToRec(rec, force) {
  if (!rec || !rec.el.offsetHeight) return;
  const r = rec.el.getBoundingClientRect(),
    stuck = Math.max(0, $("#ptop").getBoundingClientRect().bottom);
  if (!force && r.top >= stuck - 4 && r.top <= stuck + viewHeight() * 0.5) return;
  window.scrollTo(0, Math.max(0, r.top + window.scrollY - stuckHeight() - 12));
  guardY = window.scrollY;
}

// ---- The current page

function updateHint() {
  const rec = curRec();
  $("#zhint").textContent =
    rec && rec.tlKey && !rec.kind && state.scanned[pageKey(rec.p)]
      ? t("Scanned page. Run OCR to select its text.")
      : "";
}

// Shows which page is current: the strip, the page number, the buttons.
function updateCurUI() {
  const n = state.pages.length,
    p = currentPage();
  if (!p) return;
  recs.forEach((r) => r.el.classList.toggle("cur", r.id === curId));
  $$("#strip .st").forEach((b, k) => {
    b.classList.toggle("cur", k === state.cur);
    if (k === state.cur) b.setAttribute("aria-current", "page");
    else b.removeAttribute("aria-current");
  });
  const num = $("#fnum");
  if (document.activeElement !== num) num.value = state.cur + 1;
  num.max = n;
  $("#ftotal").textContent = n;
  $("#fprev").disabled = $("#fl").disabled = state.cur === 0;
  $("#fnext").disabled = $("#fr").disabled = state.cur === n - 1;
  $("#fsel").setAttribute("aria-pressed", p.sel);
  $("#fsel").title = p.sel ? t("Selected - press to unselect") : t("Select this page");
  $("#fsel").setAttribute("aria-label", $("#fsel").title);
  updateHint();
  keepInStrip($("#strip .st.cur"));
}

function setCurrent(i) {
  const p = state.pages[i];
  if (!p) return;
  const changed = p.id !== curId,
    prev = curRec();
  state.cur = i;
  curId = p.id;
  if (changed) {
    activeMark = -1;
    switchHooks.forEach((f) => f());
  }
  updateCurUI();
  if (changed) {
    if (prev) paintRec(prev);
    if (curRec()) paintRec(curRec());
    sharpen();
  }
}

// Picks the page across the reading line while the window scrolls.
function syncCurrent() {
  if (locked || state.view !== "focus" || !visible.size) return;
  if (guardY !== null) {
    if (Math.abs(window.scrollY - guardY) < 2) return;
    guardY = null;
  }
  const list = [...visible].filter((r) => recs.get(r.id) === r).sort((a, b) => a.i - b.i);
  if (!list.length) return;
  let best = null;
  const atEnd = window.scrollY > 0 && window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
  if (atEnd) best = list[list.length - 1];
  else {
    const y = readY();
    let bd = Infinity;
    list.forEach((r) => {
      const b = r.el.getBoundingClientRect(),
        d = y < b.top ? b.top - y : y > b.bottom ? y - b.bottom : 0;
      if (d < bd) {
        bd = d;
        best = r;
      }
    });
  }
  if (best && best.i !== state.cur) setCurrent(best.i);
}

export function openPage(i) {
  const p = state.pages[i];
  if (!p) return;
  setCurrent(i);
  scrollToRec(recs.get(p.id), true);
}

// ---- For the page tools

// Makes the page under a pointer the current one. Returns its box (the
// element the pointer position is measured against).
export function pickPage(target) {
  const el = target && target.closest && target.closest(".pv"),
    rec = el && byEl.get(el);
  if (!rec) return null;
  if (rec.i !== state.cur) setCurrent(rec.i);
  return rec.box;
}

// The part of the screen where pages are visible (between the bars).
export function viewRect() {
  const pr = pagesEl().getBoundingClientRect();
  return {
    top: Math.max(0, $("#ptop").getBoundingClientRect().bottom),
    bottom: Math.min(window.innerHeight, $(".fbar").getBoundingClientRect().top),
    left: Math.max(0, pr.left),
    right: Math.min(window.innerWidth, pr.right),
  };
}

// ---- Drawing each page

function paintRec(rec) {
  const isCur = rec.id === curId;
  paintOverlay(rec.ov, rec.p, rec.box.offsetHeight, { showCrop: true, activeMark: isCur ? activeMark : -1 });
  if (isCur && extraPainter) extraPainter(rec.ov, rec.p);
}

export function refreshOverlay() {
  const rec = curRec();
  if (rec && state.view === "focus") paintRec(rec);
}

function setPicture(rec) {
  const url = bestPicture(rec.p);
  if (rec.shown !== url) {
    rec.shown = url;
    rec.img.src = url;
  }
}

// Brings a page near the screen to life: picture, overlay, text layer.
function wake(rec) {
  setPicture(rec);
  paintRec(rec);
  buildTextLayer(rec);
  ensureBig(rec);
}

// A page far from the screen goes back to its small picture.
function sleep(rec) {
  rec.shown = rec.p.thumb;
  rec.img.src = rec.p.thumb;
  rec.tl.textContent = "";
  rec.tlKey = "";
  rec.kind = "";
}

function makeRec(p) {
  const el = document.createElement("div");
  el.className = "pv";
  el.innerHTML =
    '<div class="pbox"><img class="big" alt="" draggable="false"><div class="tl"></div><div class="ov"></div></div>';
  const rec = {
    id: p.id,
    p,
    i: 0,
    el,
    box: el.firstChild,
    img: el.querySelector(".big"),
    tl: el.querySelector(".tl"),
    ov: el.querySelector(".ov"),
    near: false,
    queued: false,
    shown: "",
    tlKey: "",
    tlTicket: 0,
    kind: "",
  };
  // No sliding into place the first time the page is sized.
  rec.box.style.transition = "none";
  requestAnimationFrame(() => requestAnimationFrame(() => (rec.box.style.transition = "")));
  recs.set(p.id, rec);
  byEl.set(el, rec);
  io.observe(el);
  vio.observe(el);
  return rec;
}

function dropRec(rec) {
  io.unobserve(rec.el);
  vio.unobserve(rec.el);
  visible.delete(rec);
  byEl.delete(rec.el);
  recs.delete(rec.id);
  rec.el.remove();
}

function ensureObservers() {
  if (io) return;
  io = new IntersectionObserver(
    (entries) =>
      entries.forEach((e) => {
        const rec = byEl.get(e.target);
        if (!rec) return;
        rec.near = e.isIntersecting;
        if (rec.near) wake(rec);
        else sleep(rec);
      }),
    { rootMargin: "1500px 0px" },
  );
  vio = new IntersectionObserver((entries) => {
    entries.forEach((e) => {
      const rec = byEl.get(e.target);
      if (!rec) return;
      if (e.isIntersecting) visible.add(rec);
      else visible.delete(rec);
    });
    syncCurrent();
    sharpen();
  });
}

// ---- Pictures: the normal one, drawn a couple at a time, nearest first

const hideLd = () => ($("#ld").hidden = !(drawing || sharpBusy || drawQueue.length));

function ensureBig(rec) {
  const p = rec.p;
  if (p.big || rec.queued || state.sources[p.src].type === "blank") return;
  rec.queued = true;
  if (rec.id === curId) drawQueue.unshift(rec);
  else drawQueue.push(rec);
  pump();
}

function pump() {
  while (drawing < 2 && drawQueue.length) {
    const rec = drawQueue.shift();
    rec.queued = false;
    if (recs.get(rec.id) !== rec || !rec.near || rec.p.big) continue;
    drawing++;
    $("#ld").hidden = false;
    const id = rec.id,
      p = rec.p;
    drawPage(p, BIG_PX)
      .then((c) => {
        const url = c.toDataURL("image/jpeg", 0.85);
        c.width = c.height = 0;
        const now = state.pages.find((x) => x.id === id) || p;
        now.big = url;
        const r = recs.get(id);
        if (r && r.near) setPicture(r);
      })
      .catch(() => {})
      .finally(() => {
        drawing--;
        hideLd();
        pump();
      });
  }
  hideLd();
}

// After zooming in, draws a sharper picture of the pages on screen.
function sharpen() {
  clearTimeout(sharpTimer);
  sharpTimer = setTimeout(async () => {
    if (state.view !== "focus") return;
    const run = ++sharpRun,
      list = [...visible].filter((r) => recs.get(r.id) === r && needsSharp(r.p));
    for (const rec of list) {
      const p = rec.p;
      if (state.sources[p.src].type === "blank") continue;
      const px = Math.min(4200, Math.round(shownPx(p))),
        e = sharpCache.get(p.id);
      if (e && e.px >= px && e.fx === p.fx) {
        setPicture(rec);
        continue;
      }
      sharpBusy++;
      $("#ld").hidden = false;
      try {
        const c = await drawPage(p, px),
          url = c.toDataURL("image/jpeg", 0.85);
        c.width = c.height = 0;
        sharpCache.delete(p.id);
        sharpCache.set(p.id, { px, fx: p.fx, url });
        while (sharpCache.size > 5) sharpCache.delete(sharpCache.keys().next().value);
        if (recs.get(rec.id) === rec && rec.near && needsSharp(rec.p)) setPicture(rec);
      } catch (_) {}
      sharpBusy--;
      hideLd();
      if (run !== sharpRun) break;
    }
    hideLd();
  }, 250);
}

// ---- Zoom

export function wholePage() {
  if (currentPage()) setZoom(minZoom(currentPage()), "whole");
}

// While a tool is open its options bar takes room at the top. Instead of
// shrinking "Whole page" to match, the pages keep their size until it closes.
export function holdFit(on) {
  if (on) {
    if (fitMode === "whole") {
      heldFit = true;
      fitMode = "";
    }
  } else if (heldFit) {
    heldFit = false;
    if (fitMode === "") wholePage();
  }
}

export function setZoom(z, mode = "") {
  heldFit = false;
  fitMode = mode;
  zoom = z;
  if (!currentPage() || !curRec()) {
    zoom = Math.max(0.2, Math.min(5, zoom));
    $("#zpct").textContent = Math.round(zoom * 100) + "%";
    return;
  }
  const anchor = captureAnchor();
  layoutAll();
  recs.forEach((r) => {
    if (!r.near) return;
    setPicture(r);
    paintRec(r);
  });
  restoreAnchor(anchor);
  sharpen();
}

// ---- Text layer: invisible text over the picture so it can be selected.

const measure = document.createElement("canvas").getContext("2d");
function addSpan(frag, text, x, y, size, lineH, angle, targetW) {
  measure.font = size + "px sans-serif";
  const natural = measure.measureText(text).width,
    sx = natural > 0 && targetW > 0 ? targetW / natural : 1,
    span = document.createElement("span");
  span.textContent = text;
  span.style.cssText =
    "left:" +
    x.toFixed(2) +
    "px;top:" +
    y.toFixed(2) +
    "px;font:" +
    size.toFixed(2) +
    "px/" +
    lineH.toFixed(2) +
    "px sans-serif;transform:rotate(" +
    angle.toFixed(4) +
    "rad) scaleX(" +
    sx.toFixed(4) +
    ")";
  frag.appendChild(span);
}

async function realTextLayer(p) {
  const page = await state.sources[p.src].doc.getPage(p.num + 1),
    vp = page.getViewport({ scale: 1 }),
    content = await page.getTextContent(),
    frag = document.createDocumentFragment();
  let any = false;
  content.items.forEach((it) => {
    if (it.str == null) return;
    if (!it.str.trim()) {
      if (it.hasEOL) frag.appendChild(document.createElement("br"));
      return;
    }
    any = true;
    const m = pdfjsLib.Util.transform(vp.transform, it.transform),
      fh = Math.hypot(m[2], m[3]) || 10,
      angle = Math.atan2(m[1], m[0]),
      ascent = fh * 0.82;
    addSpan(
      frag,
      it.str,
      m[4] + ascent * Math.sin(angle),
      m[5] - ascent * Math.cos(angle),
      fh,
      fh,
      angle,
      (it.width || 0) * vp.scale,
    );
    if (it.hasEOL) frag.appendChild(document.createElement("br"));
  });
  return any ? frag : null;
}

function ocrTextLayer(p, result) {
  const frag = document.createDocumentFragment(),
    lines = [];
  let line = null;
  // Joins words that sit on the same line.
  result.words.forEach((w) => {
    const mid = (w.v0 + w.v1) / 2;
    if (line && mid >= line.v0 && mid <= line.v1 && w.u0 >= line.u1 - 0.02) {
      line.t += " " + w.t;
      line.u1 = Math.max(line.u1, w.u1);
      line.v0 = Math.min(line.v0, w.v0);
      line.v1 = Math.max(line.v1, w.v1);
    } else {
      line = { t: w.t, u0: w.u0, v0: w.v0, u1: w.u1, v1: w.v1 };
      lines.push(line);
    }
  });
  lines.forEach((l) => {
    const height = (l.v1 - l.v0) * p.h;
    if (height < 1) return;
    addSpan(frag, l.t, l.u0 * p.w, l.v0 * p.h, height * 0.85, height, 0, (l.u1 - l.u0) * p.w);
    frag.appendChild(document.createElement("br"));
  });
  return lines.length ? frag : null;
}

async function buildTextLayer(rec) {
  const p = rec.p,
    key = pageKey(p),
    src = state.sources[p.src],
    hasOcr = !!state.ocr[key],
    layerKey = key + (hasOcr ? "o" : "t") + ":" + p.w;
  if (layerKey === rec.tlKey) return;
  const mine = ++rec.tlTicket;
  rec.tl.textContent = "";
  rec.tlKey = "";
  rec.kind = "";
  let frag = null,
    kind = "";
  try {
    if (src.type === "pdf" && src.doc) {
      frag = await realTextLayer(p);
      if (frag) kind = "real";
    }
    if (!frag && hasOcr) {
      frag = ocrTextLayer(p, state.ocr[key]);
      if (frag) kind = "ocr";
    }
  } catch (_) {}
  if (mine !== rec.tlTicket || recs.get(rec.id) !== rec || !rec.near) return;
  if (frag) rec.tl.appendChild(frag);
  rec.tlKey = layerKey;
  rec.kind = kind;
  if (rec.id === curId) updateHint();
}

// Called when OCR finishes, so the new text can be selected.
export function refreshTextLayer() {
  if (state.view !== "focus") return;
  recs.forEach((r) => {
    r.tlKey = "";
    if (r.near) buildTextLayer(r);
  });
}

// ---- Drawing Page view

export function renderPageView() {
  ensureObservers();
  const n = state.pages.length;
  if (state.cur >= n) state.cur = n - 1;
  if (state.cur < 0) state.cur = 0;
  const anchor = captureAnchor(),
    strip = $("#strip"),
    starts = fileGroups();
  strip.textContent = "";
  state.pages.forEach((p, i) => {
    if (starts[i] >= 0) {
      // Where each file starts.
      const name = state.sources[starts[i]].name,
        f = document.createElement("div");
      f.className = "sfile";
      f.title = name;
      f.setAttribute("aria-hidden", "true");
      f.textContent = name;
      strip.appendChild(f);
    }
    const b = document.createElement("button");
    b.className = "st" + (i === state.cur ? " cur" : "") + (p.sel ? " sel" : "");
    b.dataset.i = i;
    b.dataset.id = p.id;
    b.draggable = true;
    if (i === state.cur) b.setAttribute("aria-current", "page");
    b.setAttribute(
      "aria-label",
      t(p.sel ? "Open page {n} (selected)" : "Open page {n}", { n: i + 1 }) +
        (starts[i] >= 0 ? ", " + state.sources[starts[i]].name : ""),
    );
    b.innerHTML =
      '<span class="badge">' + (i + 1) + '</span><span class="tick" aria-hidden="true">' + ICON.check + "</span>";
    b.appendChild(pageThumb(p, 92, 110));
    strip.appendChild(b);
  });

  // Keep the page elements that are still needed, in the new order.
  const wrap = pagesEl(),
    live = new Set(state.pages.map((p) => p.id));
  [...recs.values()].forEach((rec) => !live.has(rec.id) && dropRec(rec));
  state.pages.forEach((p, i) => {
    const rec = recs.get(p.id) || makeRec(p);
    rec.p = p;
    rec.i = i;
    rec.el.dataset.n = i + 1;
    rec.img.alt = t("Page {n} from {name}", { n: i + 1, name: p.label });
    if (wrap.children[i] !== rec.el) wrap.insertBefore(rec.el, wrap.children[i] || null);
  });

  const page = state.pages[state.cur],
    same = page.id === curId;
  if (!same) {
    activeMark = -1;
    switchHooks.forEach((f) => f());
  }
  curId = page.id;
  layoutAll();
  if (same && anchor) restoreAnchor(anchor);
  else scrollToRec(curRec(), false);
  recs.forEach((r) => r.near && wake(r));
  updateCurUI();
  sharpen();
}

// Scrolls the strip (only the strip, never the pages) so the open page shows.
function keepInStrip(el) {
  const strip = $("#strip");
  if (!el || strip.matches(":hover")) return;
  const s = strip.getBoundingClientRect(),
    r = el.getBoundingClientRect();
  if (r.top < s.top) strip.scrollTop -= s.top - r.top + 4;
  else if (r.bottom > s.bottom) strip.scrollTop += r.bottom - s.bottom + 4;
  if (r.left < s.left) strip.scrollLeft -= s.left - r.left + 4;
  else if (r.right > s.right) strip.scrollLeft += r.right - s.right + 4;
}

export function setupPageView() {
  ensureObservers();
  const strip = $("#strip");
  strip.addEventListener("click", (e) => {
    const b = e.target.closest(".st");
    if (!b) return;
    // Shift-click selects every page from the open one to this one.
    if (e.shiftKey) {
      const [a, z] = [state.cur, +b.dataset.i].sort((x, y) => x - y);
      for (let k = a; k <= z; k++) state.pages[k].sel = true;
      state.cur = +b.dataset.i;
      render();
    } else openPage(+b.dataset.i);
  });
  strip.addEventListener("dragstart", (e) => {
    if (touchType() === "touch") return e.preventDefault();
    const b = e.target.closest(".st");
    if (!b) return;
    setDragId(b.dataset.id);
    b.style.opacity = 0.35;
    e.dataTransfer.effectAllowed = "move";
    try {
      e.dataTransfer.setData("text/plain", b.dataset.id);
    } catch (_) {}
  });
  strip.addEventListener("dragover", (e) => {
    if (getDragId() != null) e.preventDefault();
  });
  strip.addEventListener("drop", (e) => {
    const id = getDragId();
    if (id == null) return;
    e.preventDefault();
    const b = e.target.closest(".st");
    if (b) {
      const current = currentPage();
      const idx = (x) => state.pages.findIndex((p) => p.id == x);
      moveTo(idx(id), idx(b.dataset.id));
      state.cur = state.pages.indexOf(current);
      render();
    }
    setDragId(null);
  });
  strip.addEventListener("dragend", () => {
    setDragId(null);
    render();
  });

  $("#fprev").onclick = () => state.cur > 0 && openPage(state.cur - 1);
  $("#fnext").onclick = () => state.cur < state.pages.length - 1 && openPage(state.cur + 1);
  // The page number box: typing a number goes to that page.
  const num = $("#fnum"),
    go = () => {
      const v = parseInt(num.value, 10);
      if (v) openPage(Math.min(state.pages.length, Math.max(1, v)) - 1);
    };
  num.addEventListener("input", go);
  num.addEventListener("focus", () => num.select());
  num.addEventListener("blur", () => (num.value = state.cur + 1));
  num.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      go();
      num.blur();
    } else if (e.key === "Escape") num.blur();
  });
  const move = (step) => {
    const to = state.cur + step;
    if (to < 0 || to >= state.pages.length) return;
    const from = state.cur;
    state.cur = to;
    moveTo(from, to);
  };
  $("#fl").onclick = () => move(-1);
  $("#fr").onclick = () => move(1);
  $("#frot").onclick = () => {
    snap();
    currentPage().rot = (currentPage().rot + 90) % 360;
    render();
  };
  $("#fsel").onclick = () => {
    currentPage().sel = !currentPage().sel;
    render();
  };
  $("#fdup").onclick = () => {
    snap();
    duplicateAt(state.cur);
    state.cur++;
    render();
  };
  $("#fblank").onclick = () => {
    snap();
    state.pages.splice(state.cur + 1, 0, blankPage());
    state.cur++;
    render();
  };
  $("#fdel").onclick = () => {
    const n = state.cur + 1;
    snap();
    state.pages.splice(state.cur, 1);
    render();
    undoToast(t("Page {n} removed.", { n }));
  };

  $("#zin").onclick = () => setZoom(zoom * 1.25);
  $("#zout").onclick = () => setZoom(zoom / 1.25);
  $("#zfit").onclick = () => setZoom(1, "width");
  $("#zwhole").onclick = wholePage;
  $("#pages").addEventListener(
    "wheel",
    (e) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      setZoom(zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1));
    },
    { passive: false },
  );
  let overPages = false;
  $("#pages").addEventListener("mouseenter", () => (overPages = true));
  $("#pages").addEventListener("mouseleave", () => (overPages = false));

  // The page number follows the scroll.
  let queued = 0;
  window.addEventListener(
    "scroll",
    () => {
      if (queued) return;
      queued = requestAnimationFrame(() => {
        queued = 0;
        syncCurrent();
      });
    },
    { passive: true },
  );

  document.addEventListener("keydown", (e) => {
    if (state.view !== "focus" || !state.pages.length) return;
    if (/INPUT|SELECT|TEXTAREA/.test(e.target.tagName) || document.querySelector(".modal:not([hidden])"))
      return;
    const ctrl = e.ctrlKey || e.metaKey;
    if (ctrl && e.key.toLowerCase() === "a") {
      // Ctrl+A over the pages selects only this page's text.
      const rec = curRec(),
        sel = window.getSelection(),
        inside =
          overPages ||
          (rec && sel.anchorNode && rec.tl.contains(sel.anchorNode)) ||
          $("#pages").contains(document.activeElement);
      if (!inside || !rec) return;
      e.preventDefault();
      const r = document.createRange();
      r.selectNodeContents(rec.tl);
      sel.removeAllRanges();
      sel.addRange(r);
      return;
    }
    if (ctrl || state.tool) return;
    if (e.altKey && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
      e.preventDefault(); // Alt+Left is also the browser's Back
      if (!e.target.closest || !e.target.closest("#grid")) move(e.key === "ArrowRight" ? 1 : -1);
      return;
    }
    if (e.altKey) return;
    if (e.key === "ArrowLeft" && state.cur > 0) openPage(state.cur - 1);
    else if (e.key === "ArrowRight" && state.cur < state.pages.length - 1) openPage(state.cur + 1);
    else if (e.key === "+" || e.key === "=") setZoom(zoom * 1.25);
    else if (e.key === "-" || e.key === "_") setZoom(zoom / 1.25);
    else if (e.key === "0") setZoom(1, "width");
  });

  const relayout = () => {
    if (state.view !== "focus" || !currentPage() || $("#focus").hidden) return;
    const anchor = captureAnchor();
    layoutAll();
    recs.forEach((r) => r.near && paintRec(r));
    restoreAnchor(anchor);
    sharpen();
  };
  window.addEventListener("resize", relayout);
  // When the width of the pages changes (the Help panel opens) pages are
  // sized again; when a bar changes height, the bars' sizes are noted so
  // sticky parts and "Whole page" still fit.
  if (window.ResizeObserver) {
    let waiting = false,
      lastW = 0;
    const ro = new ResizeObserver(() => {
      if (waiting) return;
      waiting = true;
      requestAnimationFrame(() => {
        waiting = false;
        if (state.view !== "focus" || $("#focus").hidden) return;
        syncDock();
        const w = pagesEl().clientWidth;
        if (w !== lastW || fitMode === "whole") {
          lastW = w;
          relayout();
        }
      });
    });
    ["#pages", "#ptop", ".fbar", "#dock"].forEach((s) => $(s) && ro.observe($(s)));
  }
}
