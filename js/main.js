// Pahina starts here. This file connects the parts: it draws the screen
// after every change and wires up the buttons that don't belong to one
// tool. Each feature lives in its own file:
//
//   core/   state, translation, helpers, storage, background worker
//   load/   adding files, crash recovery, share / open with
//   view/   Grid view, Page view, drawing pages, touch reordering
//   tools/  page tools (crop, sign, redact) and other tools
//   save/   building and saving the result
import { state, hooks, render, undo, redo, canUndo, canRedo, snap, clearHistory, resetBlankSource } from "./core/state.js";
import { $, $$, toast, plural, ask, fillIcons, undoToast, ICON } from "./core/dom.js";
import { t } from "./core/text.js";
import { PDFJS_WORKER } from "./libs.js";
import { addFiles, ACCEPT_ALL, resetFileInfo } from "./load/add-files.js";
import { checkForSavedJob, forget } from "./load/recover.js";
import { setupOpenWith } from "./load/share.js";
import { renderGrid, setupGrid, moveTo, dragging } from "./view/grid.js";
import { renderPageView, setupPageView, openPage } from "./view/page-view.js";
import { setupTouch } from "./view/touch.js";
import { setupPageTools, setTool } from "./tools/page-tools.js";
import { setupCrop } from "./tools/crop.js";
import { setupSign } from "./tools/sign.js";
import { setupRedact } from "./tools/redact.js";
import { setupSelect, selectAll } from "./tools/select.js";
import { setupOcr, checkScans, ocrBanner } from "./tools/ocr.js";
import { findBlankPages } from "./tools/blank.js";
import { openCleanup } from "./tools/cleanup.js";
import { openInterleave } from "./tools/interleave.js";
import { openForms, formSources } from "./tools/forms.js";
import { setupSave, canWebp, clearSaved, showDockInfo, resetRedactOk } from "./save/save.js";

if (window.pdfjsLib) pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;

// ---- Which screen is showing

function showWork() {
  $("#drop").hidden = true;
  $("#work").hidden = false;
  $("#dock").hidden = false;
}

function showStart() {
  $("#drop").hidden = false;
  $("#work").hidden = true;
  $("#dock").hidden = true;
}

function setView(v) {
  state.view = v;
  if (v !== "focus" && state.tool) setTool(null);
  render();
}

// ---- Drawing everything after a change

function renderAll() {
  const pages = state.pages,
    sel = pages.filter((p) => p.sel).length;
  if (!pages.length) {
    if (state.tool) setTool(null);
    showStart();
    syncOptions();
    return;
  }
  $("#grid").hidden = state.view !== "grid";
  $("#focus").hidden = state.view !== "focus";
  $("#vgrid").setAttribute("aria-pressed", state.view === "grid");
  $("#vfocus").setAttribute("aria-pressed", state.view === "focus");
  if (state.view === "grid") renderGrid();
  else renderPageView();
  $("#count").textContent = plural(pages.length, "page", "pages");
  $("#rotsel").disabled = $("#delsel").disabled = !sel;
  $("#selbar").hidden = !sel;
  $("#selct").textContent = t(sel === 1 ? "{n} page selected" : "{n} pages selected", { n: sel });
  $("#selall").hidden = sel === pages.length;
  $("#undo").hidden = !canUndo();
  $("#redo").hidden = !canRedo();
  $("#save").disabled = !pages.length;
  clearSaved();
  syncOptions();
  ocrBanner();
}

