// Regras de negócio da negociação (server/trading/service.js) contra uma Binance falsa. Para cada operação que
// mexe com dinheiro, confere O QUE SAIU para a Binance: nenhuma escrita quando algo está fora do padrão,
// no máximo UMA escrita por pedido, nunca reenvio, e trava depois de resultado desconhecido.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createTradingService } from "../../server/trading/service.js";
import { TradingError } from "../../server/trading/errors.js";

const FILTERS = [
	{ filterType: "PRICE_FILTER", minPrice: "0.01000000", maxPrice: "1000000.00000000", tickSize: "0.01000000" },
	{ filterType: "LOT_SIZE", minQty: "0.00001000", maxQty: "9000.00000000", stepSize: "0.00001000" },
	{ filterType: "MARKET_LOT_SIZE", minQty: "0.00000000", maxQty: "100.00000000", stepSize: "0.00000000" },
	{ filterType: "NOTIONAL", minNotional: "5.00000000", applyMinToMarket: true, maxNotional: "9000000.00000000", applyMaxToMarket: false, avgPriceMins: 5 },
	{ filterType: "PERCENT_PRICE_BY_SIDE", bidMultiplierUp: "5", bidMultiplierDown: "0.2", askMultiplierUp: "5", askMultiplierDown: "0.2", avgPriceMins: 5 },
];

const binanceError = (code, msg, kind = "rejected") => new TradingError(msg, { kind, code: String(code), status: kind === "unknown" ? 502 : 400 });
const unknownError = () => new TradingError("Resultado desconhecido", { kind: "unknown", status: 502 });

// Binance falsa: cada handler recebe os params; `calls` guarda tudo o que "saiu"
function fakeBinance(overrides = {}) {
	const state = {
		price: "50000",
		bid: "49999",
		ask: "50001",
		canTrade: true,
		uid: 222, // subconta de Trade
		permissions: ["TRD_GRP_066"], // formato real: grupo de negociação
		permissionSets: [["SPOT", "MARGIN", "TRD_GRP_004", "TRD_GRP_066"]],
		restrictions: { enableReading: true, enableSpotAndMarginTrading: true, enableWithdrawals: false, enableInternalTransfer: false, permitsUniversalTransfer: false },
		symbolStatus: "TRADING",
		balances: [
			{ asset: "BTC", free: "0.1", locked: "0" },
			{ asset: "USDT", free: "1000", locked: "0" },
		],
	};
	const handlers = {
		"GET /api/v3/exchangeInfo": (p) => ({
			symbols: [{ symbol: p.symbol, status: state.symbolStatus, baseAsset: p.symbol.replace(/USDT$/, ""), quoteAsset: "USDT", orderTypes: ["LIMIT", "LIMIT_MAKER", "MARKET", "STOP_LOSS_LIMIT"], filters: FILTERS, permissionSets: state.permissionSets }],
		}),
		"GET /api/v3/ticker/price": (p) => ({ symbol: p.symbol, price: state.price }),
		"GET /api/v3/ticker/bookTicker": (p) => ({ symbol: p.symbol, bidPrice: state.bid, askPrice: state.ask }),
		"GET /api/v3/account": () => ({ uid: state.uid, accountType: "SPOT", permissions: state.permissions, canTrade: state.canTrade, balances: state.balances }),
		"GET /sapi/v1/account/apiRestrictions": () => ({ ...state.restrictions }),
		"POST /api/v3/order/test": () => ({ standardCommissionForOrder: { maker: "0.001", taker: "0.001" } }),
		"POST /api/v3/order": (p) => ({
			symbol: p.symbol,
			orderId: 101,
			clientOrderId: p.newClientOrderId,
			side: p.side,
			type: p.type,
			origQty: p.quantity ?? "0.0005",
			price: p.price ?? "0.00000000",
			status: "NEW",
			executedQty: "0",
			cummulativeQuoteQty: "0",
		}),
		"GET /api/v3/order": () => {
			throw binanceError(-2013, "Order does not exist.");
		},
		"GET /api/v3/openOrders": () => [],
		"DELETE /api/v3/order": (p) => ({ symbol: p.symbol, orderId: Number(p.orderId), status: "CANCELED", side: "BUY", type: "LIMIT", price: "1", origQty: "1", executedQty: "0" }),
		"DELETE /api/v3/openOrders": (p) => [{ symbol: p.symbol, orderId: 1, status: "CANCELED" }],
		...overrides,
	};
	const calls = [];
	// como a Binance real: toda ORDEM comum devolvida traz orderListId -1 (só listas têm listOrderStatus)
	const asBinance = (o) => (o && typeof o === "object" && "orderId" in o && !("orderListId" in o) && !("listOrderStatus" in o) ? { ...o, orderListId: -1 } : o);
	const request = async (method, path, params = {}) => {
		calls.push({ method, path, params });
		const h = handlers[`${method} ${path}`];
		if (!h) throw new Error(`chamada inesperada: ${method} ${path}`);
		const r = await h(params, calls);
		return Array.isArray(r) ? r.map(asBinance) : asBinance(r);
	};
	return { request, calls, state, handlers, writes: () => calls.filter((c) => c.method !== "GET") };
}

function makeService(b, { enabled = true, max = 1000, now = () => 0, env = "testnet", mainUid = async () => 111 } = {}) {
	let on = enabled;
	const service = createTradingService({
		request: b.request,
		getMainAccountUid: mainUid,
		getContext: () => ({ env, configured: true, keyType: "ed25519", apiKey: "x".repeat(64), maxOrderUsdt: max, error: null }),
		isEnabled: () => on,
		setEnabled: (v) => (on = v),
		sleep: async () => {},
		now,
	});
	return { service, isOn: () => on };
}

const ALL_FOR_DISABLED = { expectedOrderIds: ["1"] };
const LIMIT_BUY = { symbol: "BTCUSDT", side: "BUY", type: "LIMIT", price: "49000.00", quantity: "0.00100", clientOrderId: "app-test0001" };

// ---------- modo ----------

test("modo desligado: nenhuma operação passa e nada sai para a Binance", async () => {
	const b = fakeBinance();
	const { service } = makeService(b, { enabled: false });
	for (const op of [
		() => service.ticket("BTC"),
		() => service.testOrder(LIMIT_BUY),
		() => service.placeOrder(LIMIT_BUY),
		() => service.openOrders("BTC"),
		() => service.cancelOrder({ symbol: "BTCUSDT", orderId: "1" }),
		() => service.cancelAll("BTC", ALL_FOR_DISABLED),
	]) {
		await assert.rejects(op(), (e) => e.status === 403 && /Negociação off/.test(e.message));
	}
	assert.equal(b.calls.length, 0);
});

test("setMode: exige booleano; chave sem trading não liga; desligar não chama a Binance", async () => {
	const b = fakeBinance();
	const { service, isOn } = makeService(b, { enabled: false });
	await assert.rejects(service.setMode({ enabled: "sim" }), /true ou false/);
	b.state.canTrade = false;
	await assert.rejects(service.setMode({ enabled: true }), /não pode negociar/);
	assert.equal(isOn(), false);
	b.state.canTrade = true;
	assert.equal((await service.setMode({ enabled: true })).enabled, true);
	const before = b.calls.length;
	assert.equal((await service.setMode({ enabled: false })).enabled, false);
	assert.equal(b.calls.length, before);
});

// ---------- envio: caminho feliz ----------

test("placeOrder: exatamente UMA escrita, com os parâmetros pedidos", async () => {
	const b = fakeBinance();
	const { service } = makeService(b);
	const r = await service.placeOrder(LIMIT_BUY);
	assert.equal(r.ok, true);
	assert.equal(r.reconciled, false);
	const w = b.writes();
	assert.equal(w.length, 1);
	assert.equal(w[0].path, "/api/v3/order");
	assert.deepEqual(w[0].params, {
		symbol: "BTCUSDT",
		side: "BUY",
		type: "LIMIT",
		quantity: "0.00100",
		price: "49000.00",
		timeInForce: "GTC",
		newClientOrderId: "app-test0001",
		newOrderRespType: "FULL",
	});
});

