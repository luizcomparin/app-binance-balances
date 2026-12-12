// Taxa estimada da ordem (módulo puro: sem DOM e sem rede), com as taxas da conta no par
// (GET /api/v3/account/commission). Regra da Binance: padrão + especial + imposto; em cada uma, maker ou taker mais
// comprador ou vendedor. O desconto do BNB vale só para a parte padrão.

const rate = (v) => {
  const n = Number(v);
  if (v === undefined || v === null || v === "" || !Number.isFinite(n) || n < 0) throw new Error("taxa inválida recebida da Binance");
  return n;
};

/** A ordem executaria como "maker" (espera no livro) ou "taker" (na hora)? Stop-limite: taker, o caso mais caro. */
export function feeRole({ side, type, price }, { price: refPrice, bestBid, bestAsk }) {
  if (type === "LIMIT_MAKER") return "maker";
  if (type !== "LIMIT") return "taker";
  const opposite = Number(side === "BUY" ? bestAsk : bestBid) || Number(refPrice) || 0;
  const p = Number(price) || 0;
  if (!(p > 0) || !(opposite > 0)) return "taker";
  return (side === "BUY" ? p >= opposite : p <= opposite) ? "taker" : "maker";
}

/**
 * ctx = resposta de /trading/ticket. Devolve { role, rate, value (USDT, 0 sem valor de ordem), paidIn }, ou null sem
 * as taxas. paidIn: "BNB" (desconto ligado e saldo em BNB), senão a moeda recebida (compra: a moeda; venda: USDT).
 * Taxa ilegível = erro.
 */
export function estimateFee(input, ctx, notional) {
  const c = ctx.commission;
  if (!c) return null;
  const role = feeRole(input, ctx);
  const who = input.side === "BUY" ? "buyer" : "seller";
  const part = (rates) => rate(rates?.[role]) + rate(rates?.[who]);
  const inBnb = c.discount?.enabledForAccount === true && c.discount?.enabledForSymbol === true && ctx.bnbFree > 0;
  const total = part(c.standardCommission) * (inBnb ? rate(c.discount.discount) : 1) + part(c.specialCommission) + part(c.taxCommission);
  return { role, rate: total, value: notional > 0 ? notional * total : 0, paidIn: inBnb ? "BNB" : input.side === "BUY" ? ctx.baseAsset : ctx.quoteAsset };
}
