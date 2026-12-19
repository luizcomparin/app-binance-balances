// Textos e identificadores da boleta (módulo puro: sem DOM e sem rede), testados em test/public/ticketText.test.js.
import { formatDateTime, formatPrice, formatQty } from "../../core/format.js";

export const STATUS_LABELS = {
  NEW: "aberta no livro",
  PENDING_NEW: "aguardando a compra executar",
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

// valor em USDT com 2 casas
export const fmtUsdt = (v, locale = "pt-BR") => Number(v).toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Preço de uma ordem, exato (formatPrice arredonda a 4 dígitos significativos): é o valor que vai ou foi para a Binance. */
export const fmtOrderPrice = (v, locale = "pt-BR") => Number(v).toLocaleString(locale, { minimumFractionDigits: Number(v) >= 1 ? 2 : 0, maximumFractionDigits: 8 });

const onePlace = (v, locale) => (locale === "pt-BR" ? v.toFixed(1).replace(".", ",") : v.toFixed(1));

const CLIENT_ID = /^app-[A-Za-z0-9_-]{6,32}$/;

/** "app-" + 16 caracteres aleatórios (base64url de 12 bytes). Lança erro se o resultado sair do formato. */
export function newClientOrderId(randomBytes = (n) => crypto.getRandomValues(new Uint8Array(n))) {
  const bytes = randomBytes(12);
  if (!(bytes instanceof Uint8Array) || bytes.length !== 12) throw new Error("Gerador de identificador inválido.");
  const id = `app-${btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}`;
  if (!CLIENT_ID.test(id)) throw new Error("Identificador da ordem fora do formato.");
  return id;
}

/**
 * true = a conta exibida ainda não negocia pelo app, e a boleta dá lugar a um aviso. Só a Acumulação ("main") na conta
 * real: a testnet é uma carteira à parte, usada vendo a Acumulação (lá a Trade nem pode ser exibida).
 */
export const tradingUnavailableFor = (env, account) => account !== "trade" && env !== "testnet";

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
  if (res.legs?.length) {
    const legs = res.legs.map((l) => `${l.kind} com disparo em ${fmtOrderPrice(l.stopPrice)} (ID ${l.orderId})`).join(" e ");
    items.push({ kind: "info", text: `${legs}${o.status === "FILLED" ? "" : "; só entra quando a compra executar por inteiro"}.` });
  }
  if (res.legsWarning) items.push({ kind: "error", text: res.legsWarning });
  if (res.reconciled) items.push({ kind: "warning", text: "A Binance não respondeu de primeira; a ordem foi encontrada na consulta seguinte." });
  return items;
}

/**
 * Tira a mensagem de sucesso da ordem criada ou cancelada: com a conta ao vivo, a linha de atividade já diz o mesmo.
 * Sem tempo real não há atividade, então ela fica (senão uma compra a mercado não daria retorno nenhum).
 * Avisos e erros sempre ficam.
 */
export const withoutRedundantOk = (messages, stream) => (stream?.status === "live" ? messages.filter((m) => m.kind !== "ok") : messages);

// "+6,1%" | "−4,1%": distância do disparo (TP ou SL) até o preço da compra
function bracketDistance(trigger, price, locale = "pt-BR") {
  const dist = (Number(trigger) / Number(price) - 1) * 100;
  return `${dist > 0 ? "+" : "−"}${onePlace(Math.abs(dist), locale)}%`;
}

/**
 * Linhas de prévia no gráfico da ordem sendo montada: [{ kind, price, title }], kind = "BUY" | "SELL" (preço da ordem),
 * "STOP" (disparo, só no stop-limite), "TP" | "SL" (se informados). Preço ausente ou inválido = sem aquela linha;
 * a mercado = nenhuma. A etiqueta da ordem segue a das ordens abertas (openOrderTitle, em overlays.js);
 * a do TP e a do SL trazem a distância até o preço da compra e o ganho ou a perda em USDT, sem as taxas. Os preços e a quantidade chegam já no passo do par.
 */
