# Pahina test checklist

Run through this after each batch of changes. Use a PDF with photos, a plain
text PDF, a password-protected PDF, and `pahina-ocr-test-scanned.pdf`.
Open the browser console (F12) while testing. There should be no red errors.

## Load
- [ ] Site opens. Page view is the default. Theme button cycles Auto, Light, Dark.
- [ ] Scripts load with no integrity errors (after running `node add-sri.mjs`).

## Merge and arrange
- [ ] Add two PDFs. The page count is the sum of both.
- [ ] Drag a page (mouse) in Grid. The order changes. Undo (Ctrl+Z) puts it back.
- [ ] Rotate one page. Save. The saved file shows it turned.
- [ ] Duplicate a page and add a blank page. Both appear in the saved file.
- [ ] Type `odd` in the Select box. Only odd pages are selected.
- [ ] Select a page, press Add files after these. New pages land after it.

## Save formats
- [ ] Save as One PDF. Opens fine.
- [ ] Save as One PDF per page. One ZIP, one file per page, all open.
- [ ] Split every 2 pages. ZIP has the right number of files.
- [ ] Images (PNG). One page gives one image, several give a ZIP.
- [ ] Text (.txt). Pages with real text come out readable.

## Compress
- [ ] PDF with photos, Balanced. The saved file is smaller and still looks right.
- [ ] Under a size (e.g. 200 KB). It reaches the size or says it could not.
- [ ] Text-only PDF. Message says no compressible photos were found.

## Extras
- [ ] Page numbers and watermark show on a normal and a rotated page.
- [ ] Edit Title and Author. Check them in the saved file's properties.
- [ ] Resize to A4, and 2 pages per sheet. Output looks right, including a rotated page.

## OCR and text
- [ ] Add the scanned test PDF. Bar says 3 pages look scanned.
- [ ] Run OCR (mixed). Find `workshop` selects page 1. Find `umaga` selects pages 2 and 3.
- [ ] Save the PDF. Ctrl+F works in Chrome, and words can be selected.
- [ ] Auto-detect picks one language on a clear English or Filipino page.
- [ ] Press Save while OCR is running. The Wait / Save now prompt appears.

## Page view
- [ ] Zoom with + and -, Ctrl+wheel, and Fit. Page stays sharp at 300%.
- [ ] Drag over text on a real-text page and copy. Pasted text is correct.
- [ ] Ctrl+A with the mouse over the page selects only that page's text.
- [ ] Same on an OCR'd scan, and on a rotated page.

## Password PDF
- [ ] Wrong password shows an error. Right password opens it. Saved copy has no password.

## Touch (on a phone)
- [ ] Long press a page, drag, release. Order changes. Normal swipe still scrolls.
- [ ] Same in the Page view strip.
- [ ] Menu does not pop up on long press.

## Big jobs
- [ ] A very large file or 600+ pages shows the "big job" warning. Cancel stops it.