test("placeOrder a mercado por valor em USDT: uma escrita com quoteOrderQty", async () => {
	const b = fakeBinance();
	const { service } = makeService(b);
	await service.placeOrder({ symbol: "BTCUSDT", side: "BUY", type: "MARKET", quoteOrderQty: "25", clientOrderId: "app-test0002" });
	assert.equal(b.writes().length, 1);
	assert.equal(b.writes()[0].params.quoteOrderQty, "25");
	assert.equal(b.writes()[0].params.quantity, undefined);
});

// ---------- envio: recusas ANTES de qualquer escrita ----------

const rejectsWithoutWriting = async (body, pattern, setup = () => {}, opts = {}) => {
	const b = fakeBinance();
	setup(b);
	const { service } = makeService(b, opts);
	await assert.rejects(service.placeOrder(body), pattern);
	assert.equal(b.writes().length, 0, "nenhuma escrita deveria ter saído");
};

test("recusa sem clientOrderId", () => rejectsWithoutWriting({ ...LIMIT_BUY, clientOrderId: undefined }, /clientOrderId/));
test("recusa clientOrderId fora do formato do app", () => rejectsWithoutWriting({ ...LIMIT_BUY, clientOrderId: "x&signature=1" }, /Identificador/));
test("recusa saldo insuficiente (compra)", () => rejectsWithoutWriting({ ...LIMIT_BUY, quantity: "0.05000" }, /USDT insuficiente/));
test("recusa saldo insuficiente (venda)", () => rejectsWithoutWriting({ ...LIMIT_BUY, side: "SELL", price: "51000.00", quantity: "0.20000" }, /moeda insuficiente/));
test("recusa acima do limite por ordem (TRADING_MAX_ORDER_USDT)", () =>
	rejectsWithoutWriting({ ...LIMIT_BUY, quantity: "0.01500" }, /limite por ordem configurado \(500 USDT\)/, () => {}, { max: 500 }));
test("recusa a mercado acima do limite por ordem", () =>
	rejectsWithoutWriting({ symbol: "BTCUSDT", side: "BUY", type: "MARKET", quoteOrderQty: "600", clientOrderId: "app-test0003" }, /limite por ordem/, () => {}, { max: 500 }));
test("recusa quantidade fora do passo do par (não arredonda em silêncio)", () =>
	rejectsWithoutWriting({ ...LIMIT_BUY, quantity: "0.0012345" }, /fora do passo.*quantity/));
test("recusa preço fora do passo do par", () => rejectsWithoutWriting({ ...LIMIT_BUY, price: "49000.005" }, /fora do passo.*price/));
test("recusa valor abaixo do mínimo do par", () => rejectsWithoutWriting({ ...LIMIT_BUY, quantity: "0.00005" }, /mínimo do par/));
test("recusa par que não é em USDT", () => rejectsWithoutWriting({ ...LIMIT_BUY, symbol: "BTCBRL" }, /USDT/));
test("recusa par que não está negociando", () => rejectsWithoutWriting(LIMIT_BUY, /não está negociando/, (b) => (b.state.symbolStatus = "BREAK")));
test("recusa conta sem permissão de negociar", () => rejectsWithoutWriting(LIMIT_BUY, /canTrade/, (b) => (b.state.canTrade = false)));
test("recusa preço inválido vindo da Binance", () => rejectsWithoutWriting(LIMIT_BUY, /Preço inválido/, (b) => (b.state.price = "NaN")));
test("recusa saldos ilegíveis vindos da Binance", () =>
	rejectsWithoutWriting(LIMIT_BUY, /saldos/, (b) => (b.handlers["GET /api/v3/account"] = () => ({ canTrade: true, balances: null }))));
test("recusa só-maker que cruzaria o livro", () =>
	rejectsWithoutWriting({ ...LIMIT_BUY, type: "LIMIT_MAKER", price: "50001.00" }, /só-maker/));
test("recusa exchangeInfo de outro par", () =>
	rejectsWithoutWriting(LIMIT_BUY, /não existe/, (b) => (b.handlers["GET /api/v3/exchangeInfo"] = () => ({ symbols: [{ symbol: "ETHUSDT", quoteAsset: "USDT", filters: FILTERS }] }))));
test("limite por ordem ausente = erro (nunca 'sem limite')", () => rejectsWithoutWriting(LIMIT_BUY, /TRADING_MAX_ORDER_USDT/, () => {}, { max: null }));

// ---------- envio: resposta e resultado desconhecido ----------

test("resposta que não confere (outro clientOrderId): erro 'unknown' e trava novas ordens", async () => {
	const b = fakeBinance({ "POST /api/v3/order": (p) => ({ symbol: p.symbol, orderId: 5, clientOrderId: "outro", side: p.side, type: p.type, origQty: p.quantity, price: p.price }) });
	const { service } = makeService(b);
	await assert.rejects(service.placeOrder(LIMIT_BUY), (e) => e.kind === "unknown" && /não confere com a ordem enviada \(identificador\)/.test(e.message));
	assert.equal(service.status().unresolved.clientOrderId, "app-test0001");
	await assert.rejects(service.placeOrder({ ...LIMIT_BUY, clientOrderId: "app-test0009" }), (e) => e.status === 409 && /ordem travada.*Já conferi/.test(e.message));
	assert.equal(b.writes().length, 1, "a segunda ordem não pode sair");
});

test("resposta com quantidade ou preço diferentes do enviado: trava", async () => {
	for (const field of ["origQty", "price", "side", "type", "symbol"]) {
		const b = fakeBinance();
		const original = b.handlers["POST /api/v3/order"];
		b.handlers["POST /api/v3/order"] = (p) => ({ ...original(p), [field]: "9" });
		const { service } = makeService(b);
		await assert.rejects(service.placeOrder(LIMIT_BUY), (e) => e.kind === "unknown", field);
		assert.ok(service.status().unresolved, field);
	}
});

test("resultado desconhecido + a consulta encontra a ordem: sucesso 'reconciled', UMA escrita só", async () => {
	let stored = null;
	const b = fakeBinance({
		"POST /api/v3/order": (p) => {
			stored = { symbol: p.symbol, orderId: 77, clientOrderId: p.newClientOrderId, side: p.side, type: p.type, origQty: p.quantity, price: p.price, status: "NEW" };
			throw unknownError();
		},
		"GET /api/v3/order": (p) => {
			if (p.origClientOrderId === stored?.clientOrderId) return stored;
			throw binanceError(-2013, "Order does not exist.");
		},
	});
	const { service } = makeService(b);
	const r = await service.placeOrder(LIMIT_BUY);
	assert.equal(r.reconciled, true);
	assert.equal(r.order.orderId, 77);
	assert.equal(b.writes().length, 1);
	assert.equal(service.status().unresolved, null);
});

test("resultado desconhecido + a consulta não encontra: erro, UMA escrita, trava até confirmar que não existe", async () => {
	let t = 0;
	const b = fakeBinance({ "POST /api/v3/order": () => Promise.reject(unknownError()) });
	const { service } = makeService(b, { now: () => t });
	await assert.rejects(service.placeOrder(LIMIT_BUY), (e) => e.kind === "unknown" && /travadas/.test(e.message));
	assert.equal(b.writes().length, 1);
	assert.equal(b.calls.filter((c) => c.path === "/api/v3/order" && c.method === "GET").length, 3); // 3 consultas
	// logo depois: "não existe" ainda não basta (a Binance pode demorar a registrar)
	await assert.rejects(service.placeOrder({ ...LIMIT_BUY, clientOrderId: "app-test0010" }), (e) => e.status === 409);
	assert.equal(b.writes().length, 1);
	// passado o prazo, a consulta confirma que não existe: a trava sai e a nova ordem pode ir
	t = 60_000;
	b.handlers["POST /api/v3/order"] = fakeBinance().handlers["POST /api/v3/order"];
	await service.placeOrder({ ...LIMIT_BUY, clientOrderId: "app-test0011" });
	assert.equal(b.writes().length, 2);
});