export function orderPreview({ side, type, price, stopPrice, takeProfit, stopLoss, quantity }) {
  if (type === "MARKET") return [];
  const qty = quantity > 0 ? ` ${formatQty(quantity)} · ${fmtUsdt(quantity * price)} USDT` : "";
  const result = (trigger) => {
    if (!(price > 0) || !(trigger > 0)) return "";
    const gain = (trigger - price) * quantity;
    return ` ${bracketDistance(trigger, price)}${quantity > 0 ? ` · ${gain > 0 ? "+" : "−"}${fmtUsdt(Math.abs(gain))} USDT` : ""}`;
  };
  return [
    { kind: side, price, title: `Prévia: ${side === "SELL" ? "V" : "C"}${qty}` },
    { kind: "STOP", price: type === "STOP_LOSS_LIMIT" ? stopPrice : null, title: "Prévia: disparo" },
    { kind: "TP", price: takeProfit, title: `Prévia: TP${result(takeProfit)}` },
    { kind: "SL", price: stopLoss, title: `Prévia: SL${result(stopLoss)}` },
  ].filter((l) => Number.isFinite(l.price) && l.price > 0);
}

/**
 * TP/SL por extenso, para o resumo e a confirmação: "TP 52.000,00 (+6,1%) · SL 47.000,00 (−4,1%), venda a mercado",
 * com a distância até o preço da compra. "" sem TP/SL.
 */
export function describeBracket({ takeProfit, stopLoss, price } = {}, locale = "pt-BR") {
  const part = (label, v) => `${label} ${fmtOrderPrice(v, locale)} (${bracketDistance(v, price, locale)})`;
  const parts = [];
  if (Number(takeProfit) > 0) parts.push(part("TP", takeProfit));
  if (Number(stopLoss) > 0) parts.push(part("SL", stopLoss));
  return parts.length ? `${parts.join(" · ")}, venda a mercado` : "";
}

/**
 * Resumo da ordem para a confirmação. order = a ordem como vai para o server (textos no formato da Binance);
 * locale "en-US" = a mesma frase com os números no padrão americano (a 2ª linha da confirmação).
 */
export function describeOrder(order, { notional, base, quoteFree }, locale = "pt-BR") {
  const buy = order.side === "BUY";
  const qty = order.quantity
    ? `${Number(order.quantity).toLocaleString(locale, { maximumFractionDigits: 8 })} ${base}`
    : `${fmtUsdt(order.quoteOrderQty, locale)} USDT em ${base}`;
  const at = order.type === "MARKET" ? "a mercado" : `a ${fmtOrderPrice(order.price, locale)} USDT (${TYPE_LABELS[order.type]})`;
  const stop = order.stopPrice ? `, disparo em ${fmtOrderPrice(order.stopPrice, locale)}` : "";
  const total = notional > 0 ? ` ≈ ${fmtUsdt(notional, locale)} USDT` : "";
  const share = buy && quoteFree > 0 && notional > 0 ? ` (${onePlace((notional / quoteFree) * 100, locale)}% do saldo em USDT)` : "";
  const bracket = order.takeProfit || order.stopLoss ? `; depois, ${describeBracket(order, locale)}` : "";
  return `${buy ? "Comprar" : "Vender"} ${qty} ${at}${stop}${total}${share}${bracket}`;
}

/**
 * Aviso vermelho da confirmação: compra ACIMA, ou venda ABAIXO, do preço atual (último negócio) e/ou da melhor oferta do
 * livro. null se não é o caso, e também a mercado (sem preço) e no stop-limite, que só entra depois do disparo: nele o
 * preço além do atual é o normal. Igual ao preço atual não avisa.
 */
export function worsePrice({ side, type, price }, { price: last, bestBid, bestAsk }) {
  if (type !== "LIMIT" && type !== "LIMIT_MAKER") return null;
  const buy = side === "BUY";
  const parts = [["do preço atual", last], buy ? ["da menor oferta de venda", bestAsk] : ["da maior oferta de compra", bestBid]]
    .filter(([, ref]) => Number(ref) > 0 && (buy ? Number(price) > Number(ref) : Number(price) < Number(ref)))
    .map(([name, ref]) => {
      const pct = Math.abs(Number(price) / Number(ref) - 1) * 100;
      return `${name} (${fmtOrderPrice(ref)}; ${pct < 0.01 ? "menos de 0,01" : pct.toFixed(2).replace(".", ",")}%)`;
    });
  return parts.length ? `Atenção: preço de ${buy ? "compra ACIMA" : "venda ABAIXO"} ${parts.join(" e ")}.` : null;
}

/** Por que o TP/SL não pode ser usado agora, ou null se pode. support = bracketSupport de /trading/ticket. */
export function bracketBlocked({ side, type }, support) {
  if (side !== "BUY") return "só na compra";
  if (type !== "LIMIT" && type !== "LIMIT_MAKER") return "só em ordem limite";
  if (!support) return "reinicie o server: ele está numa versão antiga"; // a resposta do server veio sem esse dado
  if (!support.single) return "não aceito neste par";
  return null;
}

