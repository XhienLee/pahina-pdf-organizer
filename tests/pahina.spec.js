// End-to-end tests: they use Pahina in a real browser, save files, and
// check what's inside the saved files.
const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");
const { routeLibs, textPdf, loadPdf, ROOT } = require("./helpers");
const { outlinedPdf, formPdf, pdfWithBlank } = require("./fixtures");
const { PDFName } = require("pdf-lib");

const pdf = (name, buffer) => ({ name, mimeType: "application/pdf", buffer });

async function open(page) {
  await routeLibs(page.context());
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await page.waitForFunction(() => window.pdfjsLib && window.PDFLib);
  page.errors = errors;
  return page;
}

async function add(page, files, expectCount) {
  await page.setInputFiles("#file", files);
  await expect(page.locator("#count")).toHaveText(expectCount + (expectCount === 1 ? " page" : " pages"));
}

async function save(page) {
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#save")]);
  return { name: dl.suggestedFilename(), bytes: fs.readFileSync(await dl.path()) };
}

async function setOption(page, selector, value) {
  await page.evaluate(
    ([s, v]) => {
      document.querySelector(".opts").open = true;
      for (const d of document.querySelectorAll(".opts details")) d.open = true;
      const el = document.querySelector(s);
      if (el.type === "checkbox") el.checked = v;
      else el.value = v;
      el.dispatchEvent(new Event("change", { bubbles: true }));
      el.dispatchEvent(new Event("input", { bubbles: true }));
    },
    [selector, value],
  );
}

// Opens a saved PDF with pdf.js in the page and reports what's inside.
async function inspect(page, bytes, password) {
  return page.evaluate(
    async ([b64, password]) => {
      const data = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const doc = await pdfjsLib.getDocument({ data, password, isEvalSupported: false }).promise;
      const pages = [];
      for (let i = 1; i <= doc.numPages; i++) {
        const pg = await doc.getPage(i),
          text = (await pg.getTextContent()).items.map((x) => x.str).join(" "),
          ops = (await pg.getOperatorList()).fnArray,
          annots = await pg.getAnnotations();
        const links = [];
        for (const a of annots)
          if (a.subtype === "Link" && a.dest)
            links.push(await doc.getPageIndex((Array.isArray(a.dest) ? a.dest : await doc.getDestination(a.dest))[0]));
        pages.push({
          text,
          view: pg.view,
          rotate: pg.rotate,
          images: ops.filter((o) => o === pdfjsLib.OPS.paintImageXObject || o === pdfjsLib.OPS.paintJpegXObject).length,
          links,
          widgets: annots.filter((a) => a.subtype === "Widget").length,
        });
      }
      const walk = async (items) =>
        Promise.all(
          (items || []).map(async (it) => ({
            title: it.title,
            page: it.dest ? await doc.getPageIndex((Array.isArray(it.dest) ? it.dest : await doc.getDestination(it.dest))[0]) : -1,
            items: await walk(it.items),
          })),
        );
      return { numPages: doc.numPages, pages, outline: await walk(await doc.getOutline()) };
    },
    [bytes.toString("base64"), password],
  );
}

// Clicks or drags on the big page in Page view, in page fractions.
async function pageBox(page) {
  return page.locator(".pv.cur .pbox").boundingBox();
}
async function dragOnPage(page, x0, y0, x1, y1) {
  const b = await pageBox(page);
  await page.mouse.move(b.x + x0 * b.width, b.y + y0 * b.height);
  await page.mouse.down();
  await page.mouse.move(b.x + ((x0 + x1) / 2) * b.width, b.y + ((y0 + y1) / 2) * b.height, { steps: 4 });
  await page.mouse.move(b.x + x1 * b.width, b.y + y1 * b.height, { steps: 4 });
  await page.mouse.up();
}
// Clicks a spot on the page in Page view, scrolling it into view first
// (pages open at full width, so the lower part may be below the fold).
async function clickOnPage(page, x, y) {
  let b = await pageBox(page);
  await page.evaluate((py) => {
    window.scrollBy(0, py - window.innerHeight / 2);
  }, b.y + y * b.height);
  b = await pageBox(page);
  await page.mouse.click(b.x + x * b.width, b.y + y * b.height);
}

