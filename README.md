# ShieldedBounty (testnet)

**Zcash Build Weekend 2026 · Category III, Records & Verification**

One public place for bug bounties across the Zcash ecosystem. Each project lists its rules; researchers
report privately (GitHub private report, as today) and pay a small deposit whose **memo is the GHSA ID**.
Everyone can see how many reports each project received, when, and which ones were refunded, while the
reports themselves stay private. The hub holds **no keys that can spend**.

## The problem
- No rules on getting paid: ZCG closed its bounty programme on 26 May 2026; Zebra's policy says it does
  not pay for reports. Researchers now ask for coinholder retro grants on the forum, where threads argue
  about report dates, co-reporter shares and severity.
- Every project has its own reporting channel; only one Zcash wallet is on Immunefi.
- Rules change with no history: the only proof of the rules that applied is a dated screenshot.
- On GitHub, only maintainers can publish, close or delete a report; the reporter controls nothing.

## How it works
1. **Each project has its own shielded address and publishes its viewing key.** The key lets anyone
   read that account (amounts, dates, memos) and cannot spend.
2. **Researcher:** reports the bug privately, copies the GHSA ID, and on the hub clicks *Submit bug*.
   The hub makes a ZIP 321 payment link + QR (project address, deposit amount, memo = GHSA ID). The
   researcher pays **from a public address in their own wallet**.
3. **Public log:** the hub reads every project with its viewing key: reports filed, last report,
   refunds, and the address that paid each deposit. Only exact-amount deposits with a GHSA memo count.
4. **Refund = the report brought value.** The project logs in with its viewing key, sees open reports
   and gets a refund link back to the paying address, which it signs **in its own wallet**. The hub
   then shows *Refunded*. No refund = not refunded.
5. **Dated rules:** a project dates each rules version by sending its own address a memo
   `ZBB-RULES <version> sha256:<hash>`. The page shows *Rules history* and which version was live when
   each report was filed. The exact rules of each version are kept in `public/data/rules/`.
6. **Check a GHSA:** anyone types a GHSA ID and sees when it was filed and whether it was refunded.

## Zcash features used
Shielded memos · unified viewing keys (selective disclosure) · ZIP 321 payment links · transparent
inputs to identify the refund address · light client (lightwalletd gRPC) · Zcash Names (display).

## Run it
```bash
npm install
# zcashjs 2.0.1 accepts lightwalletd protocol v0.7.0-pq.1 but testnet.zec.rocks serves v0.7.0:
sed -i '' "s/'v0.6.0', 'v0.7.0-pq.1'/'v0.6.0', 'v0.7.0', 'v0.7.0-pq.1'/" node_modules/@zcashlabs/zcash.js/dist/src/clients/light-server-observation.js
(cd rust/zbb-tx && cargo build --release)   # tx parser + mnemonic tool
node server.js                               # http://127.0.0.1:8130
```
Demo setup (creates test wallets for the demo projects and a researcher, testnet only):
`node scripts/setup-demo.mjs`, then `node scripts/wallet.mjs <who> address|balance|pay|paymany`
and `node scripts/commit-rules.mjs <project>`. Test coins: faucet.testnet.valargroup.dev (accepts
transparent addresses).

## What was built this weekend, what was reused
- Built: the hub server and pages, the viewing-key reader (`reader.js`), the gRPC client (`lwd.js`),
  the Rust tool (`rust/zbb-tx`: transaction parsing, mnemonic, and an OP_RETURN builder kept for the
  roadmap), demo scripts.
- Reused: `@zcashlabs/zcash.js` (light client, view-only wallet, sending), lightwalletd protos from
  `zcash/lightwalletd`, `zcash_primitives` / `zcash_transparent` (librustzcash), `qrcode-generator`
  (MIT), the Zcash Names resolver API. Severity levels on the demo pages are summarized from the ZCG
  Vulnerability Bounty Program (April 2026), which adapted Immunefi's classification v2.3.
- AI: most code was written with Claude (Anthropic) under the author's direction and review.

## Honest limits
- Testnet only. Zebra and Zingo pages are **unofficial examples** built from their public SECURITY.md
  files; no project has signed up.
- A deposit was proposed on the Zcash forum in Aug 2026 ("Fixing Bug Bounties in the AI Era") and got
  pushback as a barrier; here it is small and refunded when the report brings value.
- The viewing-key login shows what is already public; private project features need real login.
- Researchers must pay from a public address for the refund to find its way back.

## Roadmap
Shielded deposits with refunds to shielded addresses · keys only in the browser · optional report-text
hash for duplicate disputes · public AI pre-triage paid per report · a public bounty pool with
committee (FROST) payouts · anonymous researcher reputation · every Zcash project onboarded.
