// Proteções das rotas de negociação (server/trading/middleware.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createTradingGuards, handleTrading } from "../../server/trading/middleware.js";
import { TradingError } from "../../server/trading/errors.js";

const TOKEN = "t".repeat(64);
const guards = createTradingGuards({ port: 3300, token: TOKEN });

function run(mw, headers = {}, { json = true } = {}) {
	const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
	const req = { get: (n) => lower[n.toLowerCase()], is: (t) => (t === "application/json" ? json : false) };
	const res = { code: 200, body: null, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
	let passed = false;
	mw(req, res, () => (passed = true));
	return { passed, res };
}

const OK = { host: "localhost:3300" };

test("localDashboardOnly: só Host e Origin do próprio dashboard", () => {
	assert.ok(run(guards.localDashboardOnly, OK).passed);
	assert.ok(run(guards.localDashboardOnly, { host: "127.0.0.1:3300", origin: "http://127.0.0.1:3300" }).passed);
	for (const h of [{ host: "evil.com:3300" }, { host: "localhost:3301" }, {}, { ...OK, origin: "http://evil.com" }, { ...OK, origin: "null" }]) {
		const r = run(guards.localDashboardOnly, h);
		assert.equal(r.passed, false, JSON.stringify(h));
		assert.equal(r.res.code, 403);
	}
});

test("tradingToken: exige o token exato da sessão", () => {
	assert.ok(run(guards.tradingToken, { "x-app-token": TOKEN }).passed);
	for (const t of [undefined, "", TOKEN.slice(1), TOKEN + "x", "T".repeat(64)]) {
		const r = run(guards.tradingToken, { "x-app-token": t });
		assert.equal(r.passed, false);
		assert.equal(r.res.code, 403);
	}
});

test("jsonBody: corpo que não é JSON é recusado", () => {
	assert.ok(run(guards.jsonBody, {}, { json: true }).passed);
	assert.equal(run(guards.jsonBody, {}, { json: false }).res.code, 403);
});

test("createTradingGuards sem token: nada passa", () => {
	const empty = createTradingGuards({ port: 3300, token: "" });
	assert.equal(run(empty.tradingToken, { "x-app-token": "" }).passed, false);
});

async function callHandler(fn) {
	const res = { code: 200, body: null, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
	await handleTrading(fn)({}, res);
	return res;
}

test("handleTrading: sucesso → 200 com o resultado; TradingError → status, kind, code e id", async () => {
	assert.deepEqual((await callHandler(async () => ({ ok: true }))).body, { ok: true });
	const r = await callHandler(async () => {
		throw new TradingError("recusada", { status: 400, kind: "rejected", code: "-2010", clientOrderId: "app-x1y2z3" });
	});
	assert.equal(r.code, 400);
	assert.deepEqual(r.body, { error: "recusada", kind: "rejected", code: "-2010", clientOrderId: "app-x1y2z3" });
});

test("handleTrading: erro inesperado → 500 e kind 'unknown' (nunca parece sucesso)", async () => {
	const r = await callHandler(async () => {
		throw new Error("bug");
	});
	assert.equal(r.code, 500);
	assert.equal(r.body.kind, "unknown");
	assert.equal(r.body.error, "bug");
});

test("tradingTokenFromQuery (canal SSE): exige o token exato em ?token=", () => {
	const run2 = (query) => {
		const res = { code: 200, status(c) { this.code = c; return this; }, json() { return this; } };
		let passed = false;
		guards.tradingTokenFromQuery({ query }, res, () => (passed = true));
		return { passed, code: res.code };
	};
	assert.ok(run2({ token: TOKEN }).passed);
	for (const q of [{}, { token: "" }, { token: TOKEN.slice(2) }, { token: [TOKEN] }, undefined]) {
		const r = run2(q);
		assert.equal(r.passed, false, JSON.stringify(q));
		assert.equal(r.code, 403);
	}
});
