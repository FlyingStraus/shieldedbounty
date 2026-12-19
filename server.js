// ShieldedBounty server: static pages + a read-only JSON API.
// It holds NO keys that can spend. It reads each project's account with the project's published
// viewing key (reader.js) and builds ZIP 321 payment links that people sign in their own wallets.
import http from "node:http";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import * as reader from "./reader.js";

const ROOT = fileURLToPath(new URL("./public/", import.meta.url));
const PORT = Number(process.env.PORT || 8130);
const ZNS_TESTNET = "https://light.zcash.me/zns-testnet";
const EXPLORER_TX = process.env.EXPLORER_TX || "https://testnet.zcashexplorer.app/transactions/";
const REFUND_FEE_TAZ = 0.0002; // room for the network fee when the project refunds
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml" };

const { projects } = JSON.parse(await readFile(join(ROOT, "data/projects.json"), "utf8"));
const byId = Object.fromEntries(projects.map((p) => [p.id, p]));
let state = { at: 0, byProject: {}, rulesBy: {}, error: null };

function httpError(status, msg) { const e = new Error(msg); e.status = status; return e; }
const b64url = (s) => Buffer.from(s, "utf8").toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const zip321 = (address, amount, memo) => `zcash:${address}?amount=${amount}${memo ? `&memo=${b64url(memo)}` : ""}`;

let busy = false;
async function refresh() {
  if (busy) return; busy = true;
  try {
    await reader.sync();
    const byProject = {};
    const rulesBy = {};
    for (const p of projects) { const x = await reader.read(p); byProject[p.id] = x.reports; rulesBy[p.id] = x.rules; }
    state = { at: Date.now(), byProject, rulesBy, error: null };
  } catch (e) { state.error = e.message; console.warn("[reader]", e.message); }
  finally { busy = false; }
}

function stats(id) {
  const r = state.byProject[id] || [];
  const last = r.reduce((m, x) => (x.time && x.time > (m ?? 0) ? x.time : m), null);
  return { total: r.length, refunds: r.filter((x) => x.status === "refunded").length, open: r.filter((x) => x.status !== "refunded").length, lastTime: last };
}
const publicProject = (p) => ({ id: p.id, name: p.name, maintainer: p.maintainer, zns: p.zns, znsDemo: !!p.znsDemo, official: p.official, source: p.source,
  github: p.github, address: p.address, viewingKey: p.viewingKey, rules: p.rules, stats: stats(p.id) });

async function zns(name) {
  const res = await fetch(ZNS_TESTNET, { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "resolve", params: { query: name } }), signal: AbortSignal.timeout(6000) });
  const j = await res.json();
  return { name, address: j.result?.address ?? j.result?.ua ?? null };
}

const routes = [
  ["GET", /^\/api\/projects$/, () => ({ projects: projects.map(publicProject), syncedAt: state.at, error: state.error })],
  ["GET", /^\/api\/project\/([a-z0-9-]+)$/, (m) => {
    const p = byId[m[1]]; if (!p) throw httpError(404, "Unknown project.");
    return { project: publicProject(p), reports: state.byProject[p.id] || [], rules: state.rulesBy[p.id] || [], syncedAt: state.at };
  }],
  ["GET", /^\/api\/feed$/, () => ({
    items: Object.values(state.byProject).flat().sort((a, b) => (b.time ?? 9e12) - (a.time ?? 9e12)).slice(0, 20)
      .map((r) => ({ ...r, projectName: byId[r.project]?.name })), syncedAt: state.at })],
  ["GET", /^\/api\/ghsa\/([A-Za-z0-9-]{8,40})$/, (m) => {
    const id = m[1].toUpperCase();
    return { ghsa: id, reports: Object.values(state.byProject).flat().filter((r) => r.ref === id) };
  }],
  ["GET", /^\/api\/pay\/([a-z0-9-]+)\/([A-Za-z0-9-]{8,40})$/, (m) => {
    const p = byId[m[1]]; if (!p) throw httpError(404, "Unknown project.");
    const ghsa = m[2].toUpperCase();
    if (!reader.GHSA_RE.test(ghsa) && !/^GHSA(-[0-9A-Z]{4}){3}$/.test(ghsa)) throw httpError(400, "That doesn't look like a GHSA ID (GHSA-xxxx-xxxx-xxxx).");
    return { uri: zip321(p.address, p.rules.deposit_taz, ghsa), address: p.address, amount: p.rules.deposit_taz, memo: ghsa };
  }],
  // Project account: log in with the viewing key (read-only). Returns refund links to sign in the project's own wallet.
  ["POST", /^\/api\/account$/, (_m, b) => {
    const p = projects.find((x) => x.viewingKey && x.viewingKey === String(b.viewingKey || "").trim());
    if (!p) throw httpError(401, "No project uses this viewing key.");
    const refundAmount = (Number(p.rules.deposit_taz) - REFUND_FEE_TAZ).toFixed(4);
    return { project: publicProject(p), reports: (state.byProject[p.id] || []).map((r) => ({ ...r,
      refundUri: r.status !== "refunded" && r.payer ? zip321(r.payer, refundAmount) : null })) };
  }],
  ["GET", /^\/api\/zns\/([^/]+)$/, (m) => zns(decodeURIComponent(m[1]))],
];

async function body(req) {
  let s = ""; for await (const c of req) { s += c; if (s.length > 1e5) throw httpError(413, "Body too large."); }
  try { return JSON.parse(s || "{}"); } catch { throw httpError(400, "Bad JSON."); }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  try {
    const link = url.pathname.match(/^\/tx\/([0-9a-f]{64})$/);
    if (link) { res.writeHead(302, { location: EXPLORER_TX + link[1] }); return res.end(); }
    if (url.pathname.startsWith("/api/")) {
      for (const [method, re, fn] of routes) {
        const m = url.pathname.match(re);
        if (m && req.method === method) {
          const out = await fn(m, method === "POST" ? await body(req) : null);
          res.writeHead(200, { "content-type": "application/json" });
          return res.end(JSON.stringify(out, (k, v) => (typeof v === "bigint" ? v.toString() : v)));
        }
      }
      throw httpError(404, "No such API route.");
    }
    let p = normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, "");
    if (p === "/" || p === "") p = "/index.html";
    const file = join(ROOT, p);
    if (!file.startsWith(ROOT) || !existsSync(file)) throw httpError(404, "Not found.");
    res.writeHead(200, { "content-type": TYPES[extname(file)] || "application/octet-stream" });
    res.end(await readFile(file));
  } catch (e) {
    res.writeHead(e.status || 500, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: e.message }));
  }
});

server.listen(PORT, "127.0.0.1", () => console.log(`ShieldedBounty on http://127.0.0.1:${PORT}`));
await reader.init(projects);
await refresh();
setInterval(refresh, 30_000);
