import { TOKENS, FIATS, bySymbol } from "./lib/tokens.js";
import { randomReference, isAddress } from "./lib/base58.js";
import { buildTransferURL, fiatToRaw, formatRaw, encodeConfig, decodeConfig } from "./lib/pay.js";
import { conversionCost, verdict, deepestPool } from "./lib/quote.js";
import { loadQuotes, loadPools, findPayment, WSOL } from "./lib/data.js";
import { isPaid } from "./lib/verify.js";

const DEFAULT_RPC = "https://api.mainnet-beta.solana.com";
const HOLD_MS = 10 * 60 * 1000;
const app = document.getElementById("app");
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = (v, cur) => new Intl.NumberFormat("en", { style: "currency", currency: cur.toUpperCase(),
  ...(v > 0 && v < 0.01 ? { maximumSignificantDigits: 3 } : {}) }).format(v);
const short = (a) => a.slice(0, 4) + "…" + a.slice(-4);
const qrImg = (text) => { const q = qrcode(0, "M"); q.addData(text); q.make(); return q.createDataURL(6, 2); };
let poll = null;

function route() {
  clearInterval(poll);
  const h = location.hash.replace(/^#/, "");
  if (h === "demo") return checkout(demoConfig(), true);
  if (h === "demo-big") return checkout({ ...demoConfig(), price: 20000, currency: "usd", label: "Used motorbike", maxCostPct: 1 }, true);
  const cfg = h ? decodeConfig(h) : null;
  if (cfg) return checkout(cfg, false);
  setup(h ? "That checkout link is incomplete or broken." : "");
}
window.addEventListener("hashchange", route);

function demoConfig() {
  return { recipient: "11111111111111111111111111111111", price: 25, currency: "eur", label: "Coffee beans, 1 kg",
           message: "Thanks for your order", tokens: TOKENS.map((t) => t.symbol), maxCostPct: 2, rpc: "" };
}

// ---------- merchant setup ----------
function setup(error) {
  app.innerHTML = `
  <section class="card">
    <h1>Make a checkout link</h1>
    <p class="hint">Set a price in your own currency. Your customer picks any token you accept, sees the exact amount at today's rate, and pays from their own wallet straight to yours. No account, no sign-up, no fees from us. See a demo checkout: <a href="#demo">a €25 coffee order</a> or <a href="#demo-big">a $20,000 sale</a>, where thin tokens are switched off.</p>
    ${error ? `<p class="err">${esc(error)}</p>` : ""}
    <form id="f">
      <label for="to">Your Solana wallet address (where payments go)</label>
      <input id="to" required autocomplete="off" spellcheck="false" placeholder="e.g. 7xKX…">
      <div class="row">
        <div><label for="price">Price</label><input id="price" type="number" min="0.01" step="0.01" required value="25"></div>
        <div><label for="cur">Currency</label><select id="cur">${FIATS.map((f) => `<option value="${f}">${f.toUpperCase()}</option>`).join("")}</select></div>
      </div>
      <label for="label">What it's for (shown to the customer)</label>
      <input id="label" maxlength="60" placeholder="Invoice 1042, logo design">
      <label for="msg">Thank-you note (optional, shown in the wallet)</label>
      <input id="msg" maxlength="80">
      <label>Tokens you accept</label>
      <div class="checks">${TOKENS.map((t) => `<label><input type="checkbox" name="tok" value="${t.symbol}" checked> ${t.symbol}</label>`).join("")}</div>
      <label for="max">Switch off a token if turning it into USDC would cost more than</label>
      <select id="max"><option value="1">1%</option><option value="2" selected>2%</option><option value="5">5%</option><option value="100">Never switch off</option></select>
      <label for="rpc">Solana RPC for payment checks (optional)</label>
      <input id="rpc" placeholder="${DEFAULT_RPC}" autocomplete="off" spellcheck="false">
      <p><button type="submit">Create link</button></p>
      <p class="err" id="ferr"></p>
    </form>
  </section>
  <section class="card" id="out" hidden></section>`;
  document.getElementById("f").onsubmit = (e) => {
    e.preventDefault();
    const v = (id) => document.getElementById(id).value.trim();
    const tokens = [...document.querySelectorAll('input[name="tok"]:checked')].map((x) => x.value);
    const err = document.getElementById("ferr");
    if (!isAddress(v("to"))) return (err.textContent = "That doesn't look like a Solana address. Paste the address from your wallet.");
    if (!(Number(v("price")) > 0)) return (err.textContent = "Enter a price above zero.");
    if (!tokens.length) return (err.textContent = "Pick at least one token.");
    if (v("rpc") && !/^https:\/\//.test(v("rpc"))) return (err.textContent = "The RPC address must start with https://");
    err.textContent = "";
    const hash = encodeConfig({ recipient: v("to"), price: Number(v("price")), currency: v("cur"), label: v("label"),
                                message: v("msg"), tokens, maxCostPct: Number(v("max")), rpc: v("rpc") });
    const url = location.href.split("#")[0] + "#" + hash;
    const out = document.getElementById("out");
    out.hidden = false;
    out.innerHTML = `<h2>Your checkout link</h2>
      <div class="pay"><div class="qr"><img alt="QR code for the checkout link" src="${qrImg(url)}"></div>
      <div><p class="hint">Share it, put it on an invoice, or print the QR at your counter. Anyone who opens it gets today's price in the token they choose.</p>
      <p><a class="btn" href="${esc(url)}">Open checkout</a> <button class="secondary" id="copy">Copy link</button></p></div></div>
      <code class="link">${esc(url)}</code>`;
    document.getElementById("copy").onclick = () => navigator.clipboard.writeText(url);
  };
}

// ---------- customer checkout ----------
async function checkout(cfg, demo) {
  const tokens = (cfg.tokens.length ? cfg.tokens : TOKENS.map((t) => t.symbol)).map(bySymbol).filter(Boolean);
  app.innerHTML = `
  <section class="card">
    ${demo ? `<p class="demo">Demo checkout with live prices. Payments are switched off here; <a href="./">make your own link</a> to take real payments.</p>` : ""}
    <p class="hint">${esc(cfg.label || "Payment")}</p>
    <div class="price">${money(cfg.price, cfg.currency)}</div>
    <p class="hint">Pays to ${demo ? "the demo merchant" : `<span title="${esc(cfg.recipient)}">${short(cfg.recipient)}</span>`}. Pick how you'd like to pay:</p>
    <div class="tokens" id="toks"><p class="hint">Getting live prices…</p></div>
    <p class="hint" id="asof"></p>
  </section>
  <section class="card" id="paybox" hidden></section>`;
  let q;
  try {
    q = await loadQuotes(cfg.currency, tokens);
  } catch (e) {
    document.getElementById("toks").innerHTML = `<p class="err">Couldn't load prices (${esc(e.message)}). Refresh to try again.</p>`;
    return;
  }
  const rows = await Promise.all(tokens.map(async (t) => {
    const p = q.prices[t.symbol];
    if (!p) return { t, error: "no price right now" };
    const raw = fiatToRaw(cfg.price, p.fiat, t.decimals);
    const valueUsd = (Number(raw) / 10 ** t.decimals) * p.usd;
    let cost = 0, pool = null;
    if (!t.stable) {
      try { pool = deepestPool(await loadPools(t), t.mint || WSOL); } catch (e) { return { t, raw, p, error: "pool data unavailable" }; }
      cost = conversionCost(valueUsd, pool?.reserveUsd || 0);
    }
    return { t, raw, p, cost, pool, v: verdict(cost * 100, cfg.maxCostPct) };
  }));
  document.getElementById("asof").textContent = `Prices from CoinGecko at ${new Date(q.fetchedAt).toLocaleTimeString()}. Each amount is rounded up so the merchant is never short.`;
  const box = document.getElementById("toks");
  box.innerHTML = rows.map((r, i) => {
    if (r.error) return `<button class="tok" disabled><span><b>${r.t.symbol}</b> <span class="hint">${esc(r.error)}</span></span></button>`;
    const amt = formatRaw(r.raw, r.t.decimals);
    const pct = r.cost < 0.0001 ? "under 0.01" : (r.cost * 100).toFixed(r.cost < 0.001 ? 2 : 1);
    const badge = r.t.stable ? `<span class="badge ok">dollar stablecoin</span>`
      : r.v === "no" ? `<span class="badge no">too thin: ${pct}% to cash out</span>`
      : `<span class="badge ${r.v}">${pct}% to cash out</span>`;
    return `<button class="tok" data-i="${i}" ${r.v === "no" ? "disabled" : ""}>
      <span><b>${r.t.symbol}</b><br><span class="hint">1 ${r.t.symbol} = ${money(r.p.fiat, cfg.currency)}</span></span>
      <span style="text-align:right"><span class="amt">${amt} ${r.t.symbol}</span><br>${badge}</span></button>`;
  }).join("");
  box.querySelectorAll(".tok[data-i]").forEach((b) => (b.onclick = () => payWith(cfg, rows[Number(b.dataset.i)], demo)));
}

function payWith(cfg, r, demo) {
  clearInterval(poll);
  const box = document.getElementById("paybox");
  box.hidden = false;
  const amount = formatRaw(r.raw, r.t.decimals);
  const reference = randomReference();
  const expires = Date.now() + HOLD_MS;
  const head = `<h2>Pay ${amount} ${r.t.symbol}</h2>
    <p class="hint">${r.t.stable ? "" : `Cash-out check: the deepest ${esc(r.t.symbol)} pool that pays out in dollars or SOL (${esc(r.pool?.name || "")}, ${money(r.pool?.reserveUsd || 0, "usd")} of liquidity) would cost ${r.cost < 0.0001 ? "under 0.01%" : "about " + (r.cost * 100).toFixed(2) + "%"} to turn this payment into USDC. `}This price holds for 10 minutes.</p>`;
  if (demo) {
    box.innerHTML = head + `<p class="demo">In a real checkout a Solana Pay QR code appears here. Scan it with Phantom, Solflare or any Solana Pay wallet, approve, and this page confirms the payment on-chain by itself.</p>`;
    box.scrollIntoView({ behavior: "smooth" });
    return;
  }
  const url = buildTransferURL({ recipient: cfg.recipient, amountRaw: r.raw, decimals: r.t.decimals, splToken: r.t.mint || undefined,
                                 reference, label: cfg.label || "Pricetag checkout", message: cfg.message || undefined });
  box.innerHTML = head + `<div class="pay"><div class="qr"><img alt="Solana Pay QR code" src="${qrImg(url)}"></div>
    <div><p>Scan with your phone wallet, or on this device:</p><p><a class="btn" href="${esc(url)}">Open in wallet</a></p>
    <p class="status" id="st">Waiting for payment…</p><p class="hint" id="left"></p></div></div>`;
  box.scrollIntoView({ behavior: "smooth" });
  const st = document.getElementById("st"), left = document.getElementById("left");
  const rpcUrl = cfg.rpc || DEFAULT_RPC;
  const tick = async () => {
    const ms = expires - Date.now();
    if (ms <= 0) { clearInterval(poll); st.textContent = "Price expired. Pick a token again for a fresh quote."; left.textContent = ""; return; }
    left.textContent = `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, "0")} left at this price`;
    try {
      const found = await findPayment(rpcUrl, reference);
      if (!found) return;
      clearInterval(poll);
      const ok = isPaid(found.tx, { recipient: cfg.recipient, mint: r.t.mint, amountRaw: r.raw });
      st.className = "status " + (ok ? "ok" : "");
      st.innerHTML = ok ? `Paid. <a href="https://solscan.io/tx/${found.signature}" target="_blank" rel="noopener">View on Solscan</a>`
                        : `A payment arrived but it's less than ${amount} ${r.t.symbol}. <a href="https://solscan.io/tx/${found.signature}" target="_blank" rel="noopener">Check it on Solscan</a>`;
      left.textContent = "";
    } catch (e) { left.textContent += ` (payment check: ${e.message}, retrying)`; }
  };
  tick();
  poll = setInterval(tick, 4000);
}

route();
