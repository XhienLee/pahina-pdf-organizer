// Sign and fill: put a signature, text, today's date or a check mark
// anywhere on a page. Marks can be dragged, resized from the corner,
// edited (double-click text) and removed (Delete key or the Remove button).
import { snap, render } from "../core/state.js";
import { $, $$, openModal, toast } from "../core/dom.js";
import { t } from "../core/text.js";
import { currentPage, refreshOverlay, setActiveMark, activeMark, onPageSwitch } from "../view/page-view.js";
import { clamp01 } from "../view/overlay.js";
import { registerTool } from "./page-tools.js";

let kind = "text", // what a click on the page adds
  savedSignature = null, // { img, ratio } of the last signature made
  drag = null;

const SIZES = { s: 0.012, m: 0.016, l: 0.024 };

function setKind(k) {
  kind = k;
  $$("#signkind button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.kind === k));
}

function selectMark(i) {
  setActiveMark(i);
  $("#markdel").hidden = i < 0;
  refreshOverlay();
}

// Asks for the text of a text mark. Resolves { text, size } or null.
// Another page became current, so the chosen mark no longer applies.
onPageSwitch(() => ($("#markdel").hidden = true));

function askText(title, text = "", size = "m") {
  return new Promise((resolve) => {
    $("#textmt").textContent = title;
    $("#textin").value = text;
    $("#textsize").value = size;
    let result = null;
    const close = openModal("textm", () => resolve(result));
    const ok = () => {
      const v = $("#textin").value.trim();
      if (v) result = { text: v, size: $("#textsize").value };
      close();
    };
    $("#textok").onclick = ok;
    $("#textno").onclick = close;
    $("#textin").onkeydown = (e) => {
      if (e.key === "Enter") ok();
    };
    $("#textin").focus();
  });
}

async function addMark(pt) {
  const p = currentPage();
  let mark;
  if (kind === "text") {
    const answer = await askText(t("Add text"));
    if (!answer) return;
    const size = SIZES[answer.size];
    mark = { kind: "text", text: answer.text, size, x: pt.x, y: pt.y - size / 2 };
  } else if (kind === "date") {
    const size = SIZES.m;
    mark = {
      kind: "date",
      text: new Date().toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" }),
      size,
      x: pt.x,
      y: pt.y - size / 2,
    };
  } else if (kind === "check") {
    const size = 0.026;
    mark = { kind: "check", size, x: pt.x - size * 0.35 * (p.h / p.w), y: pt.y - size / 2 };
  } else {
    if (!savedSignature) savedSignature = await makeSignature();
    if (!savedSignature) return;
    const w = 0.3,
      h = (w * p.w) / p.h / savedSignature.ratio;
    mark = { kind: "sig", img: savedSignature.img, x: pt.x - w / 2, y: pt.y - h / 2, w, h };
  }
  mark.x = clamp01(mark.x);
  mark.y = clamp01(mark.y);
  snap();
  (p.marks = p.marks || []).push(mark);
  setActiveMark(p.marks.length - 1);
  $("#markdel").hidden = false;
  render();
}

function removeActive() {
  const p = currentPage();
  if (!p || !p.marks || activeMark < 0 || !p.marks[activeMark]) return;
  snap();
  p.marks.splice(activeMark, 1);
  selectMark(-1);
  render();
}

registerTool("sign", {
  panel: "tp-sign",
  enter() {
    selectMark(-1);
  },
  leave() {
    selectMark(-1);
  },
  down(pt, e) {
    const p = currentPage(),
      grip = e.target.closest("[data-grip]"),
      hit = e.target.closest("[data-mark]");
    if (hit || grip) {
      const i = +(grip ? grip.dataset.grip : hit.dataset.mark),
        m = p.marks[i];
      selectMark(i);
      drag = { i, resize: !!grip, start: pt, orig: Object.assign({}, m), snapped: false };
      return;
    }
    selectMark(-1);
    drag = { place: true };
    addMark(pt);
  },
  move(pt) {
    if (!drag || drag.place) return;
    const m = currentPage().marks[drag.i];
    if (!m) return;
    const dx = pt.x - drag.start.x,
      dy = pt.y - drag.start.y;
    if (!drag.snapped) {
      if (Math.abs(dx) + Math.abs(dy) < 0.003) return;
      snap();
      drag.snapped = true;
    }
    const o = drag.orig;
    if (!drag.resize) {
      m.x = clamp01(o.x + dx);
      m.y = clamp01(o.y + dy);
    } else if (m.kind === "sig") {
      const k = Math.max(0.15, (o.w + dx) / o.w);
      m.w = Math.min(1, o.w * k);
      m.h = Math.min(1, o.h * k);
    } else m.size = Math.max(0.006, Math.min(0.2, o.size + dy));
    refreshOverlay();
  },
  up() {
    if (drag && drag.snapped) render();
    drag = null;
  },
  async dblclick(e) {
    const hit = e.target.closest("[data-mark]");
    const p = currentPage();
    if (!hit) return;
    const m = p.marks[+hit.dataset.mark];
    if (m.kind !== "text" && m.kind !== "date") return;
    const sizeKey = Object.keys(SIZES).find((k) => SIZES[k] === m.size) || "m";
    const answer = await askText(t("Change text"), m.text, sizeKey);
    if (!answer) return;
    snap();
    m.text = answer.text;
    m.size = SIZES[answer.size];
    render();
  },
  key(e) {
    if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      removeActive();
    }
  },
});

