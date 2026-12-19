// Textos e identificadores da boleta (public/components/order-ticket/ticketText.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_ORDERS_SORT, bracketBlocked, describeBracket, describeExecution, describeOpenOrder, describeOrder, describeOrderResult, describeStreamStatus, describeUnresolved, fmtOrderPrice, newClientOrderId, nextOrdersSort, orderPreview, sortOpenOrders, tradingUnavailableFor, withoutRedundantOk, worsePrice } from "../../public/components/order-ticket/ticketText.js";

test("fmtOrderPrice: preço da ordem exato, sem arredondar", () => {
  assert.equal(fmtOrderPrice("0.000012345"), "0,00001235"); // 9 casas não existem na Binance (máximo 8)
  assert.equal(fmtOrderPrice("0.00012345"), "0,00012345");
  assert.equal(fmtOrderPrice("0.12345678"), "0,12345678");
  assert.equal(fmtOrderPrice("1.23456"), "1,23456");
  assert.equal(fmtOrderPrice("49000.10"), "49.000,10");
});

test("newClientOrderId: formato aceito pelo server e diferente a cada chamada", () => {
  const ids = new Set(Array.from({ length: 200 }, () => newClientOrderId()));
  assert.equal(ids.size, 200);
  for (const id of ids) assert.match(id, /^app-[A-Za-z0-9_-]{16}$/);
});

test("newClientOrderId: gerador quebrado = erro (nunca um id previsível)", () => {
  assert.throws(() => newClientOrderId(() => new Uint8Array(4)), /Gerador/);
  assert.throws(() => newClientOrderId(() => [1, 2, 3]), /Gerador/);
});

test("nextOrdersSort: decrescente, crescente e volta ao padrão (atualizada em, mais recente primeiro)", () => {
  assert.deepEqual(DEFAULT_ORDERS_SORT, { key: "updated", dir: "desc" });
  const total1 = nextOrdersSort(DEFAULT_ORDERS_SORT, "total");
  assert.deepEqual(total1, { key: "total", dir: "desc" });
  const total2 = nextOrdersSort(total1, "total");
  assert.deepEqual(total2, { key: "total", dir: "asc" });
  assert.deepEqual(nextOrdersSort(total2, "total"), DEFAULT_ORDERS_SORT);
  // na coluna do padrão, todo clique muda a ordem
  const updated = nextOrdersSort(DEFAULT_ORDERS_SORT, "updated");
  assert.deepEqual(updated, { key: "updated", dir: "asc" });
  assert.deepEqual(nextOrdersSort(updated, "updated"), DEFAULT_ORDERS_SORT);
  assert.deepEqual(nextOrdersSort(total2, "updated"), DEFAULT_ORDERS_SORT);
});

test("sortOpenOrders: ordena por número, sem valor no fim, sem mexer na lista original", () => {
  const orders = [
    { orderId: "a", price: 10, origQty: 1, updateTime: 200 },
    { orderId: "b", price: 0, origQty: 5, updateTime: 300 }, // a mercado: sem total
    { orderId: "c", price: 2, origQty: 1, updateTime: null },
    { orderId: "d", price: 1, origQty: 100, updateTime: 100 },
    { orderId: "e", price: 5, origQty: 2, updateTime: 200 }, // empata com "a" nos dois
  ];
  const ids = (key, dir) => sortOpenOrders(orders, { key, dir }).map((o) => o.orderId).join("");
  assert.equal(ids("updated", "desc"), "baedc");
  assert.equal(ids("updated", "asc"), "daebc");
  assert.equal(ids("total", "desc"), "daecb");
  assert.equal(ids("total", "asc"), "caedb");
  assert.equal(ids("price", "desc"), "aecdb");
  assert.equal(ids("price", "asc"), "dceab");
  assert.equal(orders.map((o) => o.orderId).join(""), "abcde");
});

test("tradingUnavailableFor: só a Trade negocia na conta real; a testnet vale em qualquer conta", () => {
  assert.equal(tradingUnavailableFor("real", "main"), true);
  assert.equal(tradingUnavailableFor("real", "trade"), false);
  assert.equal(tradingUnavailableFor("testnet", "main"), false);
  assert.equal(tradingUnavailableFor(null, "main"), true); // ambiente desconhecido: não libera
});

