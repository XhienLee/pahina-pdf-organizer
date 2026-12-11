// Bookmarks and links when merging.
//
// Bookmarks: the saved PDF keeps each file's own table of contents, and
// (when files are merged) gets one bookmark per file, like
// "Chapter 1 → page 1".
//
// Links: links that jump to another page inside the same file are pointed
// at the right page of the new PDF. Links to pages that weren't kept are
// removed. Links to websites are kept as they are.

// Finds the page (from 0) a pdf.js destination points to, or -1.
async function pageOfDest(pdfjsDoc, dest) {
  try {
    const explicit = typeof dest === "string" ? await pdfjsDoc.getDestination(dest) : dest;
    if (!Array.isArray(explicit)) return -1;
    const target = explicit[0];
    if (typeof target === "number") return target;
    return await pdfjsDoc.getPageIndex(target);
  } catch (_) {
    return -1;
  }
}

// A file's table of contents as [{ title, page, items }]. Cached.
export async function outlineOf(src) {
  if (src.outline) return src.outline;
  let out = [];
  try {
    const raw = await src.doc.getOutline();
    const walk = async (items) => {
      const list = [];
      for (const it of items || [])
        list.push({ title: it.title || "", page: await pageOfDest(src.doc, it.dest), items: await walk(it.items) });
      return list;
    };
    out = await walk(raw);
  } catch (_) {}
  src.outline = out;
  return out;
}

// Writes a bookmark tree into a pdf-lib document.
//   tree: [{ title, page (index in doc), items }]
export function writeOutline(doc, tree) {
  const L = PDFLib,
    N = L.PDFName.of,
    ctx = doc.context,
    pageRefs = doc.getPages().map((p) => p.ref);
  const clean = (items) =>
    items
      .map((it) => ({ ...it, items: clean(it.items || []) }))
      .filter((it) => pageRefs[it.page] || it.items.length);
  tree = clean(tree);
  if (!tree.length) return;

  function build(items, parentRef) {
    const refs = items.map(() => ctx.nextRef());
    let total = 0;
    items.forEach((it, i) => {
      const d = ctx.obj({});
      d.set(N("Title"), L.PDFHexString.fromText(it.title || "-"));
      d.set(N("Parent"), parentRef);
      const page = pageRefs[it.page] || pageRefs[(it.items[0] || {}).page];
      if (page) d.set(N("Dest"), ctx.obj([page, "XYZ", null, null, null]));
      if (i > 0) d.set(N("Prev"), refs[i - 1]);
      if (i < items.length - 1) d.set(N("Next"), refs[i + 1]);
      if (it.items.length) {
        const sub = build(it.items, refs[i]);
        d.set(N("First"), sub.first);
        d.set(N("Last"), sub.last);
        d.set(N("Count"), L.PDFNumber.of(-sub.count)); // closed at first
      }
      ctx.assign(refs[i], d);
      total++;
    });
    return { first: refs[0], last: refs[refs.length - 1], count: total };
  }

  const rootRef = ctx.nextRef(),
    top = build(tree, rootRef);
  ctx.assign(
    rootRef,
    ctx.obj({ Type: "Outlines", First: top.first, Last: top.last, Count: top.count }),
  );
  doc.catalog.set(N("Outlines"), rootRef);
  doc.catalog.set(N("PageMode"), N("UseOutlines"));
}

// Bookmarks for one output file.
//   list:   the pages that went into it, in order
//   pageAt: index of each list page in the final document
//   mode:   "keep" (each file's own + one per file) or "files" (one per file)
export async function bookmarkTree(list, pageAt, mode, sources) {
  const firstOut = new Map(); // "src:num" -> output page
  list.forEach((p, i) => {
    const k = p.src + ":" + p.num;
    if (!firstOut.has(k)) firstOut.set(k, pageAt(i));
  });
  const order = [];
  list.forEach((p) => {
    if (!order.includes(p.src) && sources[p.src].type !== "blank") order.push(p.src);
  });
  const tree = [];
  for (const si of order) {
    const src = sources[si];
    let own = [];
    if (mode === "keep" && src.type === "pdf" && src.doc) {
      const map = (items) =>
        items.map((it) => ({
          title: it.title,
          page: firstOut.has(si + ":" + it.page) ? firstOut.get(si + ":" + it.page) : -1,
          items: map(it.items),
        }));
      own = map(await outlineOf(src));
    }
    if (order.length === 1 && mode === "keep") return own;
    const first = list.findIndex((p) => p.src === si);
    tree.push({ title: src.name.replace(/\.[a-z0-9]+$/i, ""), page: pageAt(first), items: own });
  }
  return tree;
}

