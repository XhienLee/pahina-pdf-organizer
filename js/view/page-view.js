// Page view: one page large, with a strip of thumbnails beside it.
// Handles zoom, the invisible text layer used for selecting and copying
// text, and the overlay where the page tools (crop, sign, redact) work.
import { state, snap, render, blankPage, pageKey } from "../core/state.js";
import { $, undoToast, ICON } from "../core/dom.js";
import { t } from "../core/text.js";
import { drawPage } from "./render-page.js";
import { paintOverlay } from "./overlay.js";
import { fitSize, pageThumb, moveTo, duplicateAt, setDragId, getDragId, fileGroups } from "./grid.js";
import { touchType } from "./touch.js";

let zoom = 1,
  fitMode = "width", // "width", "whole", or "" after zooming by hand
  ticket = 0, // increases each time the shown page changes
  shownId = null,
  textLayerKey = "",
  sharpTimer = 0,
  sharp = { id: 0, px: 0, url: "" }; // extra-sharp picture for zooming in

// Tools can draw extra things (like the box being dragged) on the overlay.
let extraPainter = null;
export function setExtraPainter(fn) {
  extraPainter = fn;
}
export let activeMark = -1;
export function setActiveMark(i) {
  activeMark = i;
}

export const currentPage = () => state.pages[state.cur];

// 100% zoom makes the page fill the width of the view (up to 1100 px), so
// it can be read without zooming; scroll down to see the rest of it.
const MAX_WIDTH = 1100;
const fitWidth = (p, stage) => fitSize(p, Math.min(stage.clientWidth * 0.94, MAX_WIDTH), Infinity);

// The smallest zoom shows the whole page at once.
function minZoom(p) {
  const stage = $("#stage"),
    whole = fitSize(p, stage.clientWidth * 0.94, stage.clientHeight * 0.94);
  return Math.min(1, whole.w / fitWidth(p, stage).w);
}

// Size of the page picture on screen, in device pixels (longest side).
function shownPx(p) {
  const d = fitWidth(p, $("#stage"));
  return Math.max(d.w, d.h) * zoom * (window.devicePixelRatio || 1);
}

// Makes the view box (and the strip beside it) reach down to the Save bar,
// wherever the toolbar above it ends up, so no part of it hides behind the bar.
function sizeStage() {
  const stage = $("#stage"),
    dock = $("#dock"),
    top = stage.getBoundingClientRect().top + window.scrollY,
    bar = dock && !dock.hidden ? dock.offsetHeight : 0,
    nav = document.querySelector(".fbar"),
    below = nav ? nav.offsetHeight + 16 : 0, // the Previous / Next row under the page
    phone = window.innerWidth <= 700,
    h = Math.max(phone ? 320 : 280, Math.round(window.innerHeight - top - bar - below - 16)) + "px";
  document.documentElement.style.setProperty("--dockh", bar + "px");
  if (stage.style.height === h) return false;
  stage.style.height = h;
  $("#strip").style.maxHeight = phone ? "" : h;
  return true;
}

// Sizes the page box for the current zoom and rotation.
function layoutBig(p) {
  sizeStage();
  const least = minZoom(p);
  if (fitMode === "width") zoom = 1;
  else if (fitMode === "whole") zoom = least;
  zoom = Math.max(least, Math.min(5, zoom));
  $("#zpct").textContent = Math.round(zoom * 100) + "%";
  $("#zfit").setAttribute("aria-pressed", Math.abs(zoom - 1) < 0.01);
  $("#zwhole").setAttribute("aria-pressed", Math.abs(zoom - least) < 0.01);
  const stage = $("#stage"),
    d = fitWidth(p, stage),
    w = d.w * zoom,
    h = d.h * zoom,
    sideways = p.rot % 180 !== 0,
    hold = $("#hold"),
    box = $("#pbox"),
    tl = $("#tl");
  hold.style.width = (sideways ? h : w) + "px";
  hold.style.height = (sideways ? w : h) + "px";
  box.style.width = w + "px";
  box.style.height = h + "px";
  box.style.transform = "translate(-50%,-50%) rotate(" + p.rot + "deg)";
  tl.style.width = p.w + "px";
  tl.style.height = p.h + "px";
  tl.style.transform = "scale(" + w / p.w + ")";
}

