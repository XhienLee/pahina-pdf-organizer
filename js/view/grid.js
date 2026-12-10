// Grid view: every page as a card. Click to select, drag to reorder.
import { state, snap, render, blankPage, copyPage, newId } from "../core/state.js";
import { $, toast, esc, ICON } from "../core/dom.js";
import { t } from "../core/text.js";
import { paintOverlay, cropClip } from "./overlay.js";
import { touchType } from "./touch.js";

// Card picture area, in pixels.
export const CARD_W = 160,
  CARD_H = 216;

// Size of a page picture that fits a box, allowing for rotation.
export function fitSize(p, boxW, boxH) {
  const sideways = p.rot % 180 !== 0,
    ratio = p.w / p.h,
    bw = sideways ? boxH : boxW,
    bh = sideways ? boxW : boxH;
  let w = bw,
    h = w / ratio;
  if (h > bh) {
    h = bh;
    w = h * ratio;
  }
  return { w, h };
}

// A rotated page picture with its overlay, for cards and the strip.
export function pageThumb(p, boxW, boxH) {
  const d = fitSize(p, boxW, boxH);
  const el = document.createElement("div");
  el.className = "pg";
  el.style.cssText =
    "width:" +
    d.w.toFixed(1) +
    "px;height:" +
    d.h.toFixed(1) +
    "px;transform:translate(-50%,-50%) rotate(" +
    p.rot +
    "deg);" +
    cropClip(p);
  el.innerHTML = '<img alt="" draggable="false" src="' + p.thumb + '"><div class="ov"></div>';
  if ((p.marks && p.marks.length) || (p.boxes && p.boxes.length))
    paintOverlay(el.lastChild, p, d.h);
  return el;
}

export function moveTo(from, to) {
  if (to < 0 || to >= state.pages.length || from === to) return;
  snap();
  const [page] = state.pages.splice(from, 1);
  state.pages.splice(to, 0, page);
  render();
}

export function duplicateAt(i) {
  const c = copyPage(state.pages[i]);
  c.id = newId();
  c.sel = false;
  state.pages.splice(i + 1, 0, c);
}

const indexOfId = (id) => state.pages.findIndex((p) => p.id == id);

export function renderGrid() {
  const grid = $("#grid");
  grid.textContent = "";
  const n = state.pages.length;
  state.pages.forEach((p, i) => {
    const card = document.createElement("div");
    card.className = "card" + (p.sel ? " sel" : "");
    card.setAttribute("role", "listitem");
    card.draggable = true;
    card.dataset.id = p.id;
    const num = i + 1;
    card.innerHTML =
      '<div class="sheet" title="' +
      esc(t("Click to select")) +
      '"><span class="badge">' +
      num +
      "</span></div>" +
      '<div class="meta"><small title="' +
      esc(p.label) +
      '">' +
      esc(p.label === "Blank page" ? t("Blank page") : p.label) +
      '</small><div class="acts">' +
      btn("left", t("Move page {n} earlier", { n: num }), ICON.left, i === 0) +
      btn("right", t("Move page {n} later", { n: num }), ICON.right, i === n - 1) +
      btn("rot", t("Rotate page {n}", { n: num }), ICON.rot) +
      btn("dup", t("Duplicate page {n}", { n: num }), ICON.dup) +
      btn("blank", t("Insert blank page after page {n}", { n: num }), ICON.blank) +
      btn("del", t("Remove page {n}", { n: num }), ICON.del, false, "del") +
      "</div></div>";
    const thumb = pageThumb(p, CARD_W, CARD_H);
    thumb.firstChild.alt = t("Page {n} from {name}", { n: num, name: p.label });
    card.firstChild.appendChild(thumb);
    grid.appendChild(card);
  });
}

function btn(action, label, icon, disabled, cls) {
  return (
    '<button data-a="' +
    action +
    '"' +
    (cls ? ' class="' + cls + '"' : "") +
    ' aria-label="' +
    esc(label) +
    '" title="' +
    esc(label) +
    '"' +
    (disabled ? " disabled" : "") +
    ">" +
    icon +
    "</button>"
  );
}

let dragId = null;
export const dragging = () => dragId != null;

export function setupGrid(openInPageView) {
  const grid = $("#grid");
  grid.addEventListener("click", (e) => {
    const card = e.target.closest(".card");
    if (!card) return;
    const i = indexOfId(card.dataset.id),
      b = e.target.closest("button");
    if (!b) {
      state.pages[i].sel = !state.pages[i].sel;
      render();
      return;
    }
    const a = b.dataset.a;
    if (a === "left") moveTo(i, i - 1);
    else if (a === "right") moveTo(i, i + 1);
    else {
      snap();
      if (a === "dup") duplicateAt(i);
      else if (a === "blank") state.pages.splice(i + 1, 0, blankPage());
      else if (a === "rot") state.pages[i].rot = (state.pages[i].rot + 90) % 360;
      else if (a === "del") {
        state.pages.splice(i, 1);
        toast(t("Page removed. Press Ctrl+Z to undo."));
      }
      render();
    }
  });
  grid.addEventListener("dblclick", (e) => {
    const card = e.target.closest(".card");
    if (card && !e.target.closest("button")) openInPageView(indexOfId(card.dataset.id));
  });
  grid.addEventListener("dragstart", (e) => {
    if (touchType() === "touch") return e.preventDefault();
    const card = e.target.closest(".card");
    if (!card) return;
    dragId = card.dataset.id;
    card.classList.add("drag");
    e.dataTransfer.effectAllowed = "move";
    try {
      e.dataTransfer.setData("text/plain", dragId);
    } catch (_) {}
  });
  grid.addEventListener("dragend", () => {
    dragId = null;
    render();
  });
  grid.addEventListener("dragover", (e) => {
    if (dragId == null) return;
    e.preventDefault();
    const card = e.target.closest(".card");
    document.querySelectorAll(".target").forEach((x) => x.classList.remove("target"));
    if (card && card.dataset.id != dragId) card.classList.add("target");
  });
  grid.addEventListener("drop", (e) => {
    if (dragId == null) return;
    e.preventDefault();
    const card = e.target.closest(".card");
    if (card) moveTo(indexOfId(dragId), indexOfId(card.dataset.id));
    dragId = null;
  });
}

// Lets the strip in Page view share the drag state.
export function setDragId(id) {
  dragId = id;
}
export function getDragId() {
  return dragId;
}
