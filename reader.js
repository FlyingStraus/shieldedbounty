// Reads each project's account with its PUBLISHED viewing key (view-only; cannot spend).
// Deposits = incoming payments of exactly the rule amount whose memo is a GHSA ID.
// Refunded = the project later sent a payment back to the address that paid that deposit.
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createLightClient, createWalletClient, resolveBirthday } from "@zcashlabs/zcash.js";
import { connect } from "./lwd.js";

const EP = process.env.LWD_URL || "https://testnet.zec.rocks:443";
const BIN = fileURLToPath(new URL("./rust/zbb-tx/target/release/zbb-tx", import.meta.url));
const ZAT = 100_000_000n;
export const GHSA_RE = /^GHSA(-[23456789cfghjmpqrvwx]{4}){3}$/i;
const DEMO_RE = /^GHSA(-[0-9a-z]{4}){3}$/i; // testnet demo IDs like GHSA-demo-0002-test

const parse = (hex) => new Promise((ok, fail) => execFile(BIN, ["parse", hex], (e, out) => {
  try { const j = JSON.parse(out); j.error ? fail(new Error(j.error)) : ok(j); } catch { fail(e || new Error("parse failed")); }
}));
const taz = (z) => { const s = (Number(z) / 1e8).toFixed(8); return s.replace(/0+$/, "").replace(/\.$/, ""); };

let lwd, wallet, light;
const accounts = new Map(); // projectId -> accountId
const prevAddr = new Map();

export async function init(projects) {
  lwd = connect();
  light = await createLightClient(EP, { network: "testnet" });
  wallet = await createWalletClient(EP, { network: "testnet", storage: { kind: "memory" } });
  for (const p of projects) {
    if (!p.viewingKey) continue;
    const birthday = await resolveBirthday({ light, firstScanHeight: p.birthdayHeight });
    const acct = await wallet.accounts.import({ viewingKey: p.viewingKey, birthday, viewOnly: true, name: p.id });
    accounts.set(p.id, acct.id);
  }
}

// Address that paid a transaction (its first transparent input's owner), or null if paid from shielded.
async function payerOf(raw) {
  const tx = await parse(Buffer.from(raw).toString("hex"));
  const vin = tx.vin[0];
  if (!vin) return null;
  const key = `${vin.txid}:${vin.vout}`;
  if (!prevAddr.has(key)) {
    const prev = await lwd.tx(vin.txid);
    prevAddr.set(key, (await parse(Buffer.from(prev.data).toString("hex"))).vout[vin.vout]?.address ?? null);
  }
  return prevAddr.get(key);
}

export async function sync() { await wallet.sync(); }

export async function read(project) {
  const accountId = accounts.get(project.id);
  if (!accountId) return { reports: [], refunds: [] };
  const deposit = BigInt(Math.round(Number(project.rules.deposit_taz) * 1e8));
  const reports = [], outgoing = [], rules = [];
  let cursor;
  do {
    const page = await wallet.getHistory({ accountId, ...(cursor ? { cursor } : {}) });
    for (const h of page.items) {
      const tx = await wallet.getTransaction({ txid: h.txid });
      if (!tx) continue;
      // Rules versions: memos the project sent (to its own address) "ZBB-RULES <version> sha256:<hex>".
      for (const o of tx.outputs) {
        if (o.memo.kind !== "text" || !o.sendingAccountIds.includes(accountId)) continue;
        const m = o.memo.text.trim().replace(/\0+$/, "").match(/^ZBB-RULES (\S+) sha256:([0-9a-f]{64})$/);
        if (m && !rules.some((r) => r.txid === h.txid)) rules.push({ version: m[1], hash: m[2], txid: h.txid, time: h.blockTime, height: h.minedHeight });
      }
      if (h.balanceDelta > 0n) {
        for (const o of tx.outputs) {
          if (!o.receivingAccountIds.includes(accountId) || o.memo.kind !== "text") continue;
          const ref = o.memo.text.trim().replace(/\0+$/, "");
          if (!(GHSA_RE.test(ref) || DEMO_RE.test(ref))) continue;
          if (o.value !== deposit) continue; // only exact-amount deposits count
          reports.push({ project: project.id, ref: ref.toUpperCase(), txid: h.txid, height: h.minedHeight, time: h.blockTime,
            amountTaz: taz(o.value), payer: tx.raw ? await payerOf(tx.raw) : null });
        }
      } else if (h.balanceDelta < 0n) {
        for (const o of tx.outputs) {
          if (o.sendingAccountIds.includes(accountId) && !o.isChange && o.address)
            outgoing.push({ txid: h.txid, to: o.address, value: o.value, time: h.blockTime, height: h.minedHeight });
        }
      }
    }
    cursor = page.nextCursor;
  } while (cursor);
  // A refund = a later payment from the project to the address that paid the deposit.
  const used = new Set();
  for (const r of reports.sort((a, b) => (a.time ?? 9e12) - (b.time ?? 9e12))) {
    const out = outgoing.find((o) => !used.has(o.txid) && r.payer && o.to === r.payer && (o.time ?? 9e12) >= (r.time ?? 0));
    if (out) { used.add(out.txid); Object.assign(r, { status: "refunded", refundTxid: out.txid, refundTime: out.time, refundTaz: taz(out.value) }); }
    else r.status = "open";
  }
  rules.sort((a, b) => (a.time ?? 9e12) - (b.time ?? 9e12));
  for (const r of reports) {
    const live = rules.filter((x) => (x.time ?? 9e12) <= (r.time ?? 0)).at(-1);
    r.rulesAtFiling = live ? { version: live.version, hash: live.hash } : null;
  }
  return { reports, outgoing, rules };
}

export async function close() { await wallet?.close(); }