test.describe("arranging pages", () => {
  test("merges two files and saves every page", async ({ page }) => {
    await open(page);
    await add(page, [pdf("a.pdf", await textPdf(3)), pdf("b.pdf", await textPdf(2, { prefix: "Other" }))], 5);
    const out = await inspect(page, (await save(page)).bytes);
    expect(out.numPages).toBe(5);
    expect(out.pages[3].text).toContain("Other 1");
    expect(page.errors).toEqual([]);
  });

  test("rotates a page, and undo puts it back", async ({ page }) => {
    await open(page);
    await add(page, [pdf("a.pdf", await textPdf(2))], 2);
    await page.click("#frot");
    let out = await inspect(page, (await save(page)).bytes);
    expect(out.pages[0].rotate).toBe(90);
    await page.keyboard.press("Control+z");
    out = await inspect(page, (await save(page)).bytes);
    expect(out.pages[0].rotate).toBe(0);
  });

  test("selects odd pages and saves only those", async ({ page }) => {
    await open(page);
    await add(page, [pdf("a.pdf", await textPdf(5))], 5);
    await page.fill("#range", "odd");
    await page.click("#rngbtn");
    await expect(page.locator("#selct")).toHaveText("3 pages selected");
    const out = await inspect(page, (await save(page)).bytes);
    expect(out.pages.map((p) => p.text.split(" ").slice(0, 2).join(" "))).toEqual(["Page 1", "Page 3", "Page 5"]);
  });

  test("splits into one PDF per page inside a ZIP", async ({ page }) => {
    await open(page);
    await add(page, [pdf("a.pdf", await textPdf(3))], 3);
    await setOption(page, "#fmt", "each");
    const file = await save(page);
    expect(file.name).toBe("a-edited.zip");
    const entries = (file.bytes.toString("latin1").match(/a-edited-\d\.pdf/g) || []).length;
    expect(entries).toBe(6); // each name appears twice in a ZIP
  });

  test("interleaves front and back scans", async ({ page }) => {
    await open(page);
    await add(
      page,
      [pdf("fronts.pdf", await textPdf(3, { prefix: "Front" })), pdf("backs.pdf", await textPdf(3, { prefix: "Back" }))],
      6,
    );
    await page.click("#more summary");
    await page.click("#interleave");
    await page.click("#ilgo");
    const out = await inspect(page, (await save(page)).bytes);
    expect(out.pages.map((p) => p.text.split(" ").slice(0, 2).join(" "))).toEqual([
      "Front 1",
      "Back 3",
      "Front 2",
      "Back 2",
      "Front 3",
      "Back 1",
    ]);
  });

  test("a selection never hides Save all, and Esc clears it", async ({ page }) => {
    await open(page);
    await add(page, [pdf("a.pdf", await textPdf(4))], 4);
    await page.click("#fsel");
    await expect(page.locator("#save")).toHaveText("Save 1 selected");
    await expect(page.locator("#saveall")).toHaveText("Save all 4");
    const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#saveall")]);
    expect((await inspect(page, fs.readFileSync(await dl.path()))).numPages).toBe(4);
    await expect(page.locator("#dockinfo")).toContainText("Saved a-edited.pdf");
    await page.click("#selclear");
    await expect(page.locator("#selbar")).toBeHidden();
    await page.click("#fsel");
    await page.keyboard.press("Escape");
    await expect(page.locator("#selbar")).toBeHidden();
    await expect(page.locator("#saveall")).toBeHidden();
  });

  test("moving a page says where it went and can be undone", async ({ page }) => {
    await open(page);
    await add(page, [pdf("a.pdf", await textPdf(3))], 3);
    await page.click("#fr");
    await expect(page.locator("#toast .tmsg")).toHaveText("Moved page 1 to position 2.");
    await expect(page.locator("#fnum")).toHaveValue("2");
    await expect(page.locator("#ftotal")).toHaveText("3");
    await page.click("#toast .tact");
    const out = await inspect(page, (await save(page)).bytes);
    expect(out.pages[0].text).toContain("Page 1");
  });

  test("Find with no match keeps the selection", async ({ page }) => {
    await open(page);
    await add(page, [pdf("a.pdf", await textPdf(3))], 3);
    await page.fill("#range", "2");
    await page.press("#range", "Enter");
    await page.fill("#find", "zebra");
    await page.press("#find", "Enter");
    await expect(page.locator("#toast .tmsg")).toContainText("No pages contain “zebra”.");
    await expect(page.locator("#selct")).toHaveText("1 page selected");
  });

  test("several files open in Grid with a merged file name", async ({ page }) => {
    await open(page);
    await add(page, [pdf("Report.pdf", await textPdf(2)), pdf("b.pdf", await textPdf(2))], 4);
    await expect(page.locator("#grid")).toBeVisible();
    await expect(page.locator("#grid .fhead")).toHaveCount(2);
    await expect(page.locator("#name")).toHaveValue("Report-merged");
    // Shift-click selects a range; Delete removes it.
    await page.click('#grid .card >> nth=0 >> .sheet');
    await page.click('#grid .card >> nth=2 >> .sheet', { modifiers: ["Shift"] });
    await expect(page.locator("#selct")).toHaveText("3 pages selected");
    await page.keyboard.press("Delete");
    await expect(page.locator("#count")).toHaveText("1 page");
  });

  test("finds the blank page", async ({ page }) => {
    await open(page);
    await add(page, [pdf("scan.pdf", await pdfWithBlank())], 5);
    await page.click("#more summary");
    await page.click("#findblank");
    await expect(page.locator("#selct")).toHaveText("1 page selected");
    await page.click("#vgrid");
    await expect(page.locator(".card.sel .badge")).toHaveText("3");
  });
});

