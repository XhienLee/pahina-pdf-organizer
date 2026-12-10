// Compression: makes the JPEG photos inside a PDF smaller. Text, links and
// signatures are untouched. The image work runs in the background worker.
import { run } from "../core/worker.js";

export const LEVELS = {
  small: [0.5, 1200],
  bal: [0.7, 1700],
  high: [0.85, 2400],
};
// Steps tried one after another for "Under a size".
export const TARGET_STEPS = [
  [0.7, 1700],
  [0.55, 1300],
  [0.4, 1000],
  [0.3, 800],
  [0.2, 600],
];

// Re-saves every plain JPEG in the document. Returns how many got smaller.
export async function shrinkImages(doc, quality, maxDim) {
  const L = PDFLib,
    ctx = doc.context,
    N = L.PDFName.of;
  let count = 0;
  for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
    try {
      if (!(obj instanceof L.PDFRawStream)) continue;
      const d = obj.dict;
      if (d.get(N("Subtype")) !== N("Image") || d.get(N("Filter")) !== N("DCTDecode")) continue;
      // Skip images with masks or special decoding: re-encoding could
      // change how they look.
      if (d.has(N("ImageMask")) || d.has(N("Mask")) || d.has(N("Decode"))) continue;
      // slice(): send only this image's bytes to the worker.
      const out = await run("shrinkJpeg", { bytes: obj.contents.slice(), quality, maxDim });
      if (!out) continue;
      const nd = ctx.obj({
        Type: "XObject",
        Subtype: "Image",
        Width: out.w,
        Height: out.h,
        ColorSpace: "DeviceRGB",
        BitsPerComponent: 8,
        Filter: "DCTDecode",
      });
      if (d.has(N("SMask"))) nd.set(N("SMask"), d.get(N("SMask")));
      ctx.assign(ref, L.PDFRawStream.of(nd, out.bytes));
      count++;
    } catch (_) {}
  }
  return count;
}