test("orderPreview: etiqueta no padrão das ordens abertas (lado, quantidade e total)", () => {
  const o = { side: "BUY", type: "LIMIT", price: 35668.65, quantity: 0.00022 };
  assert.deepEqual(orderPreview(o), [{ kind: "BUY", price: 35668.65, title: "Prévia: C 0,00022 · 7,85 USDT" }]);
  assert.equal(orderPreview({ ...o, side: "SELL", type: "STOP_LOSS_LIMIT" })[0].title, "Prévia: V 0,00022 · 7,85 USDT");
  assert.equal(orderPreview({ ...o, quantity: 0 })[0].title, "Prévia: C");
});

test("orderPreview: a mercado ou sem preço válido = sem linha", () => {
  const o = { side: "BUY", type: "LIMIT", price: 100, quantity: 1 };
  assert.deepEqual(orderPreview({ ...o, type: "MARKET", stopPrice: 90, takeProfit: 120, stopLoss: 80 }), []);
  for (const price of [0, -1, null, undefined, NaN, Infinity]) assert.deepEqual(orderPreview({ ...o, price }), []);
});

test("orderPreview: disparo só no stop-limite; TP e SL só quando informados", () => {
  const o = { side: "BUY", type: "LIMIT", price: 100, quantity: 1 };
  const kinds = (extra) => orderPreview({ ...o, ...extra }).map((l) => `${l.kind} ${l.price} ${l.title}`);
  const buy = "BUY 100 Prévia: C 1 · 100,00 USDT";
  assert.deepEqual(kinds({ stopPrice: 95 }), [buy]);
  assert.deepEqual(kinds({ type: "STOP_LOSS_LIMIT", stopPrice: 95 }), [buy, "STOP 95 Prévia: disparo"]);
  assert.deepEqual(kinds({ takeProfit: 120, stopLoss: 80 }), [buy, "TP 120 Prévia: TP +20,0% · +20,00 USDT", "SL 80 Prévia: SL −20,0% · −20,00 USDT"]);
  assert.deepEqual(kinds({ takeProfit: 120, stopLoss: NaN }), [buy, "TP 120 Prévia: TP +20,0% · +20,00 USDT"]);
  assert.deepEqual(kinds({ price: 0, takeProfit: null, stopLoss: 80 }), ["SL 80 Prévia: SL"]); // preço ainda vazio
  assert.deepEqual(kinds({ quantity: 0, takeProfit: 120 }), ["BUY 100 Prévia: C", "TP 120 Prévia: TP +20,0%"]); // sem quantidade: só a %
});

test("describeOrderResult: aberta, executada, parcial e reconciliada", () => {
  const open = describeOrderResult({ ok: true, order: { orderId: 1, side: "BUY", status: "NEW", origQty: "0.002", executedQty: "0", cummulativeQuoteQty: "0" } }, "BTC");
  assert.deepEqual(open, [{ kind: "ok", text: "Compra aberta no livro: 0,002 BTC. ID 1." }]);
  const filled = describeOrderResult({ ok: true, order: { orderId: 2, side: "SELL", status: "FILLED", origQty: "0.0003", executedQty: "0.0003", cummulativeQuoteQty: "13.97" } }, "BTC");
  assert.match(filled[0].text, /^Venda executada: 0,0003 BTC a preço médio 46\.566,6667 USDT \(13,97 USDT\)\. ID 2\.$/);
  const partial = describeOrderResult({ ok: true, order: { orderId: 3, side: "BUY", status: "PARTIALLY_FILLED", origQty: "1", executedQty: "0.5", cummulativeQuoteQty: "10" } }, "XRP");
  assert.match(partial[0].text, /parcialmente executada: 1 XRP; executado 0,5 XRP a preço médio 20,00 USDT/);
  const rec = describeOrderResult({ ok: true, reconciled: true, order: { orderId: 4, side: "BUY", status: "NEW", origQty: "1" } }, "BTC");
  assert.equal(rec[1].kind, "warning");
});

test("describeOrderResult: resposta sem ordem = erro", () => {
  for (const bad of [null, {}, { ok: true }, { ok: true, order: {} }, { ok: false, order: { orderId: 1 } }]) {
    assert.equal(describeOrderResult(bad, "BTC")[0].kind, "error");
  }
});

