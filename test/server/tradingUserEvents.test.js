// User data stream: assinatura da inscrição e leitura dos eventos (server/trading/userEvents.js).
// Os exemplos de evento são os recebidos da testnet em 11/12/2026.
import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { buildSubscribeParams, isFatalSubscribeError, parseUserEvent } from "../../server/trading/userEvents.js";
import { createSigner } from "../../server/trading/signing.js";

test("buildSubscribeParams: payload em ordem alfabética e assinatura que confere (HMAC e Ed25519)", () => {
	const secret = "s".repeat(32);
	const p = buildSubscribeParams({ apiKey: "KEY123", signer: createSigner(secret), timestamp: 1700000000000 });
	assert.deepEqual(Object.keys(p), ["apiKey", "recvWindow", "timestamp", "signature"]);
	assert.equal(p.signature, crypto.createHmac("sha256", secret).update("apiKey=KEY123&recvWindow=5000&timestamp=1700000000000").digest("hex"));

	const { privateKey, publicKey } = crypto.generateKeyPairSync("ed25519");
	const ed = buildSubscribeParams({ apiKey: "K", signer: createSigner(privateKey.export({ type: "pkcs8", format: "pem" })), timestamp: 5, recvWindow: 3000 });
	assert.ok(crypto.verify(null, Buffer.from("apiKey=K&recvWindow=3000&timestamp=5"), publicKey, Buffer.from(ed.signature, "base64")));
});

test("buildSubscribeParams: sem chave ou timestamp inválido = erro", () => {
	const signer = createSigner("s".repeat(32));
	assert.throws(() => buildSubscribeParams({ apiKey: "", signer, timestamp: 1 }), /Chave/);
	assert.throws(() => buildSubscribeParams({ apiKey: "K", signer: null, timestamp: 1 }), /Chave/);
	assert.throws(() => buildSubscribeParams({ apiKey: "K", signer, timestamp: 1.5 }), /Timestamp/);
});

const NEW_ORDER = { e: "executionReport", E: 1, s: "BTCUSDT", c: "app-probe-ws-1", S: "BUY", o: "LIMIT", f: "GTC", q: "0.00100000", p: "37596.44000000", P: "0.00000000", C: "", x: "NEW", X: "NEW", r: "NONE", i: 3050024, l: "0.00000000", z: "0.00000000", L: "0.00000000", n: "0", N: null, T: 1796962498434, Z: "0.00000000" };

test("parseUserEvent: executionReport de ordem nova", () => {
	assert.deepEqual(parseUserEvent(NEW_ORDER), {
		kind: "execution",
		symbol: "BTCUSDT",
		orderId: "3050024",
		clientOrderId: "app-probe-ws-1",
		side: "BUY",
		type: "LIMIT",
		execType: "NEW",
		status: "NEW",
		rejectReason: null,
		price: 37596.44,
		quantity: 0.001,
		lastQty: 0,
		lastPrice: 0,
		filledQty: 0,
		filledQuote: 0,
		time: 1796962498434,
	});
});

test("parseUserEvent: no cancelamento, o id da ordem vem de C (c é o do pedido de cancelamento)", () => {
	const ev = parseUserEvent({ ...NEW_ORDER, c: "vbJTVAtJ3egveQRkTaHnr6", C: "app-probe-ws-1", x: "CANCELED", X: "CANCELED" });
	assert.equal(ev.clientOrderId, "app-probe-ws-1");
	assert.equal(ev.status, "CANCELED");
});

test("parseUserEvent: execução (TRADE) com quantidades e motivo de rejeição", () => {
	const fill = parseUserEvent({ ...NEW_ORDER, x: "TRADE", X: "FILLED", l: "0.001", L: "46000.5", z: "0.001", Z: "46.0005" });
	assert.equal(fill.lastQty, 0.001);
	assert.equal(fill.filledQuote, 46.0005);
	assert.equal(parseUserEvent({ ...NEW_ORDER, x: "REJECTED", X: "REJECTED", r: "INSUFFICIENT_BALANCES" }).rejectReason, "INSUFFICIENT_BALANCES");
});

test("parseUserEvent: saldos, variação, lista, fim da inscrição e desligamento", () => {
	assert.deepEqual(parseUserEvent({ e: "outboundAccountPosition", E: 1, u: 1, B: [{ a: "USDT", f: "9937.2161804", l: "57.2107298" }] }), {
		kind: "balances",
		balances: [{ asset: "USDT", free: 9937.2161804, locked: 57.2107298 }],
	});
	assert.deepEqual(parseUserEvent({ e: "balanceUpdate", a: "USDT", d: "-10.5", T: 1 }), { kind: "balanceUpdate", asset: "USDT", delta: -10.5 });
	assert.deepEqual(parseUserEvent({ e: "listStatus", s: "BTCUSDT" }), { kind: "listStatus", symbol: "BTCUSDT" });
	assert.deepEqual(parseUserEvent({ e: "eventStreamTerminated", E: 1 }), { kind: "terminated" });
	assert.deepEqual(parseUserEvent({ e: "serverShutdown", E: 1, T: 2 }), { kind: "shutdown" });
	assert.deepEqual(parseUserEvent({ e: "algoNovo" }), { kind: "other", type: "algoNovo" });
});

test("parseUserEvent: formato inesperado = erro (nunca aceito às cegas)", () => {
	for (const bad of [null, "x", {}, { e: 5 }]) assert.throws(() => parseUserEvent(bad), /sem tipo/);
	assert.throws(() => parseUserEvent({ ...NEW_ORDER, i: "abc" }), /orderId/);
	assert.throws(() => parseUserEvent({ ...NEW_ORDER, s: undefined }), /par/);
	assert.throws(() => parseUserEvent({ ...NEW_ORDER, z: "NaN" }), /acumulada/);
	assert.throws(() => parseUserEvent({ ...NEW_ORDER, c: "" }), /identificador/);
	assert.throws(() => parseUserEvent({ e: "outboundAccountPosition", B: null }), /lista de saldos/);
	assert.throws(() => parseUserEvent({ e: "outboundAccountPosition", B: [{ a: "BTC", f: "x", l: "0" }] }), /saldo livre/);
	assert.throws(() => parseUserEvent({ e: "balanceUpdate", a: "BTC" }), /variação/);
});

test("isFatalSubscribeError: chave/assinatura/permissão param as tentativas; o resto tenta de novo", () => {
	for (const code of [-2014, -2015, -1022, -1002]) assert.ok(isFatalSubscribeError({ code }));
	for (const code of [-1003, -1021, -1001, undefined]) assert.ok(!isFatalSubscribeError({ code }));
});

test("parseUserEvent: TP/SL esperando a compra pode vir sem quantidade; qualquer outra ordem, não", () => {
	assert.equal(parseUserEvent({ ...NEW_ORDER, X: "PENDING_NEW", q: undefined }).quantity, 0);
	assert.throws(() => parseUserEvent({ ...NEW_ORDER, q: undefined }), /quantidade/);
});
