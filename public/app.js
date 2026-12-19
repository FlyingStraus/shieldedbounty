import { rulesHash, toHex } from "/lib/zbb.js";

const $view = document.getElementById("view");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const short = (s, a = 10, b = 6) => (s && s.length > a + b + 1 ? `${s.slice(0, a)}…${s.slice(-b)}` : s ?? "");
const ago = (t) => {
  if (!t) return "pending";
  const s = Math.max(0, Date.now() / 1000 - t);
  if (s < 90) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
};
const fmt = (t) => (t ? new Date(t * 1000).toISOString().replace("T", " ").slice(0, 16) + " UTC" : "pending");
const tx = (id, label = "tx") => `<a href="/tx/${id}" target="_blank" rel="noopener">${esc(label)}</a>`;
const status = (r) => r.status === "refunded"
  ? `<span class="badge ok">Refunded</span>`
  : `<span class="badge warn">Open</span>`;

async function api(path, body) {
  const res = await fetch(`/api/${path}`, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {});
  const j = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok || j.error) throw new Error(j.error || `HTTP ${res.status}`);
  return j;
}

const qrSvg = (text) => { try { const q = qrcode(0, "M"); q.addData(text); q.make(); return q.createSvgTag({ cellSize: 4, margin: 2 }); } catch { return ""; } };

// ---------- ching: sound + highlight for new reports ----------
const seen = new Set(JSON.parse(localStorage.getItem("seen") || "[]"));
let soundOn = localStorage.getItem("sound") === "1";
function ching() {
  if (!soundOn) return;
  const a = new (window.AudioContext || window.webkitAudioContext)();
  [[1568, 0], [2093, 0.09]].forEach(([f, d]) => {
    const o = a.createOscillator(), g = a.createGain();
    o.type = "triangle"; o.frequency.value = f; o.connect(g); g.connect(a.destination);
    g.gain.setValueAtTime(0.0001, a.currentTime + d); g.gain.exponentialRampToValueAtTime(0.25, a.currentTime + d + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + d + 0.5); o.start(a.currentTime + d); o.stop(a.currentTime + d + 0.55);
  });
}
function toast(html) {
  const el = document.createElement("div"); el.className = "toast"; el.innerHTML = html; document.body.appendChild(el);
  setTimeout(() => el.remove(), 5000);
}

// ---------- bounties list ----------
async function bounties() {
  const [{ projects, syncedAt, error }, { items }] = await Promise.all([api("projects"), api("feed")]);
  $view.innerHTML = `
    <h1>Bug bounties across Zcash</h1>
    <p class="lead">One place, one set of steps. Your report stays private on GitHub; the GHSA ID, your deposit and the
      project's refund sit on Zcash, so anyone can see what was filed and what was refunded.</p>
    <div class="row" style="justify-content:space-between"><h2>Live: new reports</h2><button class="ghost" id="snd">${soundOn ? "Sound on" : "Sound off"}</button></div>
    <div class="feed">${items.length ? items.map((r) => `
      <div class="feed-item ${seen.size && !seen.has(r.txid) ? "fresh" : ""}"><span class="dot"></span> New report to <a href="#/b/${r.project}">${esc(r.projectName)}</a>
        <span class="note">· ${esc(ago(r.time))} · ${status(r)}</span></div>`).join("") : `<p class="note">No reports yet.</p>`}</div>
    <h2>Bounties</h2>
    <table class="list"><thead><tr><th>Project</th><th>Reports</th><th>Refunded</th><th>Last report</th><th>Deposit</th><th></th></tr></thead><tbody>
    ${projects.map((p) => `<tr>
      <td><b>${esc(p.name)}</b><div class="note">${esc(p.maintainer)} ${p.official ? "" : `· <span class="badge warn">unofficial example</span>`}</div></td>
      <td>${p.stats.total}</td><td>${p.stats.refunds}</td><td>${esc(p.stats.lastTime ? ago(p.stats.lastTime) : "—")}</td>
      <td>${esc(p.rules.deposit_taz)} TAZ</td><td><a class="btn" href="#/b/${p.id}">View bounty</a></td></tr>`).join("")}
    </tbody></table>
    <p class="note">${error ? `Chain read error: ${esc(error)}` : `Read from Zcash testnet ${esc(ago(syncedAt / 1000))}.`}</p>`;
  const fresh = items.filter((r) => !seen.has(r.txid));
  if (seen.size && fresh.length) { ching(); fresh.forEach((r) => toast(`New report submitted to <b>${esc(r.projectName)}</b>`)); }
  items.forEach((r) => seen.add(r.txid)); localStorage.setItem("seen", JSON.stringify([...seen]));
  document.getElementById("snd").onclick = () => { soundOn = !soundOn; localStorage.setItem("sound", soundOn ? "1" : "0"); if (soundOn) ching(); route(); };
}

