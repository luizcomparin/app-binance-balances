// Tempo real no server: cliente de streams (server/stream/streamClient.js), estado de mercado
// (server/stream/marketStore.js), velas (server/lib/klines.js) e pares da conversão (server/lib/priceConversion.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { diffStreams, reconnectDelay } from "../../server/stream/streamClient.js";
import {
	clearMarketStore,
	klineToRow,
	LIVE_FRESH_MS,
	liveCandle,
	overlayLivePrices,
	parseForceOrder,
	parseKline,
	parseMarkPrice,
	parseMiniTicker,
	setCandle,
	setTicker,
} from "../../server/stream/marketStore.js";
import { klineRowToPoint, mergeLivePoint } from "../../server/lib/klines.js";
import { getPriceInUSDT, isEarnAsset, priceSymbolsInUSDT } from "../../server/lib/priceConversion.js";

test("reconnectDelay: 1 s, 2 s, 4 s... até 30 s", () => {
	assert.deepEqual([0, 1, 2, 3, 4, 5, 10].map(reconnectDelay), [1000, 2000, 4000, 8000, 16000, 30000, 30000]);
});

test("diffStreams: o que assinar e o que cancelar", () => {
	const r = diffStreams(new Set(["a", "b"]), new Set(["b", "c"]));
	assert.deepEqual(r, { add: ["c"], remove: ["a"] });
});

test("parseMiniTicker: preço e abertura de 24 h; ignora outros eventos", () => {
	assert.deepEqual(parseMiniTicker({ e: "24hrMiniTicker", s: "BTCUSDT", c: "50000.5", o: "48000" }), {
		symbol: "BTCUSDT",
		price: 50000.5,
		open: 48000,
	});
	assert.equal(parseMiniTicker({ e: "kline" }), null);
	assert.equal(parseMiniTicker({ e: "24hrMiniTicker", s: "X", c: "0", o: "1" }), null);
});

const K = { t: 1000, T: 1999, i: "1h", o: "10", h: "12", l: "9", c: "11", v: "5", q: "55", n: 7, V: "2", Q: "22", x: false };

test("parseKline / klineToRow: vela do stream no formato de linha do REST", () => {
	assert.deepEqual(klineToRow(K), [1000, "10", "12", "9", "11", "5", 1999, "55", 7, "2", "22"]);
	const r = parseKline({ e: "kline", s: "BTCUSDT", k: { ...K, x: true } });
	assert.equal(r.symbol, "BTCUSDT");
	assert.equal(r.interval, "1h");
	assert.equal(r.closed, true);
	assert.equal(parseKline({ e: "24hrMiniTicker" }), null);
});

test("overlayLivePrices: o valor ao vivo vale se for mais novo que a foto, sem prazo; não altera o original", () => {
	clearMarketStore();
	setTicker({ symbol: "BTCUSDT", price: 51000, open: 49000 }, 2000);
	// moeda parada: último miniTicker há muito tempo, mas ainda mais novo que a foto REST → continua valendo
	setTicker({ symbol: "XYZUSDT", price: 3, open: 2 }, 1500);
	setTicker({ symbol: "ETHUSDT", price: 3000, open: 2900 }, 500); // mais velho que a foto
	const prices = { BTCUSDT: 50000, ETHUSDT: 2800, XYZUSDT: 1 };
	const opens = { BTCUSDT: 48000, ETHUSDT: 2700, XYZUSDT: 1 };
	const r = overlayLivePrices(prices, opens, 1000);
	assert.deepEqual(r.prices, { BTCUSDT: 51000, ETHUSDT: 2800, XYZUSDT: 3 });
	assert.deepEqual(r.openPrices, { BTCUSDT: 49000, ETHUSDT: 2700, XYZUSDT: 2 });
	assert.equal(prices.BTCUSDT, 50000);
});

test("liveCandle: só a vela recente do par + vela", () => {
	clearMarketStore();
	const now = 2_000_000;
	setCandle({ symbol: "BTCUSDT", interval: "1h", row: klineToRow(K), closed: false }, now - 500);
	assert.ok(liveCandle("BTCUSDT", "1h", now));
	assert.equal(liveCandle("BTCUSDT", "4h", now), null);
	assert.equal(liveCandle("BTCUSDT", "1h", now + LIVE_FRESH_MS), null);
});

