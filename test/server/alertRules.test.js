// Regras puras dos alertas (server/alerts): preço, ordens, validação, XML da notificação e arquivo.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { evaluatePrice, isContiguous, mergeCandle, newRange, positionOf } from "../../server/alerts/priceRule.js";
import { isExecuted, matchesOrder, MAX_SYMBOLS, symbolsToCheck } from "../../server/alerts/orderRule.js";
import { describeAlert, orderEventText, parseAlertInput } from "../../server/alerts/model.js";
import { buildToastXml } from "../../server/alerts/toast.js";
import { openStore } from "../../server/alerts/store.js";

const range = (high, low, close) => ({ high, low, close });

test("preço: dispara na passagem, no sentido pedido, inclusive ao só tocar o alvo", () => {
	assert.deepEqual(evaluatePrice("below", 100, "up", range(101, 95, 101)), { fired: "up", position: "above" });
	assert.deepEqual(evaluatePrice("below", 100, "up", range(100, 95, 99)), { fired: "up", position: "below" });
	assert.deepEqual(evaluatePrice("above", 100, "down", range(105, 99, 99)), { fired: "down", position: "below" });
	assert.equal(evaluatePrice("above", 100, "cross", range(105, 100, 103)).fired, "down");
	assert.equal(evaluatePrice("below", 100, "cross", range(99.9, 95, 99)).fired, null);
});

test("preço: já além do alvo não dispara até voltar e passar de novo", () => {
	assert.deepEqual(evaluatePrice("above", 100, "up", range(120, 110, 115)), { fired: null, position: "above" });
	assert.deepEqual(evaluatePrice("above", 100, "up", range(101, 90, 95)), { fired: null, position: "below" });
	assert.equal(evaluatePrice("below", 100, "up", range(102, 95, 101)).fired, "up");
});

test("preço: pavio que passa e volta na mesma leitura conta nos dois sentidos; só encostar, não", () => {
	assert.equal(evaluatePrice("below", 100, "down", range(103, 95, 96)).fired, "down");
	assert.equal(evaluatePrice("below", 100, "down", range(100, 95, 96)).fired, null);
	assert.equal(evaluatePrice("above", 100, "up", range(105, 97, 104)).fired, "up");
});

test("preço: parado exatamente no alvo não fica disparando", () => {
	assert.equal(positionOf(100, 100), "at");
	assert.deepEqual(evaluatePrice("at", 100, "cross", range(100, 100, 100)), { fired: null, position: "at" });
	assert.deepEqual(evaluatePrice("at", 100, "cross", range(101, 100, 101)), { fired: null, position: "above" });
});

test("newRange: máxima antiga da mesma vela não conta de novo", () => {
	const prev = { time: 0, high: 110, low: 90, close: 100 };
	assert.deepEqual(newRange(null, { time: 0, high: 110, low: 90, close: 100 }), range(100, 100, 100));
	assert.deepEqual(newRange(prev, { time: 0, high: 110, low: 90, close: 102 }), range(102, 100, 102));
	assert.deepEqual(newRange(prev, { time: 0, high: 112, low: 90, close: 102 }), range(112, 100, 102));
	assert.deepEqual(newRange(prev, { time: 60_000, high: 105, low: 99, close: 101 }), range(105, 99, 101));
	assert.equal(newRange({ ...prev, time: 60_000 }, { time: 0, high: 1, low: 1, close: 1 }), null);
});

test("mergeCandle: leitura atrasada da mesma vela não encolhe máxima e mínima", () => {
	const prev = { time: 0, high: 110, low: 90, close: 100, closed: false };
	assert.deepEqual(mergeCandle(prev, { time: 0, high: 105, low: 95, close: 101 }, true), { time: 0, high: 110, low: 90, close: 101, closed: true });
	assert.equal(mergeCandle(prev, { time: 60_000, high: 105, low: 95, close: 101 }, false).high, 105);
});

test("isContiguous: vela seguinte só é contínua se a anterior fechou", () => {
	assert.equal(isContiguous({ time: 0, closed: true }, { time: 60_000 }), true);
	assert.equal(isContiguous({ time: 0, closed: false }, { time: 60_000 }), false);
	assert.equal(isContiguous({ time: 0, closed: true }, { time: 120_000 }), false);
	assert.equal(isContiguous({ time: 0, closed: false }, { time: 0 }), true);
});

const INFO = { BTCUSDT: {}, ETHUSDT: {}, ETHBTC: {} };
const bal = (asset, free) => ({ asset, free: String(free), locked: "0" });

test("symbolsToCheck: ordens que sumiram e pares das moedas cujo saldo mudou", () => {
	const prev = { open: [{ symbol: "ETHUSDT", orderId: 1 }, { symbol: "ETHUSDT", orderId: 2 }], balances: [bal("BTC", 1), bal("USDT", 100)] };
	assert.deepEqual(symbolsToCheck(prev, { ...prev, open: [prev.open[1]] }, INFO), ["ETHUSDT"]);
	assert.deepEqual(symbolsToCheck(prev, { open: prev.open, balances: [bal("BTC", 2), bal("USDT", 50)] }, INFO), ["BTCUSDT"]);
	assert.deepEqual(symbolsToCheck(prev, { open: prev.open, balances: [bal("BTC", 2), bal("USDT", 100)] }, INFO), []); // depósito
});

