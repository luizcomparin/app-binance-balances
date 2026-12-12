// Catálogo e cotações da lista de moedas do gráfico (server/lib/marketAssets.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { marketAssetRows, MAX_WATCH, parseWatch, quotesFor } from "../../server/lib/marketAssets.js";

const pair = (baseAsset, quoteAsset, status = "TRADING") => ({ baseAsset, quoteAsset, status });

test("parseWatch: só moedas válidas, sem repetição e com limite", () => {
	assert.deepEqual(parseWatch("sol,LTC,SOL,,a&b=1,BTC"), ["SOL", "LTC", "BTC"]);
	assert.deepEqual(parseWatch(undefined), []);
	assert.deepEqual(parseWatch(["SOL", "LTC"]), []); // ?watch=a&watch=b
	assert.equal(parseWatch(Array.from({ length: 80 }, (_, i) => `C${i}`).join(",")).length, MAX_WATCH);
});

test("quotesFor: USDT vem em BRL; moeda sem cotação fica de fora", () => {
	const q = quotesFor(["SOL", "USDT", "NADA", "NOVA"], { SOLUSDT: 110, USDTBRL: 5, NOVAUSDT: 2 }, { SOLUSDT: 100, USDTBRL: 5 });
	assert.equal(q.SOL.price, 110);
	assert.ok(Math.abs(q.SOL.change24hPct - 10) < 1e-9);
	assert.deepEqual(q.USDT, { price: 5, change24hPct: 0 });
	assert.deepEqual(q.NOVA, { price: 2, change24hPct: null });
	assert.ok(!("NADA" in q));
});

test("marketAssetRows: pares em USDT negociados + USDT/BRL, por volume em USDT", () => {
	const info = {
		SOLUSDT: pair("SOL", "USDT"),
		BTCUSDT: pair("BTC", "USDT"),
		ETHBTC: pair("ETH", "BTC"),
		LUNAUSDT: pair("LUNA", "USDT", "BREAK"),
		USDTBRL: pair("USDT", "BRL"),
		USDTTRY: pair("USDT", "TRY"),
		币安人生USDT: pair("币安人生", "USDT"),
		SEMPRECOUSDT: pair("SEMPRECO", "USDT"),
	};
	const prices = { SOLUSDT: 50, BTCUSDT: 1000, ETHBTC: 0.1, LUNAUSDT: 1, USDTBRL: 5, USDTTRY: 30, 币安人生USDT: 1 };
	const quoteVolumes = { SOLUSDT: 150, BTCUSDT: 900, USDTBRL: 1000 }; // USDT/BRL: 1000 reais = 200 USDT
	const rows = marketAssetRows(info, { prices, openPrices: prices, quoteVolumes });
	assert.deepEqual(rows.map((r) => [r.asset, r.price, r.volumeUSDT]), [["BTC", 1000, 900], ["USDT", 5, 200], ["SOL", 50, 150]]);
});
