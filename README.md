# ShieldedBounty

Zcash Build Weekend 2026 · Category III, Records & Verification · testnet

One public place for bug bounties across the Zcash ecosystem. A researcher reports a bug privately
(as today, e.g. a GitHub private report), then pays a small deposit to the project's own Zcash
address with the **GHSA ID as the memo**. Anyone can see how many reports each project received, when,
and which ones were refunded. The report itself stays private, and the site holds no keys that can spend.

## 1. Team
- Name: Alzhan Armanuly
- Role: solo builder (design, code, testing). Background: smart contract auditor and bug bounty
  triage; founder of BugLaw.

## 2. Project Description
**What problem does it solve?**
- No rules on getting paid. ZCG closed its Vulnerability Bounty Program on 26 May 2026; Zebra's
  SECURITY.md says it does not pay for reports. Researchers now ask for coinholder retroactive grants
  on the forum, where threads argue about report dates, co-reporter shares and severity, with only the
  evidence the applicant picks.
- Every Zcash project takes reports its own way (Signal, GitHub private reports, email); only one
  Zcash wallet is on Immunefi.
- Bounty rules change with no history: the only proof of the rules that applied is a dated screenshot.
  (The closed ZCG programme itself handles old reports "under the terms that applied at the time of
  submission".)
- On GitHub only maintainers can publish, close or delete a report; the reporter controls nothing.

**Who is it for?** Security researchers looking for Zcash projects worth their time, Zcash projects
that want a clear public bounty page, and coinholders judging retro grant requests.

**How does it work?**
1. Each project has its own shielded address and publishes its viewing key and its rules.
2. The researcher reports the bug privately, copies the GHSA ID, opens *Submit bug*, pastes the ID and
   scans a QR / opens a ZIP 321 link: project address + deposit amount + memo = GHSA ID. They pay from
   a public address in their own wallet.
3. The site reads every project with its viewing key and shows reports filed, last report, refunds, a
   live feed, and a "Check a GHSA" lookup. Only exact-amount deposits with a GHSA memo count.
4. When a report brings value, the project refunds the deposit from its own wallet to the address that
   paid. The site shows it as **Refunded**. No refund = not refunded.
5. Each rules version is dated on-chain: the project sends its own address a memo
   `ZBB-RULES <version> sha256:<hash>`. Pages show *Rules history* and which version was live when each
   report was filed.

## 3. Zcash Integration
**How it uses Zcash:** Zcash is the record. Deposits, refunds and rules versions are Zcash transactions;
the GHSA ID and the rules hash travel in shielded memos; the public view comes from unified viewing keys.

**Tools, libraries, protocols:**
- `@zcashlabs/zcash.js` 2.0.1: light client, view-only accounts from a viewing key, sending (demo wallets)
- lightwalletd gRPC (`testnet.zec.rocks:443`), protos from `zcash/lightwalletd`
- librustzcash crates (`zcash_primitives` 0.32.1, `zcash_transparent`, `zcash_protocol`) in
  `rust/zbb-tx`, to parse transactions and find the paying address
- ZIP 321 payment links, unified addresses (Sapling + Ironwood receivers), unified full viewing keys
- Zcash Names testnet resolver (display only)

**What stays private:** the report text (it never leaves GitHub or the researcher's machine); every
spending key; the researcher's identity beyond the public address they choose to pay from.

**Who can see what:**
- Everyone (via each project's published viewing key): every deposit to that project, its amount, date,
  memo (GHSA ID), the paying address, the refunds, and the rules versions.
- Only the project and the researcher: the report itself, on GitHub.
- Only the owner: spending keys. The server holds viewing keys only.

**Which protection comes from where:** encryption of memos and amounts, and the fact that a viewing key
cannot spend, come from Zcash. Publishing the viewing keys is this app's choice, so the numbers are
public. The researcher's privacy depends on which address they pay from: paying from a public address
links that address to the report (they can use a fresh one).

## 4. Installation
- Prerequisites: Node.js 24.7+ (tested on 26), Rust stable (tested 1.100), macOS or Linux, internet
  access to `testnet.zec.rocks:443`.
- Dependencies: `@zcashlabs/zcash.js` (npm), Rust crates in `rust/zbb-tx/Cargo.toml`.
- Installation steps:
  ```bash
  npm install
  # zcash.js 2.0.1 accepts lightwalletd protocol v0.7.0-pq.1, but testnet.zec.rocks serves v0.7.0:
  sed -i.bak "s/'v0.6.0', 'v0.7.0-pq.1'/'v0.6.0', 'v0.7.0', 'v0.7.0-pq.1'/" node_modules/@zcashlabs/zcash.js/dist/src/clients/light-server-observation.js
  (cd rust/zbb-tx && cargo build --release)
  ```

## 5. Running the Project
- Configuration requirements: none for the included demo projects (their addresses, viewing keys and
  birthday heights are in `public/data/projects.json`). Optional env: `PORT` (default 8130), `LWD_URL`.
- Commands to run the project:
  ```bash
  node server.js     # then open http://127.0.0.1:8130
  ```
  The first chain read takes about 10–30 seconds.

## 6. Testing
- Steps to test the project:
  1. `npm test`: unit tests for hashing and payload encoding.
  2. Bounties page: Demo Wallet shows 2 reports and 1 refund; the live feed lists them.
  3. Demo Wallet page: transactions `GHSA-DEMO-0002-TEST` (Refunded) and `GHSA-DEMO-0003-TEST` (Open)
     with explorer links; *Rules history* shows the version dated on-chain.
  4. *Check a GHSA* → `GHSA-demo-0002-test`.
  5. *Submit bug* on any project → paste a GHSA ID.
  6. *Project login* → paste the Demo Wallet viewing key (bottom of its page).
  7. Full flow with your own test wallets (testnet only): `node scripts/setup-demo.mjs` creates new
     project and researcher wallets (seeds stay in the git-ignored `.state/`). Get test coins to the
     researcher's public address (`node scripts/wallet.mjs researcher address`) from
     faucet.testnet.valargroup.dev, pay a payment link with
     `FROM=public node scripts/wallet.mjs researcher pay "<zcash:… link>"`, refund with
     `node scripts/wallet.mjs <project> pay "<refund link>"`, date rules with
     `node scripts/commit-rules.mjs <project>`.
- Expected results: 7 tests pass; step 4 shows the filing date and Refunded; step 5 shows a QR and a
  payment link with the project address, 0.005 TAZ and the GHSA ID as memo; step 6 lists the project's
  reports with a refund link for the open one; in step 7 a new report appears after one block (~75 s)
  and turns Refunded after the refund confirms.

## 7. Project Limitations
- Incomplete features: Zcash Names for project addresses are looked up but not registered (a paid
  claim); deposits from shielded wallets and refunds into shielded addresses are not supported yet; the
  project login uses the public viewing key, so it hides nothing (fine today, not real access control).
- Known issues: the zcash.js protocol-version patch above is needed; refunds return the deposit minus
  the network fee; Zebra and Zingo pages are **unofficial examples** built from their public
  SECURITY.md, and no project has signed up; testnet only. A deposit was proposed on the Zcash forum in
  Aug 2026 ("Fixing Bug Bounties in the AI Era") and got pushback as a barrier; here it is small and
  returned when the report brings value.

## Built before vs during the event, reuse and AI
- Before the event: only the idea (the author's ZCG RFP idea form of 11 Dec 2026 about a transparent,
  Zcash-native bug bounty). No code.
- During Build Weekend (19–20 Dec 2026): all code in this repository.
- Reused: `@zcashlabs/zcash.js` (MIT), librustzcash crates (MIT/Apache-2.0), lightwalletd protos (MIT),
  `qrcode-generator` by Kazuhiko Arase (MIT, `public/lib/qrcode.js`). Severity text on the demo pages
  is summarized from the ZCG Vulnerability Bounty Program (April 2026), which adapted Immunefi's
  classification v2.3. Page style follows z.cash (colours, DM Serif Display + Inter).
- AI: most code was written with Claude (Anthropic) under the author's direction; the author reviewed
  it and tested every flow on testnet.
- In the repo but not used by the app: an OP_RETURN transaction builder in `rust/zbb-tx` (an earlier
  design, kept for the roadmap).

## Roadmap
Shielded deposits and refunds · public AI pre-triage paid per report · anonymous researcher reputation
(trusted researchers skip the deposit) · a public bounty pool with committee (FROST) payouts · real
project login ("log in with Zcash") · every Zcash project onboarded.

## License
MIT
