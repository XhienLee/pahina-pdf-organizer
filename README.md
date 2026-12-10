# Pahina

A free PDF page organizer that runs in your browser. Merge files, reorder,
rotate and remove pages, turn photos into a PDF, compress, or save pages as
images. No account, no signup, nothing to install.

> No file is sent to a server. Everything happens in your browser.

**Live site:** <https://pahina-pdf.ninthlifelabs.workers.dev>

[![Pahina's start page: drop PDFs or photos, or pick a job such as Merge files, Compress or Reorder pages](docs/screenshot.png)](https://pahina-pdf.ninthlifelabs.workers.dev)

This README has two parts:

1. [Using Pahina](#part-1-using-pahina), for people who just want to use the site
2. [Self-hosting](#part-2-self-hosting), for putting your own copy online

---

# Part 1: Using Pahina

## Quick start

1. Drop PDFs or photos (JPG, PNG) onto the page, or press **Choose files**.
2. Fix your pages: drag to reorder, rotate, remove.
3. Press **Save** at the bottom. Your file downloads.

Your original files are never changed. Pahina makes a new file.

## Common jobs

**Merge PDFs.** Add all the files (together or one after another with **Add
files**). Drag pages into the order you want, then **Save all**.

**Extract or split pages.** Type the pages you want in the box, for example
`1-3, 5, 8-10`, and press **Select**. Then press **Save N selected**. Only
those pages go into the new PDF.

**Remove pages.** Press the bin icon on a page, or select several pages and press
**Remove selected**. Mistake? Press Ctrl+Z (Cmd+Z on a Mac).

**Reorder pages.** Drag a page with the mouse. On a touch screen, press and hold
a page for half a second until it lifts, then drag. You can also use the arrow
buttons, or **Reverse order** to flip everything.

**Rotate pages.** Press the rotate icon on a page, or select several and press
**Rotate selected**. Each press turns 90°.

**Photos to PDF.** Add your JPG or PNG files. Each photo becomes a page. Under
**Options**, *Page size for photos* keeps each photo's own shape (default) or
fits it to A4, Letter or Long bond (8.5×13).

**Make a PDF smaller.** Under **Options**, set **Compress** to Smaller file,
Balanced or Higher quality, then save. This shrinks the photos inside the PDF
and keeps the text, links and signatures. A PDF that is mostly text may not get
much smaller.

**Save pages as images.** Under **Options**, set **Save as** to Images (PNG) or
Images (JPG). One page downloads as one image. Several pages download as one
ZIP. *Image quality* is Standard (about 150 dpi) or High resolution (about 300 dpi).

**Open a password-protected PDF.** Enter the password when asked. The saved copy
has no password, and its pages are saved as images, so the text in them can't be
selected or searched.

**Split into several PDFs.** Under **Options**, set **Save as** to One PDF per
page or Split every N pages. Several files download as one ZIP.

**Compress to a size.** Set **Compress** to Under a size and type a limit in KB.
If it can't get there, Pahina says so.

**Page numbers, watermark, file info.** Under **Options**, open **Add to pages**. You can edit the Title, Author, Subject and Keywords, or remove all file info.

**Duplicate or add a blank page.** Use the copy and page-plus icons on a page.

**Make scans searchable (OCR).** When pages look scanned, a bar offers to read
them. Choose a language (English, Filipino, Auto-detect, or English + Filipino
for mixed pages) and press Start. Auto-detect reads the first page with both
languages, then keeps the one it finds. Saved PDFs keep the page image with
invisible text on top. **Save as > Text (.txt)** saves the text. OCR may contain
mistakes, and its first run downloads the engine and language data.

**Find text in pages.** Type a word in the Find box to select every page that
contains it. It searches real text and OCR text.

## Two ways to look at your pages

- **Page** (the default): one page large, with a strip of thumbnails. Use
  Previous and Next, or the left and right arrow keys. On phones, use **Move
  earlier** and **Move later**.
- **Grid**: every page at once. Drag pages to reorder them.

Double-click a page in Grid to open it in Page view.

**Zoom and copy text.** In Page view, press **+** and **−** (or hold Ctrl and
use the mouse wheel, or the + and - keys) to zoom up to 500%. **Fit** resets it.
Drag over the page to select text, then copy it. This works on pages with real
text, and on scanned pages once OCR has read them.

## Theme

Press **Theme** at the top to switch between Auto (follows your device), Light
and Dark. Pahina remembers your choice on this device.

## Shortcuts

| Keys | Action |
|---|---|
| Ctrl+Z (Cmd+Z) | Undo |
| Ctrl+Y or Ctrl+Shift+Z (Cmd on Mac) | Redo |
| Left / Right arrow | Previous / next page (Page view) |
| + / - / 0 | Zoom in / out / fit (Page view) |

Undo covers removing, rotating and reordering, up to 50 steps. Adding files
can't be undone: remove their pages instead.

## Good to know

- Very large PDFs, or High resolution image export, can run out of memory on
  older phones and laptops. Try Standard quality, or work on fewer pages.
- Compression only shrinks JPEG-type images, and skips ones that carry special decoding settings.
- Pahina asks before starting a very large job (about 250 MB of files, or hundreds of pages).
- On a touch screen, press and hold a page for half a second, then drag it to
  reorder. The arrow buttons also work.
- Not included: signing, crop, redact, adding a password.

## Privacy

Your files are opened, edited and saved by code running in your own browser.
They are never uploaded. To check for yourself, open your browser's developer
tools, go to the Network tab, and process a file: you will see no upload.

The page does download its tools (pdf-lib and pdf.js; Tesseract.js and language data only when you start OCR) and fonts from public
servers when it loads. Those servers can see your IP address, never your files.

---

# Part 2: Self-hosting

Pahina is three plain files. Keep them in one folder:

```
pahina/
├── index.html
├── style.css
└── app.js
```

## Localhost

Open a terminal in the folder and run one of these:

```sh
python3 -m http.server 8080
```

```sh
npx serve .
```

Then open <http://localhost:8080>. On Windows, use `python` or `py` if `python3` isn't found.

This needs an internet connection, because the page loads pdf-lib, pdf.js and
the fonts from public servers.

## Fully offline

Download three files into a `vendor/` folder next to `index.html`:

```bat
mkdir vendor
curl -o vendor/pdf-lib.min.js https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js
curl -o vendor/pdf.min.js https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js
curl -o vendor/pdf.worker.min.js https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js
```

Then change three things:

1. In `index.html`, change the two `<script src="https://cdnjs...">` lines to
   `vendor/pdf-lib.min.js` and `vendor/pdf.min.js`.
2. In `app.js` (line 10), change the `workerSrc` address to `vendor/pdf.worker.min.js`.
3. In `index.html`, delete the two Google Fonts `<link>` lines at the top. The page
   then uses your system fonts.

Run the localhost command again. It now works with no internet.

OCR is the exception. It loads Tesseract.js and its language data from a public
server the first time you press Start, so it needs internet until you host those
files yourself.

## Credits

Built with [pdf-lib](https://pdf-lib.js.org/), [pdf.js](https://mozilla.github.io/pdf.js/)
and [Tesseract.js](https://tesseract.projectnaptha.com/) (for OCR).
Check each library's license before you redistribute them.