test("symbolsToCheck: limita os pares consultados de uma vez", () => {
	const open = Array.from({ length: 30 }, (_, i) => ({ symbol: `X${i}USDT`, orderId: i }));
	assert.equal(symbolsToCheck({ open, balances: [] }, { open: [], balances: [] }, {}).length, MAX_SYMBOLS);
});

test("isExecuted e matchesOrder", () => {
	assert.equal(isExecuted({ status: "FILLED", executedQty: "1" }), true);
	assert.equal(isExecuted({ status: "CANCELED", executedQty: "0.5" }), true);
	assert.equal(isExecuted({ status: "CANCELED", executedQty: "0" }), false);
	assert.equal(isExecuted({ status: "PARTIALLY_FILLED", executedQty: "0.5" }), false);
	const order = { side: "BUY", updateTime: 100 };
	assert.equal(matchesOrder({ asset: null, side: "any", since: 100 }, order, "BTC"), true);
	assert.equal(matchesOrder({ asset: "ETH", side: "any", since: 0 }, order, "BTC"), false);
	assert.equal(matchesOrder({ asset: "BTC", side: "SELL", since: 0 }, order, "BTC"), false);
	assert.equal(matchesOrder({ asset: "BTC", side: "BUY", since: 101 }, order, "BTC"), false); // executada antes do alerta
});

const PRICE = { kind: "price", asset: "BTC", direction: "down", target: 60000 };

test("parseAlertInput: padrões de cada tipo", () => {
	const p = parseAlertInput(PRICE);
	assert.equal(p.repeat, false);
	assert.equal(p.insistent, false);
	assert.equal(p.sound, "Reminder");
	assert.equal(describeAlert(p), "BTC/USDT cair até 60.000,00");
	const o = parseAlertInput({ kind: "order", asset: null });
	assert.equal(o.repeat, true);
	assert.equal(o.side, "any");
	assert.equal(describeAlert(o), "Ordem executada: todas as moedas, compra ou venda");
});

test("parseAlertInput: campo inválido é erro 400, nunca um valor trocado", () => {
	const bad = [
		null,
		{},
		{ ...PRICE, target: 0 },
		{ ...PRICE, target: "60000" },
		{ ...PRICE, target: NaN },
		{ ...PRICE, asset: null },
		{ ...PRICE, asset: "BTC&x=1" },
		{ ...PRICE, asset: ["BTC"] },
		{ ...PRICE, direction: "toString" },
		{ ...PRICE, cooldownMin: 0 },
		{ ...PRICE, repeat: "sim" },
		{ ...PRICE, sound: "C:\\x.wav" },
		{ ...PRICE, insistent: true, sound: "Reminder" }, // som curto não serve para o insistente
		{ kind: "order" }, // faltou dizer a moeda (ou null = todas)
		{ kind: "order", asset: "BTC", side: "buy" },
	];
	for (const body of bad) assert.throws(() => parseAlertInput(body), (e) => e.status === 400, JSON.stringify(body));
});

test("parseAlertInput: observação sem caracteres de controle e limitada", () => {
	assert.equal(parseAlertInput({ ...PRICE, note: " a\u0000\nb " }).note, "a b");
	assert.equal(parseAlertInput({ ...PRICE, note: "x".repeat(200) }).note.length, 80);
});

test("orderEventText: cheia, parcial encerrada e sem o total", () => {
	const market = { baseAsset: "BTC", quoteAsset: "USDT" };
	const order = { side: "BUY", status: "FILLED", executedQty: "0.5", cummulativeQuoteQty: "30000" };
	assert.deepEqual(orderEventText(order, market), { title: "Compra de BTC executada", text: "0,5 BTC a 60.000,00 = 30.000,00 USDT" });
	assert.equal(orderEventText({ ...order, side: "SELL", status: "CANCELED" }, market).title, "Venda de BTC executada em parte e encerrada");
	assert.equal(orderEventText({ ...order, cummulativeQuoteQty: "-1" }, market).text, "0,5 BTC");
});

test("buildToastXml: escapa textos e link; insistente repete; silenciado não toca", () => {
	const base = { lines: [`<b>"a" & 'b'`], url: "http://localhost:1/x?a=1&b=2", sound: "Reminder" };
	const short = buildToastXml(base);
	assert.ok(short.includes("<text>&lt;b&gt;&quot;a&quot; &amp; &apos;b&apos;</text>"));
	assert.ok(short.includes(`launch="http://localhost:1/x?a=1&amp;b=2"`));
	assert.ok(short.includes("Notification.Reminder") && !short.includes("loop="));
	const loud = buildToastXml({ ...base, sound: "Looping.Alarm", insistent: true });
	assert.ok(loud.includes(`scenario="alarm"`) && loud.includes(`loop="true"`));
	assert.ok(buildToastXml({ ...base, muted: true }).includes(`<audio silent="true"/>`));
});

test("openStore: grava e relê; arquivo ilegível é guardado e avisado", (t) => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "alertas-"));
	t.after(() => fs.rmSync(dir, { recursive: true }));
	const file = path.join(dir, "sub", "alerts.json");
	const store = openStore(file);
	assert.equal(store.problem, null);
	store.data.muted = true;
	store.save();
	assert.equal(openStore(file).data.muted, true);
	fs.writeFileSync(file, "{quebrado");
	const broken = openStore(file, 7);
	assert.match(broken.problem, /ilegível/);
	assert.deepEqual(broken.data.alerts, []);
	assert.equal(fs.readFileSync(`${file}.ilegivel-7`, "utf8"), "{quebrado");
});