// Shows only the options that matter for the chosen "Save as".
function syncOptions() {
  const f = $("#fmt").value,
    images = ["png", "jpg", "webp"].includes(f),
    pdf = !images && f !== "txt",
    sel = state.pages.filter((p) => p.sel).length,
    n = sel || state.pages.length;
  const show = (cls, on) => ($(".dock ." + cls).hidden = !on);
  show("size", pdf && state.pages.some((p) => state.sources[p.src].type === "img"));
  show("cmp", pdf);
  show("iq", images);
  show("chunk", f === "chunks");
  show("tkb", pdf && $("#cmp").value === "target");
  show("adds", pdf);
  show("bm", pdf);
  show("protect", pdf);
  // A selection never quietly shrinks what is saved: Save all stays beside it.
  $("#saveall").hidden = !sel || sel === state.pages.length;
  $("#saveall").textContent = t("Save all {n}", { n: state.pages.length });
  const what = sel ? t("Save {n} selected", { n: sel }) : t("Save all {n}", { n });
  let label =
    f === "pdf"
      ? what
      : images
        ? what + " " + t("as {type}", { type: f.toUpperCase() })
        : f === "txt"
          ? t("Save text of {n} pages", { n })
          : f === "each"
            ? t("Save {n} as separate PDFs", { n })
            : t("Save as PDFs of {k} pages", { k: parseInt($("#chunk").value) || 1 });
  if (pdf && $("#pwset").value) label += " · " + t("locked");
  $("#save").textContent = label;
  // How many settings are on, so none is forgotten.
  const on = [
    pdf && $("#cmp").value !== "off",
    pdf && !!$("#pwset").value,
    pdf && $("#pnum").checked,
    pdf && $("#wm").checked,
    pdf && $("#persheet").value !== "1",
    pdf && $("#psize").value !== "keep",
    pdf && $("#strip-meta").checked,
    pdf && $("#bmarks").value !== "keep",
  ].filter(Boolean).length;
  $("#optn").textContent = on ? " · " + t("{n} on", { n: on }) : "";
  showDockInfo();
}