test("resultado desconhecido + consulta com outro erro: trava (não conclui nada)", async () => {
	const b = fakeBinance({
		"POST /api/v3/order": () => Promise.reject(unknownError()),
		"GET /api/v3/order": () => {
			throw binanceError(-1003, "Too many requests");
		},
	});
	const { service } = makeService(b);
	await assert.rejects(service.placeOrder(LIMIT_BUY), (e) => e.kind === "unknown");
	assert.ok(service.status().unresolved);
	assert.equal(b.writes().length, 1);
});

test("recusa da Binance (rejected) não trava e não consulta", async () => {
	const b = fakeBinance({ "POST /api/v3/order": () => Promise.reject(binanceError(-2010, "Account has insufficient balance")) });
	const { service } = makeService(b);
	await assert.rejects(service.placeOrder(LIMIT_BUY), (e) => e.kind === "rejected");
	assert.equal(service.status().unresolved, null);
	assert.equal(b.calls.filter((c) => c.method === "GET" && c.path === "/api/v3/order").length, 0);
});

test("duas ordens ao mesmo tempo: a segunda é recusada (409) e só UMA sai", async () => {
	let release;
	const gate = new Promise((r) => (release = r));
	const b = fakeBinance();
	const original = b.handlers["POST /api/v3/order"];
	b.handlers["POST /api/v3/order"] = async (p) => {
		await gate;
		return original(p);
	};
	const { service } = makeService(b);
	const first = service.placeOrder(LIMIT_BUY);
	await new Promise((r) => setImmediate(r)); // a primeira entra na seção exclusiva
	await assert.rejects(service.placeOrder({ ...LIMIT_BUY, clientOrderId: "app-test0020" }), (e) => e.status === 409 && /em andamento/.test(e.message));
	release();
	await first;
	assert.equal(b.writes().length, 1);
	await service.placeOrder({ ...LIMIT_BUY, clientOrderId: "app-test0021" }); // liberou
	assert.equal(b.writes().length, 2);
});

// ---------- ordem de teste ----------

test("testOrder também revalida no server e só usa /order/test", async () => {
	const b = fakeBinance();
	const { service } = makeService(b);
	await assert.rejects(service.testOrder({ ...LIMIT_BUY, quantity: "0.05000" }), /insuficiente/);
	assert.equal(b.writes().length, 0);
	await service.testOrder(LIMIT_BUY);
	assert.deepEqual(b.writes().map((c) => c.path), ["/api/v3/order/test"]);
});

// ---------- ordens abertas ----------

test("openOrders: lista do par, mais nova primeiro, marca as feitas pelo app", async () => {
	const b = fakeBinance({
		"GET /api/v3/openOrders": () => [
			{ symbol: "BTCUSDT", orderId: 1, clientOrderId: "web_x", side: "BUY", type: "LIMIT", status: "NEW", price: "1", origQty: "1", executedQty: "0", time: 10 },
			{ symbol: "BTCUSDT", orderId: 2, clientOrderId: "app-abc123", side: "SELL", type: "LIMIT", status: "NEW", price: "2", origQty: "1", executedQty: "0", time: 20, updateTime: 25 },
		],
	});
	const { service } = makeService(b);
	const r = await service.openOrders("BTC");
	assert.deepEqual(r.orders.map((o) => [o.orderId, o.fromApp]), [["2", true], ["1", false]]);
	assert.deepEqual(r.orders.map((o) => o.updateTime), [25, null]);
	assert.equal(b.writes().length, 0);
});

test("openOrders: ordem de outro par ou resposta estranha = erro", async () => {
	const other = fakeBinance({ "GET /api/v3/openOrders": () => [{ symbol: "ETHUSDT", orderId: 1 }] });
	await assert.rejects(makeService(other).service.openOrders("BTC"), /não são deste par/);
	const weird = fakeBinance({ "GET /api/v3/openOrders": () => ({}) });
	await assert.rejects(makeService(weird).service.openOrders("BTC"), /inválida/);
});

// ---------- cancelamento ----------

test("cancelOrder: valida o pedido antes de qualquer escrita", async () => {
	const b = fakeBinance();
	const { service } = makeService(b);
	await assert.rejects(service.cancelOrder({ symbol: "BTCUSDT", orderId: "1; DROP" }), /Identificador/);
	await assert.rejects(service.cancelOrder({ symbol: "BTCBRL", orderId: "1" }), /USDT/);
	await assert.rejects(service.cancelOrder({ symbol: "BTCUSDT" }), /Identificador/);
	assert.equal(b.writes().length, 0);
});

test("cancelOrder: UMA escrita e confere par, id e status CANCELED", async () => {
	const b = fakeBinance();
	const { service } = makeService(b);
	const r = await service.cancelOrder({ symbol: "BTCUSDT", orderId: "123" });
	assert.equal(r.order.orderId, "123");
	assert.deepEqual(b.writes().map((c) => [c.method, c.path, c.params]), [["DELETE", "/api/v3/order", { symbol: "BTCUSDT", orderId: "123" }]]);
});

test("cancelOrder: a ordem devolvida usa o id ORIGINAL (origClientOrderId), não o do pedido de cancelamento", async () => {
	const b = fakeBinance({
		"DELETE /api/v3/order": (p) => ({ symbol: p.symbol, orderId: Number(p.orderId), status: "CANCELED", clientOrderId: "cancelReq123", origClientOrderId: "app-original1" }),
	});
	const r = await makeService(b).service.cancelOrder({ symbol: "BTCUSDT", orderId: "9" });
	assert.equal(r.order.clientOrderId, "app-original1");
	assert.equal(r.order.fromApp, true);
});

test("cancelOrder: resposta de outra ordem ou sem CANCELED = erro", async () => {
	const wrongId = fakeBinance({ "DELETE /api/v3/order": (p) => ({ symbol: p.symbol, orderId: 999, status: "CANCELED" }) });
	await assert.rejects(makeService(wrongId).service.cancelOrder({ symbol: "BTCUSDT", orderId: "123" }), /não confere/);
	const notCanceled = fakeBinance({ "DELETE /api/v3/order": (p) => ({ symbol: p.symbol, orderId: Number(p.orderId), status: "FILLED" }) });
	await assert.rejects(makeService(notCanceled).service.cancelOrder({ symbol: "BTCUSDT", orderId: "123" }), /não confere/);
});

test("cancelOrder com resultado desconhecido: consulta; CANCELED = ok, outro status = erro; nunca repete o DELETE", async () => {
	const ok = fakeBinance({
		"DELETE /api/v3/order": () => Promise.reject(unknownError()),
		"GET /api/v3/order": (p) => ({ symbol: p.symbol, orderId: Number(p.orderId), status: "CANCELED" }),
	});
	const r = await makeService(ok).service.cancelOrder({ symbol: "BTCUSDT", orderId: "5" });
	assert.equal(r.reconciled, true);
	assert.equal(ok.writes().length, 1);
	const stillOpen = fakeBinance({
		"DELETE /api/v3/order": () => Promise.reject(unknownError()),
		"GET /api/v3/order": (p) => ({ symbol: p.symbol, orderId: Number(p.orderId), status: "NEW" }),
	});
	await assert.rejects(makeService(stillOpen).service.cancelOrder({ symbol: "BTCUSDT", orderId: "5" }), (e) => e.kind === "unknown" && /está NEW/.test(e.message));
	assert.equal(stillOpen.writes().length, 1);
});

// GET openOrders falso: antes do DELETE devolve as ordens abertas; depois, as que sobraram (padrão: nenhuma)
const openBefore = (ids, after = []) => {
	let deleted = false;
	return {
		get: () => (deleted ? after : ids).map((id) => ({ symbol: "BTCUSDT", orderId: id })),
		markDeleted: () => (deleted = true),
	};
};
const ALL = { expectedOrderIds: ["1"] };

