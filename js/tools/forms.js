// Fill in PDF forms: lists the fields of fillable PDFs (text boxes, check
// boxes, drop-downs, choices), lets the person type answers, and writes
// them into the saved PDF. "Lock answers" turns the form into plain page
// content so nobody can change it.
import { state } from "../core/state.js";
import { $, openModal, toast, esc } from "../core/dom.js";
import { t } from "../core/i18n.js";

export const formSources = () =>
  state.sources.filter((s, i) => s.hasForm && !s.enc && state.pages.some((p) => p.src === i));

// Reads the fields of a PDF with pdf-lib. Cached on the source.
async function fieldsOf(src) {
  if (src.fields) return src.fields;
  const L = PDFLib,
    doc = await L.PDFDocument.load(src.bytes, { ignoreEncryption: true }),
    out = [];
  for (const f of doc.getForm().getFields()) {
    const name = f.getName();
    try {
      if (f instanceof L.PDFTextField)
        out.push({ name, type: "text", value: f.getText() || "", multi: f.isMultiline() });
      else if (f instanceof L.PDFCheckBox) out.push({ name, type: "check", value: f.isChecked() });
      else if (f instanceof L.PDFDropdown || f instanceof L.PDFOptionList)
        out.push({ name, type: "choice", options: f.getOptions(), value: f.getSelected()[0] || "" });
      else if (f instanceof L.PDFRadioGroup)
        out.push({ name, type: "choice", options: f.getOptions(), value: f.getSelected() || "" });
    } catch (_) {}
  }
  src.fields = out;
  return out;
}

const fieldLabel = (name) => name.replace(/[._]+/g, " ").replace(/\s+/g, " ").trim();

function fieldHtml(si, f, value) {
  const id = "ff-" + si + "-" + btoa(unescape(encodeURIComponent(f.name))).replace(/[^a-z0-9]/gi, "");
  const attrs = ' id="' + id + '" data-src="' + si + '" data-field="' + esc(f.name) + '"';
  let input;
  if (f.type === "check")
    input = '<input type="checkbox"' + attrs + (value ? " checked" : "") + ">";
  else if (f.type === "choice")
    input =
      "<select" +
      attrs +
      '><option value=""></option>' +
      f.options
        .map((o) => '<option value="' + esc(o) + '"' + (o === value ? " selected" : "") + ">" + esc(o) + "</option>")
        .join("") +
      "</select>";
  else if (f.multi) input = "<textarea" + attrs + ' rows="3">' + esc(value) + "</textarea>";
  else input = '<input type="text"' + attrs + ' value="' + esc(value) + '">';
  return '<label class="ffield' + (f.type === "check" ? " chk" : "") + '" for="' + id + '"><span>' + esc(fieldLabel(f.name)) + "</span>" + input + "</label>";
}

export async function openForms() {
  const list = formSources();
  if (!list.length) return toast(t("None of your PDFs has a form to fill in."), true);
  let html = "";
  for (const src of list) {
    const si = state.sources.indexOf(src);
    let fields;
    try {
      fields = await fieldsOf(src);
    } catch (_) {
      continue;
    }
    if (!fields.length) continue;
    const values = src.formValues || {};
    html += "<h3>" + esc(src.name) + "</h3>";
    html += fields.map((f) => fieldHtml(si, f, f.name in values ? values[f.name] : f.value)).join("");
  }
  if (!html) return toast(t("None of your PDFs has a form to fill in."), true);
  $("#formfields").innerHTML = html;
  $("#formlock").checked = !!state.formLock;
  const close = openModal("formm");
  $("#formno").onclick = close;
  $("#formok").onclick = () => {
    document.querySelectorAll("#formfields [data-field]").forEach((el) => {
      const src = state.sources[+el.dataset.src];
      src.formValues = src.formValues || {};
      src.formValues[el.dataset.field] = el.type === "checkbox" ? el.checked : el.value;
    });
    state.formLock = $("#formlock").checked;
    close();
    toast(t("Answers saved. They go into the PDF when you press Save."));
  };
}

// Writes the answers into a pdf-lib copy of the source, before its pages
// are copied into the result.
export function fillForm(doc, src) {
  if (!src.formValues) return;
  const L = PDFLib,
    form = doc.getForm();
  for (const [name, value] of Object.entries(src.formValues)) {
    try {
      const f = form.getField(name);
      if (f instanceof L.PDFTextField) f.setText(String(value));
      else if (f instanceof L.PDFCheckBox) value ? f.check() : f.uncheck();
      else if (f instanceof L.PDFRadioGroup) value ? f.select(value) : f.clear();
      else if (f instanceof L.PDFDropdown || f instanceof L.PDFOptionList) value ? f.select(value) : f.clear();
    } catch (_) {}
  }
  try {
    const font = doc.embedStandardFont(L.StandardFonts.Helvetica);
    form.updateFieldAppearances(font);
  } catch (_) {}
  if (state.formLock) form.flatten();
}

// Copied pages keep their form boxes, but the new PDF doesn't know they
// are a form. This registers them so the form stays fillable.
export function keepFormFields(out, sourceDocs) {
  const L = PDFLib,
    N = L.PDFName.of,
    roots = new Set();
  out.getPages().forEach((page) => {
    const annots = page.node.Annots();
    if (!annots) return;
    for (let i = 0; i < annots.size(); i++) {
      const ref = annots.get(i);
      let dict = out.context.lookup(ref),
        top = ref;
      if (!(dict instanceof L.PDFDict) || dict.get(N("Subtype")) !== N("Widget")) continue;
      // Climb to the top field.
      while (dict.get(N("Parent"))) {
        top = dict.get(N("Parent"));
        dict = out.context.lookup(top);
      }
      if (dict.get(N("FT")) || dict.get(N("Kids"))) roots.add(top);
    }
  });
  if (!roots.size) return;
  const acro = out.catalog.getOrCreateAcroForm();
  roots.forEach((r) => acro.addField(r));
  // Default look of the fields (font and size), taken from the source.
  for (const doc of sourceDocs) {
    const srcAcro = doc.catalog.getAcroForm();
    if (!srcAcro) continue;
    const copier = L.PDFObjectCopier.for(doc.context, out.context);
    ["DA", "DR"].forEach((k) => {
      const v = srcAcro.dict.get(N(k));
      if (v && !acro.dict.get(N(k))) acro.dict.set(N(k), copier.copy(v));
    });
  }
  acro.dict.set(N("NeedAppearances"), L.PDFBool.False);
}
