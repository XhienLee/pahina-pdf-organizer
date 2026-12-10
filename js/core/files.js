// Downloading results and packing several files into one ZIP.
import { run } from "./worker.js";

export function download(blob, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

// Builds a ZIP (stored, not compressed: PDFs and images are already
// compressed) from [{ name, data: Uint8Array }].
export async function makeZip(files) {
  const enc = new TextEncoder(),
    parts = [],
    central = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name),
      crc = await run("crc32", { bytes: f.data }),
      size = f.data.length;
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true);
    h.setUint16(4, 20, true);
    h.setUint16(6, 0x0800, true); // file names are UTF-8
    h.setUint16(12, 0x21, true);
    h.setUint32(14, crc, true);
    h.setUint32(18, size, true);
    h.setUint32(22, size, true);
    h.setUint16(26, name.length, true);
    parts.push(new Uint8Array(h.buffer), name, f.data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true);
    c.setUint16(4, 20, true);
    c.setUint16(6, 20, true);
    c.setUint16(8, 0x0800, true);
    c.setUint16(14, 0x21, true);
    c.setUint32(16, crc, true);
    c.setUint32(20, size, true);
    c.setUint32(24, size, true);
    c.setUint16(28, name.length, true);
    c.setUint32(42, offset, true);
    central.push(new Uint8Array(c.buffer), name);
    offset += 30 + name.length + size;
  }
  const centralSize = central.reduce((a, b) => a + b.length, 0),
    end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, centralSize, true);
  end.setUint32(16, offset, true);
  return new Blob(parts.concat(central, [new Uint8Array(end.buffer)]), {
    type: "application/zip",
  });
}

// Numbered file names: name-01.pdf, name-02.pdf ...
export function numbered(base, i, count, ext) {
  if (count === 1) return base + "." + ext;
  return (
    base + "-" + String(i + 1).padStart(String(count).length, "0") + "." + ext
  );
}

export function canvasBlob(canvas, type, quality) {
  return new Promise((r) => canvas.toBlob(r, type, quality));
}