test("describeOpenOrder: lado, tipo, preço, quantidade e total", () => {
  const d = describeOpenOrder({ side: "BUY", type: "LIMIT", price: 44000, origQty: 0.002, executedQty: 0, fromApp: true, updateTime: new Date(2026, 11, 18, 21, 6).getTime() }, "BTC");
  assert.deepEqual(d, { side: "Compra", sideClass: "buy", type: "limite", price: "44.000,00", stop: "", qty: "0,002 BTC", total: "≈ 88,00 USDT", origin: "app", updated: "18/12/26, 21:06" });
  const s = describeOpenOrder({ side: "SELL", type: "STOP_LOSS_LIMIT", price: 40000, stopPrice: 40100, origQty: 0.01, executedQty: 0.004, fromApp: false }, "BTC");
  assert.equal(s.stop, "disparo 40.100,00");
  assert.equal(s.qty, "0,01 BTC (executado 0,004)");
  assert.equal(s.origin, "fora do app");
  assert.equal(s.updated, "--"); // sem data na resposta
});

test("withoutRedundantOk: só com a conta ao vivo tira o sucesso; avisos e erros ficam", () => {
  const ok = { kind: "ok", text: "Ordem 1 cancelada." };
  const rest = [{ kind: "warning", text: "w" }, { kind: "error", text: "e" }, { kind: "info", text: "i" }];
  assert.deepEqual(withoutRedundantOk([ok, ...rest], { status: "live" }), rest);
  for (const stream of [{ status: "reconnecting" }, { status: "error" }, undefined]) {
    assert.deepEqual(withoutRedundantOk([ok, ...rest], stream), [ok, ...rest]);
  }
});

test("describeUnresolved", () => {
  assert.equal(describeUnresolved(null), "");
  assert.match(describeUnresolved({ clientOrderId: "app-x", symbol: "BTCUSDT", reason: "sem confirmação da Binance" }), /app-x.*travadas/);
});

const EV = { orderId: "7", side: "BUY", type: "LIMIT", execType: "NEW", status: "NEW", price: 40000, quantity: 0.001, lastQty: 0, lastPrice: 0, filledQty: 0, filledQuote: 0 };

test("describeExecution: aberta, executada, parcial, cancelada, expirada e rejeitada", () => {
  assert.deepEqual(describeExecution(EV, "BTC"), { kind: "info", text: "Ordem 7 aberta: compra de 0,001 BTC a 40.000,00." });
  const fill = describeExecution({ ...EV, execType: "TRADE", status: "FILLED", lastQty: 0.001, lastPrice: 40000, filledQty: 0.001, filledQuote: 40 }, "BTC");
  assert.equal(fill.kind, "ok");
  assert.match(fill.text, /^Ordem 7 executada: compra de 0,001 BTC a 40\.000,00 \(total 0,001 BTC a preço médio 40\.000,00\)\.$/);
  const part = describeExecution({ ...EV, side: "SELL", execType: "TRADE", status: "PARTIALLY_FILLED", lastQty: 0.0004, lastPrice: 41000, filledQty: 0.0004, filledQuote: 16.4 }, "BTC");
  assert.match(part.text, /parcialmente executada: venda de 0,0004 BTC a 41\.000,00 \(0,0004 de 0,001\)/);
  assert.match(describeExecution({ ...EV, execType: "CANCELED", status: "CANCELED" }, "BTC").text, /^Ordem 7 cancelada/);
  assert.equal(describeExecution({ ...EV, execType: "EXPIRED", status: "EXPIRED" }, "BTC").kind, "warning");
  const rej = describeExecution({ ...EV, execType: "REJECTED", status: "REJECTED", rejectReason: "INSUFFICIENT_BALANCES" }, "BTC");
  assert.deepEqual(rej, { kind: "error", text: "Ordem 7 rejeitada: saldo insuficiente." });
});

test("describeStreamStatus: ao vivo, conectando, erro (com o motivo) e desligado", () => {
  assert.equal(describeStreamStatus({ status: "live" }).kind, "ok");
  assert.equal(describeStreamStatus({ status: "reconnecting" }).kind, "warning");
  const err = describeStreamStatus({ status: "error", error: "chave recusada" });
  assert.equal(err.kind, "error");
  assert.match(err.title, /chave recusada/);
  assert.equal(describeStreamStatus(undefined).text, "sem tempo real da conta");
});

