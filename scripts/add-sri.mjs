// Updates the integrity hashes of the libraries Pahina downloads, so a
// changed file is refused by the browser.
// Run it again whenever you change a library version:  npm run sri
//
// It updates:
//   - the pdf-lib and pdf.js <script> tags in index.html
//   - every { url, sri } entry in js/libs.js (Tesseract, heic2any)
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const file = (name) => join(root, name);

const sri = async (url) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(url + " -> " + res.status);
  const buf = Buffer.from(await res.arrayBuffer());
  return "sha384-" + createHash("sha384").update(buf).digest("base64");
};

// 1. Script tags in index.html that load from another server.
let html = readFileSync(file("index.html"), "utf8");
const tag = /<script src="(https:\/\/[^"]+)"[^>]*><\/script>/g;
for (const [whole, url] of [...html.matchAll(tag)]) {
  const hash = await sri(url);
  html = html.replace(
    whole,
    '<script src="' + url + '" integrity="' + hash + '" crossorigin="anonymous"></script>'
  );
  console.log(hash, url);
}
writeFileSync(file("index.html"), html);

// 2. Libraries loaded on demand, listed in js/libs.js.
let libs = readFileSync(file("js/libs.js"), "utf8");
const entry = /url:\s*"(https:\/\/[^"]+)",(\s*)sri:\s*"[^"]*"/g;
for (const [whole, url, space] of [...libs.matchAll(entry)]) {
  const hash = await sri(url);
  libs = libs.replace(whole, 'url: "' + url + '",' + space + 'sri: "' + hash + '"');
  console.log(hash, url);
}
writeFileSync(file("js/libs.js"), libs);

console.log(
  "Done. The pdf.js worker can't carry a hash; self-host it if you need that (see README)."
);
