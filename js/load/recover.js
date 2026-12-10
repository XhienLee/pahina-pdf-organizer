// Crash recovery: keeps a copy of the current job in this browser's
// storage, so a refresh, a crashed tab or a closed window doesn't lose it.
// Nothing is uploaded. The copy is removed when the person discards it,
// presses Start over, removes every page, or turns the option off.
import { state, render, setLastId, hooks, clearHistory } from "../core/state.js";
import { $, toast } from "../core/dom.js";
import { t, locale } from "../core/i18n.js";
import { dbGet, dbSet, dbClear } from "../core/db.js";
import { openPdf } from "./add-files.js";

const PREF = "pahina-keep";
let timer = 0,
  savedBytes = new Set(); // sources whose file bytes are already stored

export function keepEnabled() {
  try {
    return localStorage.getItem(PREF) !== "off";
  } catch (_) {
    return true;
  }
}

function setKeep(on) {
  try {
    localStorage.setItem(PREF, on ? "on" : "off");
  } catch (_) {}
  if (!on) forget();
  else scheduleSave();
}

// Removes the stored copy.
export async function forget() {
  clearTimeout(timer);
  savedBytes = new Set();
  try {
    await dbClear();
  } catch (_) {}
}

function scheduleSave() {
  clearTimeout(timer);
  if (keepEnabled()) timer = setTimeout(saveNow, 800);
}

async function saveNow() {
  try {
    if (!state.pages.length) return forget();
    for (let i = 0; i < state.sources.length; i++) {
      const s = state.sources[i];
      if (s.bytes && !savedBytes.has(i)) {
        await dbSet("bytes:" + i, s.bytes);
        savedBytes.add(i);
      }
    }
    await dbSet("job", {
      version: 1,
      when: Date.now(),
      sources: state.sources.map((s) => ({
        type: s.type,
        name: s.name,
        mime: s.mime,
        enc: !!s.enc,
        hasForm: !!s.hasForm,
        formValues: s.formValues || null,
      })),
      // The large page pictures are made again when needed.
      pages: state.pages.map((p) => Object.assign({}, p, { big: null })),
      ocr: state.ocr,
      scanned: state.scanned,
      formLock: !!state.formLock,
      cur: state.cur,
    });
  } catch (_) {
    // Storage full or blocked (private browsing): carry on without it.
  }
}

async function restore(job) {
  $("#restore").hidden = true;
  hooks.showWork();
  const sources = [];
  for (let i = 0; i < job.sources.length; i++) {
    const info = job.sources[i],
      src = Object.assign({}, info);
    if (info.type !== "blank") src.bytes = await dbGet("bytes:" + i);
    if (info.type === "pdf") {
      try {
        const opened = src.bytes && (await openPdf(src.bytes, info.name));
        if (opened) src.doc = opened.doc;
        else src.missing = true;
      } catch (_) {
        src.missing = true;
      }
    } else if (info.type === "img" && !src.bytes) src.missing = true;
    sources.push(src);
  }
  state.sources = sources;
  savedBytes = new Set(sources.map((s, i) => (s.bytes ? i : -1)).filter((i) => i >= 0));
  state.pages = job.pages.filter((p) => !sources[p.src].missing);
  state.ocr = job.ocr || {};
  state.scanned = job.scanned || {};
  state.formLock = job.formLock;
  state.cur = Math.min(job.cur || 0, state.pages.length - 1);
  setLastId(Math.max(0, ...state.pages.map((p) => p.id)));
  clearHistory();
  render();
  const lost = job.pages.length - state.pages.length;
  toast(
    lost
      ? t("Restored {n} pages. {lost} pages from locked files were left out.", { n: state.pages.length, lost })
      : t("Restored {n} pages.", { n: state.pages.length }),
  );
}

// On start-up: offers to bring back unsaved work.
export async function checkForSavedJob() {
  $("#keepjob").checked = keepEnabled();
  $("#keepjob").onchange = () => setKeep($("#keepjob").checked);
  hooks.changed = scheduleSave;
  if (!keepEnabled()) return;
  let job;
  try {
    job = await dbGet("job");
  } catch (_) {
    return;
  }
  if (!job || !job.pages || !job.pages.length || state.pages.length) return;
  const when = new Date(job.when).toLocaleString(locale(), { dateStyle: "medium", timeStyle: "short" });
  $("#restoremsg").textContent = t("You have unsaved work from {when}: {n} pages.", { when, n: job.pages.length });
  $("#restore").hidden = false;
  $("#restoreyes").onclick = () => restore(job);
  $("#restoreno").onclick = () => {
    $("#restore").hidden = true;
    forget();
  };
}
