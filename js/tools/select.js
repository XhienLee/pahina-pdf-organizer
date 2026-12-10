// Selecting pages by number ("1-3, 5, odd, every 3") and by the text in
// them (Find).
import { state, render, pageKey } from "../core/state.js";
import { $, toast, plural } from "../core/dom.js";
import { t } from "../core/text.js";

// Turns "1-3, 5, odd" into a set of page numbers (from 1).
// Returns null if something in it isn't understood.
export function parseRange(text, count) {
  const parts = text.replace(/\s+/g, "").toLowerCase().split(",").filter(Boolean),
    set = new Set();
  for (const part of parts) {
    const every = /^every(\d+)$/.exec(part);
    if (part === "odd" || part === "even" || every) {
      const step = every ? Math.max(1, +every[1]) : 2;
      for (let n = 1; n <= count; n++)
        if (part === "odd" ? n % 2 === 1 : part === "even" ? n % 2 === 0 : n % step === 0)
          set.add(n);
      continue;
    }
    const m = /^(\d+)(?:-(\d+))?$/.exec(part);
    if (!m) return null;
    let a = +m[1],
      b = m[2] ? +m[2] : a;
    if (a > b) [a, b] = [b, a];
    if (a < 1 || b > count) return null;
    for (let n = a; n <= b; n++) set.add(n);
  }
  return parts.length ? set : null;
}

function selectByRange() {
  const text = $("#range").value,
    n = state.pages.length;
  if (!text.trim()) return toast(t("Type page numbers, like 1-3, 5, 8-10."), true);
  const set = parseRange(text, n);
  if (!set) return toast(t("Use page numbers between 1 and {n}, like 1-3, 5, 8-10.", { n }), true);
  state.pages.forEach((p, i) => (p.sel = set.has(i + 1)));
  render();
  toast(t("{pages} selected. Save them, rotate them or remove them.", { pages: plural(set.size, "page", "pages") }));
}

const textCache = {};
// All the text of a page: real text, or OCR text for scans.
export async function pageText(p) {
  const key = pageKey(p);
  if (state.ocr[key]) return state.ocr[key].text;
  if (key in textCache) return textCache[key];
  const src = state.sources[p.src];
  let text = "";
  if (src.type === "pdf" && src.doc) {
    try {
      const content = await (await src.doc.getPage(p.num + 1)).getTextContent();
      text = content.items.map((i) => i.str).join(" ");
    } catch (_) {}
  }
  return (textCache[key] = text);
}

async function findText() {
  const q = $("#find").value.trim().toLowerCase();
  if (!q) return toast(t("Type a word or phrase to find."), true);
  let hits = 0,
    skipped = 0;
  for (const p of state.pages) {
    p.sel = (await pageText(p)).toLowerCase().includes(q);
    if (p.sel) hits++;
    else if (state.scanned[pageKey(p)] && !state.ocr[pageKey(p)]) skipped++;
  }
  render();
  let msg =
    hits === 1
      ? t("1 page matches. It is selected.")
      : t("{n} pages match. They are selected.", { n: hits });
  if (skipped)
    msg += " " + t("{pages} weren’t searched because they are scans. Run OCR first.", {
      pages: plural(skipped, "scanned page", "scanned pages"),
    });
  toast(msg, !hits && !skipped);
}

export function setupSelect() {
  $("#rngbtn").onclick = selectByRange;
  $("#range").addEventListener("keydown", (e) => e.key === "Enter" && selectByRange());
  $("#findbtn").onclick = findText;
  $("#find").addEventListener("keydown", (e) => e.key === "Enter" && findText());
  $("#selall").onclick = () => {
    const all = state.pages.every((p) => p.sel);
    state.pages.forEach((p) => (p.sel = !all));
    render();
  };
}
