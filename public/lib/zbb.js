// zbb.js — shared logic for the bounty hub (browser + Node, no dependencies).
// Report hash, OP_RETURN payload encode/decode. Payload layout (max 80 bytes, Zcash relay default):
//   "ZBB1" | type (1 byte) | refLen (1 byte) | ref (ASCII, up to 24 bytes) | body
//   type 0x01 REPORT  body = SHA-256 of the report (32 bytes)
//   type 0x02 VERDICT body = status (1 byte: 0x01 VALID, 0x02 FIXED)
//   type 0x03 RULES   body = SHA-256 of the rules (32 bytes); ref = project id

export const MAGIC = "ZBB1";
export const TYPE = { REPORT: 1, VERDICT: 2, RULES: 3 };
export const STATUS = { VALID: 1, FIXED: 2 };
export const STATUS_NAME = { 1: "VALID", 2: "FIXED" };
const MAX_REF = 24;

const enc = new TextEncoder();
const dec = new TextDecoder();

// Same text in, same hash out: unify line endings, drop trailing spaces, trim the ends.
export function normalizeReport(text) {
  return String(text ?? "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((l) => l.replace(/[ \t]+$/, ""))
    .join("\n")
    .trim();
}

export function normalizeRef(ref) {
  const r = String(ref ?? "").trim();
  if (!r) throw new Error("Report reference is empty (e.g. GHSA-xxxx-xxxx-xxxx).");
  if (!/^[\x21-\x7e]+$/.test(r)) throw new Error("Reference must be plain ASCII, no spaces.");
  if (r.length > MAX_REF) throw new Error(`Reference is longer than ${MAX_REF} characters.`);
  return /^ghsa-/i.test(r) ? r.toUpperCase().replace(/^GHSA/, "GHSA") : r;
}

async function sha256(bytes) {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new Error("WebCrypto is not available.");
  return new Uint8Array(await subtle.digest("SHA-256", bytes));
}

// The hash binds the reference and the text: "ZBB1\n<REF>\n<normalized text>".
export async function reportHash(ref, text) {
  return sha256(enc.encode(`${MAGIC}\n${normalizeRef(ref)}\n${normalizeReport(text)}`));
}

// Rules are hashed as canonical JSON (sorted keys), so the same rules always give the same hash.
export function canonicalJson(v) {
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson(v[k])}`).join(",")}}`;
  return JSON.stringify(v);
}
export async function rulesHash(rules) {
  return sha256(enc.encode(canonicalJson(rules)));
}

export const toHex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
export const fromHex = (h) => {
  const s = String(h).replace(/^0x/, "");
  if (s.length % 2 || /[^0-9a-f]/i.test(s)) throw new Error("Bad hex.");
  return Uint8Array.from(s.match(/../g) ?? [], (x) => parseInt(x, 16));
};

function head(type, ref) {
  const r = enc.encode(normalizeRef(ref));
  return [...enc.encode(MAGIC), type, r.length, ...r];
}

export function encodeReport(ref, hash32) {
  if (hash32.length !== 32) throw new Error("Hash must be 32 bytes.");
  return Uint8Array.from([...head(TYPE.REPORT, ref), ...hash32]);
}
export function encodeVerdict(ref, status) {
  if (!STATUS_NAME[status]) throw new Error("Unknown verdict.");
  return Uint8Array.from([...head(TYPE.VERDICT, ref), status]);
}
export function encodeRules(projectId, hash32) {
  if (hash32.length !== 32) throw new Error("Hash must be 32 bytes.");
  return Uint8Array.from([...head(TYPE.RULES, projectId), ...hash32]);
}

// Returns null if the bytes are not a ZBB1 payload.
export function decodePayload(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : fromHex(bytes);
  if (b.length < 6 || dec.decode(b.slice(0, 4)) !== MAGIC) return null;
  const type = b[4], len = b[5];
  if (b.length < 6 + len) return null;
  const ref = dec.decode(b.slice(6, 6 + len));
  const body = b.slice(6 + len);
  if ((type === TYPE.REPORT || type === TYPE.RULES) && body.length === 32)
    return { type: type === TYPE.REPORT ? "REPORT" : "RULES", ref, hash: toHex(body) };
  if (type === TYPE.VERDICT && body.length === 1 && STATUS_NAME[body[0]])
    return { type: "VERDICT", ref, status: STATUS_NAME[body[0]] };
  return null;
}