test.describe("page view scrolling", () => {
  test("pages flow in the window, and the page number follows the scroll", async ({ page }) => {
    await open(page);
    await add(page, [pdf("a.pdf", await textPdf(6))], 6);
    // One scroller: the pages box never scrolls up and down by itself.
    const inner = await page.evaluate(() => {
      const el = document.querySelector("#pages");
      return el.scrollHeight - el.clientHeight;
    });
    expect(inner).toBeLessThanOrEqual(1);
    expect(await page.locator(".pv").count()).toBe(6);
    await expect(page.locator("#fnum")).toHaveValue("1");
    // Scroll to the fourth page with the wheel, not a button.
    await page.evaluate(() => {
      const els = document.querySelectorAll(".pv"),
        top = els[3].getBoundingClientRect().top + window.scrollY;
      window.scrollTo(0, top - document.querySelector("#ptop").offsetHeight - 12);
    });
    await expect(page.locator("#fnum")).toHaveValue("4");
    await expect(page.locator("#strip .st.cur .badge")).toHaveText("4");
    // The bars stay in view while the pages scroll.
    const bars = await page.evaluate(() => ({
      top: document.querySelector("#ptop").getBoundingClientRect().top,
      bottom: document.querySelector(".fbar").getBoundingClientRect().bottom,
      h: window.innerHeight,
    }));
    expect(bars.top).toBeLessThan(2);
    expect(bars.bottom).toBeLessThanOrEqual(bars.h);
    expect(page.errors).toEqual([]);
  });

  test("typing a page number jumps to that page, and only nearby pages are drawn", async ({ page }) => {
    await open(page);
    await add(page, [pdf("a.pdf", await textPdf(12))], 12);
    await page.fill("#fnum", "9");
    await expect(page.locator(".pv.cur")).toHaveAttribute("data-n", "9");
    const inView = await page.evaluate(() => {
      const r = document.querySelector(".pv.cur").getBoundingClientRect();
      return r.top < window.innerHeight && r.bottom > 0;
    });
    expect(inView).toBe(true);
    // Far pages keep only their small picture.
    await page.waitForFunction(() => document.querySelector(".pv.cur img.big").src.length > 10000);
    const sizes = await page.evaluate(() => ({
      far: document.querySelector(".pv img.big").src.length,
      near: document.querySelector(".pv.cur img.big").src.length,
    }));
    expect(sizes.far).toBeLessThan(sizes.near);
    await page.click("#fprev");
    await expect(page.locator("#fnum")).toHaveValue("8");
  });

  test("a tool works on the page the pointer is over", async ({ page }) => {
    await open(page);
    await add(page, [pdf("a.pdf", await textPdf(3))], 3);
    await page.click('[data-tool="crop"]');
    // Open page 3, then scroll back up and drag on page 1.
    await page.click("#fnext");
    await page.click("#fnext");
    await expect(page.locator("#fnum")).toHaveValue("3");
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.click("#zwhole");
    await page.evaluate(() => {
      const top = document.querySelectorAll(".pv")[0].getBoundingClientRect().top + window.scrollY;
      window.scrollTo(0, top - document.querySelector("#ptop").offsetHeight - 12);
    });
    const b = await page.locator(".pv").nth(0).locator(".pbox").boundingBox();
    await page.mouse.move(b.x + b.width * 0.1, b.y + b.height * 0.1);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width * 0.5, b.y + b.height * 0.3, { steps: 5 });
    await page.mouse.up();
    await expect(page.locator("#fnum")).toHaveValue("1");
    const out = await inspect(page, (await save(page)).bytes);
    expect(out.pages[0].view[3] - out.pages[0].view[1]).toBeLessThan(842 * 0.4);
    expect(out.pages[1].view[3] - out.pages[1].view[1]).toBe(842);
    expect(out.pages[2].view[3] - out.pages[2].view[1]).toBe(842);
  });
});

