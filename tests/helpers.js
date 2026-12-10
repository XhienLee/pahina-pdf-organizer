// Shared helpers for the Playwright tests.
const path = require("path");
const fs = require("fs");
const { PDFDocument, StandardFonts, rgb, PDFName, PDFString } = require("pdf-lib");

const ROOT = path.join(__dirname, "..");
const NM = (p) => path.join(ROOT, "node_modules", p);

// Serves the libraries from node_modules instead of the internet, so the
// tests run offline and always use the exact versions the site uses.
// (The npm files are byte-for-byte the same as the CDN files: their
// integrity hashes match index.html.)
const LIBS = {
  "https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js": NM("pdf-lib/dist/pdf-lib.min.js"),
  "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js": NM("pdfjs-dist/build/pdf.min.js"),
  "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js": NM("pdfjs-dist/build/pdf.worker.min.js"),
  "https://cdn.jsdelivr.net/npm/heic2any@0.0.4/dist/heic2any.min.js": NM("heic2any/dist/heic2any.min.js"),
};

async function routeLibs(context) {
  await context.route(/^https:\/\/(cdnjs\.cloudflare\.com|cdn\.jsdelivr\.net|fonts\.(googleapis|gstatic)\.com)\//, (route) => {
    const file = LIBS[route.request().url()];
    if (file)
      return route.fulfill({
        body: fs.readFileSync(file),
        contentType: "text/javascript",
        headers: { "access-control-allow-origin": "*" },
      });
    if (/fonts\./.test(route.request().url())) return route.fulfill({ body: "", contentType: "text/css" });
    return route.abort();
  });
}

// A PDF whose pages say "Page 1", "Page 2"… in real (selectable) text.
async function textPdf(n, { prefix = "Page", size = [595, 842], rotate = 0 } = {}) {
  const doc = await PDFDocument.create(),
    font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= n; i++) {
    const p = doc.addPage(size);
    p.drawText(prefix + " " + i, { x: 72, y: size[1] - 100, size: 28, font });
    p.drawText("Secret number 4815" + i, { x: 72, y: size[1] - 160, size: 14, font });
    if (rotate) p.setRotation({ type: "degrees", angle: rotate });
  }
  return Buffer.from(await doc.save());
}

async function loadPdf(bytes, options) {
  return PDFDocument.load(bytes, options);
}

module.exports = { ROOT, routeLibs, textPdf, loadPdf, PDFDocument, StandardFonts, rgb, PDFName, PDFString };