// ---------- project page ----------
async function project(id) {
  const { project: p, reports, rules: history } = await api(`project/${id}`);
  const r = p.rules;
  const h = toHex(await rulesHash(r));
  $view.innerHTML = `
    <p><a href="#/">← Bounties</a></p>
    <div class="proj">
      <div class="proj-main">
        <h1>${esc(p.name)}</h1>
        <p class="note">${esc(p.maintainer)} ${p.official ? `· <span class="badge ok">demo project</span>` : `· <span class="badge warn">unofficial example, from <a href="${esc(p.source)}" target="_blank">their SECURITY.md</a></span>`}
          ${p.github ? `· <a href="${esc(p.github)}" target="_blank">GitHub</a>` : ""} · <span class="badge" data-zns="${esc(p.zns)}" data-demo="${p.znsDemo ? 1 : ""}">${esc(p.zns)}.zcash</span></p>
        <div class="box"><b>What to submit</b>
          <ol class="steps"><li>Report the bug the way this project asks (below). Copy the GHSA ID it gives you.</li>
          <li>Click <b>Submit bug</b>, paste the GHSA ID, pay ${esc(r.deposit_taz)} TAZ from your wallet's public address. The GHSA ID goes in the payment memo.</li>
          <li>When the report brings value to the project, it refunds your deposit to the address that paid. Anyone can see it here.</li></ol></div>
        <h2>Scope</h2><ul>${r.scope.map((s) => `<li>${esc(s)}</li>`).join("")}</ul>
        <h2>Critical means</h2><p>${esc(r.critical_means)}</p>
        <h2>How to report</h2><ol class="steps">${r.how_to_report.map((s) => `<li>${esc(s)}</li>`).join("")}</ol>
        ${r.severity ? `<h2>Severity</h2><table>${r.severity.map((s) => `<tr><th>${esc(s.level)}</th><td>${esc(s.means)}</td></tr>`).join("")}</table><p class="note">${esc(r.severity_source || "")}</p>` : ""}
        ${r.duplicates ? `<h2>Duplicates</h2><p>${esc(r.duplicates)}</p>` : ""}
        <h2>Payout</h2><p>${esc(r.payout)}</p>
        <h2>Response times</h2><p>${esc(r.response || "Not stated.")}</p>
        <h2>Credit</h2><p>${esc(r.credit)}</p>
        <h2>Deposit and refund</h2><p>${esc(r.deposit_taz)} TAZ. Refunded when: ${esc(r.refund_when)}</p>
        <h2>Disclosure</h2><p>${esc(r.disclosure)}</p>
        ${p.custom ? `<div class="box"><b>From the project</b><p>${esc(p.custom)}</p></div>` : ""}
        <div class="box"><div class="row"><b>Rules v${esc(r.version)}</b>
          ${history.at(-1)?.hash === h ? `<span class="badge ok">dated on-chain ${esc(fmt(history.at(-1).time))}</span> ${tx(history.at(-1).txid)}`
            : history.length ? `<span class="badge bad">changed since the last on-chain version</span>` : `<span class="badge">not dated on-chain yet</span>`}
          <button class="ghost" id="rh">Rules history (${history.length})</button></div>
          <div class="note mono">sha256 ${h}</div>
          <div id="rhl" hidden><table><thead><tr><th>Version</th><th>Live from</th><th>sha256</th><th></th></tr></thead><tbody>
          ${history.slice().reverse().map((x) => `<tr><td>${esc(x.version)}</td><td>${esc(fmt(x.time))}</td><td class="mono">${esc(short(x.hash, 12, 6))}</td>
            <td><a href="/data/rules/${p.id}/${esc(x.version)}.json" target="_blank">rules</a> · ${tx(x.txid)}</td></tr>`).join("") || `<tr><td colspan="4" class="note">No versions on-chain yet.</td></tr>`}
          </tbody></table></div></div>
        <h2>Transactions</h2>
        <table><thead><tr><th>GHSA</th><th>Filed</th><th>Rules at filing</th><th>Deposit</th><th>Status</th><th>Links</th></tr></thead><tbody>
        ${reports.map((x) => `<tr><td class="mono">${esc(x.ref)}</td><td>${esc(fmt(x.time))}</td><td>${x.rulesAtFiling ? esc("v" + x.rulesAtFiling.version) : `<span class="note">none dated</span>`}</td><td>${esc(x.amountTaz)} TAZ</td>
          <td>${status(x)}${x.refundTime ? ` <span class="note">${esc(fmt(x.refundTime))}</span>` : ""}</td>
          <td>${tx(x.txid, "deposit")}${x.refundTxid ? ` · ${tx(x.refundTxid, "refund")}` : ""}</td></tr>`).join("") || `<tr><td colspan="5" class="note">No reports yet.</td></tr>`}
        </tbody></table>
        <h2>Public keys</h2>
        <p class="note">Deposit address</p><p class="mono">${esc(p.address)}</p>
        <p class="note">Viewing key (lets anyone read this account; cannot spend)</p>
        <div class="vk" id="vk">${esc(p.viewingKey)}</div><button class="ghost" id="vkc">Copy viewing key</button>
      </div>
      <aside class="proj-side">
        <a class="btn big" href="#/b/${p.id}/submit">Submit bug</a>
        <div class="stat"><b>${p.stats.total}</b><span>reports submitted</span></div>
        <div class="stat"><b>${esc(p.stats.lastTime ? ago(p.stats.lastTime) : "—")}</b><span>last report</span></div>
        <div class="stat"><b>${p.stats.refunds}</b><span>refunds</span></div>
        <div class="box"><b>Check a GHSA</b><input id="g" placeholder="GHSA-xxxx-xxxx-xxxx"><button class="ghost" id="gb">Check</button><div id="gr" class="note"></div></div>
      </aside>
    </div>`;
  document.getElementById("gb").onclick = () => checkInto(document.getElementById("g").value, document.getElementById("gr"));
  document.getElementById("rh").onclick = () => { const l = document.getElementById("rhl"); l.hidden = !l.hidden; };
  document.getElementById("vkc").onclick = (e) => { navigator.clipboard.writeText(p.viewingKey); e.target.textContent = "Copied"; };
  resolveNames();
}