test("cancelAll: confere cada ordem cancelada; uma sem CANCELED = erro", async () => {
	const b = fakeBinance({
		"GET /api/v3/openOrders": () => [1, 7, 8].map((id) => ({ symbol: "BTCUSDT", orderId: id })),
		"DELETE /api/v3/openOrders": (p) => [
			{ symbol: p.symbol, orderId: 1, status: "CANCELED" },
			{ symbol: p.symbol, orderListId: 3, listOrderStatus: "ALL_DONE", orderReports: [{ orderId: 7 }, { orderId: 8 }] },
		],
	});
	assert.equal((await makeService(b).service.cancelAll("BTC", { expectedOrderIds: ["1", "7", "8"] })).canceled, 3); // pernas da OCO contam uma a uma
	const noReports = fakeBinance({
		"GET /api/v3/openOrders": () => [{ symbol: "BTCUSDT", orderId: 1 }],
		"DELETE /api/v3/openOrders": (p) => [{ symbol: p.symbol, orderListId: 3, listOrderStatus: "ALL_DONE" }],
	});
	await assert.rejects(makeService(noReports).service.cancelAll("BTC", ALL), /sem informar quais/);
	assert.equal(b.writes().length, 1);
	const partial = fakeBinance({
		"GET /api/v3/openOrders": () => [1, 2].map((id) => ({ symbol: "BTCUSDT", orderId: id })),
		"DELETE /api/v3/openOrders": (p) => [{ symbol: p.symbol, orderId: 1, status: "CANCELED" }, { symbol: p.symbol, orderId: 2, status: "NEW" }],
	});
	await assert.rejects(makeService(partial).service.cancelAll("BTC", { expectedOrderIds: ["1", "2"] }), /1 ordem/);
	const weird = fakeBinance({ "GET /api/v3/openOrders": () => [{ symbol: "BTCUSDT", orderId: 1 }], "DELETE /api/v3/openOrders": () => ({ ok: true }) });
	await assert.rejects(makeService(weird).service.cancelAll("BTC", ALL), /inválida/);
});

test("cancelAll: sem a lista vista (expectedOrderIds) = erro, nada sai", async () => {
	const b = fakeBinance({ "GET /api/v3/openOrders": () => [{ symbol: "BTCUSDT", orderId: 1 }] });
	const { service } = makeService(b);
	const tooMany = { expectedOrderIds: Array.from({ length: 1001 }, (_, i) => String(i + 1)) };
	for (const body of [undefined, {}, { expectedOrderIds: [] }, { expectedOrderIds: ["1; DROP"] }, { expectedOrderIds: "1" }, tooMany]) {
		await assert.rejects(service.cancelAll("BTC", body), /expectedOrderIds/, JSON.stringify(body));
	}
	assert.equal(b.writes().length, 0);
});

test("cancelAll: a lista mudou desde a confirmação (ordem nova ou a menos) = recusa SEM cancelar", async () => {
	for (const [open, seen] of [
		[["1", "2"], ["1"]], // chegou uma ordem nova
		[["1"], ["1", "2"]], // uma foi executada/cancelada
		[["1", "3"], ["1", "2"]], // trocou
	]) {
		const b = fakeBinance({ "GET /api/v3/openOrders": () => open.map((id) => ({ symbol: "BTCUSDT", orderId: Number(id) })) });
		await assert.rejects(makeService(b).service.cancelAll("BTC", { expectedOrderIds: seen }), (e) => e.status === 409 && /mudou/.test(e.message));
		assert.equal(b.writes().length, 0, JSON.stringify({ open, seen }));
	}
});

test("cancelAll sem ordens abertas (-2011): erro claro, nada mais sai", async () => {
	const b = fakeBinance({
		"GET /api/v3/openOrders": () => [{ symbol: "BTCUSDT", orderId: 1 }],
		"DELETE /api/v3/openOrders": () => Promise.reject(binanceError(-2011, "Unknown order sent.")),
	});
	await assert.rejects(makeService(b).service.cancelAll("BTC", ALL), /Não há ordens abertas/);
	assert.equal(b.writes().length, 1);
});

test("cancelAll com resultado desconhecido: sem a resposta não há 'ok' (não dá para saber se foram só as da tela); sobrou alguma = erro", async () => {
	const okList = openBefore([1], []);
	const ok = fakeBinance({
		"GET /api/v3/openOrders": okList.get,
		"DELETE /api/v3/openOrders": () => (okList.markDeleted(), Promise.reject(unknownError())),
	});
	await assert.rejects(makeService(ok).service.cancelAll("BTC", ALL), (e) => e.kind === "unknown" && /não dá para saber se só as da tela/.test(e.message));
	const leftList = openBefore([1], [1]);
	const left = fakeBinance({
		"GET /api/v3/openOrders": leftList.get,
		"DELETE /api/v3/openOrders": () => (leftList.markDeleted(), Promise.reject(unknownError())),
	});
	await assert.rejects(makeService(left).service.cancelAll("BTC", ALL), (e) => e.kind === "unknown" && /ainda há 1/.test(e.message));
	assert.equal(left.writes().length, 1);
});

// ---------- trava: corridas entre a consulta automática e outras ações ----------

test("consulta lenta da trava A não solta a trava B criada enquanto ela esperava", async () => {
	let releaseLookup;
	const slow = new Promise((r) => (releaseLookup = r));
	let mode = "unknown-A";
	let storedA = null;
	const b = fakeBinance({
		"POST /api/v3/order": (p) => {
			if (mode === "unknown-A") storedA = { symbol: p.symbol, orderId: 1, clientOrderId: p.newClientOrderId, side: p.side, type: p.type, origQty: p.quantity, price: p.price, status: "NEW" };
			return Promise.reject(unknownError());
		},
		"GET /api/v3/order": () => {
			throw binanceError(-1003, "Too many requests");
		},
	});
	const { service } = makeService(b);
	await assert.rejects(service.placeOrder(LIMIT_BUY), (e) => e.kind === "unknown"); // trava A
	// a lista consulta A devagar...
	b.handlers["GET /api/v3/order"] = async () => {
		await slow;
		return storedA;
	};
	const listing = service.openOrders("BTC");
	await new Promise((r) => setImmediate(r));
	// ...enquanto a pessoa confere A ("Já conferi") e envia B, que também fica sem confirmação (trava B)
	service.acknowledgeUnresolved({ clientOrderId: "app-test0001" });
	mode = "unknown-B";
	b.handlers["GET /api/v3/order"] = () => {
		throw binanceError(-1003, "Too many requests");
	};
	await assert.rejects(service.placeOrder({ ...LIMIT_BUY, clientOrderId: "app-test0050" }), (e) => e.kind === "unknown");
	assert.equal(service.status().unresolved.clientOrderId, "app-test0050");
	releaseLookup(); // a consulta de A termina ("encontrada, igual")
	await listing;
	assert.equal(service.status().unresolved?.clientOrderId, "app-test0050", "a trava de B tem de continuar");
});

test("'Já conferi' durante uma consulta que acha divergência: a trava não volta sem identificador", async () => {
	let releaseLookup;
	const slow = new Promise((r) => (releaseLookup = r));
	let stored = null;
	const b = fakeBinance({
		"POST /api/v3/order": (p) => {
			stored = { symbol: p.symbol, orderId: 1, clientOrderId: p.newClientOrderId, side: p.side, type: p.type, origQty: "0.5", price: p.price, status: "NEW" };
			return Promise.reject(unknownError());
		},
		"GET /api/v3/order": () => {
			throw binanceError(-1003, "Too many requests");
		},
	});
	const { service } = makeService(b);
	await assert.rejects(service.placeOrder(LIMIT_BUY), (e) => e.kind === "unknown");
	b.handlers["GET /api/v3/order"] = async () => {
		await slow;
		return stored; // divergente (quantidade)
	};
	const listing = service.openOrders("BTC");
	await new Promise((r) => setImmediate(r));
	service.acknowledgeUnresolved({ clientOrderId: "app-test0001" });
	releaseLookup();
	await listing;
	assert.equal(service.status().unresolved, null);
	b.handlers["POST /api/v3/order"] = fakeBinance().handlers["POST /api/v3/order"];
	await service.placeOrder({ ...LIMIT_BUY, clientOrderId: "app-test0060" }); // não ficou travado para sempre
});

