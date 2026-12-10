// Builds the saved PDF from a list of pages, with everything the person
// asked for: rotation, crop, marks, redaction, form answers, OCR text,
// layout, page numbers, watermark, file info, bookmarks, compression and
// a password.
import { state, pageKey } from "../core/state.js";
import { $ } from "../core/dom.js";
import { canvasBlob } from "../core/files.js";
import { drawPage, drawBoxes, BASELINE } from "../view/render-page.js";
import { fillForm, keepFormFields } from "../tools/forms.js";
import { shrinkImages, LEVELS, TARGET_STEPS } from "./compress.js";
import { relayout, stampPages, PAPER } from "./layout.js";
import { bookmarkTree, writeOutline, markLinks, fixLinks } from "./bookmarks.js";
import { encryptPdf } from "./encrypt.js";

// Reads the Options panel.
export function readOptions() {
  const keys = $("#mkeys")
    .value.split(",")
    .map((x) => x.trim())
    .filter(Boolean);
  return {
    photoSize: $("#size").value,
    perSheet: +$("#persheet").value,
    paper: $("#psize").value,
    numbers: $("#pnum").checked,
    startAt: parseInt($("#pstart").value) || 1,
    watermark: $("#wm").checked ? $("#wmtext").value.trim() || "CONFIDENTIAL" : "",
    stripInfo: $("#strip-meta").checked,
    info: {
      title: $("#mtitle").value.trim(),
      author: $("#mauthor").value.trim(),
      subject: $("#msubject").value.trim(),
      keywords: keys,
    },
    compress: $("#cmp").value,
    targetKB: Math.max(10, parseInt($("#tkb").value) || 200),
    bookmarks: $("#bmarks").value,
    password: $("#pwset").value,
  };
}

// ---- Where things go on a saved page.
//
// Crop, marks and OCR text are stored as fractions of the page as shown.
// A "frame" converts those fractions into PDF points for one saved page:
//   toPdf(x, y) -> [x, y] in the PDF's own coordinates
//   rot: angle to turn text and pictures by, so they look upright
//   W, H: the frame's size in points

// For a page copied from a PDF. Uses pdf.js, which knows the page's crop
// box and its own rotation.
async function pdfFrame(src, num) {
  const vp = (await src.doc.getPage(num + 1)).getViewport({ scale: 1 });
  return {
    toPdf: (x, y) => vp.convertToPdfPoint(x * vp.width, y * vp.height),
    rot: vp.rotation,
    W: vp.width,
    H: vp.height,
  };
}

// For a page Pahina drew itself (photos, pictures of pages): the frame is
// the box the picture was placed in.
const boxFrame = (x, y, w, h) => ({
  toPdf: (u, v) => [x + u * w, y + (1 - v) * h],
  rot: 0,
  W: w,
  H: h,
});

function applyCrop(page, frame, crop) {
  if (!crop) return;
  const a = frame.toPdf(crop.x, crop.y),
    b = frame.toPdf(crop.x + crop.w, crop.y + crop.h);
  page.setCropBox(
    Math.min(a[0], b[0]),
    Math.min(a[1], b[1]),
    Math.abs(b[0] - a[0]),
    Math.abs(b[1] - a[1]),
  );
}

async function fontFor(out, name) {
  out.__fonts = out.__fonts || {};
  if (!out.__fonts[name]) out.__fonts[name] = await out.embedFont(PDFLib.StandardFonts[name]);
  return out.__fonts[name];
}

// Draws signatures, text, dates and check marks. Returns how many marks
// couldn't be drawn (text with characters the PDF font doesn't have).
async function drawMarks(out, page, frame, marks) {
  const L = PDFLib;
  let failed = 0;
  for (const m of marks || []) {
    try {
      if (m.kind === "sig") {
        const img = await out.embedPng(m.img),
          [x, y] = frame.toPdf(m.x, m.y + m.h);
        page.drawImage(img, { x, y, width: m.w * frame.W, height: m.h * frame.H, rotate: L.degrees(frame.rot) });
      } else {
        const check = m.kind === "check",
          font = await fontFor(out, check ? "ZapfDingbats" : "Helvetica"),
          size = m.size * frame.H,
          [x, y] = frame.toPdf(m.x, m.y + m.size * BASELINE);
        page.drawText(check ? "✔" : m.text, { x, y, size, font, color: L.rgb(0, 0, 0), rotate: L.degrees(frame.rot) });
      }
    } catch (_) {
      failed++;
    }
  }
  return failed;
}

const overlaps = (w, boxes) =>
  (boxes || []).some((b) => w.u0 < b.x + b.w && w.u1 > b.x && w.v0 < b.y + b.h && w.v1 > b.y);

// Invisible OCR text over a scanned page, so it can be searched and
// selected. Words under redaction boxes are left out.
async function drawOcrText(out, page, frame, p) {
  const result = state.ocr[pageKey(p)];
  if (!result || !result.words.length) return;
  const L = PDFLib,
    font = await fontFor(out, "Helvetica");
  result.words.forEach((w) => {
    if (overlaps(w, p.boxes)) return;
    const width = font.widthOfTextAtSize(w.t, 1);
    if (!width) return;
    const size = Math.max(1, Math.min((w.v1 - w.v0) * frame.H, ((w.u1 - w.u0) * frame.W) / width)),
      [x, y] = frame.toPdf(w.u0, w.v1);
    try {
      page.drawText(w.t, { x, y, size, font, opacity: 0, rotate: L.degrees(frame.rot) });
    } catch (_) {}
  });
}

