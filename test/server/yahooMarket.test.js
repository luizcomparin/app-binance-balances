// Busca e cotações do Yahoo Finance para a aba Yahoo da lista de moedas (server/lib/yahoo.js e
// server/services/yahooMarket.js), com trechos reais de resposta (25/12/2026).
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { clearCache } from "../../server/lib/cache.js";
import { parseSearchTerm, parseYahooIds, searchPath, searchResults, sparkPath, sparkQuotes, tickerResult, MAX_QUOTE_IDS } from "../../server/lib/yahoo.js";
import { searchYahoo, yahooQuotes } from "../../server/services/yahooMarket.js";

beforeEach(() => clearCache());

// /v1/finance/search?q=bitcoin (resumido): cripto, ETF, ação sem nome longo e futuro
const SEARCH = {
	quotes: [
		{ exchange: "CCC", shortname: "Bitcoin USD", quoteType: "CRYPTOCURRENCY", symbol: "BTC-USD", exchDisp: "CCC" },
		{ exchange: "NMS", shortname: "iShares Bitcoin Trust ETF", longname: "iShares Bitcoin Trust ETF", quoteType: "ETF", symbol: "IBIT", exchDisp: "NASDAQ" },
		{ exchange: "TOR", quoteType: "EQUITY", symbol: "BTCC-B.TO", exchDisp: "Toronto" },
		{ exchange: "CME", shortname: "Bitcoin Futures,Dec-2026", quoteType: "FUTURE", symbol: "BTC=F", exchDisp: "Chicago Mercantile Exchange" },
		{ exchange: "OPR", shortname: "IBIT Jan 2027 50 call", quoteType: "OPTION", symbol: "IBIT270115C00050000" },
		{ quoteType: "ETF", symbol: "IBIT", longname: "repetido" },
		{ quoteType: "EQUITY", symbol: "<script>" },
		{ quoteType: "INDEX", symbol: "^bvsp", shortname: "IBOVESPA", exchDisp: "São Paulo" },
	],
};

// /v7/finance/spark (resumido): GC=F com chartPreviousClose igual ao preço; MSTR; câmbio sem variação no meta
const SPARK = {
	spark: {
		result: [
			{ symbol: "GC=F", response: [{ meta: { currency: "USD", regularMarketPrice: 3646.7, regularMarketChangePercent: 0.777, chartPreviousClose: 3646.7, shortName: "Gold Feb 27" } }] },
			{ symbol: "MSTR", response: [{ meta: { currency: "USD", regularMarketPrice: 65.9, regularMarketChangePercent: 7.312, chartPreviousClose: 61.41, longName: "Strategy Inc", shortName: "Strategy Inc" } }] },
			{ symbol: "USDBRL=X", response: [{ meta: { currency: "BRL", regularMarketPrice: 5.5, chartPreviousClose: 5 } }] },
			{ symbol: "RUIM", response: [{ meta: { currency: "USD", regularMarketPrice: null } }] },
		],
	},
};

test("parseSearchTerm: de 1 a 40 caracteres, sem espaços nas pontas", () => {
	assert.equal(parseSearchTerm("  petrobras "), "petrobras");
	assert.equal(parseSearchTerm("a".repeat(40)), "a".repeat(40));
	for (const q of [undefined, "", "   ", "a".repeat(41), ["MSTR"]]) assert.equal(parseSearchTerm(q), null);
	assert.equal(searchPath("^gspc & co"), "/v1/finance/search?q=%5Egspc%20%26%20co&quotesCount=20&newsCount=0&listsCount=0");
});

test("searchResults: só ações, ETFs, índices, futuros, câmbio e fundos; sem cripto, opção, repetido ou símbolo inválido", () => {
	assert.deepEqual(searchResults(SEARCH), [
		{ id: "Y:IBIT", symbol: "IBIT", name: "iShares Bitcoin Trust ETF", type: "ETF", exchange: "NASDAQ" },
		{ id: "Y:BTCC-B.TO", symbol: "BTCC-B.TO", name: null, type: "EQUITY", exchange: "Toronto" },
		{ id: "Y:BTC=F", symbol: "BTC=F", name: "Bitcoin Futures,Dec-2026", type: "FUTURE", exchange: "Chicago Mercantile Exchange" },
		{ id: "Y:^BVSP", symbol: "^BVSP", name: "IBOVESPA", type: "INDEX", exchange: "São Paulo" },
	]);
	assert.equal(searchResults(SEARCH, 2).length, 2);
	for (const body of [null, {}, { quotes: "x" }]) assert.deepEqual(searchResults(body), []);
});

test("parseYahooIds: ids Y:<símbolo> válidos, sem repetir; qualquer inválido ou mais de 50 → null", () => {
	assert.deepEqual(parseYahooIds("Y:MSTR, y:petr4.sa,Y:MSTR,,Y:^GSPC"), ["Y:MSTR", "Y:PETR4.SA", "Y:^GSPC"]);
	assert.deepEqual(parseYahooIds(""), []);
	assert.deepEqual(parseYahooIds(undefined), []);
	assert.equal(parseYahooIds("Y:MSTR,BTC"), null);
	assert.equal(parseYahooIds("Y:../x"), null);
	const many = Array.from({ length: MAX_QUOTE_IDS + 1 }, (_, i) => `Y:A${i}`).join(",");
	assert.equal(parseYahooIds(many), null);
	assert.equal(parseYahooIds(many.split(",").slice(0, MAX_QUOTE_IDS).join(",")).length, MAX_QUOTE_IDS);
});