// ---------- boleta ----------

test("ticket: devolve livro, limite por ordem e saldos; nada é escrito", async () => {
	const b = fakeBinance();
	const t = await makeService(b, { max: 750 }).service.ticket("btc");
	assert.equal(t.symbol, "BTCUSDT");
	assert.equal(t.bestAsk, 50001);
	assert.equal(t.maxOrderUsdt, 750);
	assert.deepEqual(t.balances.USDT, { free: 1000, locked: 0 });
	assert.equal(b.writes().length, 0);
});

// ---------- conta real ----------

test("conta real: liga com chave só leitura + trading Spot, numa subconta (uid ≠ principal)", async () => {
	const b = fakeBinance();
	const { service, isOn } = makeService(b, { enabled: false, env: "real" });
	await service.setMode({ enabled: true });
	assert.equal(isOn(), true);
	assert.ok(b.calls.some((c) => c.path === "/sapi/v1/account/apiRestrictions"));
	assert.equal(b.writes().length, 0);
});

test("conta real: chave com saque, transferência ou permissão desconhecida NÃO liga", async () => {
	for (const field of ["enableWithdrawals", "enableInternalTransfer", "permitsUniversalTransfer", "enableFutures", "enableAlgoNova"]) {
		const b = fakeBinance();
		b.state.restrictions[field] = true;
		const { service, isOn } = makeService(b, { enabled: false, env: "real" });
		await assert.rejects(service.setMode({ enabled: true }), (e) => e.status === 409 && /conta real recusada/.test(e.message), field);
		assert.equal(isOn(), false, field);
	}
});

test("conta real: chave da conta PRINCIPAL não liga", async () => {
	const b = fakeBinance();
	b.state.uid = 111;
	const { service, isOn } = makeService(b, { enabled: false, env: "real", mainUid: async () => 111 });
	await assert.rejects(service.setMode({ enabled: true }), /conta PRINCIPAL/);
	assert.equal(isOn(), false);
});

test("conta real: sem conseguir ler a conta principal, não liga (nunca supõe)", async () => {
	const b = fakeBinance();
	const { service, isOn } = makeService(b, {
		enabled: false,
		env: "real",
		mainUid: async () => {
			throw new Error("Chaves da API da Binance não configuradas");
		},
	});
	await assert.rejects(service.setMode({ enabled: true }), /conta principal.*não configuradas/);
	assert.equal(isOn(), false);
});

test("conta real: permissão ligada no site DEPOIS de ligar o modo bloqueia a próxima ordem (sem escrita)", async () => {
	const b = fakeBinance();
	const { service } = makeService(b, { env: "real" });
	b.state.restrictions.enableWithdrawals = true;
	await assert.rejects(service.placeOrder(LIMIT_BUY), /saque/);
	assert.equal(b.writes().length, 0);
});

test("conta real: ordem válida confere a chave e sai uma vez", async () => {
	const b = fakeBinance();
	const { service } = makeService(b, { env: "real" });
	await service.placeOrder(LIMIT_BUY);
	assert.equal(b.writes().length, 1);
	assert.ok(b.calls.some((c) => c.path === "/sapi/v1/account/apiRestrictions"));
});

test("testnet: não consulta /sapi (não existe lá)", async () => {
	const b = fakeBinance();
	const { service } = makeService(b, { enabled: false });
	await service.setMode({ enabled: true });
	await service.placeOrder(LIMIT_BUY);
	assert.ok(!b.calls.some((c) => c.path.startsWith("/sapi")));
});

test("par que o grupo da conta não pode negociar: recusa sem escrita (e a boleta avisa)", async () => {
	const b = fakeBinance();
	b.state.permissionSets = [["SPOT", "TRD_GRP_004"]];
	const { service } = makeService(b);
	await assert.rejects(service.placeOrder(LIMIT_BUY), (e) => e.status === 409 && /não tem permissão para negociar BTCUSDT/.test(e.message));
	await assert.rejects(service.testOrder(LIMIT_BUY), /não tem permissão/);
	assert.equal(b.writes().length, 0);
	assert.equal((await service.ticket("BTC")).symbolAllowed, false);
});

test("par sem permissionSets (dado faltando): erro, sem escrita", async () => {
	const b = fakeBinance();
	b.state.permissionSets = undefined;
	const { service } = makeService(b);
	await assert.rejects(service.placeOrder(LIMIT_BUY), (e) => e.status === 502 && /permissionSets/.test(e.message));
	assert.equal(b.writes().length, 0);
});

// ---------- trava: só sai com certeza ou com a confirmação da pessoa ----------

test("resposta que não confere: a trava NÃO sai com a consulta (a ordem existe mas é outra); só com 'Já conferi'", async () => {
	let stored = null;
	const b = fakeBinance({
		"POST /api/v3/order": (p) => {
			stored = { symbol: p.symbol, orderId: 5, clientOrderId: p.newClientOrderId, side: p.side, type: p.type, origQty: "0.009", price: p.price, status: "NEW" };
			return stored;
		},
		"GET /api/v3/order": () => stored,
	});
	const { service } = makeService(b);
	await assert.rejects(service.placeOrder(LIMIT_BUY), /não confere com a ordem enviada \(quantidade\)/);
	// a página recarrega a lista logo depois do erro: a consulta encontra a ordem (divergente) e a trava FICA
	await service.openOrders("BTC");
	assert.equal(service.status().unresolved.needsAck, true);
	await assert.rejects(service.placeOrder({ ...LIMIT_BUY, clientOrderId: "app-test0030" }), (e) => e.status === 409 && /Já conferi/.test(e.message));
	assert.equal(b.writes().length, 1);
	// confirmação com outro id: recusada; com o id certo: libera
	assert.throws(() => service.acknowledgeUnresolved({ clientOrderId: "app-outra01" }), /Identificador diferente/);
	assert.ok(service.status().unresolved);
	service.acknowledgeUnresolved({ clientOrderId: "app-test0001" });
	assert.equal(service.status().unresolved, null);
	b.handlers["POST /api/v3/order"] = fakeBinance().handlers["POST /api/v3/order"]; // agora a Binance responde certo
	await service.placeOrder({ ...LIMIT_BUY, clientOrderId: "app-test0031" });
	assert.equal(b.writes().length, 2);
});

test("resultado desconhecido: a consulta que acha a ordem IGUAL à enviada libera; achando outra, passa a exigir confirmação", async () => {
	let stored = null;
	let tweak = (o) => o;
	const b = fakeBinance({
		"POST /api/v3/order": (p) => {
			stored = { symbol: p.symbol, orderId: 9, clientOrderId: p.newClientOrderId, side: p.side, type: p.type, origQty: p.quantity, price: p.price, status: "NEW" };
			throw unknownError();
		},
		"GET /api/v3/order": () => {
			throw binanceError(-1003, "Too many requests"); // a reconciliação imediata falha: trava sem confirmação
		},
	});
	const { service } = makeService(b);
	await assert.rejects(service.placeOrder(LIMIT_BUY), (e) => e.kind === "unknown");
	assert.equal(service.status().unresolved.needsAck, false);
	// depois, a consulta encontra a ordem exatamente como enviada: libera sozinha
	b.handlers["GET /api/v3/order"] = () => tweak(stored);
	await service.openOrders("BTC");
	assert.equal(service.status().unresolved, null);

	// de novo, mas a ordem encontrada tem outro preço: vira trava com confirmação
	b.handlers["GET /api/v3/order"] = () => {
		throw binanceError(-1003, "Too many requests");
	};
	await assert.rejects(service.placeOrder({ ...LIMIT_BUY, clientOrderId: "app-test0040" }), (e) => e.kind === "unknown");
	tweak = (o) => ({ ...o, price: "1.00" });
	b.handlers["GET /api/v3/order"] = () => tweak(stored);
	await service.openOrders("BTC");
	assert.equal(service.status().unresolved.needsAck, true);
	assert.match(service.status().unresolved.reason, /existe, mas não confere \(preço\)/);
});

