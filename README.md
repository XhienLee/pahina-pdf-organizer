<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/logo-dark.svg">
    <img src="docs/logo-light.svg" alt="Pahina" height="72">
  </picture>
</h1>

A free PDF page organizer that runs in your browser. Merge files, reorder,
rotate and remove pages, crop, sign, redact, fill in forms, clean up scans,
add a password, compress, or save pages as images. No account, no signup.
Install it as an app if you like, and it works offline.

> No file is sent to a server. Everything happens in your browser.

**Live site:** <https://pahina-pdf.ninthlifelabs.workers.dev>

[![Pahina's start page: drop PDFs or photos, or pick a job such as Merge files, Compress or Sign a PDF](docs/screenshot.png)](https://pahina-pdf.ninthlifelabs.workers.dev)

This README has two parts:

1. [Using Pahina](#part-1-using-pahina), for people who just want to use the site
2. [Self-hosting and development](#part-2-self-hosting-and-development), for putting your own copy online or changing the code

---

# Part 1: Using Pahina

## Quick start

1. Drop PDFs or photos (JPG, PNG, WebP, HEIC and more) onto the page, or press **Choose files**.
2. Fix your pages: drag to reorder, rotate, remove.
3. Press **Save** at the bottom. Your file downloads.

Your original files are never changed. Pahina makes a new file.

## Common jobs

**Merge PDFs.** Add all the files (together or one after another with **Add
files**). Several files open in Grid, grouped by file. Drag pages into the
order you want, then **Save all**. The file is named after your first file, plus
`-merged`; change it under **Options**. Each file's
bookmarks are kept, one bookmark per file is added, and links between pages
keep working.

**Extract or split pages.** Type the pages you want in the box, for example
`1-3, 5, 8-10`, and press Enter. Then press **Save N selected**. **Save all**
stays beside it, so a selection never quietly leaves pages out.

**Remove pages.** Press the bin icon on a page, or select several pages and press
**Remove** in the blue selection bar (or the Delete key). Mistake? Press **Undo**
in the message, or Ctrl+Z (Cmd+Z on a Mac).

**Reorder pages.** Drag a page with the mouse. On a touch screen, press and hold
a page for half a second until it lifts, then drag. You can also use the move
buttons (an arrow against a line, so they don't look like Previous and Next),
Alt+Left and Alt+Right, or **More tools > Reverse order**. A message says where
the page went, with an Undo button.

**Rotate pages.** Press the rotate icon on a page, or select several and press
**Rotate** in the selection bar. Each press turns 90°.

**Select pages.** Click pages in Grid (Shift-click for a range), press the check
button in Page view, type numbers in the Pages box, or use **Select this file**
above a file's pages. The selection bar has **Select all** and **Clear** (or Esc).

**Photos to PDF.** Add your photos. Each becomes a page. Under **Options**,
*Page size for photos* keeps each photo's own shape (default) or fits it to A4,
Letter or Long bond (8.5×13). iPhone HEIC photos are converted in the browser.

**Make a PDF smaller.** Under **Options**, set **Compress** to Smaller file,
Balanced or Higher quality, or Under a size with a limit in KB. This shrinks the
photos inside the PDF and keeps the text, links and signatures.

**Save pages as images.** Under **Options**, set **Save as** to Images (PNG),
Images (JPG) or Images (WebP). Several pages download as one ZIP.

## Page tools

Open Page view and pick a tool from **Page tools**. A tool works on whichever
page the pointer is over, so you can scroll from page to page without switching.
Pages stay at full width so details are easy to hit; drag near the top or bottom
of the view and it scrolls, or press **Whole page** to fit a page in view. Press
**Done** when you're finished. Undo works for all of them.

**Crop.** Drag a box around the part to keep, for this page, the selected pages
or all pages. **Trim edges automatically** removes empty margins and dark scanner
edges. Text stays sharp and selectable.

**Sign and fill.** Choose Text, Date, Check or Signature, then click on the
page. Draw a signature, type your name, or upload a photo of it. Drag items to
move them, drag the corner to resize, double-click text to change it, press
Delete to remove one. Your signature is not stored anywhere.

**Redact.** Drag over anything private. When you save, Pahina asks you to confirm,
then those pages become pictures with the black boxes burned in, so the hidden text is gone for good.
Check the result before you share it.

## More tools

**Fill in forms.** If a PDF has form fields, a bar offers to fill them in.
Tick **Lock answers** to make them part of the page.

**Clean up scans.** Straightens tilted pages, turns them grey or black and white,
and trims dark or empty edges. Cleaned pages are saved as pictures.

**Find blank pages.** Selects empty pages, such as the backs of a two-sided scan,
so you can remove them in one go.

**Interleave two scans.** Scanned all the fronts, then all the backs? This puts
them in order: front 1, back 1, front 2… Backs are usually in reverse order.

**Make scans searchable (OCR).** When pages look scanned, a bar offers to read
them. Choose a language (English, Filipino, Auto-detect, or English + Filipino)
and press Start. Saved PDFs keep the page image with invisible text on top. The
first run downloads the OCR engine and language data. OCR may contain mistakes.

**Find text in pages.** Type a word in the Find box and press Enter to select
every page that contains it. If nothing matches, your selection stays as it was.

## Saving options

**Add a password.** Under **Options**, open *Protect with a password* and type it
twice; Pahina tells you right away if they match, and **Show password** lets you
check. Save then reads **Save all N · locked**, and **Options** shows how many
settings are on. The PDF is locked with AES-256. Pahina can't recover a
forgotten password.

**Open a password-protected PDF.** Enter the password when asked. Its pages are
saved as images, so their text can't be selected. Add a new password if you want
the saved copy locked too.

**Page numbers, watermark, file info, resize, pages per sheet.** Under
**Options**, open **Add to pages**.

## Install, offline and sharing

In Chrome or Edge, press **Install app** at the top. On a phone, use *Add to Home
screen*. After the first visit Pahina works with no internet (OCR needs internet
the first time).

Once installed, Pahina shows up when you share a PDF or photo from another app on
Android, and under *Open with* on a computer, so files open straight in Pahina.

## If the tab closes

Pahina keeps a copy of the current job in this browser (IndexedDB), so a refresh
or a crash doesn't lose your work. It's offered back the next time you open
Pahina. **More tools > Start over** clears it. To turn it off, untick *Keep my
work in this browser* under **Options**. On a shared computer, turn it off or
press Start over when you're done.

## Theme

Press the round theme button at the top to switch between Auto (follows your
device), Light and Dark. Pahina remembers your choice on this device.

## Shortcuts

| Keys | Action |
|---|---|
| Ctrl+Z (Cmd+Z) | Undo |
| Ctrl+Y or Ctrl+Shift+Z (Cmd on Mac) | Redo |
| Left / Right arrow | Previous / next page (Page view) |
| Alt+Left / Alt+Right | Move the page earlier / later |
| Shift-click | Select every page in between (Grid) |
| Delete | Remove the selected pages, or the chosen signature or text item |
| Esc | Clear the selection, close a page tool or Help |
| + / - / 0 | Zoom in / out / fit width (Page view) |

Undo covers up to 50 steps. Adding files can't be undone: remove their pages instead.

## Good to know

- Very large PDFs, or High resolution image export, can run out of memory on
  older phones and laptops. Try Standard quality, or work on fewer pages.
- Heavy work (compressing photos, cleaning scans, making ZIPs) runs in a
  background worker so the page stays responsive.
- Pages per sheet and resizing drop the links and form fields on those pages.

## Privacy

Your files are opened, edited and saved by code running in your own browser.
They are never uploaded. To check, open your browser's developer tools, go to
the Network tab, and process a file: you will see no upload.

- Files shared to the installed app are handed over inside your device by the
  browser's service worker. They never leave it.
- The crash-recovery copy stays in this browser until you save, start over, or
  turn the option off.
- The page downloads its tools (pdf-lib and pdf.js; Tesseract.js only when you
  start OCR; heic2any only for HEIC photos your browser can't open) and fonts
  from public servers. Those servers can see your IP address, never your files.

---

# Part 2: Self-hosting and development

## Project layout

Plain HTML, CSS and JavaScript modules. There is no build step.

```
pahina/
├── index.html              the page
├── manifest.webmanifest    install, share target and "Open with" settings
├── sw.js                   service worker: offline use and shared files
├── css/style.css
├── icons/                  app icons
├── docs/                   the README's screenshot and logos
├── js/
│   ├── main.js             starts the app and connects the parts
│   ├── libs.js             addresses and hashes of outside libraries
│   ├── core/               shared helpers: state and undo, dialogs,
│   │                       messages, downloads, IndexedDB, worker
│   ├── load/               opening files, crash recovery, shared files
│   ├── view/               drawing pages, Grid, Page view, touch
│   ├── tools/              crop, sign, redact, OCR, forms, clean-up…
│   ├── save/               building the PDF, compression, bookmarks,
│   │                       password encryption, images and text
│   └── workers/            the background worker for heavy jobs
├── scripts/
│   ├── serve.mjs           small local server
│   └── add-sri.mjs         refreshes the libraries' integrity hashes
└── tests/                  Playwright tests
```

Start reading at `js/main.js`. Each file begins with a comment saying what it
does.

## Run it locally

You need [Node.js](https://nodejs.org/) 18 or newer.

```sh
npm start
```

Then open <http://localhost:8080>. Any static server works too, for example
`python3 -m http.server 8080`. Opening `index.html` straight from the disk
doesn't work, because browsers block modules on `file://`.

The service worker (offline use, install, share target) only runs on
`localhost` or `https://`.

## Tests

```sh
npm install
npx playwright install chromium
npm test
```

The tests serve the libraries from `node_modules`, so they need no internet
once installed. `TESTING.md` lists the things to check by hand.

## Putting it online

Upload every file except `node_modules`, `tests` and `test-results` to any
static host (Cloudflare Pages or Workers, GitHub Pages, Netlify, your own server).
It must be served over `https://`.

**Share target.** Shared files arrive as a POST to `/share-target`, which the
service worker answers inside the browser. Your server never sees them, unless
the service worker isn't installed yet. Make your host refuse or ignore POSTs
to that path, so a file is never sent to it by accident.

**After changing files,** raise `VERSION` in `sw.js` so installed copies fetch
the new ones. If you add a JavaScript file, add it to `APP_FILES` in `sw.js` too
(a test checks this).

**After changing a library version,** run `npm run sri` to refresh the
integrity hashes in `index.html` and `js/libs.js`.

## Fully offline

The service worker already saves the libraries after the first visit. To run
with no internet at all, even the first time, self-host them. Download these
into a `vendor/` folder next to `index.html`:

```sh
mkdir vendor
curl -o vendor/pdf-lib.min.js https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js
curl -o vendor/pdf.min.js https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js
curl -o vendor/pdf.worker.min.js https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js
curl -o vendor/heic2any.min.js https://cdn.jsdelivr.net/npm/heic2any@0.0.4/dist/heic2any.min.js
```

Then:

1. In `index.html`, point the two `<script src="https://cdnjs...">` tags at
   `vendor/pdf-lib.min.js` and `vendor/pdf.min.js`.
2. In `js/libs.js`, change `PDFJS_WORKER` to `vendor/pdf.worker.min.js` and the
   `HEIC2ANY` address to `vendor/heic2any.min.js`.
3. In `index.html`, delete the Google Fonts `<link>` lines at the top. The page
   then uses your system fonts.
4. Add the `vendor/` files to `APP_FILES` in `sw.js`.

OCR still loads Tesseract.js and its language data from a public server the
first time you press Start, until you host those files yourself.

## License

Copyright (C) 2026 XhienLee

Pahina is free software: you can redistribute it and/or modify it under the
terms of the GNU Affero General Public License as published by the Free
Software Foundation, either version 3 of the License, or (at your option) any
later version. It is distributed WITHOUT ANY WARRANTY. See [LICENSE](LICENSE)
for the full text.

In short: you can use, change and host Pahina, even commercially. If you put a
changed version online, you must offer its source code to its users under the
same license, for example with a link like the one on the Help page.

## Credits

Built with [pdf-lib](https://pdf-lib.js.org/) (MIT), [pdf.js](https://mozilla.github.io/pdf.js/)
(Apache-2.0), [Tesseract.js](https://tesseract.projectnaptha.com/) (Apache-2.0, for OCR) and
[heic2any](https://github.com/alexcorvi/heic2any) (MIT, for HEIC photos). Fonts are
Bricolage Grotesque and Instrument Sans (SIL Open Font License), served by Google Fonts.
