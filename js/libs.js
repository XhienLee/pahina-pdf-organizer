// Libraries Pahina downloads from public servers, with their integrity
// hashes. pdf-lib and pdf.js are loaded by <script> tags in index.html.
// The others load only when a feature needs them.
//
// To self-host everything, download these files and change the addresses
// here and in index.html (see README, "Fully offline").
// After changing a version, run: npm run sri

export const PDFJS_WORKER =
  "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";

export const TESSERACT = {
  url: "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js",
  sri: "sha384-GJqSu7vueQ9qN0E9yLPb3Wtpd7OrgK8KmYzC8T1IysG1bcvxvIO4qtYR/D3A991F",
};

// Converts iPhone HEIC photos in browsers that can't open them natively.
export const HEIC2ANY = {
  url: "https://cdn.jsdelivr.net/npm/heic2any@0.0.4/dist/heic2any.min.js",
  sri: "sha384-OTofQ0MEeiSgh62havBcemCIK0gqj809wX6UA0uPISNMRnR6NZyCdGzX3SbLrgwL",
};

const loading = {};

// Adds a <script> for a library once, and resolves when it has loaded.
export function loadScript(lib) {
  if (!loading[lib.url]) {
    loading[lib.url] = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = lib.url;
      if (lib.sri) {
        s.integrity = lib.sri;
        s.crossOrigin = "anonymous";
      }
      s.onload = resolve;
      s.onerror = () => {
        delete loading[lib.url];
        reject(new Error("Could not load " + lib.url));
      };
      document.head.appendChild(s);
    });
  }
  return loading[lib.url];
}