test("acknowledgeUnresolved: sem trava ou com o modo desligado = erro", async () => {
	const b = fakeBinance();
	assert.throws(() => makeService(b).service.acknowledgeUnresolved({ clientOrderId: "app-x1y2z3" }), /Não há ordem travada/);
	assert.throws(() => makeService(b, { enabled: false }).service.acknowledgeUnresolved({ clientOrderId: "app-x1y2z3" }), /Negociação off/);
});

test("compra a mercado por quantidade: recusada antes de qualquer escrita", async () => {
	const b = fakeBinance();
	await assert.rejects(makeService(b).service.placeOrder({ symbol: "BTCUSDT", side: "BUY", type: "MARKET", quantity: "0.00100", clientOrderId: "app-test0070" }), /valor em USDT/);
	assert.equal(b.writes().length, 0);
});

test("stop-limite: resposta com outro preço de disparo não confere (trava)", async () => {
	const b = fakeBinance();
	const original = b.handlers["POST /api/v3/order"];
	b.handlers["POST /api/v3/order"] = (p) => ({ ...original(p), stopPrice: "4500.00" });
	const { service } = makeService(b);
	const stop = { symbol: "BTCUSDT", side: "SELL", type: "STOP_LOSS_LIMIT", price: "44900.00", stopPrice: "45000.00", quantity: "0.00100", clientOrderId: "app-test0080" };
	await assert.rejects(service.placeOrder(stop), (e) => e.kind === "unknown" && /não confere com a ordem enviada \(disparo\)/.test(e.message));
	assert.equal(service.status().unresolved.needsAck, true);
});

// ---------- modo desligado no meio de uma operação ----------

test("desligar o modo durante a validação de uma ordem: a ordem NÃO sai", async () => {
	const b = fakeBinance();
	const { service } = makeService(b);
	const original = b.handlers["GET /api/v3/account"];
	b.handlers["GET /api/v3/account"] = (p) => {
		service.setMode({ enabled: false }); // a pessoa clicou em "Negociação off" enquanto o server validava
		return original(p);
	};
	await assert.rejects(service.placeOrder(LIMIT_BUY), (e) => e.status === 403 && /Negociação off/.test(e.message));
	assert.equal(b.writes().length, 0);
});

test("desligar o modo durante a ordem de teste ou a conferência do Cancelar todas: nada sai", async () => {
	const t = fakeBinance();
	const ts = makeService(t).service;
	const acc = t.handlers["GET /api/v3/account"];
	t.handlers["GET /api/v3/account"] = (p) => (ts.setMode({ enabled: false }), acc(p));
	await assert.rejects(ts.testOrder(LIMIT_BUY), /Negociação off/);
	assert.equal(t.writes().length, 0);

	const c = fakeBinance();
	const cs = makeService(c).service;
	c.handlers["GET /api/v3/openOrders"] = () => (cs.setMode({ enabled: false }), [{ symbol: "BTCUSDT", orderId: 1 }]);
	await assert.rejects(cs.cancelAll("BTC", { expectedOrderIds: ["1"] }), /Negociação off/);
	assert.equal(c.writes().length, 0);
});

test("um 'ligar' lento não desfaz um 'desligar' que chegou no meio", async () => {
	const b = fakeBinance();
	const { service, isOn } = makeService(b, { enabled: false, env: "real" });
	let release;
	const gate = new Promise((r) => (release = r));
	const original = b.handlers["GET /sapi/v1/account/apiRestrictions"];
	b.handlers["GET /sapi/v1/account/apiRestrictions"] = async (p) => (await gate, original(p));
	const enabling = service.setMode({ enabled: true });
	await new Promise((r) => setImmediate(r));
	await service.setMode({ enabled: false }); // outra aba (ou a mesma) desliga enquanto a chave é conferida
	release();
	await assert.rejects(enabling, (e) => e.status === 409 && /alterado enquanto a chave era conferida/.test(e.message));
	assert.equal(isOn(), false);
});

test("venda limite muito abaixo do mercado que passaria do limite: recusada antes de qualquer escrita", async () => {
	const b = fakeBinance();
	b.state.balances = [{ asset: "BTC", free: "1", locked: "0" }, { asset: "USDT", free: "1000", locked: "0" }];
	const { service } = makeService(b, { max: 1000 });
	await assert.rejects(
		service.placeOrder({ symbol: "BTCUSDT", side: "SELL", type: "LIMIT", price: "12000.00", quantity: "0.08000", clientOrderId: "app-test0090" }),
		/vendendo abaixo do mercado/
	);
	assert.equal(b.writes().length, 0);
});

test("cancelar uma perna de OCO: resposta em formato de lista com a ordem cancelada = ok; sem ela = erro", async () => {
	const listResponse = (p, status = "CANCELED") => ({
		orderListId: 9,
		contingencyType: "OCO",
		listOrderStatus: "ALL_DONE",
		symbol: p.symbol,
		orderReports: [
			{ symbol: p.symbol, orderId: Number(p.orderId), status, clientOrderId: "cancelReq", origClientOrderId: "web_leg1" },
			{ symbol: p.symbol, orderId: 999, status: "CANCELED" },
		],
	});
	const ok = fakeBinance({ "DELETE /api/v3/order": (p) => listResponse(p) });
	const r = await makeService(ok).service.cancelOrder({ symbol: "BTCUSDT", orderId: "123" });
	assert.equal(r.order.orderId, "123");
	assert.equal(r.order.clientOrderId, "web_leg1");
	const notCanceled = fakeBinance({ "DELETE /api/v3/order": (p) => listResponse(p, "NEW") });
	await assert.rejects(makeService(notCanceled).service.cancelOrder({ symbol: "BTCUSDT", orderId: "123" }), /não confere/);
	const listNotDone = fakeBinance({ "DELETE /api/v3/order": (p) => ({ ...listResponse(p), listOrderStatus: "EXECUTING" }) });
	await assert.rejects(makeService(listNotDone).service.cancelOrder({ symbol: "BTCUSDT", orderId: "123" }), /não confere/);
});

test("dois 'ligar' simultâneos: os dois terminam ligados, sem falso erro", async () => {
	const b = fakeBinance();
	const { service, isOn } = makeService(b, { enabled: false, env: "real" });
	const [a, c] = await Promise.all([service.setMode({ enabled: true }), service.setMode({ enabled: true })]);
	assert.equal(a.enabled, true);
	assert.equal(c.enabled, true);
	assert.equal(isOn(), true);
});

test("'ligar' antigo não religa depois de um 'desligar' seguido de um 'ligar' que falhou", async () => {
	const b = fakeBinance();
	const { service, isOn } = makeService(b, { enabled: false, env: "real" });
	let release;
	const gate = new Promise((r) => (release = r));
	const original = b.handlers["GET /sapi/v1/account/apiRestrictions"];
	let calls = 0;
	b.handlers["GET /sapi/v1/account/apiRestrictions"] = async (p) => {
		calls++;
		if (calls === 1) await gate; // A: conferência lenta
		return original(p);
	};
	const a = service.setMode({ enabled: true }); // A
	await new Promise((r) => setImmediate(r));
	await service.setMode({ enabled: false }); // B desliga
	b.state.canTrade = false;
	await assert.rejects(service.setMode({ enabled: true }), /não pode negociar/); // B liga de novo, mas falha
	b.state.canTrade = true;
	release();
	await assert.rejects(a, (e) => e.status === 409 && /alterado/.test(e.message));
	assert.equal(isOn(), false);
});

