// Alteração de uma ordem aberta pelo gráfico (módulo puro: sem DOM e sem rede). As mesmas regras rodam na janela
// (OrderEditModal.js) e, de novo, no server (trading/service.js → replaceOrder). Ver docs/funcionalidades/negociacao.md.
import { fitTotal, floorToStep } from "../order-ticket/orderFilters.js";

export const EDITABLE_TYPES = ["LIMIT", "LIMIT_MAKER", "STOP_LOSS_LIMIT"];

/**
 * Por que a ordem (formato da Binance) não pode ser alterada pelo app, ou null se pode. A alteração cancela a ordem e
 * cria outra no lugar: só entra o que a nova reproduz por inteiro.
 */
export function editBlocked(order) {
  if (!/^[A-Z0-9]+USDT$/.test(String(order?.symbol ?? ""))) return "Só ordens de pares em USDT podem ser alteradas pelo app.";
  if (Number(order.orderListId ?? -1) >= 0) return "Esta ordem faz parte de um conjunto (TP/SL ou OCO): alterá-la cancelaria o conjunto inteiro.";
  if (!EDITABLE_TYPES.includes(order.type)) return `Ordens do tipo ${order.type} não podem ser alteradas pelo app.`;
  if (order.status === "PARTIALLY_FILLED" || Number(order.executedQty) > 0) return "Esta ordem já executou em parte: cancele o restante e crie outra pela boleta.";
  if (order.status !== "NEW") return `Esta ordem não está mais aberta (status ${order.status}).`;
  if (order.type === "STOP_LOSS_LIMIT" && order.isWorking === true) return "O disparo desta ordem já foi atingido: cancele-a e crie outra pela boleta.";
  if (Number(order.icebergQty) > 0 || Number(order.trailingDelta) > 0 || order.pegPriceType) return "Esta ordem tem opções (iceberg, trailing ou preço atrelado) que o app não recria.";
  if (order.timeInForce && order.timeInForce !== "GTC") return `Esta ordem tem validade ${order.timeInForce}, que o app não recria.`;
  return null;
}

/**
 * Stop-limite cujo disparo já foi atingido pelo preço atual: a Binance recusaria a ordem nova DEPOIS de cancelar a
 * original. Devolve o erro, ou null.
 */
export function stopReached({ type, side, stopPrice }, refPrice) {
  if (type !== "STOP_LOSS_LIMIT") return null;
  const stop = Number(stopPrice);
  const ref = Number(refPrice);
  if (side === "SELL" ? stop < ref : stop > ref) return null;
  return "O preço atual já atingiu o disparo desta ordem: a Binance recusaria a ordem nova depois de cancelar a original.";
}

/** Saldo que o cancelamento da ordem libera: { base, quote } (o que ainda falta executar). */
export function freedByCancel(order) {
  const left = Number(order.origQty) - Number(order.executedQty || 0);
  return order.side === "SELL" ? { base: left, quote: 0 } : { base: 0, quote: left * Number(order.price) };
}

/**
 * Campos da janela depois de uma edição. fields = { price, quantity, total } (números ou null);
 * driver = "quantity" | "total": qual dos dois manda quando o preço muda (o último editado, como na boleta).
 * Devolve { quantity (texto no passo do par, "" se inválida), total (número real da ordem, ou null) }.
 */
export function linkEdit({ price, quantity, total }, driver, stepSize) {
  if (driver === "total") {
    const r = fitTotal(total, price, stepSize);
    return { quantity: Number(r.quantity) > 0 ? r.quantity : "", total: r.total === null ? null : Number(r.quantity) * price };
  }
  const q = quantity > 0 ? floorToStep(quantity, stepSize) : "";
  return { quantity: q, total: price > 0 && Number(q) > 0 ? Number(q) * price : null };
}

/**
 * Número digitado na janela, em pt-BR: vírgula decimal e ponto de milhar ("556.776" = 556776), como os campos mostram.
 * Ponto que não separa milhares vale como decimal ("0.00000273", colado do site). Ambíguo ou inválido = null.
 */
export function parseNumber(text) {
  const v = String(text ?? "").replace(/\s/g, "");
  if (/^[1-9]\d{0,2}(\.\d{3})+(,\d*)?$/.test(v)) return Number(v.replace(/\./g, "").replace(",", "."));
  return /^\d+([.,]\d*)?$|^[.,]\d+$/.test(v) ? Number(v.replace(",", ".")) : null;
}

/** A ordem nova é igual à original (preço e quantidade)? */
export const isUnchanged = (order, { price, quantity }) => Number(order.price) === Number(price) && Number(order.origQty) === Number(quantity);
