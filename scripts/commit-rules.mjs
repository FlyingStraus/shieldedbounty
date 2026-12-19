// Dates a project's current rules on-chain: saves the exact rules as public/data/rules/<id>/<version>.json
// and has the PROJECT'S OWN wallet send its own address a tiny payment with memo
// "ZBB-RULES <version> sha256:<hash>". Anyone with the viewing key sees when each version went live.
//   node scripts/commit-rules.mjs <projectId>
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { rulesHash, toHex, canonicalJson } from "../public/lib/zbb.js";

const root = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const id = process.argv[2];
const { projects } = JSON.parse(readFileSync(root("public/data/projects.json"), "utf8"));
const p = projects.find((x) => x.id === id);
if (!p) { console.error("unknown project"); process.exit(1); }
const hash = toHex(await rulesHash(p.rules));
const dir = root(`public/data/rules/${id}`);
mkdirSync(dir, { recursive: true });
writeFileSync(`${dir}/${p.rules.version}.json`, canonicalJson(p.rules));
const memo = `ZBB-RULES ${p.rules.version} sha256:${hash}`;
console.log(memo);
const out = execFileSync("node", [root("scripts/wallet.mjs"), id, "paymany", JSON.stringify([{ to: p.address, amount: "0.0001", memo }])], { encoding: "utf8" });
console.log(out.trim().split("\n").at(-1));