test("cancelAll: ordem criada entre a conferência e o cancelamento também cancelada = erro claro com o id", async () => {
	const b = fakeBinance({
		"GET /api/v3/openOrders": () => [1, 2].map((id) => ({ symbol: "BTCUSDT", orderId: id })),
		// no intervalo, a ordem 3 foi criada no site; a Binance cancela as três
		"DELETE /api/v3/openOrders": (p) => [1, 2, 3].map((id) => ({ symbol: p.symbol, orderId: id, status: "CANCELED" })),
	});
	await assert.rejects(
		makeService(b).service.cancelAll("BTC", { expectedOrderIds: ["1", "2"] }),
		(e) => e.kind === "unknown" && /também cancelou 1 ordem\(ns\) que não estava\(m\) na tela \(3\)/.test(e.message)
	);
	// pernas de lista entram pelos orderReports
	const l = fakeBinance({
		"GET /api/v3/openOrders": () => [{ symbol: "BTCUSDT", orderId: 1 }],
		"DELETE /api/v3/openOrders": (p) => [{ symbol: p.symbol, orderListId: 5, listOrderStatus: "ALL_DONE", orderReports: [{ orderId: 1 }, { orderId: 4 }] }],
	});
	await assert.rejects(makeService(l).service.cancelAll("BTC", { expectedOrderIds: ["1"] }), /na tela \(4\)/);
});

test("cancelAll de ordens comuns (orderListId -1, formato real da Binance): ok, sem falso erro de 'lista'", async () => {
	const b = fakeBinance({
		"GET /api/v3/openOrders": () => [1, 2].map((id) => ({ symbol: "BTCUSDT", orderId: id, orderListId: -1 })),
		"DELETE /api/v3/openOrders": (p) => [1, 2].map((id) => ({ symbol: p.symbol, orderId: id, orderListId: -1, status: "CANCELED", origClientOrderId: `app-x${id}aaaaa` })),
	});
	const r = await makeService(b).service.cancelAll("BTC", { expectedOrderIds: ["1", "2"] });
	assert.equal(r.ok, true);
	assert.equal(r.canceled, 2);
});

test("cancelOrder de ordem comum (orderListId -1): ok", async () => {
	const b = fakeBinance({ "DELETE /api/v3/order": (p) => ({ symbol: p.symbol, orderId: Number(p.orderId), orderListId: -1, status: "CANCELED", origClientOrderId: "app-abc12345" }) });
	const r = await makeService(b).service.cancelOrder({ symbol: "BTCUSDT", orderId: "5" });
	assert.equal(r.order.orderId, "5");
});

test("'ligar' com a conferência falhando quando o modo JÁ estava ligado: desliga (e diz isso)", async () => {
	const b = fakeBinance();
	const { service, isOn } = makeService(b, { enabled: true, env: "real" });
	b.state.restrictions.enableWithdrawals = true; // a chave ganhou permissão de saque no site
	await assert.rejects(service.setMode({ enabled: true }), (e) => /saque/.test(e.message) && /foi desligado/.test(e.message));
	assert.equal(isOn(), false);
});

// ---------- TP/SL (compra com vendas ligadas: OPO/OPOCO) ----------

const TPSL_BUY = { ...LIMIT_BUY, takeProfit: "52000.00", stopLoss: "47000.00" };

// Binance falsa com listas: guarda as ordens criadas para as consultas seguintes
function fakeWithLists({ workingStatus = "NEW", legStatus = "PENDING_NEW", edit = (r) => r, support = {} } = {}) {
	const b = fakeBinance();
	const info = b.handlers["GET /api/v3/exchangeInfo"];
	b.handlers["GET /api/v3/exchangeInfo"] = (p) => {
		const r = info(p);
		Object.assign(r.symbols[0], { otoAllowed: true, opoAllowed: true, ocoAllowed: true, ...support });
		r.symbols[0].orderTypes.push("TAKE_PROFIT", "STOP_LOSS");
		return r;
	};
	b.stored = new Map();
	const place = (prefixes) => (p) => {
		const entry = { symbol: p.symbol, orderId: 10, orderListId: 1, clientOrderId: p.workingClientOrderId, side: p.workingSide, type: p.workingType, price: p.workingPrice, origQty: p.workingQuantity, status: workingStatus, executedQty: "0", cummulativeQuoteQty: "0" };
		// como na documentação: a venda vem sem origQty
		const legs = prefixes.map((x, i) => ({ symbol: p.symbol, orderId: 11 + i, orderListId: 1, clientOrderId: p[`${x}ClientOrderId`], side: p.pendingSide, type: p[`${x}Type`], price: "0.00000000", stopPrice: p[`${x}StopPrice`], status: "PENDING_NEW" }));
		for (const o of [entry, ...legs]) b.stored.set(o.clientOrderId, o === entry ? o : { ...o, status: legStatus });
		return edit({ orderListId: 1, contingencyType: "OTO", listOrderStatus: "EXECUTING", symbol: p.symbol, listClientOrderId: p.listClientOrderId, orderReports: [entry, ...legs] });
	};
	b.handlers["POST /api/v3/orderList/opo"] = place(["pending"]);
	b.handlers["POST /api/v3/orderList/opoco"] = place(["pendingAbove", "pendingBelow"]);
	b.handlers["GET /api/v3/order"] = (p) => {
		if (!b.stored.has(p.origClientOrderId)) throw binanceError(-2013, "Order does not exist.");
		return b.stored.get(p.origClientOrderId);
	};
	return b;
}

test("TP e SL: UMA escrita em opoco, com os parâmetros certos; a venda não leva quantidade", async () => {
	const b = fakeWithLists();
	const r = await makeService(b).service.placeOrder(TPSL_BUY);
	assert.equal(b.writes().length, 1);
	assert.equal(b.writes()[0].path, "/api/v3/orderList/opoco");
	assert.deepEqual(b.writes()[0].params, {
		symbol: "BTCUSDT",
		listClientOrderId: "app-test0001-l",
		newOrderRespType: "FULL",
		workingType: "LIMIT",
		workingSide: "BUY",
		workingClientOrderId: "app-test0001",
		workingPrice: "49000.00",
		workingQuantity: "0.00100",
		workingTimeInForce: "GTC",
		pendingSide: "SELL",
		pendingAboveType: "TAKE_PROFIT",
		pendingAboveClientOrderId: "app-test0001-tp",
		pendingAboveStopPrice: "52000.00",
		pendingBelowType: "STOP_LOSS",
		pendingBelowClientOrderId: "app-test0001-sl",
		pendingBelowStopPrice: "47000.00",
	});
	assert.equal(r.order.orderId, 10);
	assert.deepEqual(r.legs.map((l) => [l.kind, l.orderId, l.stopPrice]), [["TP", "11", 52000], ["SL", "12", 47000]]);
	assert.equal(r.legsWarning, null);
});

test("só TP ou só SL: opo com uma venda; só-maker vai sem timeInForce", async () => {
	for (const [field, type, value] of [["takeProfit", "TAKE_PROFIT", "52000.00"], ["stopLoss", "STOP_LOSS", "47000.00"]]) {
		const b = fakeWithLists();
		await makeService(b).service.placeOrder({ ...LIMIT_BUY, type: "LIMIT_MAKER", [field]: value });
		const [w] = b.writes();
		assert.equal(w.path, "/api/v3/orderList/opo");
		assert.equal(w.params.pendingType, type);
		assert.equal(w.params.pendingStopPrice, value);
		assert.ok(!("workingTimeInForce" in w.params));
	}
});

