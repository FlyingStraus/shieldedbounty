// One-time demo setup (testnet): creates a wallet for each demo project and one researcher wallet.
// Seeds go to .state/demo-wallets.json (gitignored). They stand in for each party's OWN wallet:
// the hub server never reads this file. Public parts (address, viewing key) go to public/data/projects.json.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createLightClient, createWalletClient, resolveBirthday, accountIndex, viewing } from "@zcashlabs/zcash.js";

const EP = "https://testnet.zec.rocks:443";
const root = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const SECRETS = root(".state/demo-wallets.json");
const PROJECTS = root("public/data/projects.json");
const mnemonic = () => JSON.parse(execFileSync(root("rust/zbb-tx/target/release/zbb-tx"), ["mnemonic"])).mnemonic;

mkdirSync(root(".state"), { recursive: true });
const secrets = existsSync(SECRETS) ? JSON.parse(readFileSync(SECRETS, "utf8")) : {};
const data = JSON.parse(readFileSync(PROJECTS, "utf8"));
const light = await createLightClient(EP, { network: "testnet" });
const tip = await light.getTip();
const birthdayHeight = tip.height - 20;
const birthday = await resolveBirthday({ light, firstScanHeight: birthdayHeight });

async function open(words) {
  const wallet = await createWalletClient(EP, { network: "testnet", storage: { kind: "memory" } });
  const imp = await wallet.accounts.import({ mnemonic: new TextEncoder().encode(words), accountIndex: accountIndex(0), birthday });
  const desc = await imp.signer.getAccount({ network: wallet.network, selector: { kind: "derived", accountIndex: accountIndex(0) } });
  const ufvk = await viewing.export({ account: desc, format: "ufvk", acknowledge: "discloses-viewing-authority" });
  const shielded = await wallet.addresses.next({ accountId: imp.account.id, request: { format: "unified", transparent: "omit", sapling: "require", ironwood: "require" } });
  const transparent = await wallet.addresses.next({ accountId: imp.account.id, request: { format: "unified", transparent: "require", sapling: "omit", ironwood: "omit" } }).catch(() => null);
  await wallet.close(); await imp.signer.dispose?.();
  return { ufvk, address: shielded.address, transparentUa: transparent?.address ?? null };
}

for (const p of data.projects) {
  if (p.address) continue;
  const words = secrets[p.id]?.mnemonic ?? mnemonic();
  const w = await open(words);
  secrets[p.id] = { mnemonic: words, birthdayHeight };
  Object.assign(p, { address: w.address, viewingKey: w.ufvk, birthdayHeight });
  console.log(`${p.id}: ${w.address.slice(0, 24)}…`);
}
if (!secrets.researcher) {
  const words = mnemonic();
  const w = await open(words);
  secrets.researcher = { mnemonic: words, birthdayHeight, transparentUa: w.transparentUa };
  console.log("researcher transparent:", w.transparentUa);
}
writeFileSync(SECRETS, JSON.stringify(secrets, null, 1));
writeFileSync(PROJECTS, JSON.stringify(data, null, 2) + "\n");
process.exit(0);
