# Pahina test checklist

## Automatic tests

```sh
npm install
npx playwright install chromium
npm test
```

These cover loading, Grid and Page view, undo, crop, sign and fill, redaction,
password protection, bookmarks and links, forms, compression, WebP, scan
clean-up, blank pages, interleaving, crash recovery and the service
worker. Run them after every change.

## By hand

Some things need a real device, a real network or your eyes. Check these
before a release. Use a PDF with photos, a plain text PDF, a password-protected
PDF, a PDF with a form, a two-sided scan, an iPhone HEIC photo and
`pahina-ocr-test-scanned.pdf`. Keep the browser console (F12) open. There
should be no red errors.

### Load
- [ ] Site opens over https. Page view is the default. Theme cycles Auto, Light, Dark.
- [ ] No integrity errors in the console (after `npm run sri`).
- [ ] A HEIC photo opens in Chrome (converted) and in Safari.

### Install and offline
- [ ] Install app appears in Chrome or Edge, and installs.
- [ ] Turn off the network and reload. Pahina still opens and saves a PDF.
- [ ] Android: share a PDF from Gmail or Files. Pahina opens with the file loaded.
- [ ] Windows or ChromeOS: right-click a PDF, Open with, Pahina. It opens loaded.

### Page view
- [ ] All pages stack in one column that scrolls with the window (one scrollbar). The page number
      box follows the scroll, and typing a number jumps to that page.
- [ ] Zoom and tool rows stay at the top, page actions and Save stay at the bottom, and the strip
      stays on the left with its own scroll. On a phone the top rows scroll away.
- [ ] A 100+ page PDF scrolls smoothly; far pages are only drawn when near the screen.

### Page tools
- [ ] Scroll to a later page and use a tool there. It works on the page under the pointer.
- [ ] Crop a page. The saved PDF shows only that part, and its text is selectable.
- [ ] Sign a page with a drawn, typed and uploaded signature. They land where placed,
      including on a rotated page and a page the file itself rotates.
- [ ] Redact a line. In the saved PDF, the text under the box can't be selected,
      searched or copied (try Ctrl+A, copy, paste).

### Forms and passwords
- [ ] Fill in a form and save. Answers show in Chrome, Acrobat Reader and a phone viewer.
- [ ] Lock answers. The fields are no longer editable.
- [ ] Save with a password. Chrome, Acrobat Reader and macOS Preview all ask for it,
      and open the file with it.

### Scans and OCR
- [ ] Clean up a tilted phone scan. It comes out straight; black and white looks clean.
- [ ] Run OCR (mixed). Find `workshop` selects page 1. Find `umaga` selects pages 2 and 3.
- [ ] Save the OCR'd PDF. Ctrl+F works in Chrome, and words can be selected.
- [ ] Press Save while OCR is running. The Wait / Save now prompt appears.

### Merge
- [ ] Merge two PDFs with bookmarks. Both sets show under one bookmark per file,
      and the table-of-contents links still jump to the right page.

### Touch (on a phone)
- [ ] Long press a page, drag, release. Order changes. Normal swipe still scrolls.
- [ ] Place, drag and resize a signature with a finger.
- [ ] Menu does not pop up on long press.

### Big jobs
- [ ] A very large file or 600+ pages shows the "big job" warning. Cancel stops it.
- [ ] Compressing a large photo PDF keeps the page responsive (the worker is doing it).