test("sparkQuotes: preço, variação do pregão (ou sobre o fechamento anterior), moeda e nome", () => {
	assert.equal(sparkPath(["GC=F", "^GSPC"]), "/v7/finance/spark?symbols=GC%3DF,%5EGSPC&range=1d&interval=1d");
	const q = sparkQuotes(SPARK);
	assert.deepEqual(Object.keys(q), ["Y:GC=F", "Y:MSTR", "Y:USDBRL=X"]);
	assert.deepEqual(q["Y:GC=F"], { price: 3646.7, change24hPct: 0.777, currency: "USD", name: "Gold Feb 27" });
	assert.deepEqual(q["Y:MSTR"], { price: 65.9, change24hPct: 7.312, currency: "USD", name: "Strategy Inc" });
	assert.ok(Math.abs(q["Y:USDBRL=X"].change24hPct - 10) < 1e-9);
	assert.equal(q["Y:USDBRL=X"].currency, "BRL");
	assert.deepEqual(sparkQuotes({ spark: { result: null, error: { description: "x" } } }), {});
});

test("tickerResult: o ticker digitado, pelo spark; inexistente ou cripto → null", () => {
	const fx = { spark: { result: [{ symbol: "USDBRL=X", response: [{ meta: { regularMarketPrice: 5.64, instrumentType: "CURRENCY", longName: "USD/BRL", fullExchangeName: "CCY" } }] }] } };
	assert.deepEqual(tickerResult(fx, "Y:USDBRL=X"), { id: "Y:USDBRL=X", symbol: "USDBRL=X", name: "USD/BRL", type: "CURRENCY", exchange: "CCY" });
	assert.equal(tickerResult(fx, "Y:EURUSD=X"), null);
	const btc = { spark: { result: [{ symbol: "BTC-USD", response: [{ meta: { regularMarketPrice: 87000, instrumentType: "CRYPTOCURRENCY" } }] }] } };
	assert.equal(tickerResult(btc, "Y:BTC-USD"), null);
	assert.equal(tickerResult({ spark: { result: null } }, "Y:X"), null);
});

test("searchYahoo: ticker que a busca não acha entra em primeiro, conferido no spark; sem spark válido, só a busca", async () => {
	const get = async (path) => {
		if (path.startsWith("/v1/")) return { quotes: [{ symbol: "BRL=X", quoteType: "CURRENCY", shortname: "USD/BRL" }] };
		if (path.includes("USDBRL")) return { spark: { result: [{ symbol: "USDBRL=X", response: [{ meta: { regularMarketPrice: 5.64, instrumentType: "CURRENCY", shortName: "USD/BRL" } }] }] } };
		throw new Error("Ativo não encontrado no Yahoo Finance");
	};
	assert.deepEqual((await searchYahoo("usdbrl=x", { get })).results.map((r) => r.id), ["Y:USDBRL=X", "Y:BRL=X"]);
	assert.deepEqual((await searchYahoo("NADA1", { get })).results.map((r) => r.id), ["Y:BRL=X"]);
	assert.deepEqual((await searchYahoo("dolar real", { get })).results.map((r) => r.id), ["Y:BRL=X"]); // não é ticker: sem spark
});

test("searchYahoo: termo inválido recusado; resultado em cache por termo, sem diferenciar maiúsculas", async () => {
	const calls = [];
	const get = async (path) => (calls.push(path), SEARCH);
	await assert.rejects(searchYahoo(" ", { get }), /Termo de busca inválido/);
	const a = await searchYahoo("Bitcoin", { get });
	const b = await searchYahoo("bitcoin ", { get });
	assert.equal(calls.length, 2); // a busca e a conferência do ticker "BITCOIN" (não achado: fica fora)
	assert.deepEqual(a, b);
	assert.equal(a.results[0].id, "Y:IBIT");
});

test("yahooQuotes: grupos de até 20 símbolos por requisição, juntados numa resposta", async () => {
	const calls = [];
	const get = async (path) => {
		const symbols = new URL(path, "https://x").searchParams.get("symbols").split(",");
		calls.push(symbols.length);
		return { spark: { result: symbols.map((symbol) => ({ symbol, response: [{ meta: { currency: "USD", regularMarketPrice: 10, regularMarketChangePercent: 1 } }] })) } };
	};
	const ids = Array.from({ length: 45 }, (_, i) => `Y:S${i}`);
	const { quotes } = await yahooQuotes(ids, { get });
	assert.deepEqual(calls, [20, 20, 5]);
	assert.equal(Object.keys(quotes).length, 45);
	await yahooQuotes(ids, { get }); // 60 s de cache
	assert.equal(calls.length, 3);
});
