// Demo stand-in for each party's OWN wallet (testnet). The hub server never uses this.
//   node scripts/wallet.mjs <who> address            who = researcher | zebra | zingo | demo-wallet
//   node scripts/wallet.mjs <who> balance
//   node scripts/wallet.mjs <who> pay <zcash:URI | address> [amountZec] [memo]
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createLightClient, createWalletClient, resolveBirthday, accountIndex, parseZec, formatZec } from "@zcashlabs/zcash.js";

const EP = "https://testnet.zec.rocks:443";
const secrets = JSON.parse(readFileSync(fileURLToPath(new URL("../.state/demo-wallets.json", import.meta.url)), "utf8"));
const [who, cmd, target, amountArg, memoArg] = process.argv.slice(2);
const s = secrets[who];
if (!s) { console.error(`unknown wallet ${who}`); process.exit(1); }

function parseUri(u) {
  if (!u.startsWith("zcash:")) return { to: u, amount: amountArg, memo: memoArg };
  const [addr, q] = u.slice(6).split("?");
  const p = new URLSearchParams(q || "");
  const m = p.get("memo");
  const memo = m ? Buffer.from(m.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8") : undefined;
  return { to: addr, amount: p.get("amount"), memo };
}

const light = await createLightClient(EP, { network: "testnet" });
const birthday = await resolveBirthday({ light, firstScanHeight: s.birthdayHeight });
const wallet = await createWalletClient(EP, {
  network: "testnet", storage: { kind: "memory" },
  transactionPolicy: { spendPools: process.env.FROM === "public" ? ["transparent"] : process.env.FROM === "sapling" ? ["sapling"] : ["ironwood", "transparent"], transparent: "allow-owned", changePool: "ironwood", feeRule: "zip317-standard",
    confirmations: { trusted: 1, untrusted: 1, allowZeroConfirmationShielding: false }, expiry: { kind: "offset", blocks: 40 }, lockExpiryBlocks: 40, shieldingThreshold: 100000n,
    freshness: { mode: "catch-up", maxLagBlocks: 10, timeoutMs: 120000 } },
});
const imp = await wallet.accounts.import({ mnemonic: new TextEncoder().encode(s.mnemonic), accountIndex: accountIndex(0), birthday });
const accountId = imp.account.id;
const binding = await wallet.accounts.attachSigner({ accountId, signer: imp.signer });
try {
  if (cmd === "address") {
    console.log(JSON.stringify({ transparent: (await wallet.addresses.next({ accountId, request: { format: "transparent" } })).address }));
  } else {
    await wallet.sync();
    const b = await wallet.getBalance({ accountId });
    if (cmd === "balance") {
      const a = b.amounts;
      console.log(JSON.stringify(a, (k, v) => (typeof v === "bigint" ? formatZec(v) : v)));
    } else if (cmd === "paymany") {
      // target = JSON [{to, amount, memo?}]
      const payments = JSON.parse(target).map((p) => ({ to: p.to, amount: parseZec(p.amount), ...(p.memo ? { memo: { text: p.memo } } : {}) }));
      const proposal = await wallet.propose({ accountId, payments, idempotencyKey: `${who}-${Date.now()}` });
      const pending = await wallet.send({ proposal });
      console.log(JSON.stringify({ sent: true, operationId: pending.operationId }));
    } else if (cmd === "pay") {
      const { to, amount, memo } = parseUri(target);
      const proposal = await wallet.propose({ accountId, to, amount: parseZec(amount), ...(memo ? { memo: { text: memo } } : {}), idempotencyKey: `${who}-${Date.now()}` });
      const pending = await wallet.send({ proposal });
      console.log(JSON.stringify({ sent: true, txids: pending.txids ?? pending.txid ?? null, operationId: pending.operationId }));
    }
  }
} finally {
  await binding.dispose?.(); await wallet.close(); await imp.signer.dispose?.();
}
process.exit(0);
