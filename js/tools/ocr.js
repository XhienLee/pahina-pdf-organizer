// OCR: reads the words on scanned pages and photos, so they can be
// searched, selected and copied. Uses Tesseract.js, which is downloaded
// only when the person presses Start.
import { state, pageKey } from "../core/state.js";
import { $, toast } from "../core/dom.js";
import { t } from "../core/text.js";
import { TESSERACT, loadScript } from "../libs.js";
import { drawPage } from "../view/render-page.js";
import { refreshTextLayer } from "../view/page-view.js";

const job = { running: false, cancel: false, done: 0, msg: "", promise: null };
let dismissed = false;

// Keys of scanned pages that haven't been read yet.
export function pendingKeys() {
  const seen = new Set(),
    out = [];
  state.pages.forEach((p) => {
    const k = pageKey(p);
    if (state.scanned[k] && !state.ocr[k] && !seen.has(k)) {
      seen.add(k);
      out.push(k);
    }
  });
  return out;
}

// Works out which pages are scans: photos, password-protected PDFs, and
// PDF pages with no text.
export async function checkScans() {
  dismissed = false;
  for (const p of state.pages.slice()) {
    const k = pageKey(p);
    if (k in state.scanned) continue;
    const src = state.sources[p.src];
    if (src.type === "img") state.scanned[k] = true;
    else if (src.type === "pdf" && src.doc) {
      if (src.enc) state.scanned[k] = true;
      else
        try {
          const content = await (await src.doc.getPage(p.num + 1)).getTextContent();
          state.scanned[k] = !content.items.some((i) => i.str && i.str.trim());
        } catch (_) {
          state.scanned[k] = false;
        }
    } else state.scanned[k] = false;
  }
  ocrBanner();
}

export function ocrBanner() {
  const bar = $("#ocrbar"),
    n = pendingKeys().length,
    idle = !job.running;
  if (idle && (!n || dismissed)) {
    bar.hidden = true;
    return;
  }
  bar.hidden = false;
  $("#ocrmsg").textContent = job.running
    ? job.msg ||
      (job.cancel
        ? t("Stopping…")
        : t("Reading page {n} of {total}…", { n: job.done + 1, total: job.done + Math.max(n, 1) }))
    : n === 1
      ? t("1 page looks scanned. Make it searchable?")
      : t("{n} pages look scanned. Make them searchable?", { n });
  $("#ocrlang").hidden = $("#ocrgo").hidden = $("#ocrno").hidden = !idle;
  $("#ocrcancel").hidden = idle;
}

// Guesses English or Filipino from common short words.
function guessLang(text) {
  const en = new Set("the and of to is in for that with are this be it on as at by".split(" ")),
    fil = new Set("ang ng mga sa ay na at ito para po si ni kay hindi ko mo namin natin nila".split(" "));
  let e = 0,
    f = 0;
  (text.toLowerCase().match(/[a-zñ]+/g) || []).forEach((w) => {
    if (en.has(w)) e++;
    if (fil.has(w)) f++;
  });
  if (e + f < 8) return null;
  return e / (e + f) >= 0.8 ? "eng" : f / (e + f) >= 0.8 ? "fil" : null;
}

function wordsOf(data) {
  if (data.words) return data.words;
  const out = [];
  (data.blocks || []).forEach((b) =>
    (b.paragraphs || []).forEach((pa) => (pa.lines || []).forEach((l) => out.push(...(l.words || [])))),
  );
  return out;
}

function startOcr() {
  job.running = true;
  job.cancel = false;
  job.done = 0;
  job.msg = t("Loading OCR and language data (first time only)…");
  ocrBanner();
  job.promise = (async () => {
    let worker;
    try {
      await loadScript(TESSERACT);
      const choice = $("#ocrlang").value;
      let auto = choice === "auto";
      worker = await Tesseract.createWorker((auto ? "eng+fil" : choice).split("+"), 1, {});
      job.msg = "";
      while (!job.cancel) {
        const keys = pendingKeys();
        if (!keys.length) break;
        const k = keys[0],
          p = state.pages.find((x) => pageKey(x) === k);
        ocrBanner();
        const canvas = await drawPage({ src: p.src, num: p.num, w: p.w, h: p.h }, 2600, { dpi: 200 }),
          W = canvas.width,
          H = canvas.height;
        const { data } = await worker.recognize(canvas, {}, { blocks: true, text: true });
        state.ocr[k] = {
          text: data.text || "",
          words: wordsOf(data)
            .map((w) => ({
              t: String(w.text || "")
                .replace(/[^\x20-\x7E¡-ÿ]/g, "")
                .trim(),
              u0: w.bbox.x0 / W,
              v0: w.bbox.y0 / H,
              u1: w.bbox.x1 / W,
              v1: w.bbox.y1 / H,
            }))
            .filter((w) => w.t),
        };
        canvas.width = canvas.height = 0;
        job.done++;
        ocrBanner();
        refreshTextLayer();
        if (auto) {
          auto = false;
          const pick = guessLang(data.text || "");
          if (pick) {
            await worker.terminate();
            worker = await Tesseract.createWorker([pick], 1, {});
          }
        }
      }
    } catch (e) {
      toast(t("OCR stopped. Check your connection and try again."), true);
    } finally {
      if (worker)
        try {
          await worker.terminate();
        } catch (_) {}
      const finished = !job.cancel && !pendingKeys().length;
      job.running = false;
      job.msg = "";
      ocrBanner();
      if (finished) toast(t("Scanned pages are now searchable. Save to keep the text."));
    }
  })();
}

// Before saving: if OCR is still running, ask whether to wait for it.
export function waitForOcr() {
  if (!job.running) return Promise.resolve();
  return new Promise((resolve) => {
    $("#ocrqn").textContent = pendingKeys().length;
    let wait = false;
    const close = (w) => {
      wait = w;
      $("#ocrq").hidden = true;
      if (wait) job.promise.then(resolve, resolve);
      else resolve();
    };
    $("#ocrq").hidden = false;
    $("#ocrwait").onclick = () => close(true);
    $("#ocrnow").onclick = () => close(false);
  });
}

export function setupOcr() {
  $("#ocrgo").onclick = startOcr;
  $("#ocrno").onclick = () => {
    dismissed = true;
    ocrBanner();
  };
  $("#ocrcancel").onclick = () => {
    job.cancel = true;
    ocrBanner();
  };
}
