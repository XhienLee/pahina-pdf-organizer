// Shows a page's crop, redaction boxes and marks on top of its picture,
// both on thumbnails and in Page view.
import { esc } from "../core/dom.js";
import { MARK_FONT } from "./render-page.js";

const pct = (n) => (n * 100).toFixed(3) + "%";

// Fills `layer` (an element covering the page picture) with the page's
// boxes and marks. heightPx is the page's height on screen, used to size
// text. With showCrop, the part outside the crop is dimmed instead of cut.
export function paintOverlay(layer, p, heightPx, { showCrop = false, activeMark = -1 } = {}) {
  let html = "";
  if (showCrop && p.crop)
    html +=
      '<div class="cropshade" style="left:' +
      pct(p.crop.x) +
      ";top:" +
      pct(p.crop.y) +
      ";width:" +
      pct(p.crop.w) +
      ";height:" +
      pct(p.crop.h) +
      '"></div>';
  (p.boxes || []).forEach((b, i) => {
    html +=
      '<div class="rbox" data-box="' +
      i +
      '" style="left:' +
      pct(b.x) +
      ";top:" +
      pct(b.y) +
      ";width:" +
      pct(b.w) +
      ";height:" +
      pct(b.h) +
      '"></div>';
  });
  (p.marks || []).forEach((m, i) => {
    const cls = "mark" + (i === activeMark ? " on" : "");
    if (m.kind === "sig")
      html +=
        '<div class="' +
        cls +
        '" data-mark="' +
        i +
        '" style="left:' +
        pct(m.x) +
        ";top:" +
        pct(m.y) +
        ";width:" +
        pct(m.w) +
        ";height:" +
        pct(m.h) +
        '"><img alt="" draggable="false" src="' +
        m.img +
        '"><b class="grip" data-grip="' +
        i +
        '"></b></div>';
    else
      html +=
        '<div class="' +
        cls +
        ' txt" data-mark="' +
        i +
        '" style="left:' +
        pct(m.x) +
        ";top:" +
        pct(m.y) +
        ";font:" +
        (m.size * heightPx).toFixed(2) +
        "px/1 " +
        MARK_FONT +
        '">' +
        esc(m.kind === "check" ? "✔" : m.text) +
        '<b class="grip" data-grip="' +
        i +
        '"></b></div>';
  });
  layer.innerHTML = html;
}

// CSS that cuts a thumbnail down to its crop.
export function cropClip(p) {
  if (!p.crop) return "";
  const c = p.crop;
  return (
    "clip-path:inset(" +
    pct(c.y) +
    " " +
    pct(1 - c.x - c.w) +
    " " +
    pct(1 - c.y - c.h) +
    " " +
    pct(c.x) +
    ");"
  );
}

// Converts a pointer position on screen into page fractions (0-1 from the
// page's top-left), undoing the page's on-screen rotation.
//   box: the page element (#pbox), rot: its rotation in degrees
export function pointOnPage(e, box, rot) {
  const r = box.getBoundingClientRect(),
    cx = r.left + r.width / 2,
    cy = r.top + r.height / 2,
    w = box.offsetWidth,
    h = box.offsetHeight,
    a = (-rot * Math.PI) / 180,
    dx = e.clientX - cx,
    dy = e.clientY - cy,
    lx = dx * Math.cos(a) - dy * Math.sin(a),
    ly = dx * Math.sin(a) + dy * Math.cos(a);
  return { x: (lx + w / 2) / w, y: (ly + h / 2) / h };
}

export const clamp01 = (n) => Math.max(0, Math.min(1, n));
