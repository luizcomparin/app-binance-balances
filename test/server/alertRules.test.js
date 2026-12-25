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
import { describeIndicator, indicatorStates, parseIndicatorCondition, scanIndicator } from "../../server/alerts/indicatorRule.js";
import { rsi } from "../../public/components/price-chart/chart/rsi.js";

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


const bars = (closes, volumes = []) => closes.map((close, i) => ({ time: i * 60_000, open: close, high: close, low: close, close, volume: volumes[i] ?? 1 }));

test("parseIndicatorCondition: padrões, limites e erros claros", () => {
	assert.deepEqual(parseIndicatorCondition({ indicator: "rsi", interval: "1h", direction: "above" }), { interval: "1h", indicator: "rsi", direction: "above", period: 14, level: 70 });
	assert.equal(parseIndicatorCondition({ indicator: "volume", interval: "4h", direction: "below" }).direction, "above"); // volume só sobe
	const bad = [
		{ indicator: "rsi", interval: "1m", direction: "above" },
		{ indicator: "rsi", interval: "1h", direction: "up" },
		{ indicator: "rsi", interval: "1h", direction: "above", level: 100 },
		{ indicator: "rsi", interval: "1h", direction: "above", period: 14.5 },
		{ indicator: "ma-cross", interval: "1d", direction: "above", fast: 200, slow: 50 },
		{ indicator: "price-ma", interval: "1d", direction: "above", maType: "WMA" },
		{ indicator: "constructor", interval: "1d", direction: "above" },
	];
	for (const b of bad) assert.throws(() => parseIndicatorCondition(b), (e) => e.status === 400, JSON.stringify(b));
	assert.equal(describeIndicator(parseIndicatorCondition({ indicator: "ma-cross", interval: "1d", direction: "above" })), "EMA 50 cruzar a EMA 200 para cima · Diário");
});

test("indicatorStates: mesmo valor do painel (RSI) e cada condição", () => {
	const points = bars([10, 11, 12, 11, 13, 14, 13, 15, 16, 15]);
	const c = parseIndicatorCondition({ indicator: "rsi", interval: "1h", direction: "above", period: 3, level: 60 });
	const states = indicatorStates(c, points);
	const r = rsi(points, 3);
	assert.equal(states[2], null); // aquecimento
	states.forEach((s, i) => s && assert.deepEqual(s, { on: r[i] > 60, value: r[i] }));

	const ma = indicatorStates(parseIndicatorCondition({ indicator: "price-ma", interval: "1h", direction: "below", maType: "SMA", period: 2 }), bars([10, 12, 11]));
	assert.deepEqual(ma.map((s) => s?.on ?? null), [null, false, true]);

	const vol = indicatorStates(parseIndicatorCondition({ indicator: "volume", interval: "1h", direction: "above", period: 2, factor: 2 }), bars([1, 1, 1, 1], [10, 10, 15, 25]));
	assert.deepEqual(vol.map((s) => s?.on ?? null), [null, null, false, true]); // a média é das velas anteriores
});

test("scanIndicator: dispara na passagem, uma vez por vela, e recupera velas fechadas", () => {
	const points = bars([1, 1, 1, 1]);
	const S = (...ons) => ons.map((on) => (on === null ? null : { on, value: 0 }));
	// já valia ao ligar: não dispara
	assert.deepEqual(scanIndicator({ on: true, checkedBar: null, lastBar: null }, points, S(null, true, true, true)).events, []);
	// passou a valer na vela em formação
	let r = scanIndicator({ on: false, checkedBar: 120_000, lastBar: null }, points, S(null, false, false, true));
	assert.deepEqual(r.events, [{ index: 3 }]);
	assert.equal(r.lastBar, 180_000);
	assert.equal(r.checkedBar, 120_000);
	// apagou e acendeu de novo na mesma vela: não repete
	r = scanIndicator({ ...r, on: false }, points, S(null, false, false, true));
	assert.deepEqual(r.events, []);
	// recuperação: passagens nas velas fechadas depois da última conferida
	r = scanIndicator({ on: false, checkedBar: 0, lastBar: null }, points, S(false, true, false, true), { catchUp: true });
	assert.deepEqual(r.events, [{ index: 1 }, { index: 3 }]);
	// sem catchUp, as fechadas não contam
	assert.deepEqual(scanIndicator({ on: false, checkedBar: 0, lastBar: null }, points, S(false, true, false, false)).events, []);
});

test("ativo do Yahoo: só alerta de preço, com a moeda dele no texto", () => {
	const p = parseAlertInput({ ...PRICE, asset: "Y:PETR4.SA" });
	assert.equal(p.asset, "Y:PETR4.SA");
	assert.equal(describeAlert({ ...p, market: { symbol: "Y:PETR4.SA", polled: true, quote: "BRL" } }), "PETR4.SA/BRL cair até 60.000,00");
	assert.equal(describeAlert(p), "PETR4.SA cair até 60.000,00"); // sem a moeda (não deveria acontecer)
	assert.throws(() => parseAlertInput({ kind: "order", asset: "Y:MSTR" }), /ordem executada só para moedas da Binance: MSTR/);
	assert.throws(() => parseAlertInput({ kind: "indicator", asset: "Y:MSTR", interval: "1h", indicator: "rsi", direction: "up", period: 14, level: 70 }), /indicador só para moedas da Binance/);
	for (const asset of ["Y:", "Y:mstr", "Y:../x", "Y:A B"]) assert.throws(() => parseAlertInput({ ...PRICE, asset }), /Moeda inválida/);
});
