(function () {
  var $ = function (s) {
    return document.querySelector(s);
  };
  var pages = [],
    sources = [],
    uid = 0,
    dragId = null,
    undo = [],
    redo = [];
  function copy() {
    return pages.map(function (p) {
      return Object.assign({}, p);
    });
  }
  function snap() {
    undo.push(copy());
    if (undo.length > 50) undo.shift();
    redo = [];
  }
  function applyState(s) {
    pages = s;
    if (cur >= pages.length) cur = Math.max(0, pages.length - 1);
    if (pages.length) {
      $("#drop").hidden = true;
      $("#work").hidden = false;
      $("#dock").hidden = false;
    }
    render();
  }
  function undoAct() {
    if (!undo.length) return;
    redo.push(copy());
    applyState(undo.pop());
    toast("Undone.");
  }
  function redoAct() {
    if (!redo.length) return;
    undo.push(copy());
    applyState(redo.pop());
    toast("Redone.");
  }
  var BW = 160,
    BH = 216;
  if (window.pdfjsLib) {
    pdfjsLib.GlobalWorkerOptions.workerSrc =
      "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
  }

  var ICON = {
    rot: '<svg viewBox="0 0 24 24"><path d="M20 12a8 8 0 1 1-2.4-5.7"/><path d="M20 4v5h-5"/></svg>',
    del: '<svg viewBox="0 0 24 24"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
    l: '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>',
    r: '<svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg>',
    dup: '<svg viewBox="0 0 24 24"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/></svg>',
    blank:
      '<svg viewBox="0 0 24 24"><path d="M6 3h8l4 4v14H6zM12 11v6M9 14h6"/></svg>',
  };
  var metaDone = false,
    insAt = -1;
  function put(o) {
    if (insAt >= 0) pages.splice(insAt++, 0, o);
    else pages.push(o);
  }
  var BLANKTHUMB =
      "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='60' height='85'%3E%3Crect width='60' height='85' fill='white'/%3E%3C/svg%3E",
    blankSrc = -1;
  function blankPage() {
    if (blankSrc < 0)
      blankSrc = sources.push({ type: "blank", name: "Blank" }) - 1;
    return {
      id: ++uid,
      src: blankSrc,
      num: 0,
      rot: 0,
      w: 595.28,
      h: 841.89,
      thumb: BLANKTHUMB,
      sel: false,
      label: "Blank page",
    };
  }
  function dupAt(i) {
    var c = Object.assign({}, pages[i]);
    c.id = ++uid;
    c.sel = false;
    pages.splice(i + 1, 0, c);
  }

  function toast(msg, err) {
    var t = $("#toast");
    t.textContent = msg;
    t.className = err ? "err" : "";
    t.hidden = false;
    clearTimeout(toast.h);
    toast.h = setTimeout(
      function () {
        t.hidden = true;
      },
      err ? 5000 : 2600,
    );
  }
  function setProg(p) {
    var w = $("#prog");
    w.hidden = p == null;
    if (p != null) w.firstElementChild.style.width = Math.round(p * 100) + "%";
  }
  function readBuf(f) {
    return new Promise(function (res, rej) {
      var r = new FileReader();
      r.onload = function () {
        res(r.result);
      };
      r.onerror = function () {
        rej(r.error);
      };
      r.readAsArrayBuffer(f);
    });
  }
  function readURL(f) {
    return new Promise(function (res, rej) {
      var r = new FileReader();
      r.onload = function () {
        res(r.result);
      };
      r.onerror = function () {
        rej(r.error);
      };
      r.readAsDataURL(f);
    });
  }
  function imgSize(url) {
    return new Promise(function (res, rej) {
      var i = new Image();
      i.onload = function () {
        res(i);
      };
      i.onerror = function () {
        rej(new Error("bad image"));
      };
      i.src = url;
    });
  }

  async function addFiles(list) {
    var files = Array.prototype.slice.call(list);
    if (!files.length) return;
    $("#drop").hidden = true;
    $("#work").hidden = false;
    $("#dock").hidden = false;
    showTip();
    var done = 0;
    for (var f of files) {
      try {
        if (f.type === "application/pdf" || /\.pdf$/i.test(f.name)) {
          var buf = await readBuf(f);
          var si = sources.push({ type: "pdf", bytes: buf, name: f.name }) - 1;
          var cancelled = false,
            lt = pdfjsLib.getDocument({ data: new Uint8Array(buf.slice(0)) });
          lt.onPassword = function (update, reason) {
            sources[si].enc = true;
            askPassword(f.name, reason === 2).then(function (v) {
              if (v == null) {
                cancelled = true;
                lt.destroy();
              } else {
                update(v);
              }
            });
          };
          var doc;
          try {
            doc = await lt.promise;
          } catch (err) {
            if (cancelled) {
              toast(
                "Skipped " + f.name + " because no password was entered.",
                true,
              );
              done++;
              setProg(done / files.length);
              continue;
            }
            throw err;
          }
          sources[si].doc = doc;
          if (!metaDone) {
            metaDone = true;
            try {
              var mi = (await doc.getMetadata()).info || {};
              $("#mtitle").value = mi.Title || "";
              $("#mauthor").value = mi.Author || "";
              $("#msubject").value = mi.Subject || "";
              $("#mkeys").value = mi.Keywords || "";
            } catch (_) {}
          }
          for (var n = 1; n <= doc.numPages; n++) {
            var pg = await doc.getPage(n);
            var vp = pg.getViewport({ scale: 1 });
            var sc = 360 / Math.max(vp.width, vp.height);
            var v2 = pg.getViewport({ scale: sc });
            var cv = document.createElement("canvas");
            cv.width = Math.round(v2.width);
            cv.height = Math.round(v2.height);
            await pg.render({
              canvasContext: cv.getContext("2d"),
              viewport: v2,
            }).promise;
            put({
              id: ++uid,
              src: si,
              num: n - 1,
              rot: 0,
              w: vp.width,
              h: vp.height,
              thumb: cv.toDataURL("image/jpeg", 0.7),
              sel: false,
              label: f.name,
            });
            if (view === "grid" || n === 1 || n % 10 === 0 || n === doc.numPages)
              render();
            setProg((done + n / doc.numPages) / files.length);
          }
        } else if (/^image\/(jpeg|png)$/.test(f.type)) {
          var url = await readURL(f);
          var im = await imgSize(url);
          var si2 =
            sources.push({
              type: "img",
              bytes: await readBuf(f),
              mime: f.type,
              name: f.name,
            }) - 1;
          put({
            id: ++uid,
            src: si2,
            num: 0,
            rot: 0,
            w: im.naturalWidth,
            h: im.naturalHeight,
            thumb: url,
            sel: false,
            label: f.name,
          });
        } else {
          toast(f.name + " isn’t a PDF, JPG or PNG, so it was skipped.", true);
        }
      } catch (e) {
        toast(
          "Couldn’t open " +
            f.name +
            ". It may be damaged or password-protected.",
          true,
        );
      }
      done++;
      setProg(done / files.length);
      render();
    }
    setTimeout(function () {
      setProg(null);
    }, 300);
    checkScans();
    if (!pages.length) {
      $("#drop").hidden = false;
      $("#work").hidden = true;
      $("#dock").hidden = true;
    }
  }

  function fit(p, fw, fh) {
    fw = fw || BW;
    fh = fh || BH;
    var swap = p.rot % 180 !== 0,
      a = p.w / p.h;
    var bw = swap ? fh : fw,
      bh = swap ? fw : fh;
    var w = bw,
      h = w / a;
    if (h > bh) {
      h = bh;
      w = h * a;
    }
    return { w: w, h: h };
  }
  function render() {
    var g = $("#grid");
    g.innerHTML = "";
    pages.forEach(function (p, i) {
      var c = document.createElement("div");
      c.className = "card" + (p.sel ? " sel" : "");
      c.setAttribute("role", "listitem");
      c.draggable = true;
      c.dataset.id = p.id;
      var d = fit(p);
      c.innerHTML =
        '<div class="sheet" title="Click to select"><span class="badge">' +
        (i + 1) +
        '</span><img alt="Page ' +
        (i + 1) +
        " from " +
        esc(p.label) +
        '" draggable="false" src="' +
        p.thumb +
        '" style="width:' +
        d.w.toFixed(1) +
        "px;height:" +
        d.h.toFixed(1) +
        "px;transform:translate(-50%,-50%) rotate(" +
        p.rot +
        'deg)"></div>' +
        '<div class="meta"><small title="' +
        esc(p.label) +
        '">' +
        esc(p.label) +
        '</small><div class="acts">' +
        '<button data-a="l" aria-label="Move page ' +
        (i + 1) +
        ' earlier"' +
        (i === 0 ? " disabled" : "") +
        ">" +
        ICON.l +
        "</button>" +
        '<button data-a="r" aria-label="Move page ' +
        (i + 1) +
        ' later"' +
        (i === pages.length - 1 ? " disabled" : "") +
        ">" +
        ICON.r +
        "</button>" +
        '<button data-a="rot" aria-label="Rotate page ' +
        (i + 1) +
        '">' +
        ICON.rot +
        "</button>" +
        '<button data-a="dup" aria-label="Duplicate page ' +
        (i + 1) +
        '" title="Duplicate">' +
        ICON.dup +
        "</button>" +
        '<button data-a="blank" aria-label="Insert blank page after page ' +
        (i + 1) +
        '" title="Insert blank page after">' +
        ICON.blank +
        "</button>" +
        '<button class="del" data-a="del" aria-label="Remove page ' +
        (i + 1) +
        '">' +
        ICON.del +
        "</button></div></div>";
      g.appendChild(c);
    });
    var sel = pages.filter(function (p) {
      return p.sel;
    }).length;
    $("#count").textContent =
      pages.length + (pages.length === 1 ? " page" : " pages");
    $("#rotsel").disabled = $("#delsel").disabled = !sel;
    $("#selbar").hidden = !sel;
    $("#selct").textContent =
      sel + (sel === 1 ? " page selected" : " pages selected");
    $("#undo").hidden = !undo.length;
    $("#redo").hidden = !redo.length;
    $("#selall").textContent =
      sel === pages.length && pages.length ? "Clear selection" : "Select all";
    $("#save").disabled = !pages.length;
    syncOpts();
    ocrBanner();
    if (view === "focus" && pages.length) renderFocus();
    if (!pages.length) {
      $("#drop").hidden = false;
      $("#work").hidden = true;
      $("#dock").hidden = true;
    }
  }
  function syncOpts() {
    var f = $("#fmt").value,
      sel = pages.filter(function (p) {
        return p.sel;
      }).length,
      img = f === "png" || f === "jpg",
      q = function (c) {
        return document.querySelector(".dock " + c);
      };
    q(".size").hidden = !(
      !img &&
      pages.some(function (p) {
        return sources[p.src].type === "img";
      })
    );
    q(".cmp").hidden = img || f === "txt";
    q(".iq").hidden = !img;
    q(".chunk").hidden = f !== "chunks";
    q(".tkb").hidden = img || $("#cmp").value !== "target";
    q(".adds").hidden = img || f === "txt";
    var n = sel || pages.length,
      what = sel ? "Save " + sel + " selected" : "Save all " + n;
    $("#save").textContent =
      f === "pdf"
        ? what
        : img
          ? what + " as " + f.toUpperCase()
          : f === "txt"
            ? "Save text of " + n + " pages"
            : f === "each"
              ? "Save " + n + " as separate PDFs"
              : "Save as PDFs of " +
                (parseInt($("#chunk").value) || 1) +
                " pages";
  }
  $("#cmp").onchange = $("#chunk").oninput = syncOpts;
  $("#fmt").onchange = syncOpts;
  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }
  function idx(id) {
    return pages.findIndex(function (p) {
      return p.id == id;
    });
  }
  function move(from, to) {
    if (to < 0 || to >= pages.length || from === to) return;
    snap();
    var x = pages.splice(from, 1)[0];
    pages.splice(to, 0, x);
    render();
  }

  $("#grid").addEventListener("click", function (e) {
    var c = e.target.closest(".card");
    if (!c) return;
    var i = idx(c.dataset.id),
      b = e.target.closest("button");
    if (b) {
      var a = b.dataset.a;
      if (a === "l") move(i, i - 1);
      else if (a === "r") move(i, i + 1);
      else if (a === "dup") {
        snap();
        dupAt(i);
        render();
      } else if (a === "blank") {
        snap();
        pages.splice(i + 1, 0, blankPage());
        render();
      } else if (a === "rot") {
        snap();
        pages[i].rot = (pages[i].rot + 90) % 360;
        render();
      } else if (a === "del") {
        snap();
        pages.splice(i, 1);
        render();
        toast("Page removed. Press Ctrl+Z to undo.");
      }
      return;
    }
    pages[i].sel = !pages[i].sel;
    render();
  });
  $("#grid").addEventListener("dragstart", function (e) {
    if (lastType === "touch") {
      e.preventDefault();
      return;
    }
    var c = e.target.closest(".card");
    if (!c) return;
    dragId = c.dataset.id;
    c.classList.add("drag");
    e.dataTransfer.effectAllowed = "move";
    try {
      e.dataTransfer.setData("text/plain", dragId);
    } catch (_) {}
  });
  $("#grid").addEventListener("dragend", function () {
    dragId = null;
    render();
  });
  $("#grid").addEventListener("dragover", function (e) {
    if (dragId == null) return;
    e.preventDefault();
    var c = e.target.closest(".card");
    document.querySelectorAll(".target").forEach(function (x) {
      x.classList.remove("target");
    });
    if (c && c.dataset.id != dragId) c.classList.add("target");
  });
  $("#grid").addEventListener("drop", function (e) {
    if (dragId == null) return;
    e.preventDefault();
    var c = e.target.closest(".card");
    if (c) move(idx(dragId), idx(c.dataset.id));
    dragId = null;
  });

  var view = "focus",
    cur = 0,
    tok = 0,
    zoom = 1,
    shownId = null,
    tlKey = "",
    zimg = { id: 0, px: 0, url: "" },
    zt = null;
  function setView(v) {
    view = v;
    $("#grid").hidden = v !== "grid";
    $("#focus").hidden = v !== "focus";
    $("#vgrid").setAttribute("aria-pressed", v === "grid");
    $("#vfocus").setAttribute("aria-pressed", v === "focus");
    render();
  }
  function fitBig(p) {
    var st = $("#stage"),
      d = fit(p, st.offsetWidth * 0.94, st.offsetHeight * 0.94),
      w = d.w * zoom,
      h = d.h * zoom,
      sw = p.rot % 180 !== 0,
      hd = $("#hold"),
      b = $("#pbox"),
      tl = $("#tl");
    hd.style.width = (sw ? h : w) + "px";
    hd.style.height = (sw ? w : h) + "px";
    b.style.width = w + "px";
    b.style.height = h + "px";
    b.style.transform = "translate(-50%,-50%) rotate(" + p.rot + "deg)";
    tl.style.width = p.w + "px";
    tl.style.height = p.h + "px";
    tl.style.transform = "scale(" + w / p.w + ")";
  }
  function bestSrc(p) {
    return zoom >= 1.3 && zimg.id === p.id ? zimg.url : p.big || p.thumb;
  }
  function setZoom(z) {
    var p = pages[cur],
      st = $("#stage"),
      hd = $("#hold"),
      fx = 0.5,
      fy = 0.5;
    if (hd.offsetWidth && hd.offsetHeight) {
      fx = (st.scrollLeft + st.clientWidth / 2) / hd.offsetWidth;
      fy = (st.scrollTop + st.clientHeight / 2) / hd.offsetHeight;
    }
    zoom = Math.max(1, Math.min(5, z));
    $("#zpct").textContent = Math.round(zoom * 100) + "%";
    if (!p) return;
    fitBig(p);
    $("#big").src = bestSrc(p);
    st.scrollLeft = fx * hd.offsetWidth - st.clientWidth / 2;
    st.scrollTop = fy * hd.offsetHeight - st.clientHeight / 2;
    sharpen();
  }
  function sharpen() {
    clearTimeout(zt);
    zt = setTimeout(function () {
      var p = pages[cur];
      if (view !== "focus" || !p || zoom < 1.3) return;
      var sr = sources[p.src];
      if (sr.type !== "pdf" || !sr.doc) return;
      var px = Math.min(4200, Math.round(1400 * zoom)),
        id = p.id;
      if (zimg.id === id && zimg.px >= px) {
        $("#big").src = zimg.url;
        return;
      }
      $("#ld").hidden = false;
      sr.doc
        .getPage(p.num + 1)
        .then(function (pg) {
          var vp = pg.getViewport({ scale: 1 }),
            v2 = pg.getViewport({ scale: px / Math.max(vp.width, vp.height) }),
            cv = document.createElement("canvas");
          cv.width = Math.round(v2.width);
          cv.height = Math.round(v2.height);
          return pg
            .render({ canvasContext: cv.getContext("2d"), viewport: v2 })
            .promise.then(function () {
              var url = cv.toDataURL("image/jpeg", 0.85);
              cv.width = cv.height = 0;
              zimg = { id: id, px: px, url: url };
              if (pages[cur] && pages[cur].id === id && zoom >= 1.3)
                $("#big").src = url;
              $("#ld").hidden = true;
            });
        })
        .catch(function () {
          $("#ld").hidden = true;
        });
    }, 250);
  }
  var mctx = document.createElement("canvas").getContext("2d");
  function tw(txt, fs) {
    mctx.font = fs + "px sans-serif";
    return mctx.measureText(txt).width;
  }
  function addSpan(frag, txt, x, y, fs, lh, ang, targetW) {
    var sp = document.createElement("span"),
      w0 = tw(txt, fs),
      sx = w0 > 0 && targetW > 0 ? targetW / w0 : 1;
    sp.textContent = txt;
    sp.style.cssText =
      "left:" +
      x.toFixed(2) +
      "px;top:" +
      y.toFixed(2) +
      "px;font:" +
      fs.toFixed(2) +
      "px/" +
      lh.toFixed(2) +
      "px sans-serif;transform:rotate(" +
      ang.toFixed(4) +
      "rad) scaleX(" +
      sx.toFixed(4) +
      ")";
    frag.appendChild(sp);
  }
  async function realLayer(p) {
    var pg = await sources[p.src].doc.getPage(p.num + 1),
      vp = pg.getViewport({ scale: 1 }),
      tc = await pg.getTextContent(),
      frag = document.createDocumentFragment(),
      any = false;
    tc.items.forEach(function (it) {
      if (it.str == null) return;
      if (!it.str.trim()) {
        if (it.hasEOL) frag.appendChild(document.createElement("br"));
        return;
      }
      any = true;
      var m = pdfjsLib.Util.transform(vp.transform, it.transform),
        fh = Math.hypot(m[2], m[3]) || 10,
        ang = Math.atan2(m[1], m[0]),
        asc = fh * 0.82;
      addSpan(
        frag,
        it.str,
        m[4] + asc * Math.sin(ang),
        m[5] - asc * Math.cos(ang),
        fh,
        fh,
        ang,
        (it.width || 0) * vp.scale,
      );
      if (it.hasEOL) frag.appendChild(document.createElement("br"));
    });
    return any ? frag : null;
  }
  function ocrLayer(p, r) {
    var frag = document.createDocumentFragment(),
      lines = [],
      cl = null;
    r.words.forEach(function (w) {
      var mid = (w.v0 + w.v1) / 2;
      if (cl && mid >= cl.v0 && mid <= cl.v1 && w.u0 >= cl.u1 - 0.02) {
        cl.t += " " + w.t;
        cl.u1 = Math.max(cl.u1, w.u1);
        cl.v0 = Math.min(cl.v0, w.v0);
        cl.v1 = Math.max(cl.v1, w.v1);
      } else {
        cl = { t: w.t, u0: w.u0, v0: w.v0, u1: w.u1, v1: w.v1 };
        lines.push(cl);
      }
    });
    lines.forEach(function (l) {
      var hgt = (l.v1 - l.v0) * p.h;
      if (hgt < 1) return;
      addSpan(
        frag,
        l.t,
        l.u0 * p.w,
        l.v0 * p.h,
        hgt * 0.85,
        hgt,
        0,
        (l.u1 - l.u0) * p.w,
      );
      frag.appendChild(document.createElement("br"));
    });
    return lines.length ? frag : null;
  }
  async function buildTL(p, t) {
    var k = pkey(p),
      s = sources[p.src],
      has = !!ocrRes[k],
      key = k + (has ? "o" : "t") + ":" + p.w,
      tl = $("#tl"),
      hint = $("#zhint");
    if (key === tlKey) return;
    tl.textContent = "";
    tlKey = "";
    var frag = null,
      kind = "";
    try {
      if (s.type === "pdf" && s.doc) {
        frag = await realLayer(p);
        if (frag) kind = "real";
      }
      if (!frag && has) {
        frag = ocrLayer(p, ocrRes[k]);
        if (frag) kind = "ocr";
      }
    } catch (_) {}
    if (t !== tok) return;
    if (frag) tl.appendChild(frag);
    tlKey = key;
    hint.textContent = kind
      ? "Drag over the page to select text, then copy."
      : scanInfo[k]
        ? "Scanned page. Run OCR to select its text."
        : s.type === "blank"
          ? ""
          : "No text on this page.";
  }
  function refreshTL() {
    if (view === "focus" && pages[cur]) buildTL(pages[cur], tok);
  }
  function renderFocus() {
    if (cur >= pages.length) cur = pages.length - 1;
    if (cur < 0) cur = 0;
    var s = $("#strip");
    s.innerHTML = "";
    pages.forEach(function (p, i) {
      var d = document.createElement("button");
      d.className = "st" + (i === cur ? " cur" : "") + (p.sel ? " sel" : "");
      d.dataset.i = i;
      d.dataset.id = p.id;
      d.draggable = true;
      d.setAttribute("aria-label", "Open page " + (i + 1));
      var f = fit(p, 92, 110);
      d.innerHTML =
        '<span class="badge">' +
        (i + 1) +
        '</span><img alt="" draggable="false" src="' +
        p.thumb +
        '" style="width:' +
        f.w.toFixed(1) +
        "px;height:" +
        f.h.toFixed(1) +
        "px;transform:translate(-50%,-50%) rotate(" +
        p.rot +
        'deg)">';
      s.appendChild(d);
    });
    var p = pages[cur],
      t = ++tok;
    $("#big").src = bestSrc(p);
    $("#big").alt = "Page " + (cur + 1) + " from " + p.label;
    fitBig(p);
    if (shownId !== p.id) {
      shownId = p.id;
      $("#stage").scrollLeft = 0;
      $("#stage").scrollTop = 0;
    }
    buildTL(p, t);
    sharpen();
    $("#fpos").textContent = "Page " + (cur + 1) + " of " + pages.length;
    $("#fprev").disabled = cur === 0;
    $("#fnext").disabled = cur === pages.length - 1;
    $("#fl").disabled = cur === 0;
    $("#fr").disabled = cur === pages.length - 1;
    $("#fsel").textContent = p.sel ? "Selected" : "Select";
    $("#fsel").setAttribute("aria-pressed", p.sel);
    var sr = sources[p.src];
    $("#ld").hidden = true;
    if (!p.big && sr.type === "pdf" && sr.doc) {
      $("#ld").hidden = false;
      sr.doc
        .getPage(p.num + 1)
        .then(function (pg) {
          var vp = pg.getViewport({ scale: 1 }),
            v2 = pg.getViewport({
              scale: 1400 / Math.max(vp.width, vp.height),
            }),
            cv = document.createElement("canvas");
          cv.width = Math.round(v2.width);
          cv.height = Math.round(v2.height);
          return pg
            .render({ canvasContext: cv.getContext("2d"), viewport: v2 })
            .promise.then(function () {
              p.big = cv.toDataURL("image/jpeg", 0.85);
              if (t === tok) $("#big").src = p.big;
              $("#ld").hidden = t !== tok ? $("#ld").hidden : true;
            });
        })
        .catch(function () {
          $("#ld").hidden = true;
        });
    }
  }
  $("#vgrid").onclick = function () {
    setView("grid");
  };
  $("#vfocus").onclick = function () {
    setView("focus");
  };
  $("#strip").addEventListener("click", function (e) {
    var b = e.target.closest(".st");
    if (b) {
      cur = +b.dataset.i;
      renderFocus();
    }
  });
  function applyRange() {
    var v = $("#range").value.replace(/\s+/g, ""),
      n = pages.length;
    if (!v) {
      toast("Type page numbers, like 1-3, 5, 8-10.", true);
      return;
    }
    var set = {},
      ok = true;
    v.split(",").forEach(function (t) {
      var lw = t.toLowerCase(),
        em = /^every(\d+)$/.exec(lw);
      if (lw === "odd" || lw === "even" || em) {
        var st = em ? Math.max(1, +em[1]) : 2;
        for (var q = 1; q <= n; q++)
          if (
            lw === "odd"
              ? q % 2 === 1
              : lw === "even"
                ? q % 2 === 0
                : q % st === 0
          )
            set[q] = 1;
        return;
      }
      var m = /^(\d+)(?:-(\d+))?$/.exec(t);
      if (!m) {
        ok = false;
        return;
      }
      var a = +m[1],
        b = m[2] ? +m[2] : a;
      if (a > b) {
        var x = a;
        a = b;
        b = x;
      }
      if (a < 1 || b > n) {
        ok = false;
        return;
      }
      for (var i = a; i <= b; i++) set[i] = 1;
    });
    if (!ok) {
      toast(
        "Use page numbers between 1 and " + n + ", like 1-3, 5, 8-10.",
        true,
      );
      return;
    }
    pages.forEach(function (p, i) {
      p.sel = !!set[i + 1];
    });
    render();
    var c = Object.keys(set).length;
    toast(
      c +
        (c === 1 ? " page" : " pages") +
        " selected. Save them, rotate them or remove them.",
    );
  }
  $("#rngbtn").onclick = applyRange;
  $("#range").addEventListener("keydown", function (e) {
    if (e.key === "Enter") applyRange();
  });
  $("#fl").onclick = function () {
    if (cur > 0) {
      move(cur, cur - 1);
      cur--;
      render();
    }
  };
  $("#fr").onclick = function () {
    if (cur < pages.length - 1) {
      move(cur, cur + 1);
      cur++;
      render();
    }
  };
  $("#strip").addEventListener("dragstart", function (e) {
    if (lastType === "touch") {
      e.preventDefault();
      return;
    }
    var b = e.target.closest(".st");
    if (!b) return;
    dragId = b.dataset.id;
    b.style.opacity = 0.35;
    e.dataTransfer.effectAllowed = "move";
    try {
      e.dataTransfer.setData("text/plain", dragId);
    } catch (_) {}
  });
  $("#strip").addEventListener("dragover", function (e) {
    if (dragId != null) e.preventDefault();
  });
  $("#strip").addEventListener("drop", function (e) {
    if (dragId == null) return;
    e.preventDefault();
    var b = e.target.closest(".st");
    if (b) {
      var cp = pages[cur];
      move(idx(dragId), idx(b.dataset.id));
      cur = pages.indexOf(cp);
      render();
    }
    dragId = null;
  });
  $("#strip").addEventListener("dragend", function () {
    dragId = null;
    render();
  });
  var lp = null,
    lastType = "mouse",
    lpSuppress = 0;
  document.addEventListener(
    "pointerdown",
    function (e) {
      lastType = e.pointerType;
    },
    true,
  );
  function clearTargets() {
    document.querySelectorAll(".target").forEach(function (x) {
      x.classList.remove("target");
    });
  }
  function lpOver(x, y) {
    var el = document.elementFromPoint(x, y),
      t = el && el.closest(lp.sel);
    clearTargets();
    lp.over = t && t.dataset.id != lp.id ? t : null;
    if (lp.over) lp.over.classList.add("target");
  }
  function lpEnd(commit) {
    if (!lp) return;
    var L = lp;
    lp = null;
    clearTimeout(L.t);
    clearInterval(L.iv);
    if (L.ghost) L.ghost.remove();
    if (L.el) L.el.style.opacity = "";
    clearTargets();
    if (!L.active) return;
    lpSuppress = Date.now();
    if (!commit || !L.over) return;
    var from = idx(L.id),
      to = idx(L.over.dataset.id);
    if (from < 0 || to < 0) return;
    if (L.sel === ".st") {
      var cp = pages[cur];
      move(from, to);
      cur = pages.indexOf(cp);
      render();
    } else move(from, to);
  }
  function lpPick() {
    if (!lp) return;
    lp.active = true;
    var r = lp.el.getBoundingClientRect(),
      g = lp.el.cloneNode(true);
    g.style.cssText =
      "position:fixed;left:" +
      r.left +
      "px;top:" +
      r.top +
      "px;width:" +
      r.width +
      "px;height:" +
      r.height +
      "px;opacity:.88;pointer-events:none;z-index:40;transform:scale(1.05);box-shadow:0 12px 32px rgba(0,0,0,.35)";
    document.body.appendChild(g);
    lp.ghost = g;
    lp.dx = lp.x - r.left;
    lp.dy = lp.y - r.top;
    lp.el.style.opacity = 0.35;
    try {
      if (navigator.vibrate) navigator.vibrate(15);
    } catch (_) {}
    lp.iv = setInterval(function () {
      if (!lp || !lp.active) return;
      var x = lp.cx,
        y = lp.cy,
        s = $("#strip");
      if (y < 90) window.scrollBy(0, -14);
      else if (y > window.innerHeight - 90) window.scrollBy(0, 14);
      if (lp.sel === ".st") {
        var b = s.getBoundingClientRect();
        if (window.innerWidth <= 700) {
          if (x < b.left + 50) s.scrollLeft -= 14;
          else if (x > b.right - 50) s.scrollLeft += 14;
        } else if (y < b.top + 50) s.scrollTop -= 14;
        else if (y > b.bottom - 50) s.scrollTop += 14;
      }
    }, 30);
  }
  function lpStart(e, sel) {
    if (e.pointerType !== "touch" || lp) return;
    var el = e.target.closest(sel);
    if (!el || e.target.closest("button[data-a]")) return;
    lp = {
      el: el,
      sel: sel,
      id: el.dataset.id,
      x: e.clientX,
      y: e.clientY,
      cx: e.clientX,
      cy: e.clientY,
      pid: e.pointerId,
      active: false,
      over: null,
    };
    lp.t = setTimeout(lpPick, 450);
  }
  $("#grid").addEventListener("pointerdown", function (e) {
    lpStart(e, ".card");
  });
  $("#strip").addEventListener("pointerdown", function (e) {
    lpStart(e, ".st");
  });
  document.addEventListener("pointermove", function (e) {
    if (!lp || e.pointerId !== lp.pid) return;
    lp.cx = e.clientX;
    lp.cy = e.clientY;
    if (!lp.active) {
      if (Math.hypot(e.clientX - lp.x, e.clientY - lp.y) > 10) lpEnd(false);
      return;
    }
    lp.ghost.style.left = e.clientX - lp.dx + "px";
    lp.ghost.style.top = e.clientY - lp.dy + "px";
    lpOver(e.clientX, e.clientY);
  });
  document.addEventListener("pointerup", function (e) {
    if (!lp || e.pointerId !== lp.pid) return;
    if (lp.active) lpOver(e.clientX, e.clientY);
    lpEnd(true);
  });
  document.addEventListener("pointercancel", function () {
    lpEnd(false);
  });
  document.addEventListener(
    "touchmove",
    function (e) {
      if (lp && lp.active && e.cancelable) e.preventDefault();
    },
    { passive: false },
  );
  document.addEventListener("contextmenu", function (e) {
    if (lp) e.preventDefault();
  });
  document.addEventListener(
    "click",
    function (e) {
      if (Date.now() - lpSuppress < 400) {
        e.preventDefault();
        e.stopPropagation();
      }
    },
    true,
  );
  $("#fprev").onclick = function () {
    if (cur > 0) {
      cur--;
      renderFocus();
    }
  };
  $("#fnext").onclick = function () {
    if (cur < pages.length - 1) {
      cur++;
      renderFocus();
    }
  };
  $("#frot").onclick = function () {
    snap();
    pages[cur].rot = (pages[cur].rot + 90) % 360;
    render();
  };
  $("#fsel").onclick = function () {
    pages[cur].sel = !pages[cur].sel;
    render();
  };
  $("#pick").addEventListener("click", function () {
    insAt = -1;
  });
  $("#add").addEventListener("click", function () {
    insAt = -1;
  });
  $("#rev").onclick = function () {
    snap();
    pages.reverse();
    render();
    toast("Order reversed.");
  };
  $("#addafter").onclick = function () {
    var last = -1;
    pages.forEach(function (p, i) {
      if (p.sel) last = i;
    });
    if (last < 0) return;
    insAt = last + 1;
    task = null;
    fi.accept = ALL;
    fi.click();
  };
  document.addEventListener("dragstart", function (e) {
    if (e.target && e.target.tagName === "IMG") e.preventDefault();
  });
  $("#fdup").onclick = function () {
    snap();
    dupAt(cur);
    cur++;
    render();
  };
  $("#fblank").onclick = function () {
    snap();
    pages.splice(cur + 1, 0, blankPage());
    cur++;
    render();
  };
  $("#fdel").onclick = function () {
    snap();
    pages.splice(cur, 1);
    render();
    toast("Page removed. Press Ctrl+Z to undo.");
  };
  $("#grid").addEventListener("dblclick", function (e) {
    var c = e.target.closest(".card");
    if (!c || e.target.closest("button")) return;
    cur = idx(c.dataset.id);
    setView("focus");
  });
  document.addEventListener("keydown", function (e) {
    if (view !== "focus" || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName))
      return;
    if (e.key === "ArrowLeft" && cur > 0) {
      cur--;
      renderFocus();
    } else if (e.key === "ArrowRight" && cur < pages.length - 1) {
      cur++;
      renderFocus();
    } else if (!(e.ctrlKey || e.metaKey) && (e.key === "+" || e.key === "=")) {
      setZoom(zoom * 1.25);
    } else if (!(e.ctrlKey || e.metaKey) && (e.key === "-" || e.key === "_")) {
      setZoom(zoom / 1.25);
    } else if (!(e.ctrlKey || e.metaKey) && e.key === "0") {
      setZoom(1);
    }
  });
  window.addEventListener("resize", function () {
    if (view === "focus" && pages[cur]) fitBig(pages[cur]);
  });
  var overStage = false;
  $("#stage").addEventListener("mouseenter", function () {
    overStage = true;
  });
  $("#stage").addEventListener("mouseleave", function () {
    overStage = false;
  });
  document.addEventListener("keydown", function (e) {
    if (
      view !== "focus" ||
      !(e.ctrlKey || e.metaKey) ||
      e.key.toLowerCase() !== "a" ||
      /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)
    )
      return;
    var tl = $("#tl"),
      sel = window.getSelection(),
      inside =
        overStage ||
        (sel.anchorNode && tl.contains(sel.anchorNode)) ||
        $("#stage").contains(document.activeElement);
    if (!inside) return;
    e.preventDefault();
    var r = document.createRange();
    r.selectNodeContents(tl);
    sel.removeAllRanges();
    sel.addRange(r);
  });
  $("#zin").onclick = function () {
    setZoom(zoom * 1.25);
  };
  $("#zout").onclick = function () {
    setZoom(zoom / 1.25);
  };
  $("#zfit").onclick = function () {
    setZoom(1);
  };
  $("#stage").addEventListener(
    "wheel",
    function (e) {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      setZoom(zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1));
    },
    { passive: false },
  );
  $("#selall").onclick = function () {
    var all = pages.every(function (p) {
      return p.sel;
    });
    pages.forEach(function (p) {
      p.sel = !all;
    });
    render();
  };
  $("#rotsel").onclick = function () {
    snap();
    pages.forEach(function (p) {
      if (p.sel) p.rot = (p.rot + 90) % 360;
    });
    render();
  };
  $("#delsel").onclick = function () {
    var n = pages.filter(function (p) {
      return p.sel;
    }).length;
    snap();
    pages = pages.filter(function (p) {
      return !p.sel;
    });
    render();
    toast(
      n + (n === 1 ? " page" : " pages") + " removed. Press Ctrl+Z to undo.",
    );
  };
  $("#undo").onclick = undoAct;
  $("#redo").onclick = redoAct;

  var fi = $("#file");
  var ALL = "application/pdf,image/jpeg,image/png",
    task = null;
  $("#pick").onclick = $("#add").onclick = function () {
    task = null;
    fi.accept = ALL;
    fi.click();
  };
  fi.onchange = function () {
    addFiles(fi.files).then(function () {
      insAt = -1;
    });
    fi.value = "";
    fi.accept = ALL;
  };
  var TASKS = {
    merge: {
      tip: "Add your files in the order you want, drag pages to adjust, then Save PDF.",
    },
    split: {
      tip: "Type the pages you want, like 1-3, 5, 8-10, press Select, then Save PDF to keep only those.",
      focus: "#range",
    },
    compress: {
      tip: "Compression is on (Balanced). Save PDF to get the smaller file. Change the level under Options.",
      cmp: "bal",
    },
    reorder: {
      tip: "Drag pages to reorder them in Grid view. Page view has Move earlier and Move later.",
      view: "grid",
    },
    photos: {
      tip: "Each photo becomes a page. Choose the page size under Options.",
      accept: "image/jpeg,image/png",
    },
    images: {
      tip: "Saving as PNG. Pick pages to save only those, or save them all. Many pages download as one ZIP. Switch to JPG or High resolution under Options.",
      fmt: "png",
    },
  };
  function showTip() {
    var t = task && TASKS[task],
      el = $("#tip");
    task = null;
    if (!t) {
      return;
    }
    el.firstElementChild.textContent = t.tip;
    el.hidden = false;
    if (t.cmp) $("#cmp").value = t.cmp;
    if (t.fmt) {
      $("#fmt").value = t.fmt;
      syncOpts();
    }
    if (t.focus) $(t.focus).focus();
    if (t.view) {
      view = t.view;
      $("#grid").hidden = view !== "grid";
      $("#focus").hidden = view !== "focus";
      $("#vgrid").setAttribute("aria-pressed", view === "grid");
      $("#vfocus").setAttribute("aria-pressed", view === "focus");
    }
  }
  document.querySelectorAll("[data-task]").forEach(function (b) {
    b.onclick = function () {
      task = b.dataset.task;
      fi.accept = TASKS[task].accept || ALL;
      fi.click();
    };
  });
  function askPassword(name, wrong) {
    return new Promise(function (res) {
      var m = $("#pw");
      $("#pwname").textContent = name;
      $("#pwerr").hidden = !wrong;
      $("#pwin").value = "";
      m.hidden = false;
      $("#pwin").focus();
      function fin(v) {
        m.hidden = true;
        res(v);
      }
      $("#pwok").onclick = function () {
        fin($("#pwin").value);
      };
      $("#pwno").onclick = function () {
        fin(null);
      };
      $("#pwin").onkeydown = function (e) {
        if (e.key === "Enter") fin($("#pwin").value);
        else if (e.key === "Escape") fin(null);
      };
    });
  }
  function showHelp(on) {
    var has = pages.length > 0;
    $("#helpview").hidden = !on;
    $("#drop").hidden = on || has;
    $("#work").hidden = on || !has;
    $("#dock").hidden = on || !has;
    $("#helpbtn").textContent = on ? "Back" : "Help";
    window.scrollTo(0, 0);
  }
  var THEMES = ["auto", "light", "dark"];
  function setTheme(t, save) {
    var r = document.documentElement;
    if (t === "auto") r.removeAttribute("data-theme");
    else r.setAttribute("data-theme", t);
    $("#themebtn").textContent =
      "Theme: " + t.charAt(0).toUpperCase() + t.slice(1);
    if (save)
      try {
        if (t === "auto") localStorage.removeItem("pahina-theme");
        else localStorage.setItem("pahina-theme", t);
      } catch (_) {}
  }
  (function () {
    var t = "auto";
    try {
      t = localStorage.getItem("pahina-theme") || "auto";
    } catch (_) {}
    setTheme(THEMES.indexOf(t) > -1 ? t : "auto", false);
  })();
  $("#themebtn").onclick = function () {
    var r = document.documentElement.getAttribute("data-theme") || "auto";
    setTheme(THEMES[(THEMES.indexOf(r) + 1) % 3], true);
  };
  $("#helpbtn").onclick = function () {
    showHelp($("#helpview").hidden);
  };
  $("#tipx").onclick = function () {
    $("#tip").hidden = true;
  };
  document.addEventListener("keydown", function (e) {
    if (
      /INPUT|SELECT|TEXTAREA/.test(e.target.tagName) ||
      !(e.ctrlKey || e.metaKey)
    )
      return;
    var k = e.key.toLowerCase();
    if (k === "z" && !e.shiftKey) {
      e.preventDefault();
      undoAct();
    } else if (k === "y" || (k === "z" && e.shiftKey)) {
      e.preventDefault();
      redoAct();
    }
  });
  var dz = document.body;
  dz.addEventListener("dragover", function (e) {
    if (dragId != null) return;
    if (
      e.dataTransfer &&
      Array.prototype.indexOf.call(e.dataTransfer.types, "Files") > -1
    ) {
      e.preventDefault();
      $("#drop").classList.add("over");
    }
  });
  dz.addEventListener("dragleave", function (e) {
    if (!e.relatedTarget) $("#drop").classList.remove("over");
  });
  dz.addEventListener("drop", function (e) {
    if (dragId != null) return;
    if (e.dataTransfer && e.dataTransfer.files.length) {
      e.preventDefault();
      $("#drop").classList.remove("over");
      addFiles(e.dataTransfer.files);
    }
  });

  async function shrink(doc, q, maxDim) {
    var L = PDFLib,
      ctx = doc.context,
      N = L.PDFName.of,
      count = 0,
      items = ctx.enumerateIndirectObjects();
    for (var it of items) {
      var ref = it[0],
        o = it[1];
      try {
        if (!(o instanceof L.PDFRawStream)) continue;
        var d = o.dict;
        if (
          d.get(N("Subtype")) !== N("Image") ||
          d.get(N("Filter")) !== N("DCTDecode")
        )
          continue;
        if (d.has(N("ImageMask")) || d.has(N("Mask")) || d.has(N("Decode")))
          continue;
        var bytes = o.contents,
          bmp = await createImageBitmap(
            new Blob([bytes], { type: "image/jpeg" }),
          );
        var k = Math.min(1, maxDim / Math.max(bmp.width, bmp.height)),
          w = Math.max(1, Math.round(bmp.width * k)),
          h = Math.max(1, Math.round(bmp.height * k));
        var cv = document.createElement("canvas");
        cv.width = w;
        cv.height = h;
        var g = cv.getContext("2d");
        g.fillStyle = "#fff";
        g.fillRect(0, 0, w, h);
        g.drawImage(bmp, 0, 0, w, h);
        var blob = await new Promise(function (r) {
          cv.toBlob(r, "image/jpeg", q);
        });
        if (!blob) continue;
        var nb = new Uint8Array(await blob.arrayBuffer());
        if (nb.length >= bytes.length) continue;
        var nd = ctx.obj({
          Type: "XObject",
          Subtype: "Image",
          Width: w,
          Height: h,
          ColorSpace: "DeviceRGB",
          BitsPerComponent: 8,
          Filter: "DCTDecode",
        });
        if (d.has(N("SMask"))) nd.set(N("SMask"), d.get(N("SMask")));
        ctx.assign(ref, L.PDFRawStream.of(nd, nb));
        count++;
      } catch (_) {}
    }
    return count;
  }
  var CRCT = (function () {
    var t = [];
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();
  function crc32(b) {
    var c = 0xffffffff;
    for (var i = 0; i < b.length; i++) c = CRCT[(c ^ b[i]) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }
  function makeZip(files) {
    var enc = new TextEncoder(),
      parts = [],
      cd = [],
      off = 0;
    files.forEach(function (f) {
      var nm = enc.encode(f.name),
        crc = crc32(f.data),
        sz = f.data.length;
      var h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true);
      h.setUint16(4, 20, true);
      h.setUint16(6, 0x0800, true);
      h.setUint16(12, 0x21, true);
      h.setUint32(14, crc, true);
      h.setUint32(18, sz, true);
      h.setUint32(22, sz, true);
      h.setUint16(26, nm.length, true);
      parts.push(new Uint8Array(h.buffer), nm, f.data);
      var c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true);
      c.setUint16(4, 20, true);
      c.setUint16(6, 20, true);
      c.setUint16(8, 0x0800, true);
      c.setUint16(14, 0x21, true);
      c.setUint32(16, crc, true);
      c.setUint32(20, sz, true);
      c.setUint32(24, sz, true);
      c.setUint16(28, nm.length, true);
      c.setUint32(42, off, true);
      cd.push(new Uint8Array(c.buffer), nm);
      off += 30 + nm.length + sz;
    });
    var cdl = cd.reduce(function (a, b) {
        return a + b.length;
      }, 0),
      e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true);
    e.setUint16(8, files.length, true);
    e.setUint16(10, files.length, true);
    e.setUint32(12, cdl, true);
    e.setUint32(16, off, true);
    return new Blob(parts.concat(cd, [new Uint8Array(e.buffer)]), {
      type: "application/zip",
    });
  }
  function baseName() {
    return ($("#name").value || "pahina-output")
      .replace(/[\\/:*?"<>|]+/g, "-")
      .replace(/\.(pdf|zip|png|jpe?g)$/i, "");
  }
  function download(blob, name) {
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () {
      URL.revokeObjectURL(a.href);
    }, 60000);
  }
  async function pageCanvas(p, dpi, cap) {
    var s = sources[p.src],
      cv = document.createElement("canvas"),
      g;
    if (s.type === "blank") {
      var kb = Math.min(dpi / 72, cap / 841.89),
        bw = Math.round(595.28 * kb),
        bh = Math.round(841.89 * kb),
        sw0 = p.rot % 180 !== 0;
      cv.width = sw0 ? bh : bw;
      cv.height = sw0 ? bw : bh;
      g = cv.getContext("2d");
      g.fillStyle = "#fff";
      g.fillRect(0, 0, cv.width, cv.height);
    } else if (s.type === "pdf") {
      var pg = await s.doc.getPage(p.num + 1),
        rot = ((((pg.rotate || 0) + p.rot) % 360) + 360) % 360;
      var v1 = pg.getViewport({ scale: 1, rotation: rot }),
        sc = Math.min(dpi / 72, cap / Math.max(v1.width, v1.height)),
        vp = pg.getViewport({ scale: sc, rotation: rot });
      cv.width = Math.max(1, Math.round(vp.width));
      cv.height = Math.max(1, Math.round(vp.height));
      g = cv.getContext("2d");
      g.fillStyle = "#fff";
      g.fillRect(0, 0, cv.width, cv.height);
      await pg.render({ canvasContext: g, viewport: vp }).promise;
    } else {
      var bmp = await createImageBitmap(new Blob([s.bytes], { type: s.mime })),
        k = Math.min(1, cap / Math.max(bmp.width, bmp.height)),
        w = Math.max(1, Math.round(bmp.width * k)),
        h = Math.max(1, Math.round(bmp.height * k)),
        sw = p.rot % 180 !== 0;
      cv.width = sw ? h : w;
      cv.height = sw ? w : h;
      g = cv.getContext("2d");
      g.fillStyle = "#fff";
      g.fillRect(0, 0, cv.width, cv.height);
      g.translate(cv.width / 2, cv.height / 2);
      g.rotate((p.rot * Math.PI) / 180);
      g.drawImage(bmp, -w / 2, -h / 2, w, h);
    }
    return cv;
  }
  async function saveImages(list, btn) {
    var f = $("#fmt").value,
      ext = f === "jpg" ? "jpg" : "png",
      mime = f === "jpg" ? "image/jpeg" : "image/png",
      hi = $("#iq").value === "high",
      dpi = hi ? 300 : 150,
      cap = hi ? 6000 : 3000;
    var base = baseName(),
      files = [],
      digits = String(list.length).length,
      old = btn.textContent;
    btn.disabled = true;
    try {
      for (var i = 0; i < list.length; i++) {
        btn.textContent = "Page " + (i + 1) + " of " + list.length + "…";
        var cv = await pageCanvas(list[i], dpi, cap);
        var blob = await new Promise(function (r) {
          cv.toBlob(r, mime, hi ? 0.95 : 0.9);
        });
        cv.width = cv.height = 0;
        if (!blob) throw new Error("empty image");
        var num = String(i + 1);
        while (num.length < digits) num = "0" + num;
        files.push({
          name:
            list.length === 1 ? base + "." + ext : base + "-" + num + "." + ext,
          data: new Uint8Array(await blob.arrayBuffer()),
        });
      }
      var name;
      if (files.length === 1) {
        name = files[0].name;
        download(new Blob([files[0].data], { type: mime }), name);
      } else {
        name = base + ".zip";
        download(makeZip(files), name);
      }
      toast(
        "Saved " +
          files.length +
          (files.length === 1 ? " image" : " images") +
          " as " +
          name +
          ".",
      );
    } catch (e) {
      toast(
        "Couldn’t make the images. The page may be too large for this device’s memory. Try Standard quality.",
        true,
      );
    }
    btn.disabled = false;
    btn.textContent = old;
  }
  var scanInfo = {},
    ocrRes = {},
    ocr = { run: false, cancel: false, done: 0, msg: "", p: null },
    ocrDismiss = false;
  function pkey(p) {
    return p.src + ":" + p.num;
  }
  function pendingKeys() {
    var seen = {},
      out = [];
    pages.forEach(function (p) {
      var k = pkey(p);
      if (scanInfo[k] && !ocrRes[k] && !seen[k]) {
        seen[k] = 1;
        out.push(k);
      }
    });
    return out;
  }
  async function checkScans() {
    ocrDismiss = false;
    for (var p of pages.slice()) {
      var k = pkey(p);
      if (k in scanInfo) continue;
      var s = sources[p.src];
      if (s.type === "img") scanInfo[k] = true;
      else if (s.type === "pdf" && s.doc) {
        if (s.enc) scanInfo[k] = true;
        else {
          try {
            var tc = await (await s.doc.getPage(p.num + 1)).getTextContent();
            scanInfo[k] = !tc.items.some(function (i) {
              return i.str && i.str.trim();
            });
          } catch (_) {
            scanInfo[k] = false;
          }
        }
      } else scanInfo[k] = false;
    }
    ocrBanner();
  }
  function ocrBanner() {
    var b = $("#ocrbar"),
      n = pendingKeys().length,
      idle = !ocr.run;
    if (!ocr.run && (!n || ocrDismiss)) {
      b.hidden = true;
      return;
    }
    b.hidden = false;
    $("#ocrmsg").textContent = ocr.run
      ? ocr.msg ||
        (ocr.cancel
          ? "Stopping…"
          : "Reading page " +
            (ocr.done + 1) +
            " of " +
            (ocr.done + Math.max(n, 1)) +
            "…")
      : n +
        (n === 1 ? " page looks" : " pages look") +
        " scanned. Make " +
        (n === 1 ? "it" : "them") +
        " searchable?";
    $("#ocrlang").hidden = $("#ocrgo").hidden = $("#ocrno").hidden = !idle;
    $("#ocrcancel").hidden = idle;
  }
  var TESS_SRI = "sha384-GJqSu7vueQ9qN0E9yLPb3Wtpd7OrgK8KmYzC8T1IysG1bcvxvIO4qtYR/D3A991F";
  function loadTess() {
    return window.Tesseract
      ? Promise.resolve()
      : new Promise(function (res, rej) {
          var s = document.createElement("script");
          s.src =
            "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js";
          if (TESS_SRI) {
            s.integrity = TESS_SRI;
            s.crossOrigin = "anonymous";
          }
          s.onload = res;
          s.onerror = function () {
            rej(new Error("load"));
          };
          document.head.appendChild(s);
        });
  }
  function guessLang(t) {
    var en = {},
      fl = {},
      e = 0,
      f = 0;
    "the and of to is in for that with are this be it on as at by"
      .split(" ")
      .forEach(function (x) {
        en[x] = 1;
      });
    "ang ng mga sa ay na at ito para po si ni kay hindi ay ko mo namin natin nila"
      .split(" ")
      .forEach(function (x) {
        fl[x] = 1;
      });
    (t.toLowerCase().match(/[a-zñ]+/g) || []).forEach(function (x) {
      if (en[x]) e++;
      if (fl[x]) f++;
    });
    if (e + f < 8) return null;
    return e / (e + f) >= 0.8 ? "eng" : f / (e + f) >= 0.8 ? "fil" : null;
  }
  function startOcr() {
    ocr.run = true;
    ocr.cancel = false;
    ocr.done = 0;
    ocr.msg = "Loading OCR and language data (first time only)…";
    ocrBanner();
    ocr.p = (async function () {
      var w;
      try {
        await loadTess();
        var lv = $("#ocrlang").value,
          auto = lv === "auto";
        w = await Tesseract.createWorker(
          (auto ? "eng+fil" : lv).split("+"),
          1,
          {},
        );
        ocr.msg = "";
        while (!ocr.cancel) {
          var keys = pendingKeys();
          if (!keys.length) break;
          var k = keys[0],
            p = pages.find(function (x) {
              return pkey(x) === k;
            });
          ocrBanner();
          var cv = await pageCanvas(
              { src: p.src, num: p.num, rot: 0 },
              200,
              2600,
            ),
            W = cv.width,
            H = cv.height;
          var r = await w.recognize(cv, {}, { blocks: true, text: true }),
            d = r.data;
          var ws =
            d.words ||
            (d.blocks || []).reduce(function (a, b) {
              return a.concat(
                (b.paragraphs || []).reduce(function (a2, pa) {
                  return a2.concat(
                    (pa.lines || []).reduce(function (a3, l) {
                      return a3.concat(l.words || []);
                    }, []),
                  );
                }, []),
              );
            }, []);
          ocrRes[k] = {
            text: d.text || "",
            words: ws
              .map(function (x) {
                return {
                  t: String(x.text || "")
                    .replace(/[^\x20-\x7E\u00A1-\u00FF]/g, "")
                    .trim(),
                  u0: x.bbox.x0 / W,
                  v0: x.bbox.y0 / H,
                  u1: x.bbox.x1 / W,
                  v1: x.bbox.y1 / H,
                };
              })
              .filter(function (x) {
                return x.t;
              }),
          };
          cv.width = cv.height = 0;
          ocr.done++;
          ocrBanner();
          refreshTL();
          if (auto) {
            auto = false;
            var pick = guessLang(d.text || "");
            if (pick) {
              await w.terminate();
              w = await Tesseract.createWorker([pick], 1, {});
            }
          }
        }
      } catch (e) {
        toast("OCR stopped. Check your connection and try again.", true);
      } finally {
        if (w) {
          try {
            await w.terminate();
          } catch (_) {}
        }
        var fin = !ocr.cancel && !pendingKeys().length;
        ocr.run = false;
        ocr.msg = "";
        ocrBanner();
        if (fin)
          toast("Scanned pages are now searchable. Save to keep the text.");
      }
    })();
  }
  var textCache = {};
  async function pageText(p) {
    var k = pkey(p);
    if (ocrRes[k]) return ocrRes[k].text;
    if (k in textCache) return textCache[k];
    var s = sources[p.src],
      t = "";
    if (s.type === "pdf" && s.doc) {
      try {
        t = (await (await s.doc.getPage(p.num + 1)).getTextContent()).items
          .map(function (i) {
            return i.str;
          })
          .join(" ");
      } catch (_) {}
    }
    return (textCache[k] = t);
  }
  async function findText() {
    var q = $("#find").value.trim().toLowerCase();
    if (!q) {
      toast("Type a word or phrase to find.", true);
      return;
    }
    var hits = 0,
      skipped = 0;
    for (var p of pages) {
      var k = pkey(p),
        t = (await pageText(p)).toLowerCase();
      p.sel = t.indexOf(q) > -1;
      if (p.sel) hits++;
      else if (scanInfo[k] && !ocrRes[k]) skipped++;
    }
    render();
    toast(
      hits +
        (hits === 1 ? " page matches" : " pages match") +
        ". They are selected." +
        (skipped
          ? " " +
            skipped +
            " scanned " +
            (skipped === 1 ? "page wasn’t" : "pages weren’t") +
            " searched. Run OCR first."
          : ""),
      !hits && !skipped ? true : false,
    );
  }
  $("#findbtn").onclick = findText;
  $("#find").addEventListener("keydown", function (e) {
    if (e.key === "Enter") findText();
  });
  $("#ocrgo").onclick = startOcr;
  $("#ocrno").onclick = function () {
    ocrDismiss = true;
    ocrBanner();
  };
  $("#ocrcancel").onclick = function () {
    ocr.cancel = true;
    ocrBanner();
  };
  function waitOcr() {
    if (!ocr.run) return Promise.resolve();
    return new Promise(function (res) {
      var m = $("#ocrq");
      $("#ocrqn").textContent = pendingKeys().length;
      m.hidden = false;
      $("#ocrwait").onclick = function () {
        m.hidden = true;
        ocr.p.then(res, res);
      };
      $("#ocrnow").onclick = function () {
        m.hidden = true;
        res();
      };
    });
  }
  function mapPt(u, v, W, H, r0, bx) {
    if (bx) return [bx.x + u * bx.w, bx.y + (1 - v) * bx.h];
    if (r0 === 90) return [v * W, u * H];
    if (r0 === 180) return [(1 - u) * W, v * H];
    if (r0 === 270) return [(1 - v) * W, (1 - u) * H];
    return [u * W, (1 - v) * H];
  }
  async function drawOcr(out, page, p, W, H, r0, bx) {
    var r = ocrRes[pkey(p)];
    if (!r || !r.words.length) return;
    var L = PDFLib;
    if (!out.__f) out.__f = await out.embedFont(L.StandardFonts.Helvetica);
    var odd = !bx && r0 % 180 !== 0,
      dW = bx ? bx.w : odd ? H : W,
      dH = bx ? bx.h : odd ? W : H;
    r.words.forEach(function (w) {
      var pt = mapPt(w.u0, w.v1, W, H, r0, bx),
        tw = out.__f.widthOfTextAtSize(w.t, 1);
      if (!tw) return;
      var size = Math.max(
        1,
        Math.min((w.v1 - w.v0) * dH, ((w.u1 - w.u0) * dW) / tw),
      );
      page.drawText(w.t, {
        x: pt[0],
        y: pt[1],
        size: size,
        font: out.__f,
        opacity: 0,
        rotate: L.degrees(r0),
      });
    });
  }
  async function layout(src) {
    var L = PDFLib,
      n = +$("#persheet").value,
      sz = $("#psize").value,
      out = await L.PDFDocument.create(),
      sp = src.getPages(),
      emb = await out.embedPages(sp),
      S = { a4: [595.28, 841.89], letter: [612, 792], long: [612, 936] }[
        sz
      ] || [595.28, 841.89];
    function rotOf(i) {
      return (((sp[i].getRotation().angle || 0) % 360) + 360) % 360;
    }
    function put2(sheet, i, X, Y, bw, bh) {
      var e = emb[i],
        rot = rotOf(i),
        odd = rot % 180 !== 0,
        dw = odd ? e.height : e.width,
        dh = odd ? e.width : e.height,
        k = Math.min(bw / dw, bh / dh),
        ox = X,
        oy = Y;
      if (rot === 90) oy = Y + e.width * k;
      else if (rot === 180) {
        ox = X + e.width * k;
        oy = Y + e.height * k;
      } else if (rot === 270) ox = X + e.height * k;
      ox += (bw - dw * k) / 2;
      oy += (bh - dh * k) / 2;
      sheet.drawPage(e, {
        x: ox,
        y: oy,
        xScale: k,
        yScale: k,
        rotate: L.degrees(-rot),
      });
    }
    if (n === 1) {
      for (var i = 0; i < sp.length; i++) {
        var odd = rotOf(i) % 180 !== 0,
          dw = odd ? emb[i].height : emb[i].width,
          dh = odd ? emb[i].width : emb[i].height,
          W = dw,
          H = dh;
        if (sz !== "keep") {
          W = dw > dh ? S[1] : S[0];
          H = dw > dh ? S[0] : S[1];
        }
        put2(out.addPage([W, H]), i, 0, 0, W, H);
      }
    } else {
      var W2 = n === 2 ? S[1] : S[0],
        H2 = n === 2 ? S[0] : S[1],
        m = 18,
        bw = (W2 - 3 * m) / 2,
        bh = n === 2 ? H2 - 2 * m : (H2 - 3 * m) / 2;
      for (var s = 0; s < sp.length; s += n) {
        var sh = out.addPage([W2, H2]);
        for (var j = 0; j < n && s + j < sp.length; j++) {
          var c = j % 2,
            r = Math.floor(j / 2);
          put2(
            sh,
            s + j,
            m + (bw + m) * c,
            n === 2 ? m : H2 - m - bh - (bh + m) * r,
            bw,
            bh,
          );
        }
      }
    }
    return out;
  }
  async function buildPdf(list, cache) {
    var L = PDFLib,
      out = await L.PDFDocument.create(),
      lk = 0,
      ns = 0,
      missed = 0;
    for (var p of list) {
      var s = sources[p.src],
        pg;
      if (s.type === "blank") {
        out.addPage([595.28, 841.89]).setRotation(L.degrees(p.rot));
      } else if (s.type === "pdf") {
        if (!cache[p.src])
          cache[p.src] = await L.PDFDocument.load(s.bytes, {
            ignoreEncryption: true,
          });
        if (cache[p.src].isEncrypted && s.doc) {
          var pj = await s.doc.getPage(p.num + 1),
            vp = pj.getViewport({ scale: 1 }),
            v2 = pj.getViewport({
              scale: Math.min(2.2, 2600 / Math.max(vp.width, vp.height)),
            }),
            c2 = document.createElement("canvas");
          c2.width = Math.round(v2.width);
          c2.height = Math.round(v2.height);
          await pj.render({ canvasContext: c2.getContext("2d"), viewport: v2 })
            .promise;
          var jb = await new Promise(function (r) {
            c2.toBlob(r, "image/jpeg", 0.85);
          });
          var jm = await out.embedJpg(new Uint8Array(await jb.arrayBuffer()));
          var np = out.addPage([vp.width, vp.height]);
          np.drawImage(jm, { x: 0, y: 0, width: vp.width, height: vp.height });
          np.setRotation(L.degrees(p.rot));
          lk++;
          await drawOcr(out, np, p, vp.width, vp.height, 0, null);
        } else {
          var cp = (await out.copyPages(cache[p.src], [p.num]))[0],
            r0 = (((cp.getRotation().angle || 0) % 360) + 360) % 360;
          cp.setRotation(
            L.degrees(((cp.getRotation().angle || 0) + p.rot) % 360),
          );
          out.addPage(cp);
          await drawOcr(out, cp, p, cp.getWidth(), cp.getHeight(), r0, null);
        }
      } else {
        var im =
          s.mime === "image/png"
            ? await out.embedPng(s.bytes)
            : await out.embedJpg(s.bytes);
        var land = im.width > im.height,
          v = $("#size").value,
          sz = { a4: [595.28, 841.89], letter: [612, 792], long: [612, 936] }[
            v
          ],
          W,
          H;
        if (sz) {
          W = land ? sz[1] : sz[0];
          H = land ? sz[0] : sz[1];
        } else {
          var k0 = 841.89 / Math.max(im.width, im.height);
          W = im.width * k0;
          H = im.height * k0;
        }
        var k = Math.min(W / im.width, H / im.height),
          w = im.width * k,
          h = im.height * k;
        pg = out.addPage([W, H]);
        pg.drawImage(im, {
          x: (W - w) / 2,
          y: (H - h) / 2,
          width: w,
          height: h,
        });
        pg.setRotation(L.degrees(p.rot));
        await drawOcr(out, pg, p, W, H, 0, {
          x: (W - w) / 2,
          y: (H - h) / 2,
          w: w,
          h: h,
        });
      }
    }
    if (+$("#persheet").value > 1 || $("#psize").value !== "keep")
      out = await layout(out);
    var pn = $("#pnum").checked,
      wm = $("#wm").checked;
    if (pn || wm) {
      var font = await out.embedFont(L.StandardFonts.Helvetica),
        start = parseInt($("#pstart").value) || 1,
        txt = $("#wmtext").value.trim() || "CONFIDENTIAL";
      out.getPages().forEach(function (pg2, i) {
        var z = pg2.getSize();
        if (wm) {
          var fs = Math.min(
              90,
              (Math.min(z.width, z.height) * 1.2) / (txt.length * 0.6),
            ),
            tw = font.widthOfTextAtSize(txt, fs),
            c45 = Math.SQRT1_2;
          pg2.drawText(txt, {
            x: z.width / 2 - (tw / 2) * c45 + fs * 0.35 * c45,
            y: z.height / 2 - (tw / 2) * c45 - fs * 0.35 * c45,
            size: fs,
            font: font,
            color: L.rgb(0.5, 0.5, 0.5),
            opacity: 0.25,
            rotate: L.degrees(45),
          });
        }
        if (pn) {
          var t = String(start + i);
          pg2.drawText(t, {
            x: (z.width - font.widthOfTextAtSize(t, 10)) / 2,
            y: 20,
            size: 10,
            font: font,
            color: L.rgb(0.2, 0.2, 0.2),
          });
        }
      });
    }
    if ($("#strip-meta").checked) {
      out.setTitle("");
      out.setAuthor("");
      out.setSubject("");
      out.setKeywords([]);
      out.setCreator("");
      out.setProducer("");
    } else {
      var mt = $("#mtitle").value.trim(),
        ma = $("#mauthor").value.trim(),
        ms = $("#msubject").value.trim(),
        mk = $("#mkeys")
          .value.split(",")
          .map(function (x) {
            return x.trim();
          })
          .filter(Boolean);
      if (mt) out.setTitle(mt);
      if (ma) out.setAuthor(ma);
      if (ms) out.setSubject(ms);
      if (mk.length) out.setKeywords(mk);
    }
    var cm = $("#cmp").value,
      tgt = 0;
    if (cm === "target") {
      tgt = Math.max(10, parseInt($("#tkb").value) || 200) * 1024;
      var lv = [
        [0.7, 1700],
        [0.55, 1300],
        [0.4, 1000],
        [0.3, 800],
        [0.2, 600],
      ];
      for (var j = 0; j < lv.length; j++) {
        ns += await shrink(out, lv[j][0], lv[j][1]);
        if ((await out.save()).length <= tgt) break;
      }
    } else if (cm !== "off") {
      var pr = { small: [0.5, 1200], bal: [0.7, 1700], high: [0.85, 2400] }[cm];
      ns = await shrink(out, pr[0], pr[1]);
    }
    var bytes = await out.save();
    return {
      bytes: bytes,
      lk: lk,
      ns: ns,
      miss: tgt && bytes.length > tgt ? tgt : 0,
    };
  }
  function bigWarn(list, f) {
    var seen = {},
      mb = 0,
      img = f === "png" || f === "jpg",
      hi = img && $("#iq").value === "high";
    list.forEach(function (p) {
      var sr = sources[p.src];
      if (!seen[p.src] && sr.bytes) {
        seen[p.src] = 1;
        mb += sr.bytes.byteLength / 1048576;
      }
    });
    if (mb <= 250 && list.length <= (hi ? 60 : img ? 150 : 600)) return true;
    return confirm(
      "This is a big job (" +
        list.length +
        " pages, about " +
        Math.round(mb) +
        " MB of source files). It may run out of memory on this device and can take a while. Continue?",
    );
  }
  $("#save").onclick = async function () {
    var btn = $("#save"),
      list = pages.filter(function (p) {
        return p.sel;
      });
    if (!list.length) list = pages.slice();
    if (!list.length) return;
    var f = $("#fmt").value;
    if (!bigWarn(list, f)) return;
    if (f === "png" || f === "jpg") {
      await saveImages(list, btn);
      return;
    }
    await waitOcr();
    if (f === "txt") {
      btn.disabled = true;
      var o0 = btn.textContent,
        parts = [],
        empty = 0;
      try {
        for (var ti = 0; ti < list.length; ti++) {
          var tp = list[ti],
            tt = "",
            ts = sources[tp.src];
          if (ocrRes[pkey(tp)]) tt = ocrRes[pkey(tp)].text;
          else if (ts.type === "pdf" && ts.doc) {
            var tg = await ts.doc.getPage(tp.num + 1),
              tc = await tg.getTextContent();
            tt = tc.items
              .map(function (x) {
                return x.str + (x.hasEOL ? "\n" : " ");
              })
              .join("");
          }
          if (!tt.trim()) empty++;
          parts.push("--- Page " + (ti + 1) + " ---\n" + tt.trim() + "\n");
        }
        download(
          new Blob([parts.join("\n")], { type: "text/plain;charset=utf-8" }),
          baseName() + ".txt",
        );
        toast(
          "Saved text of " +
            list.length +
            " pages." +
            (empty
              ? " " + empty + " had no text. Run OCR on scanned pages first."
              : ""),
        );
      } catch (e) {
        toast("Couldn’t read the text.", true);
      }
      btn.disabled = false;
      btn.textContent = o0;
      return;
    }
    btn.disabled = true;
    var old = btn.textContent;
    try {
      var n =
          f === "pdf"
            ? list.length
            : f === "each"
              ? 1
              : Math.max(1, parseInt($("#chunk").value) || 1),
        groups = [];
      for (var i = 0; i < list.length; i += n)
        groups.push(list.slice(i, i + n));
      var base = baseName(),
        files = [],
        cache = {},
        lk = 0,
        ns = 0,
        miss = 0,
        total = 0,
        digits = String(groups.length).length;
      for (var g = 0; g < groups.length; g++) {
        btn.textContent =
          groups.length > 1
            ? "File " + (g + 1) + " of " + groups.length + "…"
            : "Building…";
        var r = await buildPdf(groups[g], cache);
        lk += r.lk;
        ns += r.ns;
        miss = miss || r.miss;
        total += r.bytes.length;
        var num = String(g + 1);
        while (num.length < digits) num = "0" + num;
        files.push({
          name: groups.length === 1 ? base + ".pdf" : base + "-" + num + ".pdf",
          data: r.bytes,
        });
      }
      var nm;
      if (files.length === 1) {
        nm = files[0].name;
        download(new Blob([files[0].data], { type: "application/pdf" }), nm);
      } else {
        nm = base + ".zip";
        download(makeZip(files), nm);
      }
      var cm = $("#cmp").value;
      toast(
        "Saved " +
          list.length +
          (list.length === 1 ? " page" : " pages") +
          (files.length > 1 ? " in " + files.length + " PDFs" : "") +
          " as " +
          nm +
          " (" +
          (total / 1048576).toFixed(2) +
          " MB)." +
          (miss
            ? " Couldn’t get under " +
              Math.round(miss / 1024) +
              " KB. This is the smallest it would go."
            : cm !== "off" && !ns
              ? " No compressible photos were found, so the size didn’t change."
              : "") +
          (lk
            ? " Password-protected pages were saved as images, so their text can’t be selected."
            : ""),
      );
    } catch (e) {
      toast(
        "Couldn’t build the PDF. One of the files may be protected or damaged, or the watermark has characters this font can’t draw.",
        true,
      );
    }
    btn.disabled = false;
    btn.textContent = old;
  };
  (function () {
    var st = document.querySelector(".stack");
    if (!st) return;
    var s = st.querySelectorAll("i"),
      last = 0;
    function set(el, r, x, y, z) {
      el.style.setProperty("--r", r + "deg");
      el.style.setProperty("--x", x + "px");
      el.style.setProperty("--y", y + "px");
      el.style.setProperty("--z", z);
    }
    var SLOT = [
        [-9, -12, 4, 1],
        [6, 14, 0, 2],
        [0, 0, 0, 3],
      ],
      order = [0, 1, 2],
      fanned = false;
    function place() {
      order.forEach(function (si, k) {
        var p = SLOT[k];
        set(s[si], p[0], p[1], p[2], p[3]);
      });
    }
    function shuffle() {
      if (!fanned) return;
      var now = Date.now();
      if (now - last < 750) return;
      last = now;
      var front = order[2],
        others = [0, 1, 2].filter(function (i) {
          return i !== front;
        });
      var nf = others[Math.floor(Math.random() * 2)],
        rest = [0, 1, 2].filter(function (i) {
          return i !== nf;
        });
      if (Math.random() < 0.5) rest.reverse();
      order = [rest[0], rest[1], nf];
      place();
    }
    setTimeout(function () {
      fanned = true;
      place();
    }, 1400);
    st.addEventListener("pointerenter", shuffle);
    st.addEventListener("click", function () {
      last = 0;
      shuffle();
    });
  })();
})();