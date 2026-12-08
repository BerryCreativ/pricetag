import test from "node:test";
import assert from "node:assert/strict";
import { encode, decode, isAddress, randomReference } from "../docs/lib/base58.js";
import { buildTransferURL, fiatToRaw, formatRaw, encodeConfig, decodeConfig } from "../docs/lib/pay.js";
import { conversionCost, verdict, deepestPool } from "../docs/lib/quote.js";
import { paidAmountRaw, isPaid } from "../docs/lib/verify.js";
import { fiatPerUsd, loadQuotes, findPayment } from "../docs/lib/data.js";
import { TOKENS } from "../docs/lib/tokens.js";

const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const WSOL = "So11111111111111111111111111111111111111112";
const JUP = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";
const MERCHANT = "mvines9iiHiQTysrwkJjGf2gb9Ex9jXJX8ns3qwf2kN"; // address from the Solana Pay spec examples
const REF = "82ZJ7nbGpixjeDCmEhUcmwXYfvurzAgGdtSMuHnUgyny";

test("base58 round-trips addresses, including leading zero bytes", () => {
  for (const a of [USDC, WSOL, "11111111111111111111111111111111", MERCHANT]) {
    assert.equal(encode(decode(a)), a);
    assert.equal(decode(a).length, 32);
  }
  assert.equal(isAddress("not-an-address"), false);
  assert.equal(isAddress(USDC.slice(0, 20)), false);
  const r = randomReference();
  assert.ok(isAddress(r));
  assert.notEqual(r, randomReference());
});

test("Solana Pay URL matches the spec's SPL example", () => {
  const url = buildTransferURL({ recipient: MERCHANT, amountRaw: 10000000n, decimals: 6, splToken: USDC,
                                 reference: REF, label: "Michael", message: "Thanks for all the fish", memo: "OrderId12345" });
  assert.equal(url, `solana:${MERCHANT}?amount=10&spl-token=${USDC}&reference=${REF}&label=Michael&message=Thanks%20for%20all%20the%20fish&memo=OrderId12345`);
});

test("SOL amounts use plain decimals, never exponents", () => {
  const url = buildTransferURL({ recipient: MERCHANT, amountRaw: 1n, decimals: 9 });
  assert.equal(url, `solana:${MERCHANT}?amount=0.000000001`);
  assert.equal(formatRaw(123456789n, 6), "123.456789");
  assert.equal(formatRaw(1500000n, 6), "1.5");
  assert.equal(formatRaw(0n, 9), "0");
});

test("bad addresses are refused", () => {
  assert.throws(() => buildTransferURL({ recipient: "abc", amountRaw: 1n, decimals: 9 }));
  assert.throws(() => buildTransferURL({ recipient: MERCHANT, amountRaw: 1n, decimals: 6, splToken: "xyz" }));
});

test("fiat to token rounds up so the merchant is never short", () => {
  // EUR 25 at EUR 54.62 per SOL = 0.4577077993... SOL, rounded up to 0.4577078
  const raw = fiatToRaw(25, 54.62, 9);
  assert.equal(raw, 457707800n);
  assert.ok(Number(raw) / 1e9 * 54.62 >= 25);
  assert.equal(fiatToRaw(10, 1, 6), 10000000n);           // exact amounts are not bumped
  assert.equal(fiatToRaw(1, 3, 6), 333334n);              // 0.3333333 -> 0.333334
  assert.throws(() => fiatToRaw(0, 1, 6));
});

test("checkout config round-trips through the URL hash and rejects junk", () => {
  const cfg = { recipient: MERCHANT, price: 12.5, currency: "ngn", label: "Invoice 7 & co", message: "", tokens: ["SOL", "USDC"], maxCostPct: 1, rpc: "https://rpc.example" };
  const back = decodeConfig("#" + encodeConfig(cfg));
  assert.deepEqual(back, { ...cfg });
  assert.equal(decodeConfig("#to=abc&price=5"), null);
  assert.equal(decodeConfig(`#to=${MERCHANT}&price=-1`), null);
  assert.equal(decodeConfig(`#to=${MERCHANT}&price=5&rpc=javascript:alert(1)`).rpc, "");
});

test("conversion cost follows the constant-product model", () => {
  assert.equal(conversionCost(0, 1000), 0);
  assert.equal(conversionCost(100, 0), 1);
  // $1,000 into a $200,000 pool: D = 100,000, cost = 1000/101000 = 0.99%
  assert.ok(Math.abs(conversionCost(1000, 200000) - 1000 / 101000) < 1e-12);
  assert.equal(verdict(0.5, 2), "ok");
  assert.equal(verdict(1.5, 2), "warn");
  assert.equal(verdict(2.5, 2), "no");
  assert.equal(verdict(50, 100), "warn");
});

const pool = (addr, base, quote, reserve) => ({ attributes: { address: addr, name: "p", reserve_in_usd: String(reserve) },
  relationships: { base_token: { data: { id: "solana_" + base } }, quote_token: { data: { id: "solana_" + quote } }, dex: { data: { id: "x" } } } });

