// Interleave two scans: a one-sided scanner gives you a file of front
// sides and a file of back sides (usually in reverse order). This puts
// them together as front 1, back 1, front 2, back 2…
import { state, snap, render } from "../core/state.js";
import { $, openModal, toast, esc } from "../core/dom.js";
import { t } from "../core/i18n.js";

// Mixes two lists: a1, b1, a2, b2 … Leftovers go at the end.
export function interleave(fronts, backs, backsReversed) {
  const b = backsReversed ? backs.slice().reverse() : backs.slice(),
    out = [];
  for (let i = 0; i < Math.max(fronts.length, b.length); i++) {
    if (i < fronts.length) out.push(fronts[i]);
    if (i < b.length) out.push(b[i]);
  }
  return out;
}

// The choices: each added file, or the first and second half of all pages
// (for when both scans were added as one file).
function groups() {
  const out = [],
    seen = new Set();
  state.pages.forEach((p) => {
    const s = state.sources[p.src];
    if (seen.has(p.src) || s.type === "blank") return;
    seen.add(p.src);
    const pages = state.pages.filter((x) => x.src === p.src);
    out.push({ id: "f" + p.src, name: s.name + " (" + pages.length + ")", pages });
  });
  const n = state.pages.length,
    half = Math.ceil(n / 2);
  out.push({ id: "h1", name: t("First half of all pages ({n})", { n: half }), pages: state.pages.slice(0, half) });
  out.push({ id: "h2", name: t("Second half of all pages ({n})", { n: n - half }), pages: state.pages.slice(half) });
  return out;
}

export function openInterleave() {
  if (state.pages.length < 2) return toast(t("Add the front and back scans first."), true);
  const list = groups(),
    files = list.filter((g) => g.id[0] === "f");
  const options = list.map((g) => '<option value="' + g.id + '">' + esc(g.name) + "</option>").join("");
  $("#ilfront").innerHTML = $("#ilback").innerHTML = options;
  if (files.length >= 2) {
    $("#ilfront").value = files[0].id;
    $("#ilback").value = files[1].id;
  } else {
    $("#ilfront").value = "h1";
    $("#ilback").value = "h2";
  }
  const close = openModal("ilm");
  $("#ilno").onclick = close;
  $("#ilgo").onclick = () => {
    const front = list.find((g) => g.id === $("#ilfront").value),
      back = list.find((g) => g.id === $("#ilback").value);
    if (front.id === back.id || front.pages.some((p) => back.pages.includes(p)))
      return toast(t("Pick two different files."), true);
    close();
    const mixed = interleave(front.pages, back.pages, $("#ilrev").checked),
      used = new Set(mixed),
      at = state.pages.findIndex((p) => used.has(p));
    snap();
    const rest = state.pages.filter((p) => !used.has(p));
    rest.splice(Math.min(at, rest.length), 0, ...mixed);
    state.pages = rest;
    render();
    toast(t("Pages interleaved. Undo with Ctrl+Z."));
  };
}