test.describe("starting points", () => {
  test("Page view opens at Whole page, and a tool does not resize the pages", async ({ page }) => {
    await open(page);
    await add(page, [pdf("a.pdf", await textPdf(3))], 3);
    await expect(page.locator("#zwhole")).toHaveAttribute("aria-pressed", "true");
    const before = (await page.locator(".pv.cur .pbox").boundingBox()).height;
    await page.click('[data-tool="crop"]');
    await expect(page.locator("#tp-crop")).toBeVisible();
    const during = (await page.locator(".pv.cur .pbox").boundingBox()).height;
    expect(Math.abs(during - before)).toBeLessThan(1);
    await page.click("#tp-crop [data-tool-done]");
    await expect(page.locator("#zwhole")).toHaveAttribute("aria-pressed", "true");
  });

  test("quick jobs set the options before saving", async ({ page }) => {
    await open(page);
    for (const [job, check] of [
      ["resize", async () => expect(page.locator("#psize")).toHaveValue("a4")],
      ["text", async () => expect(page.locator("#fmt")).toHaveValue("txt")],
      ["numbers", async () => expect(page.locator("#pnum")).toBeChecked()],
    ]) {
      await page.goto("/");
      await page.waitForFunction(() => window.pdfjsLib && window.PDFLib);
      await page.evaluate(() => (document.querySelector(".moretasks").open = true));
      const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.click('[data-task="' + job + '"]')]);
      await chooser.setFiles([pdf("a.pdf", await textPdf(2))]);
      await expect(page.locator("#count")).toHaveText("2 pages");
      await check();
    }
    expect(page.errors).toEqual([]);
  });
});