// The file name starts from the first file added, until it is changed.
function autoName() {
  const input = $("#name");
  if (input.dataset.edited) return;
  const files = new Set(state.pages.filter((p) => state.sources[p.src].type !== "blank").map((p) => p.src));
  if (!files.size) return;
  const first = state.sources[state.pages.find((p) => state.sources[p.src].type !== "blank").src].name,
    base = first.replace(/\.[^.]+$/, "").replace(/[\\/:*?"<>|]+/g, "-").trim() || "pahina-output";
  input.value = base + (files.size > 1 ? "-merged" : "-edited");
}

// ---- After files are added

function afterAdd() {
  autoName();
  checkScans();
  if (pendingTool && state.pages.length) setTool(pendingTool);
  pendingTool = null;
  if (formSources().length && !state.formTipDone) $("#formbar").hidden = false;
}

// ---- Starting point buttons ("Merge files", "Compress" …)

const TASKS = {
  merge: {
    tip: "Choose two or more files. They join in the order you pick; drag pages to reorder, then Save.",
  },
  split: {
    tip: "Type the pages you want, like 1-3, 5, 8-10, press Enter, then Save to keep only those.",
    focus: "#range",
  },
  compress: {
    tip: "Compression is on (Balanced). Save to get the smaller file. Change the level under Options.",
    cmp: "bal",
  },
  reorder: { tip: "Drag pages to reorder them, or use the move buttons on each page.", view: "grid" },
  photos: { tip: "Each photo becomes a page. Choose the page size under Options.", accept: "image/*,.heic,.heif" },
  images: {
    tip: "Saving as PNG. Pick pages to save only those, or save them all. Many pages download as one ZIP. Switch to JPG or High resolution under Options.",
    fmt: "png",
  },
  sign: { tip: "Open the page to sign, press Sign and fill, then click on the page.", tool: "sign" },
  crop: { tip: "Drag a box around the part of the page to keep.", tool: "crop" },
  redact: { tip: "Drag over anything to black it out. Saved pages become pictures.", tool: "redact" },
  text: { tip: "Saving as a text file. Scanned pages need OCR first (More tools).", fmt: "txt" },
  each: { tip: "Saving one PDF per page, in a ZIP.", fmt: "each" },
  resize: { tip: "Every page will be resized to A4 when you save. Change it under Options.", psize: "a4" },
  numbers: { tip: "Page numbers are on. Change where they go under Options.", pnum: true, options: true },
  protect: { tip: "Type a password under Options, then Save.", options: "#pwset" },
};
let task = null,
  pendingTool = null;

function showTaskTip() {
  const tk = task && TASKS[task];
  task = null;
  if (!tk) return;
  $("#tip").firstElementChild.textContent = t(tk.tip);
  $("#tip").hidden = false;
  if (tk.cmp) $("#cmp").value = tk.cmp;
  if (tk.fmt) $("#fmt").value = tk.fmt;
  if (tk.psize) $("#psize").value = tk.psize;
  if (tk.pnum) {
    $("#pnum").checked = true;
    $("#pnum").dispatchEvent(new Event("change", { bubbles: true }));
  }
  if (tk.view) state.view = tk.view;
  render();
  if (tk.focus) $(tk.focus).focus();
  if (tk.options) {
    // Opens the Options panel so the setting can be seen.
    $(".opts").open = true;
    $$(".opts details").forEach((d) => (d.open = true));
    if (typeof tk.options === "string") $(tk.options).focus();
  }
  pendingTool = tk.tool || null;
}

function pickFiles(accept) {
  const input = $("#file");
  input.accept = accept || ACCEPT_ALL;
  input.click();
}

// ---- Theme

const THEMES = ["auto", "light", "dark"];
function setTheme(name, save) {
  const root = document.documentElement;
  if (name === "auto") root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", name);
  const label = t("Theme: " + name.charAt(0).toUpperCase() + name.slice(1)),
    b = $("#themebtn");
  b.innerHTML = ICON[{ auto: "auto", light: "sun", dark: "moon" }[name]];
  b.title = label;
  b.setAttribute("aria-label", label + ". " + t("Press to change."));
  b.dataset.theme = name;
  if (save)
    try {
      if (name === "auto") localStorage.removeItem("pahina-theme");
      else localStorage.setItem("pahina-theme", name);
    } catch (_) {}
}

// ---- Start over

async function startOver() {
  const ok = await ask(
    t("Start over?"),
    t("This removes all pages from Pahina and clears the saved copy on this device. Your original files aren’t touched."),
    "Start over",
    "Cancel",
    { danger: true },
  );
  if (!ok) return;
  setTool(null);
  state.pages = [];
  state.sources = [];
  state.ocr = {};
  state.scanned = {};
  state.formLock = false;
  state.formTipDone = false;
  state.cur = 0;
  resetBlankSource();
  resetFileInfo();
  clearHistory();
  $("#tip").hidden = $("#formbar").hidden = $("#ocrbar").hidden = true;
  ["#mtitle", "#mauthor", "#msubject", "#mkeys", "#pwset", "#pwset2"].forEach((s) => ($(s).value = ""));
  $("#name").value = "pahina-output";
  delete $("#name").dataset.edited;
  $("#pwmsg").textContent = "";
  resetRedactOk();
  await forget();
  render();
}

// ---- Install as an app, and offline support

let installPrompt = null;
function setupInstall() {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    installPrompt = e;
    $("#installbtn").hidden = false;
  });
  window.addEventListener("appinstalled", () => ($("#installbtn").hidden = true));
  $("#installbtn").onclick = async () => {
    if (!installPrompt) return;
    installPrompt.prompt();
    await installPrompt.userChoice;
    installPrompt = null;
    $("#installbtn").hidden = true;
  };
  if ("serviceWorker" in navigator && /^(https:|http:\/\/(localhost|127\.0\.0\.1))/.test(location.href))
    navigator.serviceWorker.register("sw.js").catch(() => {});
}

// ---- Wiring

