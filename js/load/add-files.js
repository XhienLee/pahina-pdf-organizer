// Opening the files a person adds: PDFs and photos.
import { state, newId, render, hooks } from "../core/state.js";
import { $, toast, setProgress, openModal } from "../core/dom.js";
import { t } from "../core/text.js";
import { HEIC2ANY, loadScript } from "../libs.js";
import { makeThumb } from "../view/render-page.js";
import { canvasBlob } from "../core/files.js";

export const ACCEPT_ALL =
  "application/pdf,.pdf,image/*,.heic,.heif";

let fileInfoFilled = false;
export function resetFileInfo() {
  fileInfoFilled = false;
}

const isPdf = (f) => f.type === "application/pdf" || /\.pdf$/i.test(f.name);
const isHeic = (f) =>
  /^image\/hei[cf]/.test(f.type) || /\.hei[cf]$/i.test(f.name);
const isImage = (f) =>
  /^image\//.test(f.type) || /\.(jpe?g|png|webp|gif|bmp|avif)$/i.test(f.name) || isHeic(f);

// Opens PDF bytes with pdf.js. Asks for a password if needed.
// Resolves { doc, enc } or null if the person skipped the file.
export async function openPdf(bytes, name) {
  let skipped = false,
    enc = false;
  const task = pdfjsLib.getDocument({
    data: new Uint8Array(bytes.slice(0)),
    // Never run code from inside a PDF (protects against CVE-2024-4367).
    isEvalSupported: false,
  });
  task.onPassword = (answer, reason) => {
    enc = true;
    askPassword(name, reason === 2).then((pw) => {
      if (pw == null) {
        skipped = true;
        task.destroy();
      } else answer(pw);
    });
  };
  try {
    return { doc: await task.promise, enc };
  } catch (err) {
    if (skipped) return null;
    throw err;
  }
}

function askPassword(name, wrong) {
  return new Promise((resolve) => {
    $("#pwname").textContent = name;
    $("#pwerr").hidden = !wrong;
    $("#pwin").value = "";
    let answer = null;
    const close = openModal("pw", () => resolve(answer));
    const ok = () => {
      answer = $("#pwin").value;
      close();
    };
    $("#pwok").onclick = ok;
    $("#pwno").onclick = close;
    $("#pwin").onkeydown = (e) => {
      if (e.key === "Enter") ok();
    };
  });
}

// pdf-lib can only use JPEG and PNG, so other photo types (WebP, HEIC,
// GIF, BMP, AVIF) are converted first. Photos with see-through parts become
// PNG, the rest JPEG.
async function toJpegOrPng(file) {
  let blob = file;
  let bmp = null;
  try {
    bmp = await createImageBitmap(blob);
  } catch (_) {
    if (!isHeic(file)) throw new Error("unsupported image");
    // Most browsers other than Safari can't open HEIC: use heic2any.
    toast(t("Converting {name}…", { name: file.name }));
    await loadScript(HEIC2ANY);
    const out = await window.heic2any({
      blob: file,
      toType: "image/jpeg",
      quality: 0.92,
    });
    blob = Array.isArray(out) ? out[0] : out;
    return { bytes: await blob.arrayBuffer(), mime: "image/jpeg" };
  }
  const c = document.createElement("canvas");
  c.width = bmp.width;
  c.height = bmp.height;
  const g = c.getContext("2d");
  g.drawImage(bmp, 0, 0);
  if (bmp.close) bmp.close();
  const px = g.getImageData(0, 0, c.width, c.height).data;
  let seeThrough = false;
  for (let i = 3; i < px.length; i += 4)
    if (px[i] < 255) {
      seeThrough = true;
      break;
    }
  const mime = seeThrough ? "image/png" : "image/jpeg";
  const out = await canvasBlob(c, mime, 0.92);
  c.width = c.height = 0;
  return { bytes: await out.arrayBuffer(), mime };
}

function putPage(page) {
  if (state.insertAt >= 0) state.pages.splice(state.insertAt++, 0, page);
  else state.pages.push(page);
}

async function addPdf(f, onPageProgress) {
  const bytes = await f.arrayBuffer();
  const opened = await openPdf(bytes, f.name);
  if (!opened) {
    toast(t("Skipped {name} because no password was entered.", { name: f.name }), true);
    return;
  }
  const { doc, enc } = opened;
  const si = state.sources.push({ type: "pdf", bytes, name: f.name, doc, enc }) - 1;
  try {
    const fields = await doc.getFieldObjects();
    if (fields && Object.keys(fields).length) state.sources[si].hasForm = true;
  } catch (_) {}
  if (!fileInfoFilled) {
    fileInfoFilled = true;
    try {
      const info = (await doc.getMetadata()).info || {};
      $("#mtitle").value = info.Title || "";
      $("#mauthor").value = info.Author || "";
      $("#msubject").value = info.Subject || "";
      $("#mkeys").value = info.Keywords || "";
    } catch (_) {}
  }
  for (let n = 0; n < doc.numPages; n++) {
    const vp = (await doc.getPage(n + 1)).getViewport({ scale: 1 });
    const page = {
      id: newId(),
      src: si,
      num: n,
      rot: 0,
      w: vp.width,
      h: vp.height,
      sel: false,
      label: f.name,
    };
    page.thumb = await makeThumb(page);
    putPage(page);
    if (state.view === "grid" || n === 0 || n % 10 === 9 || n === doc.numPages - 1)
      hooks.render();
    onPageProgress((n + 1) / doc.numPages);
  }
}

async function addImage(f) {
  let bytes, mime;
  if (/^image\/(jpeg|png)$/.test(f.type)) {
    bytes = await f.arrayBuffer();
    mime = f.type;
  } else ({ bytes, mime } = await toJpegOrPng(f));
  const bmp = await createImageBitmap(new Blob([bytes], { type: mime }));
  const si = state.sources.push({ type: "img", bytes, mime, name: f.name }) - 1;
  const page = {
    id: newId(),
    src: si,
    num: 0,
    rot: 0,
    w: bmp.width,
    h: bmp.height,
    sel: false,
    label: f.name,
  };
  if (bmp.close) bmp.close();
  page.thumb = await makeThumb(page);
  putPage(page);
}

// Adds files (a FileList or array of File). New pages go at the end, or
// after the selected pages when "Add files after these" was used.
export async function addFiles(list) {
  const files = Array.from(list || []);
  if (!files.length) return;
  // Several files at once usually means merging: show them all in Grid.
  if (!state.pages.length && files.length > 1) state.view = "grid";
  hooks.showWork();
  let done = 0;
  for (const f of files) {
    try {
      if (isPdf(f))
        await addPdf(f, (part) => setProgress((done + part) / files.length));
      else if (isImage(f)) await addImage(f);
      else toast(t("{name} isn’t a PDF or photo, so it was skipped.", { name: f.name }), true);
    } catch (e) {
      toast(
        t("Couldn’t open {name}. It may be damaged or in a format this browser can’t read.", {
          name: f.name,
        }),
        true,
      );
    }
    done++;
    setProgress(done / files.length);
    hooks.render();
  }
  setTimeout(() => setProgress(null), 300);
  state.insertAt = -1;
  render();
  hooks.afterAdd();
}