export function refreshOverlay() {
  const p = currentPage();
  if (!p || state.view !== "focus") return;
  const layer = $("#ov");
  paintOverlay(layer, p, $("#pbox").offsetHeight, { showCrop: true, activeMark });
  if (extraPainter) extraPainter(layer, p);
}

// The normal picture is 1400 px; a sharper one is drawn when the page is shown bigger.
const BIG_PX = 1400;
const needsSharp = (p) => shownPx(p) > BIG_PX * 1.1;
const bestPicture = (p) =>
  needsSharp(p) && sharp.id === p.id && sharp.url ? sharp.url : p.big || p.thumb;

// Shows the whole page at once (used by the page tools, so a crop or a
// redaction box can reach every corner).
export function wholePage() {
  if (currentPage()) setZoom(minZoom(currentPage()), "whole");
}

export function setZoom(z, mode = "") {
  fitMode = mode;
  const p = currentPage(),
    stage = $("#stage"),
    hold = $("#hold");
  let fx = 0.5,
    fy = 0.5;
  if (hold.offsetWidth && hold.offsetHeight) {
    fx = (stage.scrollLeft + stage.clientWidth / 2) / hold.offsetWidth;
    fy = (stage.scrollTop + stage.clientHeight / 2) / hold.offsetHeight;
  }
  zoom = z;
  if (!p) {
    zoom = Math.max(0.2, Math.min(5, zoom));
    $("#zpct").textContent = Math.round(zoom * 100) + "%";
    return;
  }
  layoutBig(p);
  $("#big").src = bestPicture(p);
  stage.scrollLeft = fx * hold.offsetWidth - stage.clientWidth / 2;
  stage.scrollTop = fy * hold.offsetHeight - stage.clientHeight / 2;
  refreshOverlay();
  sharpen();
}

