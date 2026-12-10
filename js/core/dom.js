// Small helpers for the page: finding elements, messages, progress bar,
// dialogs and icons.
import { t } from "./i18n.js";

export const $ = (selector) => document.querySelector(selector);
export const $$ = (selector) => Array.from(document.querySelectorAll(selector));

// Makes text safe to put inside HTML.
export function esc(text) {
  return String(text).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
}

let toastTimer = 0;
// Shows a short message at the bottom. Errors stay a little longer.
export function toast(message, isError = false) {
  const el = $("#toast");
  el.textContent = message;
  el.className = isError ? "err" : "";
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), isError ? 6000 : 3000);
}

// Progress bar under the toolbar. Pass a number 0–1, or null to hide it.
export function setProgress(fraction) {
  const bar = $("#prog");
  bar.hidden = fraction == null;
  if (fraction != null)
    bar.firstElementChild.style.width = Math.round(fraction * 100) + "%";
}

// Plural helper: plural(3, "page", "pages") -> "3 pages" (translated).
export function plural(n, one, many) {
  return t(n === 1 ? "{n} " + one : "{n} " + many, { n });
}

// Opens a dialog (an element with class "modal") and closes it with Escape.
// Returns a function that closes it.
export function openModal(id, onClose) {
  const m = $("#" + id);
  m.hidden = false;
  const first = m.querySelector("input, select, textarea, button");
  if (first) first.focus();
  function key(e) {
    if (e.key === "Escape") close();
  }
  function close() {
    m.hidden = true;
    document.removeEventListener("keydown", key);
    if (onClose) onClose();
  }
  document.addEventListener("keydown", key);
  return close;
}

// A yes/no question in a dialog. Resolves true or false.
export function ask(title, message, yes = "OK", no = "Cancel") {
  return new Promise((resolve) => {
    $("#askt").textContent = title;
    $("#askm").textContent = message;
    $("#askyes").textContent = t(yes);
    $("#askno").textContent = t(no);
    let answer = false;
    const close = openModal("ask", () => resolve(answer));
    $("#askyes").onclick = () => {
      answer = true;
      close();
    };
    $("#askno").onclick = close;
  });
}

// Lets the browser repaint between heavy steps so the page doesn't freeze.
export const breathe = () => new Promise((r) => setTimeout(r, 0));

export const ICON = {
  rot: '<svg viewBox="0 0 24 24"><path d="M20 12a8 8 0 1 1-2.4-5.7"/><path d="M20 4v5h-5"/></svg>',
  del: '<svg viewBox="0 0 24 24"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
  left: '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>',
  right: '<svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg>',
  dup: '<svg viewBox="0 0 24 24"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/></svg>',
  blank:
    '<svg viewBox="0 0 24 24"><path d="M6 3h8l4 4v14H6zM12 11v6M9 14h6"/></svg>',
};
