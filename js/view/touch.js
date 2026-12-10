// Reordering on touch screens: press and hold a page for half a second
// until it lifts, then drag it onto another page.
import { state, render } from "../core/state.js";
import { $ } from "../core/dom.js";

let lastPointer = "mouse";
// "touch", "mouse" or "pen": what the person last pressed with.
export const touchType = () => lastPointer;

let lift = null, // the page being held, or null
  suppressClickUntil = 0;

function clearTargets() {
  document.querySelectorAll(".target").forEach((x) => x.classList.remove("target"));
}

function overAt(x, y) {
  const el = document.elementFromPoint(x, y),
    target = el && el.closest(lift.selector);
  clearTargets();
  lift.over = target && target.dataset.id != lift.id ? target : null;
  if (lift.over) lift.over.classList.add("target");
}

function finish(commit, moveTo) {
  if (!lift) return;
  const L = lift;
  lift = null;
  clearTimeout(L.timer);
  clearInterval(L.scroller);
  if (L.ghost) L.ghost.remove();
  if (L.el) L.el.style.opacity = "";
  clearTargets();
  if (!L.active) return;
  suppressClickUntil = Date.now() + 400;
  if (!commit || !L.over) return;
  const idx = (id) => state.pages.findIndex((p) => p.id == id);
  const from = idx(L.id),
    to = idx(L.over.dataset.id);
  if (from < 0 || to < 0) return;
  const current = state.pages[state.cur];
  moveTo(from, to);
  if (L.selector === ".st") {
    state.cur = state.pages.indexOf(current);
    render();
  }
}

function pickUp() {
  if (!lift) return;
  lift.active = true;
  const r = lift.el.getBoundingClientRect(),
    ghost = lift.el.cloneNode(true);
  ghost.className += " ghost";
  ghost.style.cssText =
    "left:" + r.left + "px;top:" + r.top + "px;width:" + r.width + "px;height:" + r.height + "px";
  document.body.appendChild(ghost);
  lift.ghost = ghost;
  lift.dx = lift.x - r.left;
  lift.dy = lift.y - r.top;
  lift.el.style.opacity = 0.35;
  try {
    if (navigator.vibrate) navigator.vibrate(15);
  } catch (_) {}
  // Scroll the page or strip when the finger is near an edge.
  lift.scroller = setInterval(() => {
    if (!lift || !lift.active) return;
    const x = lift.cx,
      y = lift.cy,
      strip = $("#strip");
    if (y < 90) window.scrollBy(0, -14);
    else if (y > window.innerHeight - 90) window.scrollBy(0, 14);
    if (lift.selector === ".st") {
      const b = strip.getBoundingClientRect();
      if (window.innerWidth <= 700) {
        if (x < b.left + 50) strip.scrollLeft -= 14;
        else if (x > b.right - 50) strip.scrollLeft += 14;
      } else if (y < b.top + 50) strip.scrollTop -= 14;
      else if (y > b.bottom - 50) strip.scrollTop += 14;
    }
  }, 30);
}

function start(e, selector) {
  if (e.pointerType !== "touch" || lift) return;
  const el = e.target.closest(selector);
  if (!el || e.target.closest("button[data-a]")) return;
  lift = {
    el,
    selector,
    id: el.dataset.id,
    x: e.clientX,
    y: e.clientY,
    cx: e.clientX,
    cy: e.clientY,
    pointer: e.pointerId,
    active: false,
    over: null,
  };
  lift.timer = setTimeout(pickUp, 450);
}

export function setupTouch(moveTo) {
  document.addEventListener("pointerdown", (e) => (lastPointer = e.pointerType), true);
  $("#grid").addEventListener("pointerdown", (e) => start(e, ".card"));
  $("#strip").addEventListener("pointerdown", (e) => start(e, ".st"));
  document.addEventListener("pointermove", (e) => {
    if (!lift || e.pointerId !== lift.pointer) return;
    lift.cx = e.clientX;
    lift.cy = e.clientY;
    if (!lift.active) {
      // Moving before the hold time means the person is scrolling.
      if (Math.hypot(e.clientX - lift.x, e.clientY - lift.y) > 10) finish(false, moveTo);
      return;
    }
    lift.ghost.style.left = e.clientX - lift.dx + "px";
    lift.ghost.style.top = e.clientY - lift.dy + "px";
    overAt(e.clientX, e.clientY);
  });
  document.addEventListener("pointerup", (e) => {
    if (!lift || e.pointerId !== lift.pointer) return;
    if (lift.active) overAt(e.clientX, e.clientY);
    finish(true, moveTo);
  });
  document.addEventListener("pointercancel", () => finish(false, moveTo));
  document.addEventListener(
    "touchmove",
    (e) => {
      if (lift && lift.active && e.cancelable) e.preventDefault();
    },
    { passive: false },
  );
  document.addEventListener("contextmenu", (e) => {
    if (lift) e.preventDefault();
  });
  document.addEventListener(
    "click",
    (e) => {
      if (Date.now() < suppressClickUntil) {
        e.preventDefault();
        e.stopPropagation();
      }
    },
    true,
  );
}
