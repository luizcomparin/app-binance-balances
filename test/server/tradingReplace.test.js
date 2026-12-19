// Alterar uma ordem aberta (service.replaceOrder → cancelReplace) contra uma Binance falsa: confere O QUE SAIU, que nada
// sai quando algo está fora do padrão, e que a pessoa sempre sabe se a ordem original ainda existe.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createTradingService } from "../../server/trading/service.js";
import { createTradingClient } from "../../server/trading/requester.js";
import { createSigner } from "../../server/trading/signing.js";
import { isAllowedCall } from "../../server/trading/guards.js";
import { TradingError } from "../../server/trading/errors.js";

const REPLACE = "POST /api/v3/order/cancelReplace";
const FILTERS = [
	{ filterType: "PRICE_FILTER", minPrice: "0.01", maxPrice: "1000000", tickSize: "0.01" },
	{ filterType: "LOT_SIZE", minQty: "0.00001", maxQty: "9000", stepSize: "0.00001" },
	{ filterType: "NOTIONAL", minNotional: "5", applyMinToMarket: true, maxNotional: "9000000", applyMaxToMarket: false },
];
const OPEN = { symbol: "BTCUSDT", orderId: 9, orderListId: -1, clientOrderId: "web_1", side: "BUY", type: "LIMIT", status: "NEW", timeInForce: "GTC", price: "40000.00", stopPrice: "0.00", origQty: "0.00100", executedQty: "0.00000", icebergQty: "0.00", isWorking: true };
const BODY = { symbol: "BTCUSDT", orderId: "9", original: { price: "40000", quantity: "0.001" }, price: "41000", quantity: "0.00100", clientOrderId: "app-novo0001" };

const created = (p) => ({ symbol: p.symbol, orderId: 10, orderListId: -1, clientOrderId: p.newClientOrderId, side: p.side, type: p.type, origQty: p.quantity, price: p.price, stopPrice: p.stopPrice, status: "NEW", executedQty: "0" });
const canceled = (p) => ({ symbol: p.symbol, orderId: Number(p.cancelOrderId), status: "CANCELED" });
const unknown = () => new TradingError("Resultado desconhecido", { kind: "unknown", status: 502 });
const failure = (code, data) => new TradingError("falhou", { status: 409, kind: "rejected", code: String(code), data });

function setup({ open = OPEN, replace, newOrder = () => null, balances, price = "50000", max = 1000, now = () => 0, onValidate } = {}) {
	const calls = [];
	let on = true;
	let t = now;
	const handlers = {
		"GET /api/v3/exchangeInfo": (p) => ({ symbols: [{ symbol: p.symbol, status: "TRADING", baseAsset: "BTC", quoteAsset: "USDT", orderTypes: ["LIMIT", "LIMIT_MAKER", "STOP_LOSS_LIMIT"], filters: FILTERS, permissionSets: [["SPOT"]] }] }),
		"GET /api/v3/ticker/price": () => (onValidate?.({ off: () => (on = false) }), { price }),
		"GET /api/v3/ticker/bookTicker": () => ({ bidPrice: String(price - 1), askPrice: String(Number(price) + 1) }),
		"GET /api/v3/account": () => ({ canTrade: true, permissions: ["SPOT"], balances: balances ?? [{ asset: "USDT", free: "10", locked: "40" }, { asset: "BTC", free: "0", locked: "0" }] }),
		"GET /api/v3/order": (p) => {
			const found = p.orderId ? open : newOrder(p);
			if (!found) throw new TradingError("não existe", { kind: "rejected", code: "-2013" });
			return found;
		},
		[REPLACE]: replace ?? ((p) => ({ cancelResult: "SUCCESS", newOrderResult: "SUCCESS", cancelResponse: canceled(p), newOrderResponse: created(p) })),
	};
	const service = createTradingService({
		request: async (method, path, params = {}) => {
			calls.push({ method, path, params });
			return handlers[`${method} ${path}`](params);
		},
		getContext: () => ({ env: "testnet", configured: true, apiKey: "x", maxOrderUsdt: max, error: null }),
		isEnabled: () => on,
		setEnabled: (v) => (on = v),
		sleep: async () => {},
		now: () => t(),
	});
	return { service, writes: () => calls.filter((c) => c.method !== "GET"), disable: () => (on = false), setNow: (v) => (t = () => v) };
}

// recusa sem que NENHUMA escrita tenha saído, e sem travar novas ordens
async function refuses(options, body, pattern, status) {
	const s = setup(options);
	await assert.rejects(s.service.replaceOrder({ ...BODY, ...body }), (e) => {
		assert.match(e.message, pattern);
		if (status) assert.equal(e.status, status);
		return true;
	});
	assert.equal(s.writes().length, 0);
	assert.equal(s.service.status().unresolved, null);
}