// ---- Links

// Before a source's pages are copied: notes where each internal link goes
// (as "PahinaSrc/PahinaPage") and removes the old target, which points at
// the source file's pages.
export async function markLinks(doc, si, pdfjsDoc) {
  if (doc.__linksMarked) return;
  doc.__linksMarked = true;
  const L = PDFLib,
    N = L.PDFName.of,
    pages = doc.getPages(),
    indexOfRef = new Map(pages.map((p, i) => [p.ref.toString(), i]));
  for (const page of pages) {
    const annots = page.node.Annots();
    if (!annots) continue;
    for (let i = 0; i < annots.size(); i++) {
      const a = doc.context.lookup(annots.get(i));
      if (!(a instanceof L.PDFDict) || a.get(N("Subtype")) !== N("Link")) continue;
      let dest = a.get(N("Dest")),
        fromAction = false;
      const action = a.lookup(N("A"));
      if (!dest && action instanceof L.PDFDict && action.get(N("S")) === N("GoTo")) {
        dest = action.get(N("D"));
        fromAction = true;
      }
      if (!dest) continue;
      dest = doc.context.lookup(dest);
      let target = -1,
        view = [];
      if (dest instanceof L.PDFArray) {
        const first = dest.get(0);
        if (first instanceof L.PDFRef) target = indexOfRef.has(first.toString()) ? indexOfRef.get(first.toString()) : -1;
        for (let j = 1; j < dest.size(); j++) view.push(dest.get(j));
      } else if (dest instanceof L.PDFName || dest instanceof L.PDFString || dest instanceof L.PDFHexString) {
        const name = dest instanceof L.PDFName ? dest.decodeText() : dest.decodeText();
        target = await pageOfDest(pdfjsDoc, name);
      }
      a.delete(N("Dest"));
      if (fromAction) a.delete(N("A"));
      a.set(N("PahinaSrc"), L.PDFNumber.of(si));
      a.set(N("PahinaPage"), L.PDFNumber.of(target));
      if (view.length) a.set(N("PahinaView"), doc.context.obj(view));
    }
  }
}

// After all pages are in the new PDF: points marked links at the right
// pages. outIndex("src:num") gives the page index in the new PDF, or -1.
export function fixLinks(doc, outIndex) {
  const L = PDFLib,
    N = L.PDFName.of,
    pageRefs = doc.getPages().map((p) => p.ref);
  doc.getPages().forEach((page) => {
    const annots = page.node.Annots();
    if (!annots) return;
    for (let i = annots.size() - 1; i >= 0; i--) {
      const a = doc.context.lookup(annots.get(i));
      if (!(a instanceof L.PDFDict) || !a.has(N("PahinaSrc"))) continue;
      const si = a.get(N("PahinaSrc")).asNumber(),
        num = a.get(N("PahinaPage")).asNumber(),
        at = num >= 0 ? outIndex(si + ":" + num) : -1,
        view = a.lookup(N("PahinaView"));
      a.delete(N("PahinaSrc"));
      a.delete(N("PahinaPage"));
      a.delete(N("PahinaView"));
      if (at < 0) {
        annots.remove(i); // its page isn't in this file
        continue;
      }
      const items = [pageRefs[at]];
      if (view instanceof L.PDFArray) for (let j = 0; j < view.size(); j++) items.push(view.get(j));
      else items.push(N("Fit"));
      a.set(N("Dest"), doc.context.obj(items));
    }
  });
}
