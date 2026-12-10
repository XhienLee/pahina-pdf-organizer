// Everything Pahina knows about the current job lives here.
//
// sources: the files that were added. Each is
//   { type: "pdf" | "img" | "blank", name, bytes, mime, doc (pdf.js), enc,
//     form (fields of a fillable PDF), formValues, outline }
//
// pages: the pages in their current order. Each is
//   { id, src (index into sources), num (page number in that file, from 0),
//     rot (extra rotation: 0/90/180/270), w, h (size in points),
//     thumb (small picture), big (larger picture), sel (selected?), label,
//     crop   { x, y, w, h }         part of the page to keep,
//     marks  [ { kind, x, y, ... } ] signatures, text, dates, check marks,
//     boxes  [ { x, y, w, h } ]      black redaction boxes,
//     fx     { gray, bw, angle }     scan clean-up }
//
// crop, marks and boxes use fractions of the page (0 to 1), measured from
// the top-left corner of the page as shown before Pahina's own rotation.

export const state = {
  pages: [],
  sources: [],
  view: "focus", // "focus" is Page view, "grid" is Grid view
  cur: 0, // the page open in Page view
  insertAt: -1, // where new files go; -1 means at the end
  tool: null, // the Page view tool in use: "crop", "sign", "redact" or null
  ocr: {}, // OCR results by page key
  scanned: {}, // page key -> true if the page looks like a scan
};

let lastId = 0;
export const newId = () => ++lastId;
export const setLastId = (n) => (lastId = Math.max(lastId, n));

// A page's key is the same for duplicates of one original page.
export const pageKey = (p) => p.src + ":" + p.num;

export const selectedPages = () => state.pages.filter((p) => p.sel);

// Parts of the app register here so others can call them without
// importing each other in a circle.
export const hooks = {
  render() {}, // redraw the screen
  changed() {}, // something changed (crash recovery saves a copy)
  showWork() {}, // switch from the start screen to the pages
  afterAdd() {}, // files finished loading
};

// Redraws the screen and tells listeners (like crash recovery) that
// something changed.
export function render() {
  hooks.render();
  hooks.changed();
}

export function copyPage(p) {
  const c = Object.assign({}, p);
  if (p.crop) c.crop = Object.assign({}, p.crop);
  if (p.marks) c.marks = p.marks.map((m) => Object.assign({}, m));
  if (p.boxes) c.boxes = p.boxes.map((b) => Object.assign({}, b));
  if (p.fx) c.fx = Object.assign({}, p.fx);
  return c;
}

// Undo and redo keep up to 50 snapshots of the page list.
const undoList = [];
let redoList = [];

const snapshot = () => state.pages.map(copyPage);

// Call before every change that Undo should be able to reverse.
export function snap() {
  undoList.push(snapshot());
  if (undoList.length > 50) undoList.shift();
  redoList = [];
}

function restore(list) {
  state.pages = list;
  if (state.cur >= list.length) state.cur = Math.max(0, list.length - 1);
  render();
}

export function undo() {
  if (!undoList.length) return false;
  redoList.push(snapshot());
  restore(undoList.pop());
  return true;
}

export function redo() {
  if (!redoList.length) return false;
  undoList.push(snapshot());
  restore(redoList.pop());
  return true;
}

export const canUndo = () => undoList.length > 0;
export const canRedo = () => redoList.length > 0;

export function clearHistory() {
  undoList.length = 0;
  redoList = [];
}

// A blank A4 page. All blank pages share one "source".
let blankSource = -1;
export function blankPage() {
  if (blankSource < 0 || !state.sources[blankSource])
    blankSource = state.sources.push({ type: "blank", name: "Blank" }) - 1;
  return {
    id: newId(),
    src: blankSource,
    num: 0,
    rot: 0,
    w: 595.28,
    h: 841.89,
    thumb:
      "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='60' height='85'%3E%3Crect width='60' height='85' fill='white'/%3E%3C/svg%3E",
    sel: false,
    label: "Blank page",
  };
}

export function resetBlankSource() {
  blankSource = -1;
}