/** Ordenação padrão das ordens abertas: atualizada em, mais recente primeiro. */
export const DEFAULT_ORDERS_SORT = Object.freeze({ key: "updated", dir: "desc" });

// null = sem valor para comparar (ordem a mercado, ou TP/SL esperando a compra)
const ORDERS_SORT_VALUES = {
  price: (o) => Number(o.price) || null,
  total: (o) => Number(o.price) * Number(o.origQty) || null,
  updated: (o) => o.updateTime || null,
};

/**
 * Próxima ordenação ao clicar no cabeçalho: decrescente → crescente → padrão. Em "Atualizada em" o padrão já é o
 * decrescente, então o clique alterna entre os dois (sem um clique que não muda nada).
 */
export function nextOrdersSort(sort, key) {
  if (sort.key !== key) return { key, dir: "desc" };
  return sort.dir === "desc" ? { key, dir: "asc" } : DEFAULT_ORDERS_SORT;
}

/** Cópia ordenada das ordens abertas. Sem valor = sempre no fim; empate mantém a ordem recebida do server. */
export function sortOpenOrders(orders, { key, dir }) {
  const value = ORDERS_SORT_VALUES[key];
  return [...orders].sort((a, b) => {
    const va = value(a);
    const vb = value(b);
    if (va === null || vb === null) return (va === null) - (vb === null);
    return dir === "asc" ? va - vb : vb - va;
  });
}

/** Linha da lista de ordens abertas. */
export function describeOpenOrder(o, base) {
  const price = Number(o.price);
  const qty = Number(o.origQty);
  const executed = Number(o.executedQty) || 0;
  return {
    side: o.side === "SELL" ? "Venda" : "Compra",
    sideClass: o.side === "SELL" ? "sell" : "buy",
    type: `${TYPE_LABELS[o.type] || o.type}${o.status === "PENDING_NEW" ? " (aguardando a compra)" : ""}`,
    price: price > 0 ? fmtOrderPrice(price) : "mercado",
    stop: o.stopPrice ? `disparo ${fmtOrderPrice(o.stopPrice)}` : "",
    qty:
      o.status === "PENDING_NEW" && !(qty > 0)
        ? "o que a compra receber"
        : `${formatQty(qty)} ${base}${executed > 0 ? ` (executado ${formatQty(executed)})` : ""}`,
    total: price > 0 && qty > 0 ? `≈ ${fmtUsdt(price * qty)} USDT` : "",
    origin: o.fromApp ? "app" : "fora do app",
    updated: o.updateTime > 0 ? formatDateTime(o.updateTime) : "--",
  };
}

/** Texto do aviso de ordem com resultado desconhecido (status.unresolved / openOrders.unresolved). */
export function describeUnresolved(u) {
  if (!u) return "";
  return `Ordem ${u.clientOrderId} (${u.symbol}) travada: ${u.reason}. Novas ordens ficam travadas até ela ser esclarecida.`;
}

const REJECT_REASONS = {
  INSUFFICIENT_BALANCES: "saldo insuficiente",
  STOP_PRICE_WOULD_TRIGGER_IMMEDIATELY: "o disparo seria atingido na hora",
  WOULD_MATCH_IMMEDIATELY: "executaria na hora (só maker)",
  OCO_BAD_PRICES: "preços inválidos para OCO",
};

/** Linha de atividade para um evento de ordem (executionReport) do tempo real da conta. */
export function describeExecution(ev, base) {
  const id = `Ordem ${ev.orderId}`;
  const side = ev.side === "SELL" ? "venda" : "compra";
  const what = `${side} de ${formatQty(ev.quantity)} ${base}`;
  switch (ev.execType) {
    case "NEW":
      if (ev.status === "PENDING_NEW") return { kind: "info", text: `${id} criada: ${TYPE_LABELS[ev.type] || ev.type}, aguardando a compra executar.` };
      return { kind: "info", text: `${id} aberta: ${what}${ev.price > 0 ? ` a ${fmtOrderPrice(ev.price)}` : ""}.` };
    case "TRADE": {
      const done = ev.status === "FILLED";
      const avg = ev.filledQty > 0 ? ev.filledQuote / ev.filledQty : null;
      return {
        kind: "ok",
        text: `${id} ${done ? "executada" : "parcialmente executada"}: ${side} de ${formatQty(ev.lastQty)} ${base} a ${formatPrice(ev.lastPrice)}${
          done ? ` (total ${formatQty(ev.filledQty)} ${base} a preço médio ${formatPrice(avg)})` : ` (${formatQty(ev.filledQty)} de ${formatQty(ev.quantity)})`
        }.`,
      };
    }
    case "CANCELED":
      return { kind: "info", text: `${id} cancelada (${what}).` };
    case "EXPIRED":
    case "TRADE_PREVENTION":
      return { kind: "warning", text: `${id} expirou sem executar (${what}).` };
    case "REJECTED":
      return { kind: "error", text: `${id} rejeitada: ${REJECT_REASONS[ev.rejectReason] || ev.rejectReason || "motivo não informado"}.` };
    case "REPLACED":
      return { kind: "info", text: `${id} alterada.` };
    default:
      return { kind: "info", text: `${id}: ${STATUS_LABELS[ev.status] || ev.status}.` };
  }
}