// A page that must be saved as a picture (redacted, cleaned up, or from a
// password-protected PDF): draw it, burn in the boxes, embed the picture.
async function pictureOfPage(out, p) {
  const canvas = await drawPage(p, 2600, { dpi: 200 });
  drawBoxes(canvas, p.boxes);
  const bw = p.fx && p.fx.bw,
    blob = await canvasBlob(canvas, bw ? "image/png" : "image/jpeg", 0.85),
    bytes = new Uint8Array(await blob.arrayBuffer());
  canvas.width = canvas.height = 0;
  return bw ? out.embedPng(bytes) : out.embedJpg(bytes);
}

// Places a photo on a page: its own size, or fitted to a paper size.
function photoPageSize(img, photoSize) {
  const landscape = img.width > img.height,
    paper = PAPER[photoSize];
  if (paper) return landscape ? [paper[1], paper[0]] : paper;
  const k = 841.89 / Math.max(img.width, img.height);
  return [img.width * k, img.height * k];
}

// Builds one PDF from `list` (pages in order). `cache` holds pdf-lib
// copies of the source PDFs and is shared between the files of one save.
export async function buildPdf(list, cache, opt = readOptions()) {
  const L = PDFLib;
  let out = await L.PDFDocument.create(),
    pictured = 0,
    failedMarks = 0;
  const firstOut = new Map(); // "src:num" -> page index, for links

  for (const p of list) {
    const src = state.sources[p.src],
      needsPicture = (p.boxes && p.boxes.length) || p.fx;
    let page, frame;
    if (src.type === "pdf") {
      if (!cache[p.src]) {
        const doc = await L.PDFDocument.load(src.bytes, { ignoreEncryption: true });
        if (!doc.isEncrypted) {
          fillForm(doc, src);
          await markLinks(doc, p.src, src.doc);
        }
        cache[p.src] = doc;
      }
      if (cache[p.src].isEncrypted || needsPicture) {
        // pdf-lib can't copy pages of a locked PDF, so it becomes a picture.
        const img = await pictureOfPage(out, p);
        page = out.addPage([p.w, p.h]);
        page.drawImage(img, { x: 0, y: 0, width: p.w, height: p.h });
        frame = boxFrame(0, 0, p.w, p.h);
        pictured++;
      } else {
        [page] = await out.copyPages(cache[p.src], [p.num]);
        out.addPage(page);
        frame = await pdfFrame(src, p.num);
      }
      page.setRotation(L.degrees((((page.getRotation().angle || 0) + p.rot) % 360 + 360) % 360));
    } else if (src.type === "img") {
      let img;
      if (needsPicture) {
        img = await pictureOfPage(out, p);
        pictured++;
      } else img = src.mime === "image/png" ? await out.embedPng(src.bytes) : await out.embedJpg(src.bytes);
      const [W, H] = photoPageSize(img, opt.photoSize),
        k = Math.min(W / img.width, H / img.height),
        w = img.width * k,
        h = img.height * k;
      page = out.addPage([W, H]);
      page.drawImage(img, { x: (W - w) / 2, y: (H - h) / 2, width: w, height: h });
      page.setRotation(L.degrees(p.rot));
      frame = boxFrame((W - w) / 2, (H - h) / 2, w, h);
    } else {
      page = out.addPage([p.w, p.h]);
      page.setRotation(L.degrees(p.rot));
      frame = boxFrame(0, 0, p.w, p.h);
    }
    failedMarks += await drawMarks(out, page, frame, p.marks);
    await drawOcrText(out, page, frame, p);
    applyCrop(page, frame, p.crop);
    const k = pageKey(p);
    if (!firstOut.has(k)) firstOut.set(k, out.getPageCount() - 1);
  }

  fixLinks(out, (k) => (firstOut.has(k) ? firstOut.get(k) : -1));

  const relaid = opt.perSheet > 1 || opt.paper !== "keep";
  if (relaid) out = await relayout(out, opt.perSheet, opt.paper);
  else keepFormFields(out, Object.values(cache).filter((d) => !d.isEncrypted));

  if (opt.numbers || opt.watermark)
    await stampPages(out, { numbers: opt.numbers, startAt: opt.startAt, watermark: opt.watermark });

  if (opt.bookmarks !== "off") {
    const pageAt = (i) => (opt.perSheet > 1 ? Math.floor(i / opt.perSheet) : i);
    writeOutline(out, await bookmarkTree(list, pageAt, opt.bookmarks, state.sources));
  }

  if (opt.stripInfo) {
    out.setTitle("");
    out.setAuthor("");
    out.setSubject("");
    out.setKeywords([]);
    out.setCreator("");
    out.setProducer("");
  } else {
    if (opt.info.title) out.setTitle(opt.info.title);
    if (opt.info.author) out.setAuthor(opt.info.author);
    if (opt.info.subject) out.setSubject(opt.info.subject);
    if (opt.info.keywords.length) out.setKeywords(opt.info.keywords);
  }

  let shrunk = 0,
    missed = 0;
  // pdf-lib writes added photos into the file only when saving; do it now
  // so compression can find them.
  if (opt.compress !== "off") await out.flush();
  if (opt.compress === "target") {
    const limit = opt.targetKB * 1024;
    for (const [q, dim] of TARGET_STEPS) {
      shrunk += await shrinkImages(out, q, dim);
      if ((await out.save()).length <= limit) break;
    }
    if ((await out.save()).length > limit) missed = limit;
  } else if (LEVELS[opt.compress]) {
    shrunk = await shrinkImages(out, ...LEVELS[opt.compress]);
  }

  let bytes;
  if (opt.password) {
    // Fill in form appearances now: after encryption nothing may change.
    if (!relaid)
      try {
        out.getForm().updateFieldAppearances();
      } catch (_) {}
    await encryptPdf(out, opt.password);
    bytes = await out.save({ useObjectStreams: false, updateFieldAppearances: false });
  } else bytes = await out.save();

  return { bytes, pictured, shrunk, missed, failedMarks };
}
