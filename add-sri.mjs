// Adds integrity hashes to the CDN scripts so a changed file is refused.
// Run once, and again whenever you change a library version:  node add-sri.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";

const sri = async (url) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(url + " -> " + res.status);
  const buf = Buffer.from(await res.arrayBuffer());
  return "sha384-" + createHash("sha384").update(buf).digest("base64");
};

let html = readFileSync("index.html", "utf8");
const libs = [
  "https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js",
  "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js",
];
for (const url of libs) {
  const hash = await sri(url);
  const re = new RegExp(
    '<script src="' + url.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") +
      '"[^>]*></script>'
  );
  if (!re.test(html)) throw new Error("script tag not found: " + url);
  html = html.replace(
    re,
    '<script src="' + url + '" integrity="' + hash + '" crossorigin="anonymous"></script>'
  );
  console.log(hash, url);
}
writeFileSync("index.html", html);

let js = readFileSync("app.js", "utf8");
const t = "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js";
const th = await sri(t);
if (!/var TESS_SRI = "[^"]*";/.test(js)) throw new Error("TESS_SRI not found in app.js");
js = js.replace(/var TESS_SRI = "[^"]*";/, 'var TESS_SRI = "' + th + '";');
writeFileSync("app.js", js);
console.log(th, t);
console.log("Done. Reload the site and check the console for blocked scripts.");