test("TP/SL: recusas ANTES de qualquer escrita (nunca vira compra sem proteção)", async () => {
	const cases = [
		[{ ...TPSL_BUY, takeProfit: "abc" }, /take profit inválido/],
		[{ ...TPSL_BUY, stopLoss: "" }, /stop loss inválido/],
		[{ ...TPSL_BUY, stopLoss: 0 }, /stop loss inválido/],
		[{ ...TPSL_BUY, takeProfit: "48000.00" }, /Take profit precisa ficar acima/],
		[{ ...TPSL_BUY, stopLoss: "49000.00" }, /Stop loss precisa ficar abaixo/],
		[{ ...TPSL_BUY, stopLoss: "47000.005" }, /fora do passo.*stopLoss/],
		[{ ...TPSL_BUY, takeProfit: "52000.005" }, /fora do passo.*takeProfit/],
		[{ ...TPSL_BUY, side: "SELL", price: "51000.00" }, /só vale para compra/],
		[{ ...TPSL_BUY, type: "STOP_LOSS_LIMIT", stopPrice: "48000.00" }, /só vale para compra/],
		[{ symbol: "BTCUSDT", side: "BUY", type: "MARKET", quoteOrderQty: "25", stopLoss: "47000.00", clientOrderId: "app-test0002" }, /só vale para compra/],
		[{ ...TPSL_BUY, clientOrderId: `app-${"a".repeat(32)}` }, /longo demais/],
	];
	for (const [body, pattern] of cases) {
		const b = fakeWithLists();
		await assert.rejects(makeService(b).service.placeOrder(body), pattern);
		assert.equal(b.writes().length, 0, String(pattern));
	}
	for (const support of [{ opoAllowed: false }, { otoAllowed: false }, { ocoAllowed: false }]) {
		const b = fakeWithLists({ support });
		await assert.rejects(makeService(b).service.placeOrder(TPSL_BUY), /não aceita compra com TP\/SL/);
		assert.equal(b.writes().length, 0);
	}
	const over = fakeWithLists();
	await assert.rejects(makeService(over, { max: 40 }).service.placeOrder(TPSL_BUY), /limite por ordem/);
	assert.equal(over.writes().length, 0);
});

test("TP/SL: resposta que não confere trava novas ordens", async () => {
	const edits = {
		"SL ausente": (r) => ({ ...r, orderReports: r.orderReports.slice(0, 2) }),
		"disparo do SL": (r) => ({ ...r, orderReports: r.orderReports.map((o) => (o.type === "STOP_LOSS" ? { ...o, stopPrice: "1" } : o)) }),
		"lado do TP": (r) => ({ ...r, orderReports: r.orderReports.map((o) => (o.type === "TAKE_PROFIT" ? { ...o, side: "BUY" } : o)) }),
		"resposta vazia": (r) => ({ ...r, listClientOrderId: "outra" }),
		vazia: () => ({}),
	};
	for (const [text, edit] of Object.entries(edits)) {
		const b = fakeWithLists({ edit });
		const { service } = makeService(b);
		await assert.rejects(service.placeOrder(TPSL_BUY), (e) => e.kind === "unknown" && e.message.includes(text), text);
		assert.equal(service.status().unresolved.needsAck, true);
		await assert.rejects(service.placeOrder({ ...LIMIT_BUY, clientOrderId: "app-test0009" }), (e) => e.status === 409);
		assert.equal(b.writes().length, 1);
	}
});

test("TP/SL com resultado desconhecido: consulta compra e vendas, nunca reenvia", async () => {
	const lose = () => Promise.reject(unknownError());
	const ok = fakeWithLists({ edit: lose });
	const r = await makeService(ok).service.placeOrder(TPSL_BUY);
	assert.equal(r.reconciled, true);
	assert.equal(r.legs.length, 2);
	assert.equal(ok.writes().length, 1);

	// a compra aparece, mas uma das vendas não: nada se conclui, trava
	const half = fakeWithLists({ edit: () => (half.stored.delete("app-test0001-sl"), lose()) });
	const s = makeService(half, { now: () => 0 }).service;
	await assert.rejects(s.placeOrder(TPSL_BUY), (e) => e.kind === "unknown");
	await s.openOrders("BTC");
	assert.ok(s.status().unresolved, "continua travada");
	assert.equal(half.writes().length, 1);
});

test("TP/SL recusado pela Binance: erro, sem trava e sem mandar a compra sozinha", async () => {
	const b = fakeWithLists({ edit: () => Promise.reject(binanceError(-2010, "OPO orders are not supported for this symbol.")) });
	const { service } = makeService(b);
	await assert.rejects(service.placeOrder(TPSL_BUY), (e) => e.kind === "rejected");
	assert.equal(b.writes().length, 1);
	assert.equal(service.status().unresolved, null);
});

test("compra executada na hora: avisa se o TP/SL não ficou ativo", async () => {
	const warn = async (legStatus) => (await makeService(fakeWithLists({ workingStatus: "FILLED", legStatus })).service.placeOrder(TPSL_BUY)).legsWarning;
	assert.equal(await warn("NEW"), null);
	assert.match(await warn("REJECTED"), /SEM proteção/);
	assert.match(await warn("EXPIRED"), /SEM proteção/);
	assert.match(await warn("PENDING_NEW"), /ainda não aparece/);
	const gone = fakeWithLists({ workingStatus: "FILLED", edit: (r) => (gone.stored.clear(), r) });
	assert.match((await makeService(gone).service.placeOrder(TPSL_BUY)).legsWarning, /não deu para conferir/);
});

test("testOrder com TP/SL: só a compra vai ao teste da Binance, e a resposta diz isso", async () => {
	const b = fakeWithLists();
	const r = await makeService(b).service.testOrder(TPSL_BUY);
	assert.equal(r.entryOnly, true);
	assert.deepEqual(b.writes().map((w) => w.path), ["/api/v3/order/test"]);
	assert.ok(!("takeProfit" in b.writes()[0].params) && !("stopLoss" in b.writes()[0].params));
});

test("cancelAll: o TP/SL do app que sai com a compra não é ordem estranha", async () => {
	const b = fakeBinance({
		"GET /api/v3/openOrders": () => [{ symbol: "BTCUSDT", orderId: 10, orderListId: 1 }],
		"DELETE /api/v3/openOrders": (p) => [
			{ symbol: p.symbol, orderListId: 1, listOrderStatus: "ALL_DONE", orderReports: ["", "-tp", "-sl"].map((s, i) => ({ orderId: 10 + i, origClientOrderId: `app-test0001${s}` })) },
		],
	});
	assert.equal((await makeService(b).service.cancelAll("BTC", { expectedOrderIds: ["10"] })).canceled, 3);
});

test("openOrders: marca as ordens de um conjunto e aceita venda ainda sem quantidade", async () => {
	const b = fakeBinance({
		"GET /api/v3/openOrders": () => [
			{ symbol: "BTCUSDT", orderId: 2, orderListId: 1, clientOrderId: "app-test0001-sl", side: "SELL", type: "STOP_LOSS", status: "PENDING_NEW", price: "0", stopPrice: "47000", executedQty: "0", time: 2 },
			{ symbol: "BTCUSDT", orderId: 1, clientOrderId: "x", side: "BUY", type: "LIMIT", status: "NEW", price: "1", origQty: "1", executedQty: "0", time: 1 },
		],
	});
	const { orders } = await makeService(b).service.openOrders("BTC");
	assert.deepEqual(orders.map((o) => [o.inList, o.origQty]), [[true, 0], [false, 1]]);
});

// ---------- taxas ----------

test("ticket: traz as taxas da conta; falha ao ler as taxas não derruba a boleta", async () => {
	const b = fakeWithLists();
	b.handlers["GET /api/v3/account/commission"] = (p) => ({ symbol: p.symbol, standardCommission: {} });
	const ok = await makeService(b).service.ticket("BTC");
	assert.equal(ok.commission.symbol, "BTCUSDT");
	assert.equal(ok.commissionError, null);
	assert.equal(ok.bnbFree, 0);
	assert.deepEqual(ok.bracketSupport, { single: true, both: true });
	b.handlers["GET /api/v3/account/commission"] = () => Promise.reject(binanceError(-1003, "Too many requests"));
	const failed = await makeService(b).service.ticket("BTC");
	assert.equal(failed.commission, null);
	assert.match(failed.commissionError, /Too many/);
	assert.equal(failed.price, 50000);
});