// ---- Making a signature: draw it, type it, or upload a picture of it.

let pad = null;

function setupPad() {
  const c = $("#sigpad"),
    g = c.getContext("2d");
  let drawing = false,
    last = null;
  const at = (e) => {
    const r = c.getBoundingClientRect();
    return { x: ((e.clientX - r.left) * c.width) / r.width, y: ((e.clientY - r.top) * c.height) / r.height };
  };
  c.addEventListener("pointerdown", (e) => {
    drawing = true;
    last = at(e);
    c.setPointerCapture(e.pointerId);
    pad.used = true;
  });
  c.addEventListener("pointermove", (e) => {
    if (!drawing) return;
    const p = at(e);
    g.lineCap = g.lineJoin = "round";
    g.lineWidth = 4.5;
    g.strokeStyle = "#0b1f66";
    g.beginPath();
    g.moveTo(last.x, last.y);
    g.lineTo(p.x, p.y);
    g.stroke();
    last = p;
  });
  const stop = () => (drawing = false);
  c.addEventListener("pointerup", stop);
  c.addEventListener("pointercancel", stop);
  pad = { canvas: c, used: false };
}

function clearPad() {
  const c = $("#sigpad");
  c.getContext("2d").clearRect(0, 0, c.width, c.height);
  pad.used = false;
}

// Cuts a picture down to its ink and makes white parts see-through.
function trim(canvas) {
  const g = canvas.getContext("2d"),
    { width: w, height: h } = canvas,
    img = g.getImageData(0, 0, w, h),
    d = img.data;
  let x0 = w,
    y0 = h,
    x1 = -1,
    y1 = -1;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4,
        light = (d[i] + d[i + 1] + d[i + 2]) / 3;
      if (d[i + 3] > 20 && light < 215) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      } else d[i + 3] = 0;
    }
  if (x1 < 0) return null;
  g.putImageData(img, 0, 0);
  const pad = 6,
    out = document.createElement("canvas");
  x0 = Math.max(0, x0 - pad);
  y0 = Math.max(0, y0 - pad);
  out.width = Math.min(w, x1 + pad) - x0;
  out.height = Math.min(h, y1 + pad) - y0;
  out.getContext("2d").drawImage(canvas, -x0, -y0);
  return { img: out.toDataURL("image/png"), ratio: out.width / out.height };
}

function typedSignature(name) {
  const c = document.createElement("canvas");
  c.width = 900;
  c.height = 260;
  const g = c.getContext("2d");
  g.fillStyle = "#0b1f66";
  g.font = 'italic 120px "Segoe Script", "Brush Script MT", "Snell Roundhand", cursive';
  g.textBaseline = "middle";
  let size = 120;
  while (g.measureText(name).width > 860 && size > 30) {
    size -= 6;
    g.font = 'italic ' + size + 'px "Segoe Script", "Brush Script MT", "Snell Roundhand", cursive';
  }
  g.fillText(name, 20, 130);
  return trim(c);
}

async function uploadedSignature(file) {
  const bmp = await createImageBitmap(file),
    k = Math.min(1, 1200 / Math.max(bmp.width, bmp.height)),
    c = document.createElement("canvas");
  c.width = Math.round(bmp.width * k);
  c.height = Math.round(bmp.height * k);
  c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
  return trim(c);
}

function setSigTab(tab) {
  $$("#sigtabs button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.tab === tab));
  $$(".sigpane").forEach((el) => (el.hidden = el.dataset.pane !== tab));
}

// Opens the signature dialog. Resolves { img, ratio } or null.
export function makeSignature() {
  return new Promise((resolve) => {
    if (!pad) setupPad();
    clearPad();
    $("#signame").value = "";
    $("#sigfile").value = "";
    setSigTab("draw");
    let result = null;
    const close = openModal("sigm", () => resolve(result));
    $("#sigok").onclick = async () => {
      const tab = $("#sigtabs [aria-pressed=true]").dataset.tab;
      try {
        if (tab === "draw") result = pad.used ? trim(copyOf($("#sigpad"))) : null;
        else if (tab === "type") {
          const name = $("#signame").value.trim();
          result = name ? typedSignature(name) : null;
        } else if ($("#sigfile").files[0]) result = await uploadedSignature($("#sigfile").files[0]);
      } catch (_) {
        result = null;
      }
      if (!result) return toast(t("Draw, type or upload a signature first."), true);
      close();
    };
    $("#signo").onclick = close;
  });
}

function copyOf(canvas) {
  const c = document.createElement("canvas");
  c.width = canvas.width;
  c.height = canvas.height;
  c.getContext("2d").drawImage(canvas, 0, 0);
  return c;
}

export function setupSign() {
  $$("#signkind button").forEach((b) => (b.onclick = () => setKind(b.dataset.kind)));
  $$("#sigtabs button").forEach((b) => (b.onclick = () => setSigTab(b.dataset.tab)));
  $("#sigclear").onclick = clearPad;
  $("#signew").onclick = async () => {
    const s = await makeSignature();
    if (s) {
      savedSignature = s;
      setKind("sig");
      toast(t("Signature ready. Click on the page to place it."));
    }
  };
  $("#markdel").onclick = removeActive;
  setKind("text");
}