test("cancelAllTarget: só o par da lista na tela; vazia, não carregada ou misturada = erro", async () => {
  const { cancelAllTarget } = await import("../../public/components/order-ticket/ticketText.js");
  const o = (symbol) => ({ symbol, orderId: "1" });
  assert.equal(cancelAllTarget({ symbol: "BTCUSDT", orders: [o("BTCUSDT"), o("BTCUSDT")] }), "BTC");
  assert.throws(() => cancelAllTarget({ symbol: null, orders: [o("BTCUSDT")] }), /não está carregada/);
  assert.throws(() => cancelAllTarget({ symbol: "BTCBRL", orders: [o("BTCBRL")] }), /não está carregada/);
  assert.throws(() => cancelAllTarget({ symbol: "BTCUSDT", orders: [] }), /Não há ordens/);
  assert.throws(() => cancelAllTarget({ symbol: "BTCUSDT", orders: [o("BTCUSDT"), o("ETHUSDT")] }), /mistura/);
});

test("describeUnresolvedAction: com confirmação exigida x ainda tentando sozinho", async () => {
  const { describeUnresolvedAction } = await import("../../public/components/order-ticket/ticketText.js");
  assert.equal(describeUnresolvedAction(null), null);
  assert.match(describeUnresolvedAction({ needsAck: true }), /clique em "Já conferi"/);
  assert.match(describeUnresolvedAction({ needsAck: false }), /tenta confirmar sozinho/);
});

test("ticketAssetFor: moedas do gráfico que formam par com USDT; USDT (USDT/BRL) e inválidas = null", async () => {
  const { ticketAssetFor } = await import("../../public/components/order-ticket/ticketText.js");
  assert.equal(ticketAssetFor("BTC"), "BTC");
  assert.equal(ticketAssetFor("eth"), "ETH");
  for (const bad of ["USDT", "", null, undefined, "BTC/USDT", "A".repeat(21)]) assert.equal(ticketAssetFor(bad), null, String(bad));
});

test("pairNotices / pairTradable: par sem permissão ou fora de negociação bloqueia a boleta, com aviso que fica", async () => {
  const { pairNotices, pairTradable } = await import("../../public/components/order-ticket/ticketText.js");
  const ok = { symbol: "BTCUSDT", symbolAllowed: true, status: "TRADING" };
  assert.deepEqual(pairNotices(ok), []);
  assert.equal(pairTradable(ok), true);
  assert.match(pairNotices({ ...ok, symbolAllowed: false })[0].text, /não tem permissão para negociar BTCUSDT/);
  assert.equal(pairTradable({ ...ok, symbolAllowed: false }), false);
  assert.match(pairNotices({ ...ok, status: "BREAK" })[0].text, /status BREAK/);
  assert.equal(pairTradable({ ...ok, status: "BREAK" }), false);
  assert.equal(pairTradable({ ...ok, symbolAllowed: undefined }), false); // campo faltando não libera
  assert.equal(pairTradable(null), false);
  assert.deepEqual(pairNotices(null), []);
});

test("describeOrder: a mesma frase em pt-BR e com os números no padrão americano", () => {
  const limit = { side: "BUY", type: "LIMIT", quantity: "852830", price: "0.00000265" };
  const d = { notional: 2.2599995, base: "PEPE", quoteFree: 4.52 };
  assert.equal(describeOrder(limit, d), "Comprar 852.830 PEPE a 0,00000265 USDT (limite) ≈ 2,26 USDT (50,0% do saldo em USDT)");
  assert.equal(describeOrder(limit, d, "en-US"), "Comprar 852,830 PEPE a 0.00000265 USDT (limite) ≈ 2.26 USDT (50.0% do saldo em USDT)");
  const stop = { side: "SELL", type: "STOP_LOSS_LIMIT", quantity: "0.00150", price: "49000.10", stopPrice: "49500.00" };
  assert.equal(describeOrder(stop, { notional: 73.5, base: "BTC", quoteFree: 1 }, "en-US"), "Vender 0.0015 BTC a 49,000.10 USDT (stop-limite), disparo em 49,500.00 ≈ 73.50 USDT");
  const market = { side: "BUY", type: "MARKET", quoteOrderQty: "1234.5" };
  assert.equal(describeOrder(market, { notional: 1234.5, base: "BTC", quoteFree: 0 }, "en-US"), "Comprar 1,234.50 USDT em BTC a mercado ≈ 1,234.50 USDT");
  const tpsl = { side: "BUY", type: "LIMIT", quantity: "1", price: "50000", takeProfit: "52000", stopLoss: "47500" };
  assert.match(describeOrder(tpsl, { notional: 50000, base: "BTC" }, "en-US"), /; depois, TP 52,000\.00 \(\+4\.0%\) · SL 47,500\.00 \(−5\.0%\), venda a mercado$/);
});

