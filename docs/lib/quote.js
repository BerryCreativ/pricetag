// Liquidity check: what would it cost the merchant to turn this payment into USDC?
// Constant-product model on the token's deepest Solana pool: token-side depth D = half the pool's USD reserve;
// selling V dollars returns V*D/(D+V), so the cost is V/(D+V) (pool fee not included).
export function conversionCost(valueUsd, poolReserveUsd) {
  if (!(valueUsd > 0)) return 0;
  if (!(poolReserveUsd > 0)) return 1;
  const D = poolReserveUsd / 2;
  return valueUsd / (D + valueUsd);
}

export function verdict(costPct, maxPct) {
  if (costPct <= Math.min(1, maxPct)) return "ok";
  if (costPct <= maxPct) return "warn";
  return "no";
}

const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const USDT = "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB";
const WSOL = "So11111111111111111111111111111111111111112";

// Deepest pool that can actually turn `mint` into dollars: the other side must be USDC, USDT or SOL
// (for SOL itself, USDC or USDT). This drops "spoof" pools that pair a token with something worthless
// but still report a large reserve.
export function deepestPool(poolsResponse, mint) {
  const exits = mint === WSOL ? [USDC, USDT] : [USDC, USDT, WSOL];
  let best = null;
  for (const p of poolsResponse?.data || []) {
    const side = (k) => (p.relationships?.[k]?.data?.id || "").replace(/^solana_/, "");
    const base = side("base_token"), quote = side("quote_token");
    const other = base === mint ? quote : quote === mint ? base : null;
    if (!other || !exits.includes(other)) continue;
    const r = Number(p.attributes?.reserve_in_usd);
    if (Number.isFinite(r) && (!best || r > best.reserveUsd)) {
      best = { address: p.attributes.address, name: p.attributes.name, reserveUsd: r,
               dex: p.relationships?.dex?.data?.id || "" };
    }
  }
  return best;
}
