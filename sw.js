// Service worker: lets Pahina work offline once installed, and receives
// files shared to it from other apps (Android share menu).
//
// When you change any file of the app, raise VERSION so visitors get the
// new copy. When you add a file under js/, add it to APP_FILES too.

const VERSION = "pahina-v2.4.0";
const SHARE_CACHE = "pahina-shared-files";

const APP_FILES = [
  "./",
  "index.html",
  "manifest.webmanifest",
  "css/style.css",
  "icons/icon.svg",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/apple-touch-icon.png",
  "js/main.js",
  "js/libs.js",
  "js/core/state.js",
  "js/core/dom.js",
  "js/core/text.js",
  "js/core/files.js",
  "js/core/db.js",
  "js/core/worker.js",
  "js/load/add-files.js",
  "js/load/recover.js",
  "js/load/share.js",
  "js/view/render-page.js",
  "js/view/overlay.js",
  "js/view/grid.js",
  "js/view/page-view.js",
  "js/view/touch.js",
  "js/tools/page-tools.js",
  "js/tools/crop.js",
  "js/tools/sign.js",
  "js/tools/redact.js",
  "js/tools/select.js",
  "js/tools/ocr.js",
  "js/tools/blank.js",
  "js/tools/cleanup.js",
  "js/tools/interleave.js",
  "js/tools/forms.js",
  "js/save/save.js",
  "js/save/build-pdf.js",
  "js/save/layout.js",
  "js/save/compress.js",
  "js/save/bookmarks.js",
  "js/save/encrypt.js",
  "js/workers/tasks.js",
  "js/workers/heavy-worker.js",
];

// Libraries and fonts from public servers. Their addresses include a
// version number, so a saved copy never goes stale.
const LIBRARY_HOSTS = [
  "cdnjs.cloudflare.com",
  "cdn.jsdelivr.net",
  "fonts.googleapis.com",
  "fonts.gstatic.com",
];
const LIBRARIES = [
  "https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js",
  "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js",
  "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(VERSION);
      await cache.addAll(APP_FILES);
      // Libraries: best effort, they are also saved the first time they load.
      await Promise.all(
        LIBRARIES.map((url) =>
          fetch(url, { mode: "cors" })
            .then((res) => res.ok && cache.put(url, res))
            .catch(() => {}),
        ),
      );
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys())
        if (key !== VERSION && key !== SHARE_CACHE) await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});

// Files shared from another app arrive here as a form post. They are kept
// in a cache on this device, then the page picks them up.
async function receiveShare(request) {
  try {
    const form = await request.formData(),
      cache = await caches.open(SHARE_CACHE),
      stamp = Date.now();
    let i = 0;
    for (const file of form.getAll("files")) {
      if (!(file instanceof File)) continue;
      await cache.put(
        new Request("./shared/" + stamp + "-" + i++),
        new Response(file, {
          headers: {
            "content-type": file.type || "application/octet-stream",
            "x-file-name": encodeURIComponent(file.name || "shared-file"),
          },
        }),
      );
    }
  } catch (_) {}
  return Response.redirect("./?shared=1", 303);
}

self.addEventListener("fetch", (event) => {
  const req = event.request,
    url = new URL(req.url);

  if (req.method === "POST" && url.origin === location.origin && url.pathname.endsWith("/share-target")) {
    event.respondWith(receiveShare(req));
    return;
  }
  if (req.method !== "GET") return;

  // Libraries and fonts: use the saved copy, download only if missing.
  if (LIBRARY_HOSTS.includes(url.hostname)) {
    event.respondWith(
      caches.open(VERSION).then(async (cache) => {
        const hit = await cache.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok || res.type === "opaque") cache.put(req, res.clone());
        return res;
      }),
    );
    return;
  }

  // The app's own files: try the network first so updates arrive, and use
  // the saved copy when offline.
  if (url.origin === location.origin) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(VERSION);
        try {
          const res = await fetch(req);
          if (res.ok && !url.search) cache.put(req, res.clone());
          return res;
        } catch (err) {
          const hit =
            (await cache.match(req, { ignoreSearch: true })) ||
            (req.mode === "navigate" ? await cache.match("./") : null);
          if (hit) return hit;
          throw err;
        }
      })(),
    );
  }
});
