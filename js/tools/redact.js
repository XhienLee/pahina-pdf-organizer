// Redact: black out parts of a page for good. When saved, a page with
// black boxes is turned into a picture with the boxes burned in, so the
// hidden text can't be copied, searched or recovered.
import { snap, render } from "../core/state.js";
import { $, toast } from "../core/dom.js";
import { t } from "../core/text.js";
import { refreshOverlay, currentPage } from "../view/page-view.js";
import { registerTool, boxFrom, paintDraft } from "./page-tools.js";

let start = null,
  draft = null,
  startBox = -1;

registerTool("redact", {
  panel: "tp-redact",
  down(pt, e) {
    const hit = e.target.closest("[data-box]");
    startBox = hit ? +hit.dataset.box : -1;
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
    const box = boxFrom(start, pt),
      p = currentPage();
    start = draft = null;
    if (box.w < 0.005 && box.h < 0.005) {
      // A click on an existing box removes it.
      if (startBox >= 0) {
        snap();
        p.boxes.splice(startBox, 1);
        render();
        toast(t("Box removed."));
      } else refreshOverlay();
      return;
    }
    if (box.w < 0.004 || box.h < 0.004) return refreshOverlay();
    snap();
    (p.boxes = p.boxes || []).push(box);
    render();
  },
  paint(layer) {
    paintDraft(layer, draft, "draft redact");
  },
  leave() {
    start = draft = null;
  },
});

export function setupRedact() {
  $("#redclear").onclick = () => {
    const p = currentPage();
    if (!p || !p.boxes || !p.boxes.length) return;
    snap();
    delete p.boxes;
    render();
  };
}
