// Ordens abertas no gráfico (funções puras): lista crua de /orders/:asset → linhas de compra e venda, e a ordem que
// a boleta acabou de criar, que entra na lista antes de a releitura da conta chegar.
import { orderPriceOnChart } from "./chartQuote.js";

/** { buys, sells, all }: preço na cotação do gráfico; sem cotação ou sem quantidade fica só em all */
export function splitOpenOrders(asset, all, usdtBrl) {
  const buys = [];
  const sells = [];
  for (const o of all) {
    const price = Number(o.price) || Number(o.stopPrice) || 0;
    const qty = Number(o.remainingQty ?? o.origQty) || 0;
    const chartPrice = orderPriceOnChart(asset, { price, quoteAsset: o.quoteAsset, quotePriceUSDT: o.quotePriceUSDT }, usdtBrl);
    if (!chartPrice || !qty) continue;
    (o.side === "BUY" ? buys : sells).push({ priceUSDT: chartPrice, qty, order: o });
  }
  return { buys, sells, all };
}

/**
 * Resposta da Binance à criação (já conferida pelo server) → item no formato de /orders/:asset, ou null se a ordem
 * não ficou aberta (executou inteira, expirou) ou não é de <asset>/USDT.
 */
export function placedOpenOrder(order, asset) {
  if (order?.symbol !== `${asset}USDT` || !["NEW", "PARTIALLY_FILLED"].includes(order.status)) return null;
  const remainingQty = Number(order.origQty) - Number(order.executedQty || 0);
  return { ...order, time: order.time ?? order.transactTime, baseAsset: asset, quoteAsset: "USDT", quotePriceUSDT: 1, remainingQty };
}

/** Lista sem a ordem `orderId` (foi substituída por outra, ou cancelada) */
export const withoutOpenOrder = (all, orderId) => all.filter((o) => String(o.orderId) !== String(orderId));

/** Lista com a ordem acrescentada; a mesma lista se ela já está lá (a releitura chegou antes) */
export function withOpenOrder(all, order) {
  return all.some((o) => String(o.orderId) === String(order.orderId)) ? all : [...all, order];
}