test.describe("page tools", () => {
  test("crop keeps text and shrinks the visible page", async ({ page }) => {
    await open(page);
    await add(page, [pdf("a.pdf", await textPdf(2))], 2);
    await page.click('[data-tool="crop"]');
    await dragOnPage(page, 0.05, 0.05, 0.6, 0.3);
    await expect(page.locator(".pv.cur .ov .cropshade")).toHaveCount(1);
    const out = await inspect(page, (await save(page)).bytes);
    const [x0, y0, x1, y1] = out.pages[0].view;
    expect(x1 - x0).toBeGreaterThan(595 * 0.5);
    expect(x1 - x0).toBeLessThan(595 * 0.6);
    expect(y1 - y0).toBeLessThan(842 * 0.3);
    expect(y1).toBeGreaterThan(842 * 0.9); // the top of the page is kept
    expect(out.pages[0].text).toContain("Page 1");
    expect(out.pages[1].view[2] - out.pages[1].view[0]).toBe(595); // only this page
  });

  test("crop applies to all pages, and Remove crop undoes it", async ({ page }) => {
    await open(page);
    await add(page, [pdf("a.pdf", await textPdf(3))], 3);
    await page.click('[data-tool="crop"]');
    await page.selectOption("#cropscope", "all");
    await page.click("#zwhole"); // the whole page in view, so the drag stays inside it
    await dragOnPage(page, 0.1, 0.1, 0.9, 0.5);
    let out = await inspect(page, (await save(page)).bytes);
    expect(out.pages.every((p) => p.view[3] - p.view[1] < 842 * 0.45)).toBe(true);
    await page.click("#cropclear");
    out = await inspect(page, (await save(page)).bytes);
    expect(out.pages.every((p) => p.view[3] - p.view[1] === 842)).toBe(true);
  });

  test("sign and fill adds text, a date, a check mark and a signature", async ({ page }) => {
    await open(page);
    await add(page, [pdf("a.pdf", await textPdf(1))], 1);
    await page.click('[data-tool="sign"]');
    await clickOnPage(page, 0.3, 0.5);
    await page.fill("#textin", "Juan Dela Cruz");
    await page.click("#textok");
    await expect(page.locator(".pv.cur .ov .mark")).toHaveCount(1);
    await page.click('#signkind [data-kind="date"]');
    await clickOnPage(page, 0.3, 0.6);
    await page.click('#signkind [data-kind="check"]');
    await clickOnPage(page, 0.1, 0.7);
    await page.click('#signkind [data-kind="sig"]');
    await clickOnPage(page, 0.65, 0.35);
    await page.click('#sigtabs [data-tab="type"]');
    await page.fill("#signame", "Juan");
    await page.click("#sigok");
    await expect(page.locator(".pv.cur .ov .mark")).toHaveCount(4);
    // Move the text mark.
    const mark = page.locator(".pv.cur .ov .mark").first();
    await mark.scrollIntoViewIfNeeded();
    const before = await mark.boundingBox();
    await page.mouse.move(before.x + 5, before.y + 5);
    await page.mouse.down();
    await page.mouse.move(before.x + 60, before.y + 45, { steps: 5 });
    await page.mouse.up();
    const after = await mark.boundingBox();
    expect(after.x - before.x).toBeGreaterThan(40);
    const out = await inspect(page, (await save(page)).bytes);
    expect(out.pages[0].text).toContain("Juan Dela Cruz");
    expect(out.pages[0].text).toContain(String(new Date().getFullYear()));
    expect(out.pages[0].images).toBe(1); // the signature
    expect(page.errors).toEqual([]);
  });

  test("removing a mark with the Delete key", async ({ page }) => {
    await open(page);
    await add(page, [pdf("a.pdf", await textPdf(1))], 1);
    await page.click('[data-tool="sign"]');
    await page.click('#signkind [data-kind="check"]');
    await clickOnPage(page, 0.5, 0.5);
    await expect(page.locator(".pv.cur .ov .mark")).toHaveCount(1);
    await page.keyboard.press("Delete");
    await expect(page.locator(".pv.cur .ov .mark")).toHaveCount(0);
  });

  test("redaction removes the hidden text for good", async ({ page }) => {
    await open(page);
    await add(page, [pdf("a.pdf", await textPdf(2))], 2);
    await page.click('[data-tool="redact"]');
    // "Secret number" sits about 19% down the page.
    await dragOnPage(page, 0.08, 0.16, 0.7, 0.21);
    await expect(page.locator(".pv.cur .ov .rbox")).toHaveCount(1);
    // Saving asks first, because redacted pages become pictures.
    const [dl] = await Promise.all([
      page.waitForEvent("download"),
      (async () => {
        await page.click("#save");
        await expect(page.locator("#askt")).toHaveText("Save redacted pages?");
        await page.click("#askyes");
      })(),
    ]);
    const out = await inspect(page, fs.readFileSync(await dl.path()));
    expect(out.pages[0].text).not.toContain("Secret");
    expect(out.pages[0].images).toBe(1); // saved as a picture
    expect(out.pages[1].text).toContain("Secret number 48152"); // other page untouched
    await setOption(page, "#fmt", "txt");
    const txt = (await save(page)).bytes.toString("utf8");
    expect(txt).toContain("Page 1");
    expect(txt).not.toContain("481521");
    expect(txt).toContain("Secret number 48152");
  });
});

