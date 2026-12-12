// Cliente HTTP da negociação (server/trading/requester.js) contra uma Binance falsa: lista fechada, assinatura,
// limites, e principalmente "nunca reenviar uma escrita às cegas".
import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { createTradingClient } from "../../server/trading/requester.js";
import { createSigner } from "../../server/trading/signing.js";

const SECRET = "a".repeat(32);
const CTX = { baseUrl: "https://binance.test", apiKey: "K".repeat(64), signer: createSigner(SECRET), configured: true, error: null };
const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers });

// fetch falso: `route(url, options, n)` decide a resposta; /api/v3/time responde sozinho
function fakeFetch(route) {
	const calls = [];
	const fn = async (url, options) => {
		const u = new URL(url);
		calls.push({ url: u, method: options.method, headers: options.headers });
		if (u.pathname === "/api/v3/time") return json({ serverTime: 1_700_000_000_000 });
		return route(u, options, calls.filter((c) => c.url.pathname !== "/api/v3/time").length);
	};
	fn.calls = calls;
	fn.business = () => calls.filter((c) => c.url.pathname !== "/api/v3/time");
	return fn;
}

const makeClient = (route, extra = {}) => {
	const fetchImpl = fakeFetch(route);
	const client = createTradingClient({ fetchImpl, getContext: () => CTX, now: () => 1_700_000_000_000, ...extra });
	return { ...client, fetchImpl };
};

const ORDER = { symbol: "BTCUSDT", side: "BUY", type: "LIMIT", quantity: "0.001", price: "50000", timeInForce: "GTC", newClientOrderId: "app-abcdef123" };

test("lista fechada: chamada fora da lista é recusada sem tocar a rede", async () => {
	const c = makeClient(() => json({}));
	for (const [m, p] of [["POST", "/sapi/v1/capital/withdraw/apply"], ["POST", "/sapi/v1/asset/transfer"], ["POST", "/fapi/v1/order"], ["PUT", "/api/v3/order"]]) {
		await assert.rejects(c.request(m, p, {}), (e) => e.status === 403 && /não permitida/.test(e.message));
	}
	assert.equal(c.fetchImpl.calls.length, 0);
});

test("parâmetros: objeto, NaN ou Infinity são recusados sem tocar a rede", async () => {
	const c = makeClient(() => json({}));
	await assert.rejects(c.request("POST", "/api/v3/order", { ...ORDER, quantity: { $gt: 1 } }), /Parâmetro inválido/);
	await assert.rejects(c.request("POST", "/api/v3/order", { ...ORDER, quantity: NaN }), /Parâmetro inválido/);
	await assert.rejects(c.request("POST", "/api/v3/order", { ...ORDER, price: Infinity }), /Parâmetro inválido/);
	assert.equal(c.fetchImpl.calls.length, 0);
});

test("escrita sem assinatura é recusada", async () => {
	const c = makeClient(() => json({}));
	await assert.rejects(c.request("POST", "/api/v3/order", ORDER, { signed: false }), (e) => e.status === 403);
	assert.equal(c.fetchImpl.calls.length, 0);
});

test("configuração com erro ou sem chave: nada sai", async () => {
	const fetchImpl = fakeFetch(() => json({}));
	const bad = createTradingClient({ fetchImpl, getContext: () => ({ ...CTX, error: "TRADING_ENV inválido" }) });
	await assert.rejects(bad.request("GET", "/api/v3/account"), (e) => e.status === 409 && /TRADING_ENV/.test(e.message));
	const missing = createTradingClient({ fetchImpl, getContext: () => ({ ...CTX, configured: false }) });
	await assert.rejects(missing.request("POST", "/api/v3/order", ORDER), (e) => e.status === 409);
	assert.equal(fetchImpl.calls.length, 0);
});

test("POST assinado: método, chave no cabeçalho, recvWindow, timestamp e assinatura HMAC válida", async () => {
	const c = makeClient(() => json({ orderId: 1 }));
	await c.request("POST", "/api/v3/order", ORDER);
	const [call] = c.fetchImpl.business();
	assert.equal(call.method, "POST");
	assert.equal(call.url.pathname, "/api/v3/order");
	assert.equal(call.headers["X-MBX-APIKEY"], CTX.apiKey);
	const q = call.url.searchParams;
	assert.equal(q.get("symbol"), "BTCUSDT");
	assert.equal(q.get("newClientOrderId"), "app-abcdef123");
	assert.equal(q.get("recvWindow"), "5000");
	assert.ok(Number(q.get("timestamp")) > 0);
	const signed = call.url.search.slice(1).replace(/&signature=[^&]+$/, "");
	assert.equal(q.get("signature"), crypto.createHmac("sha256", SECRET).update(signed).digest("hex"));
});