test("replaceOrder: UMA escrita, cancela a original e cria a nova com os valores pedidos", async () => {
	const s = setup();
	const r = await s.service.replaceOrder(BODY);
	assert.equal(r.ok, true);
	assert.equal(r.replacedOrderId, "9");
	assert.equal(r.order.orderId, 10);
	assert.equal(r.reconciled, false);
	assert.equal(s.writes().length, 1);
	assert.equal(s.writes()[0].path, "/api/v3/order/cancelReplace");
	assert.deepEqual(s.writes()[0].params, {
		symbol: "BTCUSDT", side: "BUY", type: "LIMIT", quantity: "0.00100", price: "41000", timeInForce: "GTC",
		newClientOrderId: "app-novo0001", newOrderRespType: "FULL",
		cancelReplaceMode: "STOP_ON_FAILURE", cancelOrderId: "9", cancelRestrictions: "ONLY_NEW",
	});
});

test("lado, tipo e disparo vêm da ordem lida na Binance, nunca do corpo", async () => {
	const open = { ...OPEN, side: "SELL", type: "STOP_LOSS_LIMIT", stopPrice: "45000.00", isWorking: false };
	const s = setup({ open });
	await s.service.replaceOrder({ ...BODY, side: "BUY", type: "MARKET", stopPrice: "1" });
	const p = s.writes()[0].params;
	assert.deepEqual([p.side, p.type, p.stopPrice], ["SELL", "STOP_LOSS_LIMIT", "45000.00"]);
});

test("o saldo preso na ordem original conta como livre, e só ele", async () => {
	// livres 10 + presos 40 = 50 USDT
	await setup().service.replaceOrder({ ...BODY, price: "40000", quantity: "0.00125" });
	await refuses({}, { price: "40000", quantity: "0.00126" }, /Saldo em USDT insuficiente/);
	const sell = { ...OPEN, side: "SELL", price: "60000.00" };
	const original = { price: "60000", quantity: "0.001" };
	await setup({ open: sell }).service.replaceOrder({ ...BODY, original, price: "61000" });
	await refuses({ open: sell }, { original, price: "61000", quantity: "0.00101" }, /Saldo da moeda insuficiente/);
});

test("recusas antes de escrever", async () => {
	await refuses({}, { price: "40000", quantity: "0.001" }, /os mesmos da ordem original/);
	await refuses({}, { price: "41000.005" }, /fora do passo/);
	await refuses({}, { quantity: "0.0001" }, /abaixo do mínimo/);
	await refuses({ max: 40 }, {}, /limite por ordem/);
	await refuses({}, { price: "abc" }, /Preço inválido/);
	await refuses({}, { orderId: "x" }, /Identificador da ordem inválido/);
	await refuses({}, { clientOrderId: undefined }, /clientOrderId/);
	await refuses({}, { original: undefined }, /originais/);
	await refuses({}, { symbol: "BTCBRL" }, /Só pares em USDT/);
});

test("a ordem mudou, executou em parte, faz parte de um conjunto...: 409, nada sai", async () => {
	await refuses({ open: { ...OPEN, price: "39000.00" } }, {}, /mudou desde que/, 409);
	await refuses({ open: { ...OPEN, status: "PARTIALLY_FILLED", executedQty: "0.0005" } }, {}, /executou em parte/, 409);
	await refuses({ open: { ...OPEN, status: "FILLED" } }, {}, /não está mais aberta/, 409);
	await refuses({ open: { ...OPEN, orderListId: 3 } }, {}, /conjunto/, 409);
	await refuses({ open: { ...OPEN, icebergQty: "0.0001" } }, {}, /não recria/, 409);
	await refuses({ open: { ...OPEN, orderId: 99 } }, {}, /outra ordem/, 502);
});

test("stop-limite com o disparo já atingido pelo preço: recusa (a Binance cancelaria e não criaria)", async () => {
	await refuses({ open: { ...OPEN, side: "SELL", type: "STOP_LOSS_LIMIT", stopPrice: "50000.00", isWorking: false } }, {}, /já atingiu o disparo/);
});

test("modo desligado, antes ou durante a validação: nada sai", async () => {
	const s = setup();
	s.disable();
	await assert.rejects(s.service.replaceOrder(BODY), (e) => e.status === 403);
	assert.equal(s.writes().length, 0);
	await refuses({ onValidate: ({ off }) => off() }, {}, /Negociação off/, 403);
});

test("-2022 (não cancelou, não criou): erro claro, sem trava", async () => {
	const data = { cancelResult: "FAILURE", newOrderResult: "NOT_ATTEMPTED", cancelResponse: { code: -2011, msg: "Unknown order sent." }, newOrderResponse: null };
	const s = setup({ replace: () => Promise.reject(failure(-2022, data)) });
	await assert.rejects(s.service.replaceOrder(BODY), (e) => e.kind === "rejected" && e.binanceCode === "-2022" && /não foi alterada/.test(e.message));
	assert.equal(s.writes().length, 1);
	assert.equal(s.service.status().unresolved, null);
});