test.describe("saving", () => {
  test("password protection uses AES-256 and needs the password", async ({ page }) => {
    await open(page);
    await add(page, [pdf("a.pdf", await textPdf(2))], 2);
    await setOption(page, "#pwset", "tala-2026");
    await setOption(page, "#pwset2", "tala-2026");
    const { bytes } = await save(page);
    const raw = bytes.toString("latin1");
    expect(raw).toContain("/AESV3");
    expect(raw).toMatch(/\/R 6/);
    expect(raw).not.toContain("Page 1");
    const out = await inspect(page, bytes, "tala-2026");
    expect(out.pages[0].text).toContain("Page 1");
    const wrong = await page.evaluate(async (b64) => {
      const data = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      try {
        await pdfjsLib.getDocument({ data, password: "nope" }).promise;
        return "opened";
      } catch (e) {
        return e.name;
      }
    }, bytes.toString("base64"));
    expect(wrong).toBe("PasswordException");
  });

  test("mismatched passwords are refused", async ({ page }) => {
    await open(page);
    await add(page, [pdf("a.pdf", await textPdf(1))], 1);
    await setOption(page, "#pwset", "one");
    await setOption(page, "#pwset2", "two");
    await page.click("#save");
    await expect(page.locator("#toast")).toHaveText("The two passwords don’t match.");
  });

  test("merging keeps bookmarks and fixes internal links", async ({ page }) => {
    await open(page);
    await add(page, [pdf("Cover.pdf", await textPdf(1, { prefix: "Cover" })), pdf("Book.pdf", await outlinedPdf())], 4);
    const out = await inspect(page, (await save(page)).bytes);
    expect(out.outline.map((o) => o.title)).toEqual(["Cover", "Book"]);
    expect(out.outline[1].page).toBe(1);
    expect(out.outline[1].items.map((o) => [o.title, o.page])).toEqual([
      ["Intro", 1],
      ["Details", 3],
    ]);
    expect(out.pages[1].links).toEqual([3]); // the link on Book page 1 → Book page 3
  });

  test("links to pages that were left out are removed", async ({ page }) => {
    await open(page);
    await add(page, [pdf("Book.pdf", await outlinedPdf())], 3);
    await page.fill("#range", "1-2");
    await page.click("#rngbtn");
    const out = await inspect(page, (await save(page)).bytes);
    expect(out.pages[0].links).toEqual([]);
    expect(out.outline.map((o) => o.title)).toEqual(["Intro"]);
  });

  test("fills in a form and keeps it fillable", async ({ page }) => {
    await open(page);
    await add(page, [pdf("form.pdf", await formPdf())], 1);
    await expect(page.locator("#formbar")).toBeVisible();
    await page.click("#formgo");
    await page.fill('[data-field="applicant.name"]', "Maria Santos");
    await page.check('[data-field="agree"]');
    await page.selectOption('[data-field="color"]', "Blue");
    await page.click("#formok");
    const { bytes } = await save(page);
    const doc = await loadPdf(bytes),
      form = doc.getForm();
    expect(form.getTextField("applicant.name").getText()).toBe("Maria Santos");
    expect(form.getCheckBox("agree").isChecked()).toBe(true);
    expect(form.getDropdown("color").getSelected()).toEqual(["Blue"]);
  });

  test("locking a form makes the answers part of the page", async ({ page }) => {
    await open(page);
    await add(page, [pdf("form.pdf", await formPdf())], 1);
    await page.click("#formgo");
    await page.fill('[data-field="applicant.name"]', "Maria Santos");
    await page.check("#formlock");
    await page.click("#formok");
    const { bytes } = await save(page);
    const out = await inspect(page, bytes);
    expect(out.pages[0].widgets).toBe(0);
    expect(out.pages[0].text).toContain("Maria Santos");
  });

  test("compresses photos in the background worker", async ({ page }) => {
    await open(page);
    // A large, detailed photo.
    const jpg = await page.evaluate(() => {
      const c = document.createElement("canvas");
      c.width = 2400;
      c.height = 1800;
      const g = c.getContext("2d");
      for (let i = 0; i < 4000; i++) {
        g.fillStyle = "hsl(" + ((i * 37) % 360) + ",70%," + (30 + (i % 50)) + "%)";
        g.fillRect((i * 97) % 2400, (i * 61) % 1800, 40, 40);
      }
      return c.toDataURL("image/jpeg", 0.98).split(",")[1];
    });
    await add(page, [{ name: "photo.jpg", mimeType: "image/jpeg", buffer: Buffer.from(jpg, "base64") }], 1);
    const plain = (await save(page)).bytes.length;
    await setOption(page, "#cmp", "small");
    const small = (await save(page)).bytes.length;
    expect(small).toBeLessThan(plain * 0.6);
  });

  test("saves pages as WebP images", async ({ page }) => {
    await open(page);
    await add(page, [pdf("a.pdf", await textPdf(1))], 1);
    await setOption(page, "#fmt", "webp");
    const file = await save(page);
    expect(file.name).toBe("a-edited.webp");
    expect(file.bytes.subarray(8, 12).toString()).toBe("WEBP");
  });
});

