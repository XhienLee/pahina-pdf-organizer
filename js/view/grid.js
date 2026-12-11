// Grid view: every page as a card. Click to select, drag to reorder.
import { state, snap, render, blankPage, copyPage, newId } from "../core/state.js";
import { $, esc, ICON, undoToast } from "../core/dom.js";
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
  undoToast(t("Moved page {a} to position {b}.", { a: from + 1, b: to + 1 }));
}

export function duplicateAt(i) {
  const c = copyPage(state.pages[i]);
  c.id = newId();
  c.sel = false;
  state.pages.splice(i + 1, 0, c);
}

const indexOfId = (id) => state.pages.findIndex((p) => p.id == id);

// The file each page came from, for the file headers. Blank pages belong
// to the file before them.
export function fileGroups() {
  const names = new Set();
  let last = -1;
  const starts = state.pages.map((p) => {
    const src = state.sources[p.src];
    if (src.type === "blank") return -1;
    names.add(p.src);
    if (p.src === last) return -1;
    last = p.src;
    return p.src;
  });
  return names.size > 1 ? starts : state.pages.map(() => -1);
}

let anchor = null; // the page clicked last, for Shift-click
let focusAfter = null; // keeps keyboard focus on a page after it moves

export function renderGrid() {
  const grid = $("#grid");
  const keep = focusAfter;
  focusAfter = null;
  grid.textContent = "";
  const n = state.pages.length,
    starts = fileGroups();
  state.pages.forEach((p, i) => {
    if (starts[i] >= 0) {
      const head = document.createElement("div");
      head.className = "fhead";
      head.setAttribute("role", "listitem");
      const name = state.sources[starts[i]].name;
      head.innerHTML =
        '<span title="' + esc(name) + '">' + esc(name) + "</span>" +
        '<button class="link" data-file="' + starts[i] + '">' + esc(t("Select this file")) + "</button>";
      grid.appendChild(head);
    }
    const card = document.createElement("div");
    card.className = "card" + (p.sel ? " sel" : "");
    card.setAttribute("role", "listitem");
    card.draggable = true;
    card.dataset.id = p.id;
    const num = i + 1,
      name = p.label === "Blank page" ? t("Blank page") : p.label;
    card.innerHTML =
      '<button class="sheet" aria-pressed="' + !!p.sel + '" aria-label="' +
      esc(t("Page {n}, {name}", { n: num, name })) +
      '" title="' + esc(t("Click to select, Shift-click for a range. Double-click to open.")) + '">' +
      '<span class="badge">' + num + "</span>" +
      '<span class="tick" aria-hidden="true">' + ICON.check + "</span></button>" +
      '<div class="meta">' +
      (p.label === "Blank page" ? "<small>" + esc(name) + "</small>" : "") +
      '<div class="acts" role="toolbar" aria-label="' + esc(t("Page {n}", { n: num })) + '">' +
      btn("left", t("Move page {n} earlier", { n: num }), ICON.moveL, i === 0, "more") +
      btn("right", t("Move page {n} later", { n: num }), ICON.moveR, i === n - 1, "more") +
      btn("dup", t("Duplicate page {n}", { n: num }), ICON.dup, false, "more") +
      btn("blank", t("Insert blank page after page {n}", { n: num }), ICON.blank, false, "more") +
      btn("rot", t("Rotate page {n}", { n: num }), ICON.rot) +
      btn("del", t("Remove page {n}", { n: num }), ICON.del, false, "del") +
      "</div></div>";
    const thumb = pageThumb(p, CARD_W, CARD_H);
    thumb.firstChild.alt = "";
    card.firstChild.appendChild(thumb);
    // One stop for the whole row of buttons; arrow keys move along it.
    const acts = card.querySelectorAll(".acts button:not(:disabled)");
    acts.forEach((b, k) => (b.tabIndex = k === acts.length - 2 ? 0 : -1));
    grid.appendChild(card);
  });
  if (keep) {
    const el = grid.querySelector('.card[data-id="' + keep.id + '"] ' + keep.sel);
    if (el) el.focus();
  }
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

// Selects every page from the last clicked one to this one.
function selectRange(i) {
  const from = indexOfId(anchor);
  if (from < 0) return false;
  const [a, b] = from < i ? [from, i] : [i, from];
  for (let k = a; k <= b; k++) state.pages[k].sel = true;
  return true;
}

let dragId = null;
export const dragging = () => dragId != null;

export function setupGrid(openInPageView) {
  const grid = $("#grid");
  grid.addEventListener("click", (e) => {
    const file = e.target.closest("[data-file]");
    if (file) {
      const src = +file.dataset.file;
      let inFile = false;
      state.pages.forEach((p) => {
        if (state.sources[p.src].type !== "blank") inFile = p.src === src;
        p.sel = p.sel || inFile;
      });
      render();
      return;
    }
    const card = e.target.closest(".card");
    if (!card) return;
    const i = indexOfId(card.dataset.id),
      b = e.target.closest("button[data-a]");
    if (!b) {
      if (!(e.shiftKey && selectRange(i))) state.pages[i].sel = !state.pages[i].sel;
      anchor = state.pages[i].id;
      focusAfter = { id: anchor, sel: ".sheet" };
      render();
      return;
    }
    const a = b.dataset.a;
    focusAfter = { id: card.dataset.id, sel: '[data-a="' + a + '"]' };
    if (a === "left") moveTo(i, i - 1);
    else if (a === "right") moveTo(i, i + 1);
    else {
      snap();
      if (a === "dup") duplicateAt(i);
      else if (a === "blank") state.pages.splice(i + 1, 0, blankPage());
      else if (a === "rot") state.pages[i].rot = (state.pages[i].rot + 90) % 360;
      else if (a === "del") {
        state.pages.splice(i, 1);
        focusAfter = null;
        undoToast(t("Page {n} removed.", { n: i + 1 }));
      }
      render();
    }
  });
  grid.addEventListener("keydown", (e) => {
    const card = e.target.closest(".card");
    if (!card) return;
    // Arrow keys move along a page's buttons.
    const inActs = e.target.closest(".acts");
    if (inActs && (e.key === "ArrowLeft" || e.key === "ArrowRight") && !e.altKey) {
      const list = Array.from(inActs.querySelectorAll("button:not(:disabled)")),
        k = list.indexOf(e.target),
        next = list[(k + (e.key === "ArrowRight" ? 1 : -1) + list.length) % list.length];
      e.preventDefault();
      list.forEach((b) => (b.tabIndex = b === next ? 0 : -1));
      next.focus();
      return;
    }
    // Alt+Left / Alt+Right moves the page.
    if (e.altKey && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
      e.preventDefault();
      const i = indexOfId(card.dataset.id);
      focusAfter = { id: card.dataset.id, sel: ".sheet" };
      moveTo(i, i + (e.key === "ArrowRight" ? 1 : -1));
    }
  });
  grid.addEventListener("dblclick", (e) => {
    const card = e.target.closest(".card");
    if (card && !e.target.closest("button[data-a]")) openInPageView(indexOfId(card.dataset.id));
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
