// Find blank pages: looks at every page and selects the empty ones (like
// the back sides of a two-sided scan), ready to remove.
import { state, render } from "../core/state.js";
import { toast, setProgress } from "../core/dom.js";
import { t } from "../core/text.js";
import { run } from "../core/worker.js";
import { pagePixels } from "../view/render-page.js";

// A page counts as blank when less than this share of it is ink.
// Small specks, scanner noise and faint show-through stay below it.
const BLANK_LIMIT = 0.0025;

export async function isBlank(p) {
  if ((p.marks && p.marks.length) || (p.boxes && p.boxes.length)) return false;
  if (state.sources[p.src].type === "blank") return true;
  const px = await pagePixels(p, 500, false);
  return (await run("inkRatio", px, [px.data.buffer])) < BLANK_LIMIT;
}

export async function findBlankPages() {
  const n = state.pages.length;
  let found = 0;
  for (let i = 0; i < n; i++) {
    setProgress(i / n);
    const p = state.pages[i];
    try {
      p.sel = await isBlank(p);
    } catch (_) {
      p.sel = false;
    }
    if (p.sel) found++;
  }
  setProgress(null);
  render();
  toast(
    found === 0
      ? t("No blank pages found.")
      : found === 1
        ? t("1 blank page found and selected. Press Remove selected to delete it.")
        : t("{n} blank pages found and selected. Press Remove selected to delete them.", { n: found }),
  );
  return found;
}
