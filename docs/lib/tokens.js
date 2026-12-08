// Tokens a merchant can accept. Mints and decimals checked against Solana mainnet mint accounts on Dec 7, 2026.
export const TOKENS = [
  { symbol: "SOL", name: "Solana", mint: null, decimals: 9, cgId: "solana" },
  { symbol: "USDC", name: "USD Coin", mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", decimals: 6, cgId: "usd-coin", stable: true },
  { symbol: "USDT", name: "Tether USD", mint: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", decimals: 6, cgId: "tether", stable: true },
  { symbol: "JitoSOL", name: "Jito Staked SOL", mint: "J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn", decimals: 9 },
  { symbol: "JUP", name: "Jupiter", mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN", decimals: 6 },
  { symbol: "BONK", name: "Bonk", mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", decimals: 5 },
];
export const SETTLE_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"; // merchant thinks in USDC
export const FIATS = ["usd", "eur", "gbp", "cad", "aud", "myr", "ngn", "php", "inr", "brl", "mxn", "jpy"];
export const bySymbol = (s) => TOKENS.find((t) => t.symbol === s);