async function submit(id) {
  const { project: p } = await api(`project/${id}`);
  $view.innerHTML = `
    <p><a href="#/b/${p.id}">← ${esc(p.name)}</a></p>
    <h1>Submit a bug to ${esc(p.name)}</h1>
    <ol class="steps">
      <li>Report it privately the way ${esc(p.name)} asks (see the bounty page) and copy the GHSA ID.</li>
      <li>Paste it here.</li>
      <li>Pay with your wallet, <b>from a public (transparent) address</b>: the refund goes back to the address that paid.</li>
    </ol>
    <label>GHSA ID</label><input id="ghsa" placeholder="GHSA-xxxx-xxxx-xxxx">
    <button id="go">Get payment link</button>
    <div id="out"></div>`;
  document.getElementById("go").onclick = async () => {
    const out = document.getElementById("out");
    try {
      const r = await api(`pay/${p.id}/${encodeURIComponent(document.getElementById("ghsa").value.trim())}`);
      out.innerHTML = `<div class="box">
        <p>Your wallet will be pre-filled with:</p>
        <table><tr><th>To</th><td class="mono">${esc(r.address)}</td></tr><tr><th>Amount</th><td>${esc(r.amount)} TAZ</td></tr><tr><th>Memo</th><td class="mono">${esc(r.memo)}</td></tr></table>
        <div class="qr">${qrSvg(r.uri)}</div>
        <p><a class="btn" href="${esc(r.uri)}">Open in wallet</a> <button class="ghost" id="cp">Copy payment link</button></p>
        <p class="note mono">${esc(r.uri)}</p>
        <p class="note">After one block (about 75 seconds) your report appears on the bounty page.</p></div>`;
      document.getElementById("cp").onclick = () => navigator.clipboard.writeText(r.uri);
    } catch (e) { out.innerHTML = `<p class="err">${esc(e.message)}</p>`; }
  };
}