test("worsePrice: compra acima ou venda abaixo do preço atual e da melhor oferta", () => {
  const market = { price: 0.000004, bestBid: 0.00000399, bestAsk: 0.00000401 };
  const at = (side, price, type = "LIMIT", m = market) => worsePrice({ side, type, price }, m);
  assert.equal(at("BUY", "0.00000400"), null); // igual ao atual
  assert.equal(at("BUY", "0.00000300"), null);
  assert.equal(at("BUY", "0.00000401"), "Atenção: preço de compra ACIMA do preço atual (0,000004; 0,25%).");
  assert.equal(at("BUY", "0.00000500"), "Atenção: preço de compra ACIMA do preço atual (0,000004; 25,00%) e da menor oferta de venda (0,00000401; 24,69%).");
  assert.equal(at("SELL", "0.00000400"), null);
  assert.equal(at("SELL", "0.00000500"), null);
  assert.equal(at("SELL", "0.00000200"), "Atenção: preço de venda ABAIXO do preço atual (0,000004; 50,00%) e da maior oferta de compra (0,00000399; 49,87%).");
  // último negócio acima da oferta: basta passar de um dos dois
  assert.match(at("BUY", "0.00000400", "LIMIT", { price: 0.00000405, bestAsk: 0.00000398 }), /ACIMA da menor oferta de venda/);
  assert.match(at("BUY", "50000.01", "LIMIT_MAKER", { price: 50000 }), /menos de 0,01%/);
  assert.equal(at("BUY", "0.00000500", "STOP_LOSS_LIMIT"), null);
  assert.equal(at("BUY", undefined, "MARKET"), null);
});

test("describeBracket: distância até o preço da compra", () => {
  assert.equal(describeBracket({ price: "50000", takeProfit: "52000", stopLoss: "47500" }), "TP 52.000,00 (+4,0%) · SL 47.500,00 (−5,0%), venda a mercado");
  assert.equal(describeBracket({ price: "50000", stopLoss: "47500" }), "SL 47.500,00 (−5,0%), venda a mercado");
  assert.equal(describeBracket({ price: "50000" }), "");
});

test("bracketBlocked: só compra limite, em par que aceita", () => {
  const ok = { single: true, both: true };
  assert.equal(bracketBlocked({ side: "BUY", type: "LIMIT" }, ok), null);
  assert.equal(bracketBlocked({ side: "BUY", type: "LIMIT_MAKER" }, ok), null);
  assert.match(bracketBlocked({ side: "SELL", type: "LIMIT" }, ok), /compra/);
  assert.match(bracketBlocked({ side: "BUY", type: "MARKET" }, ok), /limite/);
  assert.match(bracketBlocked({ side: "BUY", type: "LIMIT" }, { single: false }), /par/);
  assert.match(bracketBlocked({ side: "BUY", type: "LIMIT" }, undefined), /reinicie o server/);
});

test("compra com TP/SL: resultado, aviso de falta de proteção, lista e atividade", () => {
  const order = { orderId: 1, side: "BUY", status: "NEW", origQty: "0.002", executedQty: "0" };
  const legs = [{ kind: "TP", orderId: "2", stopPrice: 52000 }, { kind: "SL", orderId: "3", stopPrice: 47000 }];
  const items = describeOrderResult({ ok: true, order, legs, legsWarning: null }, "BTC");
  assert.match(items[1].text, /^TP com disparo em 52\.000,00 \(ID 2\) e SL com disparo em 47\.000,00 \(ID 3\); só entra quando/);
  const bad = describeOrderResult({ ok: true, order, legs, legsWarning: "SEM proteção" }, "BTC");
  assert.deepEqual(bad.at(-1), { kind: "error", text: "SEM proteção" });
  const row = describeOpenOrder({ side: "SELL", type: "STOP_LOSS", status: "PENDING_NEW", price: 0, stopPrice: 47000, origQty: 0, executedQty: 0 }, "BTC");
  assert.equal(row.type, "stop (aguardando a compra)");
  assert.equal(row.qty, "o que a compra receber");
  assert.match(describeExecution({ ...EV, side: "SELL", type: "STOP_LOSS", status: "PENDING_NEW", quantity: 0 }, "BTC").text, /aguardando a compra/);
});