test("5xx numa escrita: resultado desconhecido e NENHUMA nova tentativa", async () => {
	const c = makeClient(() => new Response("Internal error", { status: 503 }));
	await assert.rejects(c.request("POST", "/api/v3/order", ORDER), (e) => e.kind === "unknown" && e.status === 502 && e.clientOrderId === "app-abcdef123");
	assert.equal(c.fetchImpl.business().length, 1);
});

test("5xx numa leitura: recusada (não é 'desconhecido'), com status 502 (indisponibilidade, não pedido errado)", async () => {
	const c = makeClient(() => new Response("x", { status: 500 }));
	await assert.rejects(c.request("GET", "/api/v3/openOrders", { symbol: "BTCUSDT" }), (e) => e.kind === "rejected" && e.status === 502);
});

test("-1007 (timeout da Binance) numa escrita: desconhecido, sem nova tentativa", async () => {
	const c = makeClient(() => json({ code: -1007, msg: "Timeout waiting for response from backend server." }, 408));
	await assert.rejects(c.request("DELETE", "/api/v3/order", { symbol: "BTCUSDT", orderId: "1" }), (e) => e.kind === "unknown");
	assert.equal(c.fetchImpl.business().length, 1);
});

test("queda de rede: escrita = desconhecido (504); leitura = recusada", async () => {
	const c = makeClient(() => {
		throw new TypeError("fetch failed");
	});
	await assert.rejects(c.request("POST", "/api/v3/order", ORDER), (e) => e.kind === "unknown" && e.status === 504);
	await assert.rejects(c.request("GET", "/api/v3/account"), (e) => e.kind === "rejected" && e.status === 504);
	assert.equal(c.fetchImpl.business().length, 2); // uma de cada, nenhuma repetida
});

test("timeout local (sem resposta no prazo): escrita = desconhecido", async () => {
	const c = makeClient(
		(u, options) =>
			new Promise((_, reject) => options.signal.addEventListener("abort", () => reject(new Error("aborted")))),
		{ timeoutMs: 20 }
	);
	await assert.rejects(c.request("POST", "/api/v3/order", ORDER), (e) => e.kind === "unknown");
	assert.equal(c.fetchImpl.business().length, 1);
});

test("resposta 200 ilegível numa escrita: desconhecido (nunca parece sucesso)", async () => {
	const c = makeClient(() => new Response("<html>gateway</html>", { status: 200 }));
	await assert.rejects(c.request("POST", "/api/v3/order", ORDER), (e) => e.kind === "unknown");
	await assert.rejects(c.request("GET", "/api/v3/account"), (e) => e.kind === "rejected");
});

test("-1021 numa LEITURA: ressincroniza e repete UMA vez; na segunda, desiste", async () => {
	const c = makeClient(() => json({ code: -1021, msg: "Timestamp outside recvWindow" }, 400));
	await assert.rejects(c.request("GET", "/api/v3/account"), (e) => e.kind === "rejected" && e.binanceCode === "-1021");
	assert.equal(c.fetchImpl.business().length, 2);
	const ok = makeClient((u, o, n) => (n === 1 ? json({ code: -1021, msg: "x" }, 400) : json({ balances: [] })));
	assert.deepEqual(await ok.request("GET", "/api/v3/account"), { balances: [] });
	assert.equal(ok.fetchImpl.business().length, 2);
});

test("-1021 numa ESCRITA: ressincroniza o relógio mas NÃO reenvia a ordem (recusada, a pessoa tenta de novo)", async () => {
	const c = makeClient((u, o, n) => (n === 1 ? json({ code: -1021, msg: "x" }, 400) : json({ orderId: 7 })));
	await assert.rejects(c.request("POST", "/api/v3/order", ORDER), (e) => e.kind === "rejected" && e.binanceCode === "-1021" && /nada foi feito/.test(e.message));
	assert.equal(c.fetchImpl.business().length, 1, "a ordem saiu uma única vez");
	assert.equal(c.fetchImpl.calls.filter((x) => x.url.pathname === "/api/v3/time").length, 2, "o relógio foi ressincronizado");
});

test("HTTP 408 (timeout do backend) numa escrita: desconhecido, mesmo sem -1007 no corpo", async () => {
	const c = makeClient(() => new Response("<html>timeout</html>", { status: 408 }));
	await assert.rejects(c.request("POST", "/api/v3/order", ORDER), (e) => e.kind === "unknown");
	assert.equal(c.fetchImpl.business().length, 1);
});

test("recusa da Binance (4xx): rejected com código e mensagem em PT-BR, sem repetir", async () => {
	const c = makeClient(() => json({ code: -2010, msg: "Account has insufficient balance for requested action." }, 400));
	await assert.rejects(c.request("POST", "/api/v3/order", ORDER), (e) => e.kind === "rejected" && e.binanceCode === "-2010" && /Saldo insuficiente/.test(e.message));
	assert.equal(c.fetchImpl.business().length, 1);
});

