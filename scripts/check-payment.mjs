// Check a Solana Pay payment from the command line with the same code the checkout page uses.
// Usage: node scripts/check-payment.mjs <reference> <recipient> <amount-in-raw-units> [token-mint] [rpc-url]
import { findPayment } from "../docs/lib/data.js";
import { isPaid, paidAmountRaw } from "../docs/lib/verify.js";
const [reference, recipient, amount, mint, rpcUrl = process.env.SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com"] = process.argv.slice(2);
if (!reference || !recipient || !amount) {
  console.error("usage: node scripts/check-payment.mjs <reference> <recipient> <amount-raw> [mint] [rpc]");
  process.exit(2);
}
const m = mint && mint !== "SOL" ? mint : null;
const found = await findPayment(rpcUrl, reference);
if (!found) { console.log("no transaction carries that reference yet"); process.exit(1); }
const got = paidAmountRaw(found.tx, recipient, m);
const ok = isPaid(found.tx, { recipient, mint: m, amountRaw: BigInt(amount) });
console.log(`${ok ? "PAID" : "SHORT"}: ${got} of ${amount} raw units, tx ${found.signature}`);
process.exit(ok ? 0 : 1);