test("deepest pool ignores spoof pools paired with worthless tokens", () => {
  const junk = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
  const resp = { data: [pool("A", JUP, junk, 9e9), pool("B", JUP, WSOL, 1.2e6), pool("C", USDC, JUP, 4e5)] };
  assert.equal(deepestPool(resp, JUP).address, "B");
  // SOL itself only counts dollar-stablecoin pools
  const sol = { data: [pool("S1", WSOL, junk, 1.2e10), pool("S2", WSOL, JUP, 5e6), pool("S3", WSOL, USDC, 3e7)] };
  assert.equal(deepestPool(sol, WSOL).address, "S3");
  assert.equal(deepestPool({ data: [] }, JUP), null);
});

test("payment check: SOL by balance change, SPL by token balance change", () => {
  const solTx = { meta: { err: null, preBalances: [5e9, 1e9], postBalances: [4.5e9 - 5000, 1.5e9], preTokenBalances: [], postTokenBalances: [] },
    transaction: { message: { accountKeys: [{ pubkey: "payer" }, { pubkey: MERCHANT }] } } };
  assert.equal(paidAmountRaw(solTx, MERCHANT, null), 500000000n);
  assert.ok(isPaid(solTx, { recipient: MERCHANT, mint: null, amountRaw: 500000000n }));
  assert.ok(!isPaid(solTx, { recipient: MERCHANT, mint: null, amountRaw: 500000001n }));
  const tb = (owner, amount) => ({ mint: USDC, owner, uiTokenAmount: { amount: String(amount) } });
  const splTx = { meta: { err: null, preBalances: [], postBalances: [], preTokenBalances: [tb(MERCHANT, 1000000), tb("payer", 9e6)],
    postTokenBalances: [tb(MERCHANT, 11000000), tb("payer", 0)] }, transaction: { message: { accountKeys: [] } } };
  assert.equal(paidAmountRaw(splTx, MERCHANT, USDC), 10000000n);
  assert.ok(isPaid(splTx, { recipient: MERCHANT, mint: USDC, amountRaw: 10000000n }));
  assert.ok(!isPaid({ ...splTx, meta: { ...splTx.meta, err: { InstructionError: [0, "x"] } } }, { recipient: MERCHANT, mint: USDC, amountRaw: 1n }));
  // a new token account (no pre balance) still counts
  const fresh = { meta: { err: null, preTokenBalances: [], postTokenBalances: [tb(MERCHANT, 2500000)] }, transaction: { message: { accountKeys: [] } } };
  assert.equal(paidAmountRaw(fresh, MERCHANT, USDC), 2500000n);
});

const fakeFetch = (routes) => async (url, opts) => {
  for (const [pat, body] of routes) if (url.includes(pat) && (!opts?.body || opts.body.includes(pat) || true)) {
    const b = typeof body === "function" ? body(url, opts) : body;
    return { ok: true, status: 200, json: async () => b };
  }
  return { ok: false, status: 404, json: async () => ({}) };
};

test("quotes combine CoinGecko FX rates with onchain USD prices", async () => {
  const f = fakeFetch([
    ["/exchange_rates", { rates: { usd: { value: 90000 }, eur: { value: 82800 } } }],
    ["/token_price/", { data: { attributes: { token_prices: { [WSOL]: "200", [USDC]: "1.0001" } } } }],
  ]);
  assert.ok(Math.abs(fiatPerUsd({ rates: { usd: { value: 90000 }, eur: { value: 82800 } } }, "eur") - 0.92) < 1e-12);
  const q = await loadQuotes("eur", TOKENS.slice(0, 3), f);
  assert.ok(Math.abs(q.prices.SOL.fiat - 184) < 1e-9);
  assert.ok(Math.abs(q.prices.USDC.usd - 1.0001) < 1e-12);
  assert.equal(q.prices.USDT, null);
});

test("findPayment follows the reference to a confirmed transaction", async () => {
  const calls = [];
  const f = async (url, opts) => {
    const body = JSON.parse(opts.body); calls.push(body.method);
    const result = body.method === "getSignaturesForAddress" ? [{ signature: "failed", err: { x: 1 } }, { signature: "good", err: null }]
      : { meta: { err: null }, slot: 1 };
    return { ok: true, status: 200, json: async () => ({ jsonrpc: "2.0", id: 1, result }) };
  };
  const found = await findPayment("https://rpc.example", REF, f);
  assert.equal(found.signature, "good");
  assert.deepEqual(calls, ["getSignaturesForAddress", "getTransaction"]);
});

test("data requests retry on rate limits but not on other client errors", async () => {
  const { getJSON } = await import("../docs/lib/data.js");
  let n = 0;
  const flaky = async () => (++n < 3 ? { ok: false, status: 429, json: async () => ({}) } : { ok: true, status: 200, json: async () => ({ fine: true }) });
  assert.deepEqual(await getJSON("https://x.test/a", flaky, 4, 1), { fine: true });
  assert.equal(n, 3);
  let m = 0;
  const missing = async () => { m++; return { ok: false, status: 404, json: async () => ({}) }; };
  await assert.rejects(getJSON("https://x.test/b", missing, 4, 1));
  assert.equal(m, 1);
});
