// Solana Pay transfer requests (https://github.com/solana-foundation/solana-pay/blob/main/typescript/packages/solana-pay/spec/SPEC.md) and amount math.
import { isAddress } from "./base58.js";

// Exact decimal string for a raw integer amount (BigInt) with `decimals` places, no exponent, no trailing zeros.
export function formatRaw(raw, decimals) {
  const neg = raw < 0n; if (neg) raw = -raw;
  const s = raw.toString().padStart(decimals + 1, "0");
  const int = s.slice(0, s.length - decimals) || "0";
  const frac = decimals ? s.slice(s.length - decimals).replace(/0+$/, "") : "";
  return (neg ? "-" : "") + int + (frac ? "." + frac : "");
}

// Token amount (raw units) needed to cover `fiatAmount` at `fiatPerToken`, rounded UP so the merchant is never short.
export function fiatToRaw(fiatAmount, fiatPerToken, decimals) {
  if (!(fiatAmount > 0) || !(fiatPerToken > 0)) throw new Error("price and rate must be positive");
  const units = fiatAmount / fiatPerToken;
  const raw = BigInt(Math.ceil(units * 10 ** decimals - 1e-6));
  return raw > 0n ? raw : 1n;
}

export function buildTransferURL({ recipient, amountRaw, decimals, splToken, reference, label, message, memo }) {
  if (!isAddress(recipient)) throw new Error("recipient is not a Solana address");
  if (splToken && !isAddress(splToken)) throw new Error("token mint is not a Solana address");
  const refs = [].concat(reference || []);
  refs.forEach((r) => { if (!isAddress(r)) throw new Error("reference is not a Solana address"); });
  const q = [];
  if (amountRaw !== undefined) q.push("amount=" + formatRaw(BigInt(amountRaw), decimals));
  if (splToken) q.push("spl-token=" + splToken);
  refs.forEach((r) => q.push("reference=" + r));
  if (label) q.push("label=" + encodeURIComponent(label));
  if (message) q.push("message=" + encodeURIComponent(message));
  if (memo) q.push("memo=" + encodeURIComponent(memo));
  return "solana:" + recipient + (q.length ? "?" + q.join("&") : "");
}

// Merchant checkout config lives in the URL hash, so there is no server and nothing to sign up for.
export function encodeConfig(cfg) {
  const p = new URLSearchParams();
  p.set("to", cfg.recipient); p.set("price", String(cfg.price)); p.set("cur", cfg.currency);
  if (cfg.label) p.set("label", cfg.label);
  if (cfg.message) p.set("msg", cfg.message);
  if (cfg.tokens?.length) p.set("tokens", cfg.tokens.join(","));
  if (cfg.maxCostPct !== undefined) p.set("max", String(cfg.maxCostPct));
  if (cfg.rpc) p.set("rpc", cfg.rpc);
  return p.toString();
}

export function decodeConfig(hash) {
  const p = new URLSearchParams(hash.replace(/^#/, ""));
  const recipient = p.get("to");
  const price = Number(p.get("price"));
  if (!recipient || !isAddress(recipient) || !(price > 0)) return null;
  return {
    recipient, price, currency: (p.get("cur") || "usd").toLowerCase(),
    label: p.get("label") || "", message: p.get("msg") || "",
    tokens: (p.get("tokens") || "").split(",").filter(Boolean),
    maxCostPct: p.has("max") ? Number(p.get("max")) : 2,
    rpc: /^https:\/\//.test(p.get("rpc") || "") ? p.get("rpc") : "",
  };
}
