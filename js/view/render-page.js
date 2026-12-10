// Turns a page into a picture (a canvas). Used for thumbnails, the large
// Page view picture, OCR, image export and pages that must be saved as
// pictures (redacted or cleaned-up pages).
import { state } from "../core/state.js";
import { run } from "../core/worker.js";

// Draws the page as the file shows it (including the file's own rotation),
// but without Pahina's extra rotation (p.rot) and without crop, marks or
// redaction boxes. Scan clean-up (p.fx) is applied unless raw is true.
//   maxPx: the longest side, in pixels
//   dpi:   optional; caps the size at this many dots per inch
export async function drawPage(p, maxPx, { dpi, raw } = {}) {
  const src = state.sources[p.src],
    canvas = document.createElement("canvas");
  let g;
  if (src.type === "pdf") {
    const page = await src.doc.getPage(p.num + 1),
      vp1 = page.getViewport({ scale: 1 }),
      scale = Math.min(
        dpi ? dpi / 72 : Infinity,
        maxPx / Math.max(vp1.width, vp1.height),
      ),
      vp = page.getViewport({ scale });
    canvas.width = Math.max(1, Math.round(vp.width));
    canvas.height = Math.max(1, Math.round(vp.height));
    g = canvas.getContext("2d");
    g.fillStyle = "#fff";
    g.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: g, viewport: vp }).promise;
  } else if (src.type === "img") {
    const bmp = await createImageBitmap(
        new Blob([src.bytes], { type: src.mime }),
      ),
      k = Math.min(1, maxPx / Math.max(bmp.width, bmp.height));
    canvas.width = Math.max(1, Math.round(bmp.width * k));
    canvas.height = Math.max(1, Math.round(bmp.height * k));
    g = canvas.getContext("2d");
    g.fillStyle = "#fff";
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    if (bmp.close) bmp.close();
  } else {
    const k = Math.min(dpi ? dpi / 72 : Infinity, maxPx / Math.max(p.w, p.h));
    canvas.width = Math.round(p.w * k);
    canvas.height = Math.round(p.h * k);
    g = canvas.getContext("2d");
    g.fillStyle = "#fff";
    g.fillRect(0, 0, canvas.width, canvas.height);
  }
  if (!raw && p.fx) await applyCleanup(canvas, p.fx);
  return canvas;
}

// Straightens and recolours a page picture in place.
export async function applyCleanup(canvas, fx) {
  const w = canvas.width,
    h = canvas.height,
    g = canvas.getContext("2d");
  if (fx.angle) {
    const copy = document.createElement("canvas");
    copy.width = w;
    copy.height = h;
    copy.getContext("2d").drawImage(canvas, 0, 0);
    g.fillStyle = "#fff";
    g.fillRect(0, 0, w, h);
    g.save();
    g.translate(w / 2, h / 2);
    g.rotate((fx.angle * Math.PI) / 180);
    g.drawImage(copy, -w / 2, -h / 2);
    g.restore();
    copy.width = copy.height = 0;
  }
  if (fx.gray || fx.bw) {
    const img = g.getImageData(0, 0, w, h);
    const data = await run(
      "recolor",
      { data: img.data, mode: fx.bw ? "bw" : "gray" },
      [img.data.buffer],
    );
    g.putImageData(new ImageData(new Uint8ClampedArray(data), w, h), 0, 0);
  }
}

// Small picture for the page strip and Grid.
export async function makeThumb(p) {
  const c = await drawPage(p, 360);
  const url = c.toDataURL("image/jpeg", 0.72);
  c.width = c.height = 0;
  return url;
}

// Pixels of a page at a small size, for page analysis jobs.
export async function pagePixels(p, maxPx = 900, raw = true) {
  const c = await drawPage(p, maxPx, { raw });
  const img = c.getContext("2d").getImageData(0, 0, c.width, c.height);
  c.width = c.height = 0;
  return { data: img.data, w: img.width, h: img.height };
}

const images = new Map();
// Loads a picture (like a signature) so it can be drawn on a canvas.
export function loadImage(url) {
  if (!images.has(url))
    images.set(
      url,
      new Promise((resolve, reject) => {
        const i = new Image();
        i.onload = () => resolve(i);
        i.onerror = () => reject(new Error("bad image"));
        i.src = url;
      }),
    );
  return images.get(url);
}

export const MARK_FONT = "Helvetica, Arial, sans-serif";
// Where the text baseline sits, as a share of the font size from the top
// of a text mark. Used the same way on screen, on canvas and in the PDF.
export const BASELINE = 0.82;

// Draws redaction boxes onto a page picture.
export function drawBoxes(canvas, boxes) {
  if (!boxes || !boxes.length) return;
  const g = canvas.getContext("2d"),
    w = canvas.width,
    h = canvas.height;
  g.fillStyle = "#000";
  boxes.forEach((b) =>
    g.fillRect(
      Math.floor(b.x * w),
      Math.floor(b.y * h),
      Math.ceil(b.w * w) + 1,
      Math.ceil(b.h * h) + 1,
    ),
  );
}

// Draws signatures, text, dates and check marks onto a page picture.
export async function drawMarks(canvas, marks) {
  if (!marks || !marks.length) return;
  const g = canvas.getContext("2d"),
    w = canvas.width,
    h = canvas.height;
  for (const m of marks) {
    if (m.kind === "sig") {
      const img = await loadImage(m.img);
      g.drawImage(img, m.x * w, m.y * h, m.w * w, m.h * h);
    } else {
      const size = m.size * h;
      g.fillStyle = m.color || "#000";
      g.font = size + "px " + MARK_FONT;
      g.textBaseline = "alphabetic";
      g.fillText(m.kind === "check" ? "✔" : m.text, m.x * w, m.y * h + size * BASELINE);
    }
  }
}

// The finished picture of a page, as it will be saved: clean-up, redaction
// boxes, marks, crop and rotation all applied. Used for image export.
export async function composePage(p, maxPx, dpi) {
  let c = await drawPage(p, maxPx, { dpi });
  drawBoxes(c, p.boxes);
  await drawMarks(c, p.marks);
  if (p.crop) {
    const cut = document.createElement("canvas");
    cut.width = Math.max(1, Math.round(p.crop.w * c.width));
    cut.height = Math.max(1, Math.round(p.crop.h * c.height));
    cut
      .getContext("2d")
      .drawImage(c, -Math.round(p.crop.x * c.width), -Math.round(p.crop.y * c.height));
    c.width = c.height = 0;
    c = cut;
  }
  if (p.rot) {
    const turned = document.createElement("canvas"),
      sideways = p.rot % 180 !== 0;
    turned.width = sideways ? c.height : c.width;
    turned.height = sideways ? c.width : c.height;
    const g = turned.getContext("2d");
    g.translate(turned.width / 2, turned.height / 2);
    g.rotate((p.rot * Math.PI) / 180);
    g.drawImage(c, -c.width / 2, -c.height / 2);
    c.width = c.height = 0;
    c = turned;
  }
  return c;
}
