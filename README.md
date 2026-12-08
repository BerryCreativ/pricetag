# Pricetag

**Price in your currency. Get paid in any Solana token.** Pricetag makes a free checkout link for anyone who sells something: set a price in USD, EUR, GBP, CAD, AUD, MYR, NGN, PHP, INR, BRL, MXN or JPY, choose which tokens you accept, and share the link or print its QR code. Your customer opens it, sees the exact amount in SOL, USDC, USDT, JitoSOL, JUP or BONK at today's rate, and pays from their own wallet with Solana Pay. The page confirms the payment on-chain by itself.

Before it shows a token, Pricetag checks whether you could actually turn that payment into USDC: it finds the token's deepest real pool and works out what converting this amount would cost. Tokens above your limit (1%, 2% or 5%) are greyed out and can't be picked, so nobody pays you in something you can't cash out.

- Live app: https://berrycreativ.github.io/pricetag/ (demo checkouts: https://berrycreativ.github.io/pricetag/#demo and, for a large sale where thin tokens are switched off, https://berrycreativ.github.io/pricetag/#demo-big)
- Built for **Long Tail: a Coingecko API Hackathon on Solana**, Consumer Apps track, Dec 2026. All code is new work from Dec 7, 2026.
- By Berry Creative LLC. MIT license.

![Demo checkout](docs/img/checkout.png)

![Merchant setup page](docs/img/setup.png)

![Paying with JUP](docs/img/pay.png)

![Large sale with thin tokens switched off](docs/img/large-sale.png)

## Who it's for

A coffee roaster in Lagos pricing in naira, a freelancer in Manila sending an invoice in pesos, a market stall in Berlin with a printed QR code. They think in their own currency and want dollars at the end of the day. Their customers hold whatever they hold. Pricetag does the conversion maths and the safety check so neither side needs to.

## How it works

1. **Merchant makes a link.** The setup page turns the price, currency, accepted tokens and cash-out limit into a URL. Everything lives in the link's `#` fragment: no server, no account, nothing stored.
2. **Customer opens it.** The page pulls live rates and shows one amount per token, rounded **up** to the token's decimals so the merchant is never short.
3. **Cash-out check.** For each non-stablecoin, the page finds the deepest pool whose other side is USDC, USDT or SOL (for SOL, only USDC or USDT), which skips "spoof" pools that pair a token with something worthless. It estimates the cost of selling this payment there with the constant-product formula, cost = V / (D + V) where D is half the pool's USD reserve. Pool fees are not included.
4. **Pay.** Picking a token creates a [Solana Pay transfer request](https://github.com/solana-foundation/solana-pay/blob/main/typescript/packages/solana-pay/spec/SPEC.md) with a fresh random `reference` key, shown as a QR code and an "Open in wallet" link. The quote holds for 10 minutes.
5. **Confirm.** Every 4 seconds the page asks a Solana RPC node for transactions that include the reference key (`getSignaturesForAddress`), loads the match with `getTransaction` (jsonParsed), and checks the merchant's SOL or token balance went up by at least the amount. Then it shows "Paid" with a Solscan link.

Pricetag never holds funds, never sees a private key and never asks anyone to connect a wallet.

## How CoinGecko API is used

| What | Endpoint | Why |
|---|---|---|
| Fiat rates | `GET https://api.coingecko.com/api/v3/exchange_rates` | Converts USD into the merchant's currency (all 12 currencies from one call) |
| Token prices | `GET https://api.geckoterminal.com/api/v2/simple/networks/solana/token_price/{mints}` (CoinGecko's onchain API) | Live USD price of every accepted token by mint, in one call |
| Pools | `GET https://api.geckoterminal.com/api/v2/networks/solana/tokens/{mint}/pools` | Reserve, pair and DEX of each pool, for the cash-out check |

These are keyless public endpoints, so the app runs as a static page with no key in the browser. CoinGecko attribution is shown on every page.

## How Solana is used

- **Solana Pay** transfer requests (`solana:` URLs with `amount`, `spl-token`, `reference`, `label`, `message`) for SOL and SPL tokens, scannable by Phantom, Solflare and other Solana Pay wallets.
- **On-chain confirmation** through Solana JSON-RPC: `getSignaturesForAddress` on the reference key, then `getTransaction` and a check of `preBalances`/`postBalances` (SOL) or `preTokenBalances`/`postTokenBalances` (SPL), including payments that create the merchant's token account.
- We tested the confirmation code against a real mainnet SOL payment on Dec 7, 2026: it found the transaction by its reference, read the exact amount, and correctly refused a request one lamport higher. `scripts/check-payment.mjs` runs the same check from a terminal.

## Run it

No build step and no dependencies. Node 20+ only for the tests.

```bash
git clone https://github.com/BerryCreativ/pricetag && cd pricetag
npm test                      # 12 tests: base58, Solana Pay URLs, rounding, config, cash-out maths, spoof-pool filter, payment checks
npm start                     # serves docs/ at http://localhost:8000 (python3 -m http.server)
# open http://localhost:8000/#demo for the demo checkout
node scripts/check-payment.mjs <reference> <recipient> <amount-raw> [mint] [rpc]
```

`.env.example` lists the one optional setting, `SOLANA_RPC_URL`, for the command-line payment check. The web app needs no key or `.env` file.

The public Solana RPC rate-limits busy pages. A merchant can paste their own RPC URL when making the link (for example a free Helius endpoint); it rides along in the link.

## Limits

- Prices move. The 10-minute hold is a display rule; the wallet sends exactly the amount in the QR code.
- The cash-out estimate is a model of one pool. A router can do better by splitting across pools, and pool fees add a little.
- The merchant receives the token the customer chose. Pricetag tells them it can be converted cheaply; it doesn't convert it for them.
- Six well-known tokens are built in (mints and decimals checked against mainnet). Adding more is one line in `docs/lib/tokens.js`.

## Layout

```
docs/index.html, app.js, style.css   the app (GitHub Pages)
docs/lib/                            base58, Solana Pay, quotes and cash-out check, payment verification, data access
docs/vendor/qrcode.js                QR encoder (MIT, Kazuhiko Arase)
scripts/check-payment.mjs            command-line payment check
tests/                               node:test suite
```

## License

MIT, Copyright (c) 2026 Berry Creative LLC. `docs/vendor/qrcode.js` is MIT, Copyright (c) 2009 Kazuhiko Arase. Not financial advice.
