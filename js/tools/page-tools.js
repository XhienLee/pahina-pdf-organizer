// The tools that work directly on a page in Page view: Crop, Sign and
// fill, and Redact. Only one is on at a time. This file switches them on
// and off and passes pointer events on the page to the tool in use.
//
// Each tool is an object with:
//   panel     id of its options bar in index.html
//   enter(), leave()           when it's switched on or off
//   down(pt, e), move(pt, e), up(pt, e)   pointer on the page; pt is the
//                                         spot as page fractions {x, y}
//   paint(layer, page)         draws extra things (like a box being dragged)
//   key(e)                     optional keyboard handling
import { state, render } from "../core/state.js";
import { $, $$ } from "../core/dom.js";
import { pointOnPage } from "../view/overlay.js";
import { currentPage, setExtraPainter, refreshOverlay, pickPage, lockCurrent, viewRect, holdFit } from "../view/page-view.js";

const tools = {};
let pressed = false;

export function registerTool(name, tool) {
  tools[name] = tool;
}

export function setTool(name) {
  const old = state.tool && tools[state.tool];
  if (old && old.leave) old.leave();
  state.tool = name && name !== state.tool ? name : null;
  const tool = state.tool && tools[state.tool];
  $$("[data-tool]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.tool === state.tool));
  Object.keys(tools).forEach((k) => ($("#" + tools[k].panel).hidden = k !== state.tool));
  holdFit(!!tool);
  $("#pages").classList.toggle("tooling", !!tool);
  $("#pages").dataset.tool = state.tool || "";
  setExtraPainter(tool && tool.paint ? tool.paint : null);
  if (tool && tool.enter) tool.enter();
  // Tools work in Page view.
  if (tool && state.view !== "focus") {
    state.view = "focus";
    render();
  } else refreshOverlay();
}

export function setupPageTools() {
  $$("[data-tool]").forEach((b) => (b.onclick = () => setTool(b.dataset.tool)));
  $$("[data-tool-done]").forEach((b) => (b.onclick = () => setTool(null)));
  // Every page has its own overlay; the tool works on the page the pointer
  // went down on. Events are caught here, on the column of pages.
  const area = $("#pages");
  let box = null; // the page being worked on
  const pt = (e) => pointOnPage(e, box, currentPage().rot);
  area.addEventListener("pointerdown", (e) => {
    const tool = state.tool && tools[state.tool],
      layer = e.target.closest(".ov");
    if (!tool || !layer || e.button > 0) return;
    box = pickPage(layer);
    if (!box || !currentPage()) return;
    e.preventDefault();
    pressed = true;
    lockCurrent(true);
    try {
      layer.setPointerCapture(e.pointerId);
    } catch (_) {}
    tool.down(pt(e), e);
  });
  // While dragging near the edge of the view, the page scrolls, so a box
  // can reach parts of the page that are out of sight.
  let lastMove = null,
    scroller = 0;
  const autoScroll = () => {
    const tool = state.tool && tools[state.tool];
    if (!pressed || !lastMove || !tool) return;
    const r = viewRect(),
      y = lastMove.clientY,
      x = lastMove.clientX,
      edge = 48;
    let dy = 0,
      dx = 0;
    if (y < r.top + edge) dy = -Math.ceil((r.top + edge - y) / 3);
    else if (y > r.bottom - edge) dy = Math.ceil((y - (r.bottom - edge)) / 3);
    if (x < r.left + edge) dx = -Math.ceil((r.left + edge - x) / 3);
    else if (x > r.right - edge) dx = Math.ceil((x - (r.right - edge)) / 3);
    if (dx || dy) {
      const top = window.scrollY,
        left = area.scrollLeft;
      window.scrollBy(0, dy);
      area.scrollLeft += dx;
      if (window.scrollY !== top || area.scrollLeft !== left) tool.move(pt(lastMove), lastMove);
    }
  };
  area.addEventListener("pointermove", (e) => {
    const tool = state.tool && tools[state.tool];
    if (!tool || !pressed || !currentPage()) return;
    lastMove = e;
    if (!scroller) scroller = setInterval(autoScroll, 30);
    tool.move(pt(e), e);
  });
  const end = (e) => {
    const tool = state.tool && tools[state.tool];
    clearInterval(scroller);
    scroller = 0;
    lastMove = null;
    if (!pressed) return;
    pressed = false;
    if (tool && currentPage()) tool.up(pt(e), e);
    lockCurrent(false);
  };
  area.addEventListener("pointerup", end);
  area.addEventListener("pointercancel", end);
  area.addEventListener("dblclick", (e) => {
    const tool = state.tool && tools[state.tool];
    if (tool && tool.dblclick && e.target.closest(".ov")) tool.dblclick(e);
  });
  document.addEventListener("keydown", (e) => {
    const tool = state.tool && tools[state.tool];
    if (!tool || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
    if (document.querySelector(".modal:not([hidden])") || !$("#helpview").hidden) return;
    if (e.key === "Escape") {
      e.preventDefault(); // so Escape doesn't also clear the selection
      return setTool(null);
    }
    if (tool.key) tool.key(e);
  });
}

// The pages a tool's change applies to, from a "This page / Selected pages
// / All pages" choice.
export function pagesInScope(scope) {
  if (scope === "all") return state.pages.slice();
  if (scope === "sel") {
    const sel = state.pages.filter((p) => p.sel);
    if (sel.length) return sel;
  }
  return [currentPage()];
}

// A box from two corner points, as page fractions.
export function boxFrom(a, b) {
  const clamp = (n) => Math.max(0, Math.min(1, n));
  const x0 = clamp(Math.min(a.x, b.x)),
    y0 = clamp(Math.min(a.y, b.y)),
    x1 = clamp(Math.max(a.x, b.x)),
    y1 = clamp(Math.max(a.y, b.y));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

// Draws a dashed box (the one being dragged) on the overlay.
export function paintDraft(layer, box, cls) {
  if (!box) return;
  const d = document.createElement("div");
  d.className = cls;
  d.style.cssText =
    "left:" + box.x * 100 + "%;top:" + box.y * 100 + "%;width:" + box.w * 100 + "%;height:" + box.h * 100 + "%";
  layer.appendChild(d);
}
