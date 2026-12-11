// Small helpers for the page: finding elements, messages, progress bar,
// dialogs and icons.
import { t } from "./text.js";
import { undo } from "./state.js";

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

let toastTimer = 0,
  toastLeft = 0,
  toastStart = 0;

// A keyboard is likely when the main pointer is a mouse or trackpad.
export const hasKeyboard = () => matchMedia("(hover: hover) and (pointer: fine)").matches;

function hideToast() {
  clearTimeout(toastTimer);
  $("#toast").hidden = true;
}
function runToast(ms) {
  clearTimeout(toastTimer);
  toastLeft = ms;
  toastStart = Date.now();
  toastTimer = setTimeout(hideToast, ms);
}

// Shows a message at the bottom. It stays longer for longer text, waits
// while the pointer or focus is on it, and can be closed. Options:
//   error: true      shown in red
//   action: { label, run }   a button in the message, like Undo
export function toast(message, opts = false) {
  if (typeof opts === "boolean") opts = { error: opts };
  const el = $("#toast");
  el.textContent = "";
  const msg = document.createElement("span");
  msg.className = "tmsg";
  msg.textContent = message;
  el.appendChild(msg);
  if (opts.action) {
    const b = document.createElement("button");
    b.className = "tact";
    b.textContent = opts.action.label;
    if (opts.action.hint && hasKeyboard()) b.title = opts.action.hint;
    b.onclick = () => {
      hideToast();
      opts.action.run();
    };
    el.appendChild(b);
  }
  const x = document.createElement("button");
  x.className = "tx";
  x.setAttribute("aria-label", t("Close message"));
  x.innerHTML = ICON.close;
  x.onclick = hideToast;
  el.appendChild(x);
  el.className = opts.error ? "err" : "";
  el.hidden = false;
  // About 15 characters a second, at least 4 seconds (6 for errors).
  runToast(Math.max(opts.error ? 6000 : 4000, 1500 + message.length * 65));
}

// A message with an Undo button, for changes that remove or move pages.
export function undoToast(message) {
  toast(message, { action: { label: t("Undo"), hint: t("Undo (Ctrl+Z)"), run: () => undo() } });
}

// Pauses the message while it's being read or used.
function setupToast() {
  const el = $("#toast");
  if (!el || el.dataset.ready) return;
  el.dataset.ready = "1";
  const pause = () => {
    if (el.hidden) return;
    clearTimeout(toastTimer);
    toastLeft = Math.max(1500, toastLeft - (Date.now() - toastStart));
  };
  const resume = () => !el.hidden && !el.matches(":hover, :focus-within") && runToast(toastLeft);
  el.addEventListener("pointerenter", pause);
  el.addEventListener("focusin", pause);
  el.addEventListener("pointerleave", resume);
  el.addEventListener("focusout", () => setTimeout(resume));
}

// Progress bar under the toolbar. Pass a number 0-1, or null to hide it.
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
// Pass danger: true for answers that remove things; Cancel is focused first.
export function ask(title, message, yes = "OK", no = "Cancel", { danger = false } = {}) {
  return new Promise((resolve) => {
    $("#askt").textContent = title;
    $("#askm").textContent = message;
    $("#askyes").textContent = t(yes);
    $("#askno").textContent = t(no);
    $("#askyes").classList.toggle("danger", danger);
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
  // Moving a page: an arrow pushing against a wall, never a chevron, so it
  // can't be mistaken for Previous and Next.
  moveL: '<svg viewBox="0 0 24 24"><path d="M4 5v14M20 12H9M13 8l-4 4 4 4"/></svg>',
  moveR: '<svg viewBox="0 0 24 24"><path d="M20 5v14M4 12h11M11 8l4 4-4 4"/></svg>',
  close: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  sun: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
  moon: '<svg viewBox="0 0 24 24"><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/></svg>',
  auto: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor"/></svg>',
  check: '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4 4"/></svg>',
};

// Fills every <button data-icon="name"> with its icon. A data-label is
// shown under the icon on small screens, where tooltips don't appear.
export function fillIcons(root = document) {
  setupToast();
  root.querySelectorAll("[data-icon]").forEach((b) => {
    if (b.firstElementChild) return;
    b.innerHTML = ICON[b.dataset.icon] || "";
    if (b.dataset.label) {
      const l = document.createElement("span");
      l.className = "lbl";
      l.setAttribute("aria-hidden", "true");
      l.textContent = b.dataset.label;
      b.appendChild(l);
    }
  });
}

// Short file sizes: "820 KB", "2.4 MB".
export function fileSize(bytes) {
  if (bytes < 1048576) return Math.max(1, Math.round(bytes / 1024)) + " KB";
  return (bytes / 1048576).toFixed(bytes < 10485760 ? 1 : 0) + " MB";
}
