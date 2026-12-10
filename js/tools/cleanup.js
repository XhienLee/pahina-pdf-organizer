// Clean up scans: straighten tilted pages, turn them grey or black and
// white (smaller files, easier to read), and trim dark or empty edges.
// Cleaned pages are saved as pictures.
import { state, snap, render } from "../core/state.js";
import { $, openModal, toast, setProgress, plural } from "../core/dom.js";
import { t } from "../core/text.js";
import { run } from "../core/worker.js";
import { pagePixels, makeThumb } from "../view/render-page.js";
import { autoCrop } from "./crop.js";

function chosenPages() {
  const scope = $("#cuscope").value;
  if (scope === "sel") return state.pages.filter((p) => p.sel);
  if (scope === "scans")
    return state.pages.filter((p) => state.sources[p.src].type !== "blank" && state.scanned[p.src + ":" + p.num]);
  return state.pages.filter((p) => state.sources[p.src].type !== "blank");
}

async function cleanUp() {
  const list = chosenPages(),
    straighten = $("#custraight").checked,
    color = $("#cucolor").value,
    trim = $("#cutrim").checked;
  if (!list.length) return toast(t("No pages to clean up. Choose different pages."), true);
  // Work out every change first, so Undo reverses everything in one step.
  const fxs = [];
  for (let i = 0; i < list.length; i++) {
    setProgress(i / list.length);
    const p = list[i],
      fx = {};
    if (color === "gray") fx.gray = true;
    if (color === "bw") fx.bw = true;
    if (straighten)
      try {
        const px = await pagePixels(p, 1000, true);
        fx.angle = await run("skewAngle", px, [px.data.buffer]);
      } catch (_) {}
    else if (p.fx && p.fx.angle) fx.angle = p.fx.angle;
    fxs.push(fx.angle || fx.gray || fx.bw ? fx : null);
  }
  snap();
  for (let i = 0; i < list.length; i++) {
    setProgress(i / list.length);
    const p = list[i];
    if (fxs[i]) p.fx = fxs[i];
    else delete p.fx;
    p.big = null;
    p.thumb = await makeThumb(p);
  }
  setProgress(null);
  render();
  const tilted = fxs.filter((f) => f && f.angle).length;
  let msg = t("Cleaned up {pages}.", { pages: plural(list.length, "page", "pages") });
  if (straighten) msg += " " + t("Straightened: {n}.", { n: tilted });
  if (trim) {
    const trimmed = await autoCrop(list);
    msg += " " + t("Edges trimmed: {n}.", { n: trimmed });
  }
  toast(msg + " " + t("Undo with Ctrl+Z."));
}

async function resetCleanup() {
  const list = chosenPages().filter((p) => p.fx);
  if (!list.length) return toast(t("These pages have no clean-up to undo."));
  snap();
  for (const p of list) {
    delete p.fx;
    p.big = null;
    p.thumb = await makeThumb(p);
  }
  render();
  toast(t("Clean-up removed."));
}

export function openCleanup() {
  if (!state.pages.some((p) => p.sel)) $("#cuscope").value = "scans";
  const close = openModal("cleanm");
  $("#cugo").onclick = () => {
    close();
    cleanUp();
  };
  $("#cureset").onclick = () => {
    close();
    resetCleanup();
  };
  $("#cuno").onclick = close;
}
