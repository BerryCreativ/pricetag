// Live data: CoinGecko (aggregated FX rates) and CoinGecko's onchain API (GeckoTerminal) for token prices and pools.
// Keyless public endpoints, so the page runs as a static site with no key in the browser.
import { TOKENS } from "./tokens.js";
export const CG = "https://api.coingecko.com/api/v3";
export const CG_ONCHAIN = "https://api.geckoterminal.com/api/v2";
export const WSOL = "So11111111111111111111111111111111111111112";
const mintOf = (t) => t.mint || WSOL;

const sleep = (ms) => new Promise((res) => setTimeout(res, ms));

// Public endpoints rate-limit; retry a few times with backoff before giving up.
export async function getJSON(url, fetchImpl = fetch, tries = 4, wait = 1500) {
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetchImpl(url, { headers: { accept: "application/json" } });
      if (r.ok) return r.json();
      last = new Error(`${new URL(url).host} ${r.status}`);
      if (r.status !== 429 && r.status < 500) throw last;
    } catch (e) {
      last = e;
      if (/ 4\d\d$/.test(e.message) && !/ 429$/.test(e.message)) throw e;
    }
    if (i < tries - 1) await sleep(wait * (i + 1));
  }
  throw last;
}

// fiat units per 1 USD, from CoinGecko's BTC-based exchange rates
export function fiatPerUsd(rates, fiat) {
  const r = rates?.rates;
  if (!r || !r[fiat] || !r.usd) throw new Error("no exchange rate for " + fiat);
  return r[fiat].value / r.usd.value;
}

export async function loadQuotes(fiat, tokens = TOKENS, fetchImpl = fetch) {
  const mints = tokens.map(mintOf);
  const [rates, prices] = await Promise.all([
    getJSON(`${CG}/exchange_rates`, fetchImpl),
    getJSON(`${CG_ONCHAIN}/simple/networks/solana/token_price/${mints.join(",")}`, fetchImpl),
  ]);
  const fx = fiatPerUsd(rates, fiat);
  const usd = prices?.data?.attributes?.token_prices || {};
  const out = {};
  for (const t of tokens) {
    const p = Number(usd[mintOf(t)]);
    out[t.symbol] = Number.isFinite(p) && p > 0 ? { usd: p, fiat: p * fx } : null;
  }
  return { fx, prices: out, fetchedAt: new Date().toISOString() };
}

export async function loadPools(token, fetchImpl = fetch) {
  return getJSON(`${CG_ONCHAIN}/networks/solana/tokens/${mintOf(token)}/pools?page=1`, fetchImpl);
}

export async function rpc(url, method, params, fetchImpl = fetch) {
  const r = await fetchImpl(url, { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  if (!r.ok) throw new Error("RPC " + r.status);
  const j = await r.json();
  if (j.error) throw new Error(j.error.message);
  return j.result;
}

// Solana Pay: find the transaction that carries our reference key, then fetch it parsed.
export async function findPayment(rpcUrl, reference, fetchImpl = fetch) {
  const sigs = await rpc(rpcUrl, "getSignaturesForAddress", [reference, { limit: 5, commitment: "confirmed" }], fetchImpl);
  for (const s of sigs || []) {
    if (s.err) continue;
    const tx = await rpc(rpcUrl, "getTransaction", [s.signature, { encoding: "jsonParsed", commitment: "confirmed", maxSupportedTransactionVersion: 0 }], fetchImpl);
    if (tx) return { signature: s.signature, tx };
  }
  return null;
}
