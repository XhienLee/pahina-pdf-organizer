// Password protection. Locks a PDF with AES-256, the strongest standard PDF
// encryption (PDF 2.0, "revision 6"), which every current PDF reader can
// open. Uses the browser's built-in cryptography, so nothing extra is
// downloaded.
//
// How it works, in short: a random 32-byte file key encrypts every string
// and stream in the file. The file key itself is stored twice, each copy
// locked with a key derived from a password (U/UE for the opening
// password, O/OE for the owner password).

const subtle = crypto.subtle;
const enc = new TextEncoder();

function concat(...parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

const random = (n) => crypto.getRandomValues(new Uint8Array(n));
const sha = async (alg, data) => new Uint8Array(await subtle.digest(alg, data));

async function aesKey(bytes) {
  return subtle.importKey("raw", bytes, "AES-CBC", false, ["encrypt"]);
}

// AES-CBC. Without padding the input must be a multiple of 16 bytes; the
// browser always pads, so the extra last block is cut off.
async function aesCbc(key, iv, data, pad) {
  const k = key instanceof CryptoKey ? key : await aesKey(key);
  const out = new Uint8Array(await subtle.encrypt({ name: "AES-CBC", iv }, k, data));
  return pad ? out : out.slice(0, data.length);
}

// The password hash of PDF 2.0 (ISO 32000-2, algorithm 2.B).
async function hash2B(password, salt, userKey) {
  let k = await sha("SHA-256", concat(password, salt, userKey));
  let e = new Uint8Array(0),
    round = 0;
  while (round < 64 || e[e.length - 1] > round - 32) {
    const one = concat(password, k, userKey),
      k1 = new Uint8Array(one.length * 64);
    for (let i = 0; i < 64; i++) k1.set(one, i * one.length);
    e = await aesCbc(k.slice(0, 16), k.slice(16, 32), k1, false);
    let sum = 0;
    for (let i = 0; i < 16; i++) sum += e[i];
    k = await sha(["SHA-256", "SHA-384", "SHA-512"][sum % 3], e);
    round++;
  }
  return k.slice(0, 32);
}

// Passwords are used as UTF-8, at most 127 bytes.
const pwBytes = (pw) => enc.encode(pw.normalize("NFKC")).slice(0, 127);

const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

// Encrypts a pdf-lib document in place. Save it afterwards with
// { useObjectStreams: false, updateFieldAppearances: false }.
export async function encryptPdf(doc, password) {
  const L = PDFLib,
    ctx = doc.context;
  await doc.flush(); // make pdf-lib write out fonts and images first

  const fileKey = random(32),
    user = pwBytes(password),
    owner = pwBytes(hex(random(16))), // random owner password: all permissions allowed
    none = new Uint8Array(0),
    zeroIv = new Uint8Array(16);

  const uSalt = random(8),
    uKeySalt = random(8);
  const U = concat(await hash2B(user, uSalt, none), uSalt, uKeySalt);
  const UE = await aesCbc(await hash2B(user, uKeySalt, none), zeroIv, fileKey, false);
  const oSalt = random(8),
    oKeySalt = random(8);
  const O = concat(await hash2B(owner, oSalt, U), oSalt, oKeySalt);
  const OE = await aesCbc(await hash2B(owner, oKeySalt, U), zeroIv, fileKey, false);

  const P = -4; // every permission (print, copy, edit…)
  const perms = new Uint8Array(16);
  new DataView(perms.buffer).setInt32(0, P, true);
  perms.set([0xff, 0xff, 0xff, 0xff, 0x54 /* T: metadata encrypted */, 0x61, 0x64, 0x62], 4);
  perms.set(random(4), 12);
  const Perms = await aesCbc(fileKey, zeroIv, perms, false); // one block = ECB

  const key = await aesKey(fileKey);
  // Every string and stream: a random 16-byte start value, then the data.
  const lock = async (bytes) => {
    const iv = random(16);
    return concat(iv, await aesCbc(key, iv, bytes, true));
  };

  async function lockStrings(obj) {
    if (obj instanceof L.PDFDict) {
      for (const [name, value] of obj.entries()) {
        if (value instanceof L.PDFString || value instanceof L.PDFHexString)
          obj.set(name, L.PDFHexString.of(hex(await lock(value.asBytes()))));
        else await lockStrings(value);
      }
    } else if (obj instanceof L.PDFArray) {
      for (let i = 0; i < obj.size(); i++) {
        const value = obj.get(i);
        if (value instanceof L.PDFString || value instanceof L.PDFHexString)
          obj.set(i, L.PDFHexString.of(hex(await lock(value.asBytes()))));
        else await lockStrings(value);
      }
    }
  }

  for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
    if (obj instanceof L.PDFStream) {
      await lockStrings(obj.dict);
      const data = await lock(obj.getContents());
      ctx.assign(ref, L.PDFRawStream.of(obj.dict, data));
    } else if (obj instanceof L.PDFString || obj instanceof L.PDFHexString) {
      ctx.assign(ref, L.PDFHexString.of(hex(await lock(obj.asBytes()))));
    } else await lockStrings(obj);
  }

  const encryptDict = ctx.obj({
    Filter: "Standard",
    V: 5,
    R: 6,
    Length: 256,
    P,
    CF: { StdCF: { AuthEvent: "DocOpen", CFM: "AESV3", Length: 32 } },
    StmF: "StdCF",
    StrF: "StdCF",
    EncryptMetadata: true,
  });
  encryptDict.set(L.PDFName.of("O"), L.PDFHexString.of(hex(O)));
  encryptDict.set(L.PDFName.of("U"), L.PDFHexString.of(hex(U)));
  encryptDict.set(L.PDFName.of("OE"), L.PDFHexString.of(hex(OE)));
  encryptDict.set(L.PDFName.of("UE"), L.PDFHexString.of(hex(UE)));
  encryptDict.set(L.PDFName.of("Perms"), L.PDFHexString.of(hex(Perms)));
  ctx.trailerInfo.Encrypt = ctx.register(encryptDict);
  const id = L.PDFHexString.of(hex(random(16)));
  ctx.trailerInfo.ID = ctx.obj([id, id]);
}
