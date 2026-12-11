// The Save button: one PDF, several PDFs, images or text.
import { state, pageKey } from "../core/state.js";
import { $, toast, ask, plural, fileSize } from "../core/dom.js";
import { t } from "../core/text.js";
import { download, makeZip, numbered, canvasBlob } from "../core/files.js";
import { composePage } from "../view/render-page.js";
import { waitForOcr } from "../tools/ocr.js";
import { buildPdf, readOptions } from "./build-pdf.js";

// The note beside Save: the file name, or what was saved last until the
// next change.
let savedNote = "";
export function clearSaved() {
  savedNote = "";
}
function saved(note) {
  savedNote = note;
  showDockInfo();
}
export function showDockInfo() {
  const el = $("#dockinfo");
  el.textContent = savedNote || "";
  el.classList.toggle("done", !!savedNote);
  el.title = savedNote;
}

export function baseName() {
  return ($("#name").value || "pahina-output")
    .replace(/[\\/:*?"<>|]+/g, "-")
    .replace(/\.(pdf|zip|png|jpe?g|webp|txt)$/i, "");
}

// Can this browser save WebP pictures? (Safari can't.)
export const canWebp = (() => {
  try {
    const c = document.createElement("canvas");
    c.width = c.height = 1;
    return c.toDataURL("image/webp").startsWith("data:image/webp");
  } catch (_) {
    return false;
  }
})();

// Asks before very big jobs that may run out of memory.
async function bigJobOk(list, format) {
  const seen = new Set();
  let mb = 0;
  list.forEach((p) => {
    const s = state.sources[p.src];
    if (!seen.has(p.src) && s.bytes) {
      seen.add(p.src);
      mb += s.bytes.byteLength / 1048576;
    }
  });
  const images = ["png", "jpg", "webp"].includes(format),
    high = images && $("#iq").value === "high";
  if (mb <= 250 && list.length <= (high ? 60 : images ? 150 : 600)) return true;
  return ask(
    t("Big job"),
    t(
      "This is a big job ({n} pages, about {mb} MB of files). It may run out of memory on this device and can take a while. Continue?",
      { n: list.length, mb: Math.round(mb) },
    ),
    "Continue",
  );
}

async function saveImages(list, format, button) {
  const ext = format,
    mime = { png: "image/png", jpg: "image/jpeg", webp: "image/webp" }[format],
    high = $("#iq").value === "high",
    dpi = high ? 300 : 150,
    cap = high ? 6000 : 3000,
    base = baseName(),
    files = [];
  for (let i = 0; i < list.length; i++) {
    button.textContent = t("Page {n} of {total}…", { n: i + 1, total: list.length });
    const canvas = await composePage(list[i], cap, dpi),
      blob = await canvasBlob(canvas, mime, high ? 0.95 : 0.9);
    canvas.width = canvas.height = 0;
    if (!blob) throw new Error("empty image");
    files.push({ name: numbered(base, i, list.length, ext), data: new Uint8Array(await blob.arrayBuffer()) });
  }
  const name = files.length === 1 ? files[0].name : base + ".zip";
  download(files.length === 1 ? new Blob([files[0].data], { type: mime }) : await makeZip(files), name);
  toast(t("Saved {images} as {name}.", { images: plural(files.length, "image", "images"), name }));
  saved(t("Saved {name}", { name }));
}

// Text of a page for the .txt file, leaving out redacted words.
async function exportText(p) {
  const key = pageKey(p),
    boxes = p.boxes || [],
    hidden = (u0, v0, u1, v1) =>
      boxes.some((b) => u0 < b.x + b.w && u1 > b.x && v0 < b.y + b.h && v1 > b.y);
  if (state.ocr[key]) {
    if (!boxes.length) return state.ocr[key].text;
    return state.ocr[key].words
      .filter((w) => !hidden(w.u0, w.v0, w.u1, w.v1))
      .map((w) => w.t)
      .join(" ");
  }
  const src = state.sources[p.src];
  if (src.type !== "pdf" || !src.doc) return "";
  const page = await src.doc.getPage(p.num + 1),
    vp = page.getViewport({ scale: 1 }),
    content = await page.getTextContent();
  return content.items
    .filter((it) => {
      if (!boxes.length || !it.str) return true;
      const m = pdfjsLib.Util.transform(vp.transform, it.transform),
        size = Math.hypot(m[2], m[3]) || 10,
        x = m[4] / vp.width,
        y = m[5] / vp.height;
      return !hidden(x, y - size / vp.height, x + ((it.width || 0) * vp.scale) / vp.width, y);
    })
    .map((it) => it.str + (it.hasEOL ? "\n" : " "))
    .join("");
}

async function saveText(list) {
  const parts = [];
  let empty = 0;
  for (let i = 0; i < list.length; i++) {
    const text = (await exportText(list[i])).trim();
    if (!text) empty++;
    parts.push(t("--- Page {n} ---", { n: i + 1 }) + "\n" + text + "\n");
  }
  download(new Blob([parts.join("\n")], { type: "text/plain;charset=utf-8" }), baseName() + ".txt");
  let msg = t("Saved the text of {pages}.", { pages: plural(list.length, "page", "pages") });
  if (empty) msg += " " + t("{n} had no text. Run OCR on scanned pages first.", { n: empty });
  toast(msg);
  saved(t("Saved {name}", { name: baseName() + ".txt" }));
}

// Checks the two password boxes. If they differ, opens Options at them.
function passwordsMatch() {
  if ($("#pwset").value === $("#pwset2").value) return true;
  const opts = $(".opts"),
    protect = $(".protect");
  opts.open = true;
  protect.open = true;
  $("#pwset2").focus();
  return false;
}

async function savePdfs(list, format, button) {
  const size =
      format === "pdf" ? list.length : format === "each" ? 1 : Math.max(1, parseInt($("#chunk").value) || 1),
    groups = [];
  for (let i = 0; i < list.length; i += size) groups.push(list.slice(i, i + size));
  const opt = readOptions();
  if (!passwordsMatch())
    throw Object.assign(new Error("password mismatch"), { userMessage: t("The two passwords don’t match.") });
  const base = baseName(),
    cache = {},
    files = [];
  let pictured = 0,
    shrunk = 0,
    missed = 0,
    failedMarks = 0,
    total = 0;
  for (let g = 0; g < groups.length; g++) {
    button.textContent =
      groups.length > 1 ? t("File {n} of {total}…", { n: g + 1, total: groups.length }) : t("Building…");
    const r = await buildPdf(groups[g], cache, opt);
    pictured += r.pictured;
    shrunk += r.shrunk;
    missed = missed || r.missed;
    failedMarks += r.failedMarks;
    total += r.bytes.length;
    files.push({ name: numbered(base, g, groups.length, "pdf"), data: r.bytes });
  }
  const name = files.length === 1 ? files[0].name : base + ".zip";
  download(
    files.length === 1 ? new Blob([files[0].data], { type: "application/pdf" }) : await makeZip(files),
    name,
  );
  // Size before compression: the files the pages came from.
  const seen = new Set();
  let before = 0;
  list.forEach((p) => {
    const src = state.sources[p.src];
    if (!seen.has(p.src) && src.bytes) {
      seen.add(p.src);
      before += src.bytes.byteLength;
    }
  });
  const sizeText =
    opt.compress !== "off" && before > total
      ? t("{size}, was {before}", { size: fileSize(total), before: fileSize(before) })
      : fileSize(total);
  let msg = t("Saved {pages} as {name} ({size}).", {
    pages: plural(list.length, "page", "pages"),
    name,
    size: sizeText,
  });
  if (files.length > 1) msg += " " + t("That’s {n} PDFs in one ZIP.", { n: files.length });
  if (missed) msg += " " + t("Couldn’t get under {kb} KB. This is the smallest it would go.", { kb: Math.round(missed / 1024) });
  else if (opt.compress !== "off" && !shrunk) msg += " " + t("No compressible photos were found, so the size didn’t change.");
  if (pictured) msg += " " + t("Redacted, cleaned-up and password-protected pages were saved as pictures.");
  if (failedMarks) msg += " " + t("Some added text uses letters the PDF font can’t show, so it was left out.");
  if (opt.password) msg += " " + t("The file is protected with your password.");
  toast(msg, !!failedMarks);
  saved(t("Saved {name} ({size})", { name, size: fileSize(total) }) + (opt.password ? " · " + t("locked") : ""));
}

// Redacted pages turn into pictures. Ask once per job before the first save.
let redactOk = false;
export function resetRedactOk() {
  redactOk = false;
}
async function redactionOk(list, format) {
  if (redactOk || format === "txt") return true;
  const n = list.filter((p) => p.boxes && p.boxes.length).length;
  if (!n) return true;
  redactOk = await ask(
    t("Save redacted pages?"),
    t(
      n === 1
        ? "1 page has black boxes. It will be saved as a picture, so the hidden text is gone for good and the page's text can't be selected. Check the result before you share it."
        : "{n} pages have black boxes. They will be saved as pictures, so the hidden text is gone for good and their text can't be selected. Check the result before you share it.",
      { n },
    ),
    "Save",
  );
  return redactOk;
}

async function doSave(all) {
  const button = $("#save");
  let list = all ? [] : state.pages.filter((p) => p.sel);
  if (!list.length) list = state.pages.slice();
  if (!list.length) return;
  const format = $("#fmt").value;
  if (!(await bigJobOk(list, format))) return;
  if (!(await redactionOk(list, format))) return;
  if (format !== "png" && format !== "jpg" && format !== "webp") await waitForOcr();
  const label = button.textContent;
  button.disabled = $("#saveall").disabled = true;
  try {
    if (format === "png" || format === "jpg" || format === "webp") await saveImages(list, format, button);
    else if (format === "txt") await saveText(list);
    else await savePdfs(list, format, button);
  } catch (e) {
    console.error(e);
    toast(
      e.userMessage ||
        (["png", "jpg", "webp"].includes(format)
          ? t("Couldn’t make the images. The page may be too large for this device’s memory. Try Standard quality.")
          : t("Couldn’t build the PDF. One of the files may be protected or damaged, or the watermark has characters this font can’t draw.")),
      true,
    );
  }
  button.disabled = $("#saveall").disabled = false;
  button.textContent = label;
}

// Tells right away whether the two passwords match.
function checkPasswords() {
  const a = $("#pwset").value,
    b = $("#pwset2").value,
    msg = $("#pwmsg");
  msg.className = "pwmsg";
  if (!a && !b) msg.textContent = "";
  else if (!b) msg.textContent = t("Type the password again.");
  else if (a === b) {
    msg.textContent = t("Passwords match.");
    msg.classList.add("ok");
  } else {
    msg.textContent = t("The two passwords don’t match.");
    msg.classList.add("bad");
  }
  $("#pwset2").setAttribute("aria-invalid", !!b && a !== b);
}

export function setupSave() {
  $("#save").onclick = () => doSave(false);
  $("#saveall").onclick = () => doSave(true);
  $("#pwset").addEventListener("input", checkPasswords);
  $("#pwset2").addEventListener("input", checkPasswords);
  $("#pwset").addEventListener("change", checkPasswords);
  $("#pwset2").addEventListener("change", checkPasswords);
  $("#pwshow").onchange = () =>
    ["#pwset", "#pwset2"].forEach((s) => ($(s).type = $("#pwshow").checked ? "text" : "password"));
}