test("429/418: recusa e as próximas chamadas são recusadas sem tocar a rede até o Retry-After", async () => {
	let t = 1_700_000_000_000;
	const fetchImpl = fakeFetch(() => json({ code: -1003, msg: "Too many requests" }, 429, { "retry-after": "30" }));
	const c = createTradingClient({ fetchImpl, getContext: () => CTX, now: () => t });
	await assert.rejects(c.request("POST", "/api/v3/order", ORDER), (e) => e.status === 429 && e.kind === "rejected");
	const before = fetchImpl.calls.length;
	await assert.rejects(c.request("POST", "/api/v3/order", ORDER), (e) => e.status === 429 && /esperar/.test(e.message));
	assert.equal(fetchImpl.calls.length, before);
	t += 31_000;
	await assert.rejects(c.request("POST", "/api/v3/order", ORDER), (e) => e.binanceCode === "-1003"); // voltou a tentar
});

test("peso do minuto perto do limite: recusa sem tocar a rede", async () => {
	const c = makeClient(() => json({}, 200, { "x-mbx-used-weight-1m": "5500" }));
	await c.request("GET", "/api/v3/account");
	const before = c.fetchImpl.calls.length;
	await assert.rejects(c.request("GET", "/api/v3/account"), (e) => e.status === 429 && /Limite/.test(e.message));
	assert.equal(c.fetchImpl.calls.length, before);
});

test("guarda a contagem de ordens dos cabeçalhos X-MBX-ORDER-COUNT-*", async () => {
	const c = makeClient(() => json({ orderId: 1 }, 200, { "x-mbx-order-count-10s": "3", "x-mbx-order-count-1d": "12" }));
	await c.request("POST", "/api/v3/order", ORDER);
	assert.deepEqual(c.lastOrderCounts(), { "10S": 3, "1D": 12 });
});

test("corpo da resposta que nunca termina (cabeçalhos chegam, corpo trava): estoura o prazo; escrita = desconhecido", async () => {
	const stalled = () => new Response(new ReadableStream({ start() {} }), { status: 200 }); // corpo que nunca fecha
	const c = makeClient(() => stalled(), { timeoutMs: 30 });
	await assert.rejects(c.request("POST", "/api/v3/order", ORDER), (e) => e.kind === "unknown" && e.status === 504);
	await assert.rejects(c.request("GET", "/api/v3/account"), (e) => e.kind === "rejected" && e.status === 504);
});

test("serverNow: hora da Binance (relógio local + diferença medida); resyncTime mede de novo", async () => {
	let binanceAhead = 5000;
	const fetchImpl = async (url) => {
		const u = new URL(url);
		if (u.pathname === "/api/v3/time") return json({ serverTime: 1_700_000_000_000 + binanceAhead });
		return json({});
	};
	const c = createTradingClient({ fetchImpl, getContext: () => CTX, now: () => 1_700_000_000_000 });
	assert.equal(c.serverNow(), 1_700_000_000_000); // ainda sem medir
	await c.request("GET", "/api/v3/account");
	assert.equal(c.serverNow(), 1_700_000_005_000);
	binanceAhead = -2000;
	await c.resyncTime();
	assert.equal(c.serverNow(), 1_699_999_998_000);
	const broken = createTradingClient({ fetchImpl, getContext: () => ({ ...CTX, error: "TRADING_ENV inválido" }) });
	await assert.rejects(broken.resyncTime(), /TRADING_ENV/);
});

test("pausa compartilhada (conta real): pausa do outro cliente bloqueia sem tocar a rede; 429 recebido aqui vale para o outro", async () => {
	let otherUntil = 1_700_000_000_000 + 30_000;
	const extended = [];
	const fetchImpl = fakeFetch(() => json({ code: -1003, msg: "Too many requests" }, 429, { "retry-after": "60" }));
	const c = createTradingClient({
		fetchImpl,
		getContext: () => CTX,
		now: () => 1_700_000_000_000,
		sharedPause: { until: () => otherUntil, extend: (u) => extended.push(u) },
	});
	await assert.rejects(c.request("GET", "/api/v3/account"), (e) => e.status === 429 && /tente de novo em 30 s/.test(e.message));
	assert.equal(fetchImpl.calls.length, 0);
	otherUntil = 0;
	await assert.rejects(c.request("POST", "/api/v3/order", ORDER), (e) => e.status === 429);
	assert.deepEqual(extended, [1_700_000_060_000]);
});

test("tradingError (ex.: limite por ordem faltando na conta real): nada sai, nem leitura", async () => {
	const fetchImpl = fakeFetch(() => json({}));
	const c = createTradingClient({ fetchImpl, getContext: () => ({ ...CTX, tradingError: "Na conta real, defina TRADING_MAX_ORDER_USDT" }) });
	await assert.rejects(c.request("GET", "/api/v3/account"), (e) => e.status === 409 && /TRADING_MAX_ORDER_USDT/.test(e.message));
	await assert.rejects(c.request("POST", "/api/v3/order", ORDER), (e) => e.status === 409);
	assert.equal(fetchImpl.calls.length, 0);
});
