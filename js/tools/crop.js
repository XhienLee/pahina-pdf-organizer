// Crop: keep only part of a page. Nothing is deleted from the file; the
// saved PDF just shows less of the page (its "crop box"), so text stays
// sharp and selectable.
import { state, snap, render } from "../core/state.js";
import { $, toast, setProgress, plural } from "../core/dom.js";
import { t } from "../core/text.js";
import { run } from "../core/worker.js";
import { pagePixels } from "../view/render-page.js";
import { refreshOverlay } from "../view/page-view.js";
import { registerTool, pagesInScope, boxFrom, paintDraft } from "./page-tools.js";

let start = null,
  draft = null;

function applyCrop(box) {
  const list = pagesInScope($("#cropscope").value);
  snap();
  list.forEach((p) => (p.crop = Object.assign({}, box)));
  render();
  toast(t("Cropped {pages}. Undo with Ctrl+Z.", { pages: plural(list.length, "page", "pages") }));
}

// Finds the content on each page and crops away empty margins and dark
// scanner edges.
export async function autoCrop(list) {
  let changed = 0;
  const boxes = [];
  for (let i = 0; i < list.length; i++) {
    setProgress(i / list.length);
    try {
      const px = await pagePixels(list[i], 700, false);
      boxes.push(await run("contentBox", px, [px.data.buffer]));
    } catch (_) {
      boxes.push(null);
    }
  }
  setProgress(null);
  snap();
  list.forEach((p, i) => {
    const b = boxes[i];
    // Only crop if it removes something worth removing.
    if (b && (b.w < 0.97 || b.h < 0.97)) {
      p.crop = b;
      changed++;
    }
  });
  render();
  return changed;
}

registerTool("crop", {
  panel: "tp-crop",
  down(pt) {
    start = pt;
    draft = null;
  },
  move(pt) {
    if (!start) return;
    draft = boxFrom(start, pt);
    refreshOverlay();
  },
  up(pt) {
    if (!start) return;
    const box = boxFrom(start, pt);
    start = draft = null;
    if (box.w < 0.02 || box.h < 0.02) return refreshOverlay();
    applyCrop(box);
  },
  paint(layer) {
    paintDraft(layer, draft, "draft crop");
  },
  leave() {
    start = draft = null;
  },
});

export function setupCrop() {
  $("#cropclear").onclick = () => {
    const list = pagesInScope($("#cropscope").value).filter((p) => p.crop);
    if (!list.length) return toast(t("No crop to remove."));
    snap();
    list.forEach((p) => delete p.crop);
    render();
    toast(t("Crop removed."));
  };
  $("#cropauto").onclick = async () => {
    const list = pagesInScope($("#cropscope").value);
    const n = await autoCrop(list);
    toast(
      n
        ? t("Trimmed the edges of {pages}.", { pages: plural(n, "page", "pages") })
        : t("No empty edges were found to trim."),
    );
  };
}