test.describe("photos and scans", () => {
  test("opens WebP photos", async ({ page }) => {
    await open(page);
    const webp = await page.evaluate(() => {
      const c = document.createElement("canvas");
      c.width = 400;
      c.height = 300;
      const g = c.getContext("2d");
      g.fillStyle = "#2744d8";
      g.fillRect(0, 0, 400, 300);
      return c.toDataURL("image/webp").split(",")[1];
    });
    await add(page, [{ name: "pic.webp", mimeType: "image/webp", buffer: Buffer.from(webp, "base64") }], 1);
    const out = await inspect(page, (await save(page)).bytes);
    expect(out.pages[0].images).toBe(1);
  });

  test("straightens a tilted scan and makes it black and white", async ({ page }) => {
    await open(page);
    // A "scan": lines of text tilted by 3 degrees.
    const png = await page.evaluate(() => {
      const c = document.createElement("canvas");
      c.width = 1200;
      c.height = 1600;
      const g = c.getContext("2d");
      g.fillStyle = "#fff";
      g.fillRect(0, 0, 1200, 1600);
      g.translate(600, 800);
      g.rotate((-3 * Math.PI) / 180);
      g.fillStyle = "#111";
      g.font = "28px sans-serif";
      for (let i = 0; i < 30; i++) g.fillText("The quick brown fox jumps over the lazy dog " + i, -480, -650 + i * 44);
      return c.toDataURL("image/png").split(",")[1];
    });
    await add(page, [{ name: "scan.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") }], 1);
    await page.click("#more summary");
    await page.click("#cleanup");
    await page.selectOption("#cucolor", "bw");
    await page.click("#cugo");
    await expect(page.locator("#toast")).toContainText("Straightened: 1");
    const angle = await page.evaluate(() => window.__pahina.state.pages[0].fx.angle);
    expect(Math.abs(angle - 3)).toBeLessThan(0.5);
  });
});

test.describe("app", () => {
  test("brings back unsaved work after a reload", async ({ page }) => {
    await open(page);
    await add(page, [pdf("a.pdf", await textPdf(3))], 3);
    await page.click("#frot");
    await page.waitForTimeout(1500); // the copy is saved shortly after a change
    await page.reload();
    await expect(page.locator("#restore")).toBeVisible();
    await expect(page.locator("#restoremsg")).toContainText("3 pages");
    await page.click("#restoreyes");
    await expect(page.locator("#count")).toHaveText("3 pages");
    const out = await inspect(page, (await save(page)).bytes);
    expect(out.pages[0].rotate).toBe(90);
  });

  test("Start over clears the saved copy", async ({ page }) => {
    await open(page);
    await add(page, [pdf("a.pdf", await textPdf(1))], 1);
    await page.waitForTimeout(1200);
    await page.click("#more summary");
    await page.click("#startover");
    await page.click("#askyes");
    await expect(page.locator("#drop")).toBeVisible();
    await page.reload();
    await page.waitForTimeout(500);
    await expect(page.locator("#restore")).toBeHidden();
  });

  test("every app file is listed for offline use", async () => {
    const sw = fs.readFileSync(path.join(ROOT, "sw.js"), "utf8");
    const listed = new Set([...sw.matchAll(/"(js\/[^"]+)"/g)].map((m) => m[1]));
    const walk = (dir) =>
      fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) =>
        e.isDirectory() ? walk(dir + "/" + e.name) : [dir + "/" + e.name],
      );
    expect(walk("js").filter((f) => !listed.has(f))).toEqual([]);
  });

  test("installs a service worker and has a share target", async ({ browser }) => {
    const context = await browser.newContext({ serviceWorkers: "allow" });
    const page = await context.newPage();
    await open(page);
    const manifest = await (await page.request.get("/manifest.webmanifest")).json();
    expect(manifest.share_target.action).toBe("./share-target");
    expect(manifest.file_handlers[0].accept["application/pdf"]).toEqual([".pdf"]);
    await expect
      .poll(() => page.evaluate(async () => (await navigator.serviceWorker.ready).active.state))
      .toBe("activated");
    // The app's files were saved for offline use.
    const cached = await page.evaluate(async () => {
      const cache = await caches.open((await caches.keys()).find((k) => k.startsWith("pahina-v")));
      return (await cache.keys()).length;
    });
    expect(cached).toBeGreaterThan(30);
    await context.close();
  });
});
