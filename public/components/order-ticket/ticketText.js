// Textos e identificadores da boleta (módulo puro: sem DOM e sem rede), testados em test/public/ticketText.test.js.
import { formatPrice, formatQty } from "../../core/format.js";

export const STATUS_LABELS = {
  NEW: "aberta no livro",
  PARTIALLY_FILLED: "parcialmente executada",
  FILLED: "executada",
  CANCELED: "cancelada",
  PENDING_CANCEL: "cancelando",
  REJECTED: "rejeitada",
  EXPIRED: "expirou sem executar",
  EXPIRED_IN_MATCH: "expirou (prevenção de autonegociação)",
};

export const TYPE_LABELS = {
  LIMIT: "limite",
  MARKET: "a mercado",
  STOP_LOSS_LIMIT: "stop-limite",
  LIMIT_MAKER: "limite (só maker)",
  STOP_LOSS: "stop",
  TAKE_PROFIT: "take profit",
  TAKE_PROFIT_LIMIT: "take profit limite",
};

// valor em USDT com 2 casas (pt-BR)
export const fmtUsdt = (v) => Number(v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const CLIENT_ID = /^app-[A-Za-z0-9_-]{6,32}$/;

/** "app-" + 16 caracteres aleatórios (base64url de 12 bytes). Lança erro se o resultado sair do formato. */
export function newClientOrderId(randomBytes = (n) => crypto.getRandomValues(new Uint8Array(n))) {
  const bytes = randomBytes(12);
  if (!(bytes instanceof Uint8Array) || bytes.length !== 12) throw new Error("Gerador de identificador inválido.");
  const id = `app-${btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}`;
  if (!CLIENT_ID.test(id)) throw new Error("Identificador da ordem fora do formato.");
  return id;
}

/** Mensagens do resultado de POST /trading/order. Resposta sem ordem = erro (nunca "sucesso" vazio). */
export function describeOrderResult(res, base) {
  const o = res?.order;
  if (!res?.ok || !o || o.orderId == null) {
    return [{ kind: "error", text: "Resposta do server sem a ordem: confira as ordens abertas antes de tentar de novo." }];
  }
  const status = STATUS_LABELS[o.status] || o.status;
  const executed = Number(o.executedQty) || 0;
  const avg = executed > 0 ? Number(o.cummulativeQuoteQty) / executed : null;
  const verb = o.side === "SELL" ? "Venda" : "Compra";
  // ex.: "Compra aberta no livro: 0,002 BTC. ID 123." · "Venda executada: 0,0003 BTC a preço médio 46.579,51 USDT (13,97 USDT). ID 124."
  let text = `${verb} ${status}: ${formatQty(o.origQty)} ${base}`;
  if (executed > 0 && o.status !== "FILLED") text += `; executado ${formatQty(executed)} ${base}`;
  if (executed > 0) text += ` a preço médio ${formatPrice(avg)} USDT (${fmtUsdt(o.cummulativeQuoteQty)} USDT)`;
  const items = [{ kind: "ok", text: `${text}. ID ${o.orderId}.` }];
  if (res.reconciled) items.push({ kind: "warning", text: "A Binance não respondeu de primeira; a ordem foi encontrada na consulta seguinte." });
  return items;
}

/** Linha da lista de ordens abertas. */
export function describeOpenOrder(o, base) {
  const price = Number(o.price);
  const qty = Number(o.origQty);
  const executed = Number(o.executedQty) || 0;
  return {
    side: o.side === "SELL" ? "Venda" : "Compra",
    sideClass: o.side === "SELL" ? "sell" : "buy",
    type: TYPE_LABELS[o.type] || o.type,
    price: price > 0 ? formatPrice(price) : "mercado",
    stop: o.stopPrice ? `disparo ${formatPrice(o.stopPrice)}` : "",
    qty: `${formatQty(qty)} ${base}${executed > 0 ? ` (executado ${formatQty(executed)})` : ""}`,
    total: price > 0 && qty > 0 ? `≈ ${fmtUsdt(price * qty)} USDT` : "",
    origin: o.fromApp ? "app" : "fora do app",
  };
}

/** Texto do aviso de ordem com resultado desconhecido (status.unresolved / openOrders.unresolved). */
export function describeUnresolved(u) {
  if (!u) return "";
  return `Ordem ${u.clientOrderId} (${u.symbol}) com resultado desconhecido: ${u.reason}. Novas ordens ficam travadas até ela ser esclarecida. Use ↻ para conferir.`;
}
