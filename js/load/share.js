// Opening files from outside the browser tab, once Pahina is installed:
//  - "Open with Pahina" on a computer (File Handling)
//  - "Share" to Pahina on an Android phone (Share Target). The service
//    worker (sw.js) catches the shared files on the device and keeps them
//    in a local cache until this page picks them up. They never leave the
//    device.
import { addFiles } from "./add-files.js";

export const SHARE_CACHE = "pahina-shared-files";

async function takeSharedFiles() {
  const cache = await caches.open(SHARE_CACHE),
    keys = await cache.keys(),
    files = [];
  for (const req of keys) {
    const res = await cache.match(req);
    if (!res) continue;
    const blob = await res.blob(),
      name = decodeURIComponent(res.headers.get("x-file-name") || "shared-file");
    files.push(new File([blob], name, { type: blob.type }));
    await cache.delete(req);
  }
  return files;
}

export function setupOpenWith() {
  if ("launchQueue" in window)
    window.launchQueue.setConsumer(async (params) => {
      if (!params.files || !params.files.length) return;
      const files = await Promise.all(params.files.map((h) => h.getFile()));
      addFiles(files);
    });

  const url = new URL(location.href);
  if (url.searchParams.has("shared") && "caches" in window) {
    url.searchParams.delete("shared");
    history.replaceState(null, "", url.pathname + url.search + url.hash);
    takeSharedFiles()
      .then((files) => files.length && addFiles(files))
      .catch(() => {});
  }
}