// ---------- GHSA check ----------
async function checkInto(id, el) {
  try {
    const r = await api(`ghsa/${encodeURIComponent(id.trim())}`);
    el.innerHTML = r.reports.length
      ? r.reports.map((x) => `<p><b>${esc(x.ref)}</b> filed ${esc(fmt(x.time))} to <a href="#/b/${x.project}">${esc(x.project)}</a>: ${status(x)} ${tx(x.txid, "deposit")}${x.refundTxid ? ` · ${tx(x.refundTxid, "refund")}` : ""}</p>`).join("")
      : `<p>No deposit with this GHSA ID on-chain.</p>`;
  } catch (e) { el.innerHTML = `<p class="err">${esc(e.message)}</p>`; }
}
function check() {
  $view.innerHTML = `<h1>Check a GHSA ID</h1><p class="lead">See when a report was filed on Zcash and whether the project refunded it.</p>
    <label>GHSA ID</label><input id="g" placeholder="GHSA-xxxx-xxxx-xxxx"><button id="gb">Check</button><div id="gr"></div>`;
  document.getElementById("gb").onclick = () => checkInto(document.getElementById("g").value, document.getElementById("gr"));
}

// ---------- project login ----------
function account() {
  const saved = sessionStorage.getItem("vk") || "";
  $view.innerHTML = `<h1>Project login</h1>
    <p class="lead">Log in with your project's <b>viewing key</b>. It can read your bounty account but can't move money.
    Never paste a spending key or seed phrase into any website.</p>
    <label>Viewing key</label><input id="vk" value="${esc(saved)}" placeholder="uviewtest1…"><button id="in">Log in</button><div id="acc"></div>`;
  const go = async () => {
    const vk = document.getElementById("vk").value.trim();
    const el = document.getElementById("acc");
    try {
      const r = await api("account", { viewingKey: vk });
      sessionStorage.setItem("vk", vk);
      el.innerHTML = `<h2>${esc(r.project.name)}: reports</h2>
        <p class="note">To refund, open the link in your project wallet and sign. The refund goes to the address that paid; the network fee comes out of it.</p>
        <table><thead><tr><th>GHSA</th><th>Filed</th><th>Paid from</th><th>Status</th><th>Action</th></tr></thead><tbody>
        ${r.reports.map((x) => `<tr><td class="mono">${esc(x.ref)}</td><td>${esc(fmt(x.time))}</td><td class="mono">${esc(short(x.payer))}</td><td>${status(x)}</td>
          <td>${x.refundUri ? `<a class="btn" href="${esc(x.refundUri)}">Refund in wallet</a>` : x.refundTxid ? tx(x.refundTxid, "refund tx") : "—"}</td></tr>`).join("") || `<tr><td colspan="5" class="note">No reports yet.</td></tr>`}
        </tbody></table>`;
    } catch (e) { el.innerHTML = `<p class="err">${esc(e.message)}</p>`; }
  };
  document.getElementById("in").onclick = go;
  if (saved) go();
}