test("-2021 (cancelou, mas não criou): avisa que a original foi CANCELADA, com o motivo", async () => {
	const data = { cancelResult: "SUCCESS", newOrderResult: "FAILURE", cancelResponse: { status: "CANCELED" }, newOrderResponse: { code: -2010, msg: "Account has insufficient balance" } };
	const s = setup({ replace: () => Promise.reject(failure(-2021, data)) });
	await assert.rejects(s.service.replaceOrder(BODY), (e) => e.binanceCode === "-2021" && /original foi CANCELADA/.test(e.message) && /Saldo insuficiente/.test(e.message));
	assert.equal(s.writes().length, 1);
});

test("-2021 com timeout na ordem nova (-1007): não conclui, consulta", async () => {
	const data = { cancelResult: "SUCCESS", newOrderResult: "FAILURE", cancelResponse: {}, newOrderResponse: { code: -1007, msg: "Timeout" } };
	const s = setup({ replace: () => Promise.reject(failure(-2021, data)) });
	await assert.rejects(s.service.replaceOrder(BODY), (e) => e.kind === "unknown");
	assert.ok(s.service.status().unresolved);
});

test("recusa por inteiro (filtros, 429): repassa o erro, sem trava", async () => {
	const s = setup({ replace: () => Promise.reject(new TradingError("filtros", { kind: "rejected", code: "-1013" })) });
	await assert.rejects(s.service.replaceOrder(BODY), /filtros/);
	assert.equal(s.service.status().unresolved, null);
});

test("resultado desconhecido: acha a ordem nova na consulta = reconciled, UMA escrita", async () => {
	let sent;
	const s = setup({ replace: (p) => ((sent = p), Promise.reject(unknown())), newOrder: () => created(sent) });
	const r = await s.service.replaceOrder(BODY);
	assert.equal(r.reconciled, true);
	assert.equal(r.order.orderId, 10);
	assert.equal(s.writes().length, 1);
});

test("resultado desconhecido e ordem nova não aparece: trava, diz o estado da original e só libera com certeza", async () => {
	const s = setup({ replace: () => Promise.reject(unknown()) });
	await assert.rejects(s.service.replaceOrder(BODY), (e) => e.kind === "unknown" && e.clientOrderId === BODY.clientOrderId && /original ainda aparece aberta/.test(e.message));
	await assert.rejects(s.service.replaceOrder({ ...BODY, clientOrderId: "app-novo0002" }), (e) => e.status === 409);
	assert.equal(s.writes().length, 1);
	s.setNow(60_000);
	await assert.rejects(s.service.replaceOrder({ ...BODY, clientOrderId: "app-novo0003" }), (e) => e.kind === "unknown");
	assert.equal(s.writes().length, 2);
});

test("resposta que não confere (preço, ou cancelamento de outra ordem): trava até 'Já conferi'", async () => {
	for (const change of [{ newOrderResponse: { price: "1" } }, { cancelResponse: { orderId: 8 } }, { cancelResponse: { status: "NEW" } }]) {
		const s = setup({
			replace: (p) => ({
				cancelResult: "SUCCESS", newOrderResult: "SUCCESS",
				cancelResponse: { ...canceled(p), ...change.cancelResponse },
				newOrderResponse: { ...created(p), ...change.newOrderResponse },
			}),
		});
		await assert.rejects(s.service.replaceOrder(BODY), (e) => e.kind === "unknown" && /não confere/.test(e.message));
		assert.equal(s.service.status().unresolved.needsAck, true);
	}
});

// ---------- cliente HTTP ----------

const client = (status, body) => {
	let sent = 0;
	const c = createTradingClient({
		fetchImpl: async (url) => {
			if (url.includes("/api/v3/time")) return new Response(JSON.stringify({ serverTime: 0 }));
			sent++;
			return new Response(JSON.stringify(body), { status });
		},
		getContext: () => ({ baseUrl: "https://binance.test", apiKey: "k", signer: createSigner("a".repeat(32)), configured: true, error: null }),
		now: () => 0,
	});
	return { call: () => c.request("POST", "/api/v3/order/cancelReplace", { symbol: "BTCUSDT" }), sent: () => sent };
};

test("cliente: cancelReplace está na lista fechada e a falha parcial traz o resultado das duas metades", async () => {
	assert.ok(isAllowedCall("POST", "/api/v3/order/cancelReplace"));
	const data = { cancelResult: "SUCCESS", newOrderResult: "FAILURE", cancelResponse: {}, newOrderResponse: { code: -1021, msg: "x" } };
	const c = client(409, { code: -2021, msg: "Order cancel-replace partially failed.", data });
	await assert.rejects(c.call(), (e) => e.binanceCode === "-2021" && e.data.cancelResult === "SUCCESS" && !/nada foi feito/.test(e.message));
	assert.equal(c.sent(), 1);
});

test("cliente: cancelReplace com 5xx é resultado desconhecido, sem reenvio", async () => {
	const c = client(503, { code: -2021, msg: "x", data: {} });
	await assert.rejects(c.call(), (e) => e.kind === "unknown" && !e.data);
	assert.equal(c.sent(), 1);
});
