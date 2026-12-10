// Test files, made on the fly so no binary files live in the repository.
const { PDFDocument, StandardFonts, PDFName, PDFHexString } = require("pdf-lib");

// 3 pages with bookmarks ("Intro" → page 1, "Details" → page 3) and a
// link on page 1 that jumps to page 3.
async function outlinedPdf() {
  const doc = await PDFDocument.create(),
    font = await doc.embedFont(StandardFonts.Helvetica);
  const pages = [1, 2, 3].map((i) => {
    const p = doc.addPage([595, 842]);
    p.drawText("Book page " + i, { x: 72, y: 740, size: 28, font });
    return p;
  });
  const ctx = doc.context;
  const link = ctx.obj({
    Type: "Annot",
    Subtype: "Link",
    Rect: [72, 600, 300, 640],
    Border: [0, 0, 0],
    Dest: [pages[2].ref, "Fit"],
  });
  pages[0].node.set(PDFName.of("Annots"), ctx.obj([ctx.register(link)]));
  const root = ctx.nextRef(),
    a = ctx.nextRef(),
    b = ctx.nextRef();
  ctx.assign(a, ctx.obj({ Title: PDFHexString.fromText("Intro"), Parent: root, Next: b, Dest: [pages[0].ref, "Fit"] }));
  ctx.assign(b, ctx.obj({ Title: PDFHexString.fromText("Details"), Parent: root, Prev: a, Dest: [pages[2].ref, "Fit"] }));
  ctx.assign(root, ctx.obj({ Type: "Outlines", First: a, Last: b, Count: 2 }));
  doc.catalog.set(PDFName.of("Outlines"), root);
  return Buffer.from(await doc.save());
}

// A one-page form: a name box, a check box and a drop-down.
async function formPdf() {
  const doc = await PDFDocument.create(),
    page = doc.addPage([595, 842]),
    font = await doc.embedFont(StandardFonts.Helvetica),
    form = doc.getForm();
  page.drawText("Application", { x: 72, y: 760, size: 24, font });
  const name = form.createTextField("applicant.name");
  name.addToPage(page, { x: 72, y: 680, width: 300, height: 28 });
  const agree = form.createCheckBox("agree");
  agree.addToPage(page, { x: 72, y: 630, width: 20, height: 20 });
  const color = form.createDropdown("color");
  color.addOptions(["Red", "Blue", "Green"]);
  color.addToPage(page, { x: 72, y: 580, width: 150, height: 24 });
  return Buffer.from(await doc.save());
}

// Text pages with an empty page in the middle (page 3 of 5).
async function pdfWithBlank() {
  const doc = await PDFDocument.create(),
    font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= 5; i++) {
    const p = doc.addPage([595, 842]);
    if (i === 3) continue;
    for (let line = 0; line < 30; line++)
      p.drawText("Line " + line + " of a page full of ordinary words and sentences.", {
        x: 60,
        y: 780 - line * 22,
        size: 13,
        font,
      });
  }
  return Buffer.from(await doc.save());
}

module.exports = { outlinedPdf, formPdf, pdfWithBlank };