// After zooming in, draws a sharper picture of the page.
function sharpen() {
  clearTimeout(sharpTimer);
  sharpTimer = setTimeout(async () => {
    const p = currentPage();
    if (state.view !== "focus" || !p || !needsSharp(p)) return;
    if (state.sources[p.src].type === "blank") return;
    const px = Math.min(4200, Math.round(shownPx(p))),
      id = p.id;
    if (sharp.id === id && sharp.px >= px && sharp.fx === p.fx) {
      $("#big").src = sharp.url;
      return;
    }
    $("#ld").hidden = false;
    try {
      const c = await drawPage(p, px);
      sharp = { id, px, fx: p.fx, url: c.toDataURL("image/jpeg", 0.85) };
      c.width = c.height = 0;
      if (currentPage() && currentPage().id === id && needsSharp(currentPage())) $("#big").src = sharp.url;
    } catch (_) {}
    $("#ld").hidden = true;
  }, 250);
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

async function buildTextLayer(p, myTicket) {
  const key = pageKey(p),
    src = state.sources[p.src],
    hasOcr = !!state.ocr[key],
    layerKey = key + (hasOcr ? "o" : "t") + ":" + p.w,
    tl = $("#tl"),
    hint = $("#zhint");
  if (layerKey === textLayerKey) return;
  tl.textContent = "";
  textLayerKey = "";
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
  if (myTicket !== ticket) return;
  if (frag) tl.appendChild(frag);
  textLayerKey = layerKey;
  hint.textContent = !kind && state.scanned[key] ? t("Scanned page. Run OCR to select its text.") : "";
}

export function refreshTextLayer() {
  textLayerKey = "";
  if (state.view === "focus" && currentPage()) buildTextLayer(currentPage(), ticket);
}

// ---- Drawing Page view

export function renderPageView() {
  const n = state.pages.length;
  if (state.cur >= n) state.cur = n - 1;
  if (state.cur < 0) state.cur = 0;
  const strip = $("#strip"),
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
  const p = currentPage(),
    myTicket = ++ticket;
  $("#big").src = bestPicture(p);
  $("#big").alt = t("Page {n} from {name}", { n: state.cur + 1, name: p.label });
  layoutBig(p);
  if (shownId !== p.id) {
    shownId = p.id;
    $("#stage").scrollLeft = 0;
    $("#stage").scrollTop = 0;
  }
  refreshOverlay();
  buildTextLayer(p, myTicket);
  sharpen();
  $("#fpos").textContent = t("Page {n} of {total}", { n: state.cur + 1, total: n });
  $("#fprev").disabled = $("#fl").disabled = state.cur === 0;
  $("#fnext").disabled = $("#fr").disabled = state.cur === n - 1;
  $("#fsel").setAttribute("aria-pressed", p.sel);
  $("#fsel").title = p.sel ? t("Selected - press to unselect") : t("Select this page");
  $("#fsel").setAttribute("aria-label", $("#fsel").title);
  keepInStrip(strip.querySelector(".st.cur"));
  $("#ld").hidden = true;
  if (!p.big && state.sources[p.src].type !== "blank") {
    $("#ld").hidden = false;
    drawPage(p, BIG_PX)
      .then((c) => {
        p.big = c.toDataURL("image/jpeg", 0.85);
        c.width = c.height = 0;
        if (myTicket === ticket) {
          $("#big").src = p.big;
          $("#ld").hidden = true;
        }
      })
      .catch(() => ($("#ld").hidden = true));
  }
}

// Scrolls the strip (only the strip, never the page) so the open page shows.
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

export function openPage(i) {
  state.cur = i;
  renderPageView();
}

export function setupPageView() {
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
  $("#stage").addEventListener(
    "wheel",
    (e) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      setZoom(zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1));
    },
    { passive: false },
  );
  let overStage = false;
  $("#stage").addEventListener("mouseenter", () => (overStage = true));
  $("#stage").addEventListener("mouseleave", () => (overStage = false));

  document.addEventListener("keydown", (e) => {
    if (state.view !== "focus" || !state.pages.length) return;
    if (/INPUT|SELECT|TEXTAREA/.test(e.target.tagName) || document.querySelector(".modal:not([hidden])"))
      return;
    const ctrl = e.ctrlKey || e.metaKey;
    if (ctrl && e.key.toLowerCase() === "a") {
      // Ctrl+A over the page selects only this page's text.
      const tl = $("#tl"),
        sel = window.getSelection(),
        inside =
          overStage ||
          (sel.anchorNode && tl.contains(sel.anchorNode)) ||
          $("#stage").contains(document.activeElement);
      if (!inside) return;
      e.preventDefault();
      const r = document.createRange();
      r.selectNodeContents(tl);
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
    if (state.view === "focus" && currentPage() && !$("#focus").hidden) {
      layoutBig(currentPage());
      refreshOverlay();
      sharpen();
    }
  };
  window.addEventListener("resize", relayout);
  // When a bar above the page opens or closes (the selection bar, a tool's
  // options, a tip), the view box is resized so it still ends above Save.
  if (window.ResizeObserver) {
    let queued = false;
    const ro = new ResizeObserver(() => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        // Only redraw when the view box really changed size.
        if (state.view === "focus" && currentPage() && !$("#focus").hidden && sizeStage()) relayout();
      });
    });
    ["#selbar", ".bar", ".zbar", "#tip", "#formbar", "#ocrbar", "#dock", "#prog"].forEach((s) => $(s) && ro.observe($(s)));
    document.querySelectorAll(".toolpanel").forEach((el) => ro.observe(el));
  }
}
