// Translation. English text is written directly in the HTML and code.
// t("English text") returns the Filipino version when Filipino is chosen.
// Words in {braces} are filled in: t("{n} pages", { n: 3 }).
import { FIL } from "./i18n-fil.js";

const DICTS = { fil: FIL };
let lang = "en";

export function t(text, vars) {
  let out = (DICTS[lang] && DICTS[lang][text]) || text;
  if (vars)
    out = out.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
  return out;
}

export function getLang() {
  return lang;
}

// The language used for dates, like the date stamp in Sign and fill.
export function locale() {
  return lang === "fil" ? "fil-PH" : undefined;
}

export function initialLang() {
  try {
    const saved = localStorage.getItem("pahina-lang");
    if (saved === "en" || saved === "fil") return saved;
  } catch (_) {}
  return /^(fil|tl)\b/i.test(navigator.language || "") ? "fil" : "en";
}

export function setLang(next, save) {
  lang = DICTS[next] ? next : "en";
  document.documentElement.lang = lang === "fil" ? "fil" : "en";
  if (save)
    try {
      localStorage.setItem("pahina-lang", lang);
    } catch (_) {}
  translateStatic();
}

// Translates the fixed text in index.html. The English original of each
// piece is remembered, so switching back to English works too.
const original = new WeakMap();
const ATTRS = ["placeholder", "aria-label", "title"];

function swap(english) {
  const key = english.replace(/\s+/g, " ").trim();
  if (!key) return english;
  const out = t(key);
  if (out === key) return english;
  const lead = english.match(/^\s*/)[0],
    tail = english.match(/\s*$/)[0];
  return lead + out + tail;
}

function translateStatic() {
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let node;
  while ((node = walker.nextNode())) {
    const parent = node.parentElement;
    if (!parent || parent.closest("[data-no-i18n], script, style, #grid, #strip, #ov"))
      continue;
    if (!original.has(node)) original.set(node, node.nodeValue);
    node.nodeValue = swap(original.get(node));
  }
  document.querySelectorAll("[placeholder], [aria-label], [title]").forEach((el) => {
    if (el.closest("[data-no-i18n], #grid, #strip, #ov")) return;
    ATTRS.forEach((a) => {
      if (!el.hasAttribute(a)) return;
      const k = "en" + a.replace(/-/g, "");
      if (!(k in el.dataset)) el.dataset[k] = el.getAttribute(a);
      el.setAttribute(a, swap(el.dataset[k]));
    });
  });
  document.title = t("Pahina – PDF page organizer");
}
