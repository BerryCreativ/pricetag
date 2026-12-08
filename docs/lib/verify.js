// Check a confirmed transaction (getTransaction, jsonParsed) pays `amountRaw` of the token to `recipient`.
export function paidAmountRaw(tx, recipient, mint) {
  const meta = tx?.meta;
  if (!meta || meta.err) return 0n;
  if (!mint) {
    const keys = tx.transaction.message.accountKeys.map((k) => (typeof k === "string" ? k : k.pubkey));
    const i = keys.indexOf(recipient);
    if (i < 0) return 0n;
    return BigInt(meta.postBalances[i]) - BigInt(meta.preBalances[i]);
  }
  const sum = (arr) => (arr || []).filter((b) => b.mint === mint && b.owner === recipient)
    .reduce((s, b) => s + BigInt(b.uiTokenAmount.amount), 0n);
  return sum(meta.postTokenBalances) - sum(meta.preTokenBalances);
}

export function isPaid(tx, { recipient, mint, amountRaw }) {
  return paidAmountRaw(tx, recipient, mint) >= BigInt(amountRaw);
}