function guide() {
  $view.innerHTML = `<h1>How it works</h1>
    <ol class="steps">
      <li><b>Pick a bounty</b> and read its rules.</li>
      <li><b>Report the bug privately</b> the way the project asks (usually a GitHub private report). Copy the GHSA ID.</li>
      <li><b>Submit bug</b> on the bounty page: paste the GHSA ID and pay the deposit from a public address in your own wallet. The GHSA ID travels in the payment memo; nothing else leaves your machine.</li>
      <li><b>Everyone sees it:</b> each project publishes a viewing key, so this site (or anyone) can count reports, dates and refunds. Nobody can read the report itself.</li>
      <li><b>Refund:</b> when the report brings value to the project, the project refunds the deposit from its own wallet to the address that paid. That shows here as <b>Refunded</b>.</li>
      <li><b>Retro grant?</b> Link your deposit and refund transactions in your forum post.</li>
    </ol>
    <h2>Why a deposit?</h2><p>Spam costs money; honest reports get it back.</p>
    <h2>Who holds keys?</h2><p>Nobody but you and the project. This site only reads with public viewing keys and makes payment links you sign yourself.</p>`;
}

async function resolveNames() {
  for (const el of document.querySelectorAll("[data-zns]")) {
    try {
      const r = await api(`zns/${encodeURIComponent(el.dataset.zns)}`);
      el.textContent = `${el.dataset.zns}.zcash ${r.address ? "✓ ZNS" : "· not registered"}${el.dataset.demo ? " · demo name, not this address" : ""}`;
      if (r.address) el.classList.add("ok");
    } catch { /* leave as is */ }
  }
}

async function route() {
  const path = (location.hash.slice(1) || "/").split("?")[0];
  document.querySelectorAll("nav a").forEach((a) => a.classList.toggle("on", a.getAttribute("href") === `#${path}`));
  try {
    let m;
    if (path === "/") return await bounties();
    if ((m = path.match(/^\/b\/([a-z0-9-]+)\/submit$/))) return await submit(m[1]);
    if ((m = path.match(/^\/b\/([a-z0-9-]+)$/))) return await project(m[1]);
    if (path === "/check") return check();
    if (path === "/account") return account();
    if (path === "/guide") return guide();
    $view.innerHTML = `<p class="err">Not found.</p>`;
  } catch (e) { $view.innerHTML = `<p class="err">${esc(e.message)}</p>`; }
}
async function ticker() {
  try {
    const { items } = await api("feed");
    const el = document.getElementById("ticker"), run = document.getElementById("tickrun");
    if (!items.length) return;
    const bits = items.map((r) => `<span>New report · <b>${esc(r.projectName)}</b> · ${esc(ago(r.time))} · ${r.status === "refunded" ? "REFUNDED" : "OPEN"}</span>`).join("");
    // Repeat until one half is wider than the screen, then double it: the -50% scroll loops with no gap.
    el.hidden = false; run.innerHTML = bits;
    let half = bits; while (run.scrollWidth < innerWidth * 1.2 && half.length < 200000) { half += bits; run.innerHTML = half; }
    run.innerHTML = half + half;
    run.style.animationDuration = `${Math.max(20, run.scrollWidth / 2 / 60)}s`;
  } catch { /* ticker is optional */ }
}
// Themes: cypher (Zcash dark), clean (z.cash light), plain. ?theme=clean also works.
const THEMES = { zcash: "/theme-zcash.css", cypher: "/theme-cypher.css", clean: "/theme-clean.css", plain: "" };
function setTheme(name) {
  const l = document.getElementById("theme");
  if (THEMES[name]) { l.href = THEMES[name]; l.disabled = false; } else l.disabled = true;
  localStorage.setItem("theme", name);
  document.getElementById("themeToggle").textContent = `theme: ${name} (switch)`;
}
setTheme(new URLSearchParams(location.search).get("theme") || localStorage.getItem("theme") || "zcash");
document.getElementById("themeToggle").onclick = (e) => {
  e.preventDefault(); const order = Object.keys(THEMES);
  setTheme(order[(order.indexOf(localStorage.getItem("theme")) + 1) % order.length]);
};
ticker(); setInterval(ticker, 30000);
addEventListener("hashchange", route);
route();
setInterval(() => { if ((location.hash || "#/") === "#/") route(); }, 30000);
