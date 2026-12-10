// Page layout: resize every page to A4, Letter or Long bond, or put 2 or 4
// pages on each sheet. Also page numbers and the watermark.

export const PAPER = {
  a4: [595.28, 841.89],
  letter: [612, 792],
  long: [612, 936],
};

const angleOf = (page) => (((page.getRotation().angle || 0) % 360) + 360) % 360;

// Builds a new document where each page (or group of pages) is drawn onto
// a sheet. perSheet: 1, 2 or 4. paper: "keep" or a key of PAPER.
export async function relayout(src, perSheet, paper) {
  const L = PDFLib,
    out = await L.PDFDocument.create(),
    pages = src.getPages();
  // Embed each page as it's shown: only the part inside its crop box.
  const boxes = pages.map((p) => {
    const b = p.getCropBox();
    return { left: b.x, bottom: b.y, right: b.x + b.width, top: b.y + b.height };
  });
  const embedded = await out.embedPages(pages, boxes),
    S = PAPER[paper] || PAPER.a4;

  // Draws page i into the box (x, y, w, h) on a sheet, centred and turned
  // the way it's shown.
  function place(sheet, i, x, y, w, h) {
    const e = embedded[i],
      rot = angleOf(pages[i]),
      sideways = rot % 180 !== 0,
      dw = sideways ? e.height : e.width,
      dh = sideways ? e.width : e.height,
      k = Math.min(w / dw, h / dh);
    let ox = x,
      oy = y;
    if (rot === 90) oy = y + e.width * k;
    else if (rot === 180) {
      ox = x + e.width * k;
      oy = y + e.height * k;
    } else if (rot === 270) ox = x + e.height * k;
    ox += (w - dw * k) / 2;
    oy += (h - dh * k) / 2;
    sheet.drawPage(e, { x: ox, y: oy, xScale: k, yScale: k, rotate: L.degrees(-rot) });
  }

  if (perSheet === 1) {
    pages.forEach((p, i) => {
      const sideways = angleOf(p) % 180 !== 0,
        dw = sideways ? embedded[i].height : embedded[i].width,
        dh = sideways ? embedded[i].width : embedded[i].height;
      let W = dw,
        H = dh;
      if (paper !== "keep") {
        W = dw > dh ? S[1] : S[0];
        H = dw > dh ? S[0] : S[1];
      }
      place(out.addPage([W, H]), i, 0, 0, W, H);
    });
  } else {
    const W = perSheet === 2 ? S[1] : S[0],
      H = perSheet === 2 ? S[0] : S[1],
      m = 18,
      bw = (W - 3 * m) / 2,
      bh = perSheet === 2 ? H - 2 * m : (H - 3 * m) / 2;
    for (let s = 0; s < pages.length; s += perSheet) {
      const sheet = out.addPage([W, H]);
      for (let j = 0; j < perSheet && s + j < pages.length; j++) {
        const col = j % 2,
          row = Math.floor(j / 2);
        place(sheet, s + j, m + (bw + m) * col, perSheet === 2 ? m : H - m - bh - (bh + m) * row, bw, bh);
      }
    }
  }
  return out;
}

// Stamps page numbers and/or a diagonal watermark on every page.
export async function stampPages(doc, { numbers, startAt, watermark }) {
  const L = PDFLib,
    font = await doc.embedFont(L.StandardFonts.Helvetica);
  doc.getPages().forEach((page, i) => {
    const box = page.getCropBox();
    if (watermark) {
      const size = Math.min(90, (Math.min(box.width, box.height) * 1.2) / (watermark.length * 0.6)),
        tw = font.widthOfTextAtSize(watermark, size),
        c45 = Math.SQRT1_2;
      page.drawText(watermark, {
        x: box.x + box.width / 2 - (tw / 2) * c45 + size * 0.35 * c45,
        y: box.y + box.height / 2 - (tw / 2) * c45 - size * 0.35 * c45,
        size,
        font,
        color: L.rgb(0.5, 0.5, 0.5),
        opacity: 0.25,
        rotate: L.degrees(45),
      });
    }
    if (numbers) {
      const text = String(startAt + i);
      page.drawText(text, {
        x: box.x + (box.width - font.widthOfTextAtSize(text, 10)) / 2,
        y: box.y + 20,
        size: 10,
        font,
        color: L.rgb(0.2, 0.2, 0.2),
      });
    }
  });
}