/** Texto do indicador do tempo real da conta. */
export function describeStreamStatus(s) {
  switch (s?.status) {
    case "live":
      return { kind: "ok", text: "conta ao vivo", title: "Ordens e saldos da conta de negociação chegam na hora (user data stream)." };
    case "connecting":
    case "reconnecting":
      return { kind: "warning", text: "conectando a conta…", title: "Conectando o tempo real da conta. Enquanto isso, use ↻ para atualizar." };
    case "error":
      return { kind: "error", text: "sem tempo real da conta", title: `Tempo real da conta indisponível: ${s.error || "erro"}. Use ↻ para atualizar.` };
    default:
      return { kind: "warning", text: "sem tempo real da conta", title: "Tempo real da conta desligado. Use ↻ para atualizar." };
  }
}

/**
 * Moeda do "Cancelar todas": SEMPRE a do par da lista que está na tela (nunca a moeda nova do gráfico enquanto a
 * lista dela não carregou). Lista vazia, par inválido ou ordem de outro par na lista = erro.
 */
export function cancelAllTarget({ symbol, orders }) {
  if (typeof symbol !== "string" || !/^[A-Z0-9]{1,20}USDT$/.test(symbol)) throw new Error("A lista de ordens não está carregada: use ↻ e tente de novo.");
  if (!Array.isArray(orders) || !orders.length) throw new Error("Não há ordens abertas na lista para cancelar.");
  if (orders.some((o) => o?.symbol !== symbol)) throw new Error("A lista mistura ordens de pares diferentes: use ↻ e tente de novo.");
  return symbol.slice(0, -"USDT".length);
}

/** Texto do aviso de ordem travada (status.unresolved / openOrders.unresolved). */
export function describeUnresolvedAction(u) {
  if (!u) return null;
  return u.needsAck
    ? "Confira a ordem nas ordens abertas/histórico (ou no site da Binance) e clique em \"Já conferi\" para liberar novas ordens."
    : "O app ainda tenta confirmar sozinho (use ↻). Se você já conferiu, pode liberar com \"Já conferi\".";
}

/**
 * Moeda da boleta para a moeda aberta no gráfico: a boleta negocia <MOEDA>/USDT. "USDT" (o gráfico USDT/BRL, aberto
 * também por BRL) ou valor inválido não formam par: null (a boleta mantém o par anterior e avisa).
 */
export function ticketAssetFor(chartAsset) {
  const a = String(chartAsset ?? "").toUpperCase();
  if (!/^[A-Z0-9]{1,20}$/.test(a) || a === "USDT") return null;
  return a;
}

/**
 * Avisos do PAR na boleta (ficam visíveis enquanto o par estiver aberto; a validação dos campos não os apaga):
 * conta sem permissão para o par = erro; par fora de negociação = erro. Devolve [{ kind, text }].
 */
export function pairNotices(ctx) {
  if (!ctx) return [];
  const notices = [];
  if (ctx.symbolAllowed !== true) notices.push({ kind: "error", text: `A conta de negociação não tem permissão para negociar ${ctx.symbol}: as ordens estão bloqueadas.` });
  if (ctx.status !== "TRADING") notices.push({ kind: "error", text: `O par ${ctx.symbol} não está negociando agora (status ${ctx.status}): as ordens estão bloqueadas.` });
  return notices;
}

/** A boleta pode mandar ordens para este par? (as mesmas condições de pairNotices; o server confere de novo) */
export const pairTradable = (ctx) => Boolean(ctx) && ctx.symbolAllowed === true && ctx.status === "TRADING";