test("klineRowToPoint: par normal, invertido (1/preço) e USDT/BRL", () => {
	const row = klineToRow(K);
	assert.deepEqual(klineRowToPoint(row), { time: 1000, open: 10, high: 12, low: 9, close: 11, volume: 55, buyVolume: 22 });
	const inv = klineRowToPoint(row, { inverted: true });
	assert.equal(inv.high, 1 / 9);
	assert.equal(inv.low, 1 / 12);
	assert.equal(inv.volume, 5);
	assert.equal(inv.buyVolume, 3);
	const brl = klineRowToPoint(row, { usdtQuoted: true });
	assert.equal(brl.close, 11);
	assert.equal(brl.volume, 5);
	assert.equal(brl.buyVolume, 2);
});

test("mergeLivePoint (server): substitui a última, acrescenta a seguinte, ignora a antiga", () => {
	const pts = [{ time: 1 }, { time: 2 }];
	assert.deepEqual(mergeLivePoint(pts, { time: 2, close: 9 }), [{ time: 1 }, { time: 2, close: 9 }]);
	assert.deepEqual(mergeLivePoint(pts, { time: 3 }), [{ time: 1 }, { time: 2 }, { time: 3 }]);
	assert.equal(mergeLivePoint(pts, { time: 1 }), null);
	assert.deepEqual(mergeLivePoint([], { time: 5 }), [{ time: 5 }]);
	// faltam velas no meio (2 → 5, com velas de 1): não encaixa
	assert.equal(mergeLivePoint(pts, { time: 5 }), null);
});

test("priceSymbolsInUSDT: os mesmos pares que getPriceInUSDT usa", () => {
	const prices = { BTCUSDT: 50000, USDTBRL: 5, XYZBTC: 0.001, LDBTC: 0, ETHUSDT: 3000 };
	assert.deepEqual(priceSymbolsInUSDT("BTC", prices), ["BTCUSDT"]);
	assert.deepEqual(priceSymbolsInUSDT("BRL", prices), ["USDTBRL"]);
	assert.deepEqual(priceSymbolsInUSDT("XYZ", prices), ["XYZBTC", "BTCUSDT"]);
	assert.deepEqual(priceSymbolsInUSDT("LDETH", prices), ["ETHUSDT"]);
	assert.deepEqual(priceSymbolsInUSDT("USDT", prices), []);
	assert.deepEqual(priceSymbolsInUSDT("NADA", prices), []);
	// mudar só esses pares muda o preço calculado
	assert.equal(getPriceInUSDT("XYZ", { ...prices, XYZBTC: 0.002 }), 100);
});

test("parseMarkPrice: mark price e funding previsto (taxa e hora da cobrança)", () => {
	const r = parseMarkPrice({ e: "markPriceUpdate", s: "BTCUSDT", p: "49902.8", r: "-0.00002157", T: 1796889600000 });
	assert.deepEqual(r, { symbol: "BTCUSDT", mark: 49902.8, funding: { r: -0.00002157, t: 1796889600000 } });
	assert.equal(parseMarkPrice({ e: "kline" }), null);
});

test("parseForceOrder: venda forçada = long liquidado; valor = preço médio × quantidade executada", () => {
	const d = { e: "forceOrder", E: 5, o: { s: "IOTXUSDT", S: "SELL", p: "0.0036", ap: "0.003631", q: "100", z: "100", T: 7 } };
	const r = parseForceOrder(d);
	assert.deepEqual({ ...r, usd: Math.round(r.usd * 1e6) / 1e6 }, { symbol: "IOTXUSDT", t: 7, side: "long", usd: 0.3631, price: 0.003631 });
	assert.equal(parseForceOrder({ ...d, o: { ...d.o, S: "BUY" } }).side, "short");
	assert.equal(parseForceOrder({ e: "forceOrder", o: { s: "X", S: "SELL", ap: "0", p: "0", z: "1" } }), null);
});

test("isEarnAsset: LD* do Simple Earn sim; LDO (moeda com par spot) não", () => {
	const symbolInfo = { LDOUSDT: { baseAsset: "LDO", quoteAsset: "USDT" }, BTCUSDT: { baseAsset: "BTC", quoteAsset: "USDT" } };
	assert.equal(isEarnAsset("LDBTC", symbolInfo), true);
	assert.equal(isEarnAsset("LDO", symbolInfo), false);
	assert.equal(isEarnAsset("BTC", symbolInfo), false);
	assert.equal(isEarnAsset("LD", symbolInfo), false);
});
