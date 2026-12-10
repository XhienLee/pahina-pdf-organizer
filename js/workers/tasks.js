// Heavy number-crunching jobs. They run in a background worker
// (heavy-worker.js) so the page stays responsive, or on the page itself in
// browsers where that isn't possible. Every job takes one plain object and
// returns a result (or a Promise of one).

// ---- ZIP checksums ---------------------------------------------------------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32({ bytes }) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++)
    c = CRC_TABLE[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// ---- Photo compression -----------------------------------------------------

function makeCanvas(w, h) {
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(w, h);
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

function toBlob(canvas, type, quality) {
  if (canvas.convertToBlob) return canvas.convertToBlob({ type, quality });
  return new Promise((r) => canvas.toBlob(r, type, quality));
}

// Re-saves a JPEG smaller: shrinks it to fit maxDim and lowers quality.
// Returns the new bytes and size, or null if that wouldn't make it smaller.
export async function shrinkJpeg({ bytes, quality, maxDim }) {
  const bmp = await createImageBitmap(new Blob([bytes], { type: "image/jpeg" }));
  const k = Math.min(1, maxDim / Math.max(bmp.width, bmp.height)),
    w = Math.max(1, Math.round(bmp.width * k)),
    h = Math.max(1, Math.round(bmp.height * k));
  const canvas = makeCanvas(w, h),
    g = canvas.getContext("2d");
  g.fillStyle = "#fff";
  g.fillRect(0, 0, w, h);
  g.drawImage(bmp, 0, 0, w, h);
  if (bmp.close) bmp.close();
  const blob = await toBlob(canvas, "image/jpeg", quality);
  if (!blob) return null;
  const out = new Uint8Array(await blob.arrayBuffer());
  return out.length < bytes.length ? { bytes: out, w, h } : null;
}

// ---- Looking at page pixels ------------------------------------------------
// These take RGBA pixels ({ data, w, h }) as a canvas gives them.

function luminance(data, i) {
  return (data[i] * 299 + data[i + 1] * 587 + data[i + 2] * 114) / 1000;
}

// Share of "ink" (dark) pixels, ignoring a thin border where scanners
// often leave shadows. Blank pages are close to 0.
export function inkRatio({ data, w, h }) {
  const mx = Math.round(w * 0.05),
    my = Math.round(h * 0.05);
  let dark = 0,
    total = 0;
  for (let y = my; y < h - my; y++)
    for (let x = mx; x < w - mx; x++) {
      total++;
      if (luminance(data, (y * w + x) * 4) < 150) dark++;
    }
  return total ? dark / total : 0;
}

// Best black-and-white cut-off for a picture (Otsu's method).
function otsu(data) {
  const hist = new Array(256).fill(0);
  let n = 0;
  for (let i = 0; i < data.length; i += 4) {
    hist[Math.round(luminance(data, i))]++;
    n++;
  }
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0,
    wB = 0,
    best = 0,
    level = 128;
  for (let i = 0; i < 256; i++) {
    wB += hist[i];
    if (!wB) continue;
    const wF = n - wB;
    if (!wF) break;
    sumB += i * hist[i];
    const mB = sumB / wB,
      mF = (sum - sumB) / wF,
      between = wB * wF * (mB - mF) * (mB - mF);
    if (between > best) {
      best = between;
      level = i;
    }
  }
  return level;
}

// Turns pixels grey, or pure black and white. Changes and returns data.
export function recolor({ data, mode }) {
  const cut = mode === "bw" ? Math.min(200, otsu(data) + 10) : 0;
  for (let i = 0; i < data.length; i += 4) {
    let v = luminance(data, i);
    if (mode === "bw") v = v < cut ? 0 : 255;
    data[i] = data[i + 1] = data[i + 2] = v;
  }
  return data;
}

// How far a scanned page is tilted, in degrees. Rotating the page
// clockwise by the result straightens it. Works by trying small angles and
// keeping the one where the dark pixels line up into the sharpest rows
// (lines of text).
export function skewAngle({ data, w, h }) {
  const cut = Math.min(160, otsu(data));
  const xs = [],
    ys = [];
  const step = Math.max(1, Math.round(Math.sqrt((w * h) / 250000)));
  for (let y = 0; y < h; y += step)
    for (let x = 0; x < w; x += step)
      if (luminance(data, (y * w + x) * 4) < cut) {
        xs.push(x - w / 2);
        ys.push(y - h / 2);
      }
  if (xs.length < 200) return 0;
  const size = Math.ceil(Math.hypot(w, h)) + 2;
  function score(deg) {
    const a = (deg * Math.PI) / 180,
      s = Math.sin(a),
      c = Math.cos(a),
      rows = new Float64Array(size);
    for (let i = 0; i < xs.length; i++) {
      const r = Math.round(xs[i] * s + ys[i] * c + size / 2);
      if (r >= 0 && r < size) rows[r]++;
    }
    let total = 0;
    for (let i = 0; i < size; i++) total += rows[i] * rows[i];
    return total;
  }
  let best = 0,
    bestScore = -1;
  for (let d = -8; d <= 8.001; d += 0.25) {
    const sc = score(d);
    if (sc > bestScore) {
      bestScore = sc;
      best = d;
    }
  }
  const center = best;
  for (let d = center - 0.25; d <= center + 0.25; d += 0.05) {
    const sc = score(d);
    if (sc > bestScore) {
      bestScore = sc;
      best = d;
    }
  }
  return Math.abs(best) < 0.1 ? 0 : Math.round(best * 100) / 100;
}

// The box around the page's content, as fractions, ignoring empty margins
// and dark scanner edges. Returns null if the page looks empty.
export function contentBox({ data, w, h }) {
  const cut = Math.min(170, otsu(data));
  const rows = new Uint32Array(h),
    cols = new Uint32Array(w);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (luminance(data, (y * w + x) * 4) < cut) {
        rows[y]++;
        cols[x]++;
      }
  const used = (count, len) => count > len * 0.004 && count < len * 0.85;
  let top = 0,
    bottom = h - 1,
    left = 0,
    right = w - 1;
  while (top < h && !used(rows[top], w)) top++;
  while (bottom > top && !used(rows[bottom], w)) bottom--;
  while (left < w && !used(cols[left], h)) left++;
  while (right > left && !used(cols[right], h)) right--;
  if (top >= bottom || left >= right) return null;
  const pad = 0.02;
  const x0 = Math.max(0, left / w - pad),
    y0 = Math.max(0, top / h - pad),
    x1 = Math.min(1, (right + 1) / w + pad),
    y1 = Math.min(1, (bottom + 1) / h + pad);
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