function setup() {
  fillIcons();
  hooks.render = renderAll;
  hooks.showWork = showWork;
  hooks.afterAdd = afterAdd;

  let theme = "auto";
  try {
    theme = localStorage.getItem("pahina-theme") || "auto";
  } catch (_) {}
  setTheme(THEMES.includes(theme) ? theme : "auto", false);
  $("#themebtn").onclick = () => {
    const now = $("#themebtn").dataset.theme || "auto";
    setTheme(THEMES[(THEMES.indexOf(now) + 1) % 3], true);
  };

  // Help opens at the side, so the pages stay where they were.
  const help = $("#helpview");
  const showHelp = (open, at) => {
    help.hidden = !open;
    $("#helpbtn").setAttribute("aria-expanded", open);
    document.body.classList.toggle("helping", open);
    if (!open) return $("#helpbtn").focus();
    const target = at && document.getElementById(at);
    if (target) {
      help.scrollTop = target.offsetTop - help.querySelector(".hhead").offsetHeight - 8;
      target.classList.add("flash");
      setTimeout(() => target.classList.remove("flash"), 1600);
    } else help.scrollTop = 0;
    help.focus({ preventScroll: true });
  };
  $("#helpbtn").onclick = () => showHelp(help.hidden);
  $("#helpx").onclick = () => showHelp(false);
  $$("[data-help]").forEach((b) => (b.onclick = () => showHelp(true, b.dataset.help)));
  help.addEventListener("click", (e) => {
    const a = e.target.closest(".hjump a");
    if (!a) return;
    e.preventDefault();
    const target = document.getElementById(a.getAttribute("href").slice(1));
    help.scrollTop = target.offsetTop - help.querySelector(".hhead").offsetHeight - 8;
  });

  if (!canWebp) $('#fmt option[value="webp"]').remove();

  setupGrid((i) => {
    state.cur = i;
    setView("focus");
  });
  setupPageView();
  setupTouch(moveTo);
  setupPageTools();
  setupCrop();
  setupSign();
  setupRedact();
  setupSelect();
  setupOcr();
  setupSave();

  $("#vgrid").onclick = () => setView("grid");
  $("#vfocus").onclick = () => setView("focus");

  // Adding files
  $("#pick").onclick = () => {
    task = null;
    state.insertAt = -1;
    pickFiles();
  };
  $("#add").onclick = () => {
    state.insertAt = -1;
    pickFiles();
  };
  $("#addafter").onclick = () => {
    let last = -1;
    state.pages.forEach((p, i) => p.sel && (last = i));
    if (last < 0) return;
    state.insertAt = last + 1;
    pickFiles();
  };
  $("#file").onchange = () => {
    const files = Array.from($("#file").files);
    $("#file").value = "";
    showTaskTip();
    addFiles(files);
  };
  $$("[data-task]").forEach(
    (b) =>
      (b.onclick = () => {
        task = b.dataset.task;
        state.insertAt = -1;
        pickFiles(TASKS[task].accept);
      }),
  );
  $("#tipx").onclick = () => ($("#tip").hidden = true);

  // Drag files from the computer onto the page
  document.body.addEventListener("dragover", (e) => {
    if (dragging()) return;
    if (e.dataTransfer && Array.from(e.dataTransfer.types).includes("Files")) {
      e.preventDefault();
      $("#drop").classList.add("over");
    }
  });
  document.body.addEventListener("dragleave", (e) => {
    if (!e.relatedTarget) $("#drop").classList.remove("over");
  });
  document.body.addEventListener("drop", (e) => {
    if (dragging()) return;
    if (e.dataTransfer && e.dataTransfer.files.length) {
      e.preventDefault();
      $("#drop").classList.remove("over");
      addFiles(e.dataTransfer.files);
    }
  });
  document.addEventListener("dragstart", (e) => {
    if (e.target && e.target.tagName === "IMG") e.preventDefault();
  });

  // Selection bar
  $("#rotsel").onclick = () => {
    snap();
    state.pages.forEach((p) => p.sel && (p.rot = (p.rot + 90) % 360));
    render();
  };
  const removeSelected = () => {
    const n = state.pages.filter((p) => p.sel).length;
    if (!n) return;
    snap();
    state.pages = state.pages.filter((p) => !p.sel);
    render();
    undoToast(t(n === 1 ? "1 page removed." : "{n} pages removed.", { n }));
  };
  $("#delsel").onclick = removeSelected;

  // Esc closes Help or clears the selection; Delete removes selected pages.
  document.addEventListener("keydown", (e) => {
    if (e.defaultPrevented || document.querySelector(".modal:not([hidden])")) return;
    if (e.key === "Escape") {
      if (!help.hidden) return showHelp(false);
      if (menu.open) return (menu.open = false);
      if (/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
      if (!state.tool && state.pages.some((p) => p.sel)) selectAll(false);
      return;
    }
    if (/INPUT|SELECT|TEXTAREA/.test(e.target.tagName) || state.tool) return;
    if ((e.key === "Delete" || e.key === "Backspace") && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (!state.pages.some((p) => p.sel)) return;
      e.preventDefault();
      removeSelected();
    }
  });

  // On a phone the page-number and find boxes open from one Select button.
  $("#selt").onclick = () => {
    const open = document.querySelector(".bar").classList.toggle("picking");
    $("#selt").setAttribute("aria-expanded", open);
    if (open) $("#range").focus();
  };

  // Undo and redo
  $("#undo").onclick = () => undo() && toast(t("Undone."));
  $("#redo").onclick = () => redo() && toast(t("Redone."));
  document.addEventListener("keydown", (e) => {
    if (/INPUT|SELECT|TEXTAREA/.test(e.target.tagName) || !(e.ctrlKey || e.metaKey)) return;
    if (document.querySelector(".modal:not([hidden])")) return;
    const k = e.key.toLowerCase();
    if (k === "z" && !e.shiftKey) {
      e.preventDefault();
      if (undo()) toast(t("Undone."));
    } else if (k === "y" || (k === "z" && e.shiftKey)) {
      e.preventDefault();
      if (redo()) toast(t("Redone."));
    }
  });

  // More tools menu
  const menu = $("#more");
  const runFromMenu = (fn) => () => {
    menu.open = false;
    fn();
  };
  $("#rev").onclick = runFromMenu(() => {
    snap();
    state.pages.reverse();
    render();
    toast(t("Order reversed."));
  });
  $("#interleave").onclick = runFromMenu(openInterleave);
  $("#findblank").onclick = runFromMenu(findBlankPages);
  $("#cleanup").onclick = runFromMenu(openCleanup);
  $("#fillform").onclick = runFromMenu(openForms);
  $("#startover").onclick = runFromMenu(startOver);
  $("#selall2").addEventListener("click", () => (menu.open = false));
  document.addEventListener("click", (e) => {
    if (menu.open && !menu.contains(e.target)) menu.open = false;
  });
  // Open toward whichever side has room, so the menu never leaves the screen
  // when the toolbar wraps and the button lands at the start of a row.
  menu.addEventListener("toggle", () => {
    if (!menu.open) return;
    const panel = menu.querySelector(".menupanel");
    menu.classList.remove("open-right");
    if (panel.getBoundingClientRect().left < 8) menu.classList.add("open-right");
  });

  // Form tip
  $("#formgo").onclick = () => {
    $("#formbar").hidden = true;
    state.formTipDone = true;
    openForms();
  };
  $("#formx").onclick = () => {
    $("#formbar").hidden = true;
    state.formTipDone = true;
  };

  // Options that change other options
  $("#fmt").onchange = $("#cmp").onchange = $("#chunk").oninput = syncOptions;
  $(".opts .panel").addEventListener("change", syncOptions);
  $(".opts .panel").addEventListener("input", syncOptions);
  $("#name").addEventListener("input", () => ($("#name").dataset.edited = "1"));

  setupInstall();
  setupOpenWith();
  checkForSavedJob();
  renderAll();
  stackAnimation();
}

// The fanned pages on the start screen shuffle when touched.
function stackAnimation() {
  const stack = document.querySelector(".stack");
  if (!stack) return;
  const sheets = stack.querySelectorAll("i"),
    SLOT = [
      [-9, -12, 4, 1],
      [6, 14, 0, 2],
      [0, 0, 0, 3],
    ];
  let order = [0, 1, 2],
    fanned = false,
    last = 0;
  const place = () =>
    order.forEach((si, k) => {
      const [r, x, y, z] = SLOT[k],
        el = sheets[si];
      el.style.setProperty("--r", r + "deg");
      el.style.setProperty("--x", x + "px");
      el.style.setProperty("--y", y + "px");
      el.style.setProperty("--z", z);
    });
  function shuffle() {
    if (!fanned || Date.now() - last < 750) return;
    last = Date.now();
    const front = order[2],
      others = [0, 1, 2].filter((i) => i !== front),
      next = others[Math.floor(Math.random() * 2)],
      rest = [0, 1, 2].filter((i) => i !== next);
    if (Math.random() < 0.5) rest.reverse();
    order = [rest[0], rest[1], next];
    place();
  }
  setTimeout(() => {
    fanned = true;
    place();
  }, 1400);
  stack.addEventListener("pointerenter", shuffle);
  stack.addEventListener("click", () => {
    last = 0;
    shuffle();
  });
}

setup();

// For the automated tests and for debugging in the browser console.
window.__pahina = { state };
