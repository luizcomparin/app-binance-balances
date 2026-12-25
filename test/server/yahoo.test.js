// Yahoo Finance: ids, janelas de busca e conversão das velas (server/lib/yahoo.js). As respostas abaixo são trechos
// reais do /v8/finance/chart, gravados em 24/12/2026.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
	aggregateDaily,
	chartErrorMessage,
	chartMeta,
	chartPath,
	chartToPoints,
	chartWindows,
	HISTORY_START,
	isYahooId,
	mergeSeries,
	pageOf,
	parseYahooId,
	YAHOO_INTERVALS,
	yahooId,
} from "../../server/lib/yahoo.js";

const quoteOf = (open, high, low, close, volume) => ({ quote: [{ open, high, low, close, volume }] });
const utc = (iso) => Date.parse(`${iso}Z`);

// PETR4.SA, 1wk: a última vela (quarta 21:05 UTC) é a "de agora", repetindo o fechamento da semana corrente
const PETR4_WEEKLY = {
	meta: { currency: "BRL", symbol: "PETR4.SA", instrumentType: "EQUITY", exchangeTimezoneName: "America/Sao_Paulo", gmtoffset: -10800, regularMarketPrice: 41.04 },
	timestamp: [1797217200, 1797822000, 1798059937],
	indicators: quoteOf(
		[39.99, 40.98, 40.26],
		[40.8, 41.7, 41.21],
		[38.73, 40.07, 40.07],
		[40.69, 41.04, 41.04],
		[345228300, 124468400, 60495300]
	),
};

// MSTR, 1mo: a vela de dezembro ainda não inclui o pregão de hoje (fechamento diferente): as duas se juntam
const MSTR_MONTHLY = {
	meta: { currency: "USD", symbol: "MSTR", exchangeTimezoneName: "America/New_York", gmtoffset: -18000, regularMarketPrice: 65.9 },
	timestamp: [1796101200, 1798135201],
	indicators: quoteOf([85.06, 63.835], [87.41, 66.325], [51.65, 62.51], [61.41, 65.9], [668094300, 34265664]),
};

test("parseYahooId / isYahooId / yahooId: só ids Y:<símbolo> válidos", () => {
	assert.equal(parseYahooId("Y:MSTR"), "MSTR");
	assert.equal(parseYahooId("Y:PETR4.SA"), "PETR4.SA");
	assert.equal(parseYahooId("Y:^GSPC"), "^GSPC");
	assert.equal(parseYahooId("Y:GC=F"), "GC=F");
	assert.equal(parseYahooId("Y:BRK-B"), "BRK-B");
	for (const bad of ["MSTR", "Y:", "Y:mstr", "Y:../x", "Y:A B", 'Y:"X"', "Y:ABCDEFGHIJKLMNOPQRSTU", "y:MSTR", null, 42]) {
		assert.equal(parseYahooId(bad), null, String(bad));
		assert.equal(isYahooId(bad), false, String(bad));
	}
	assert.equal(isYahooId("Y:MSTR"), true);
	assert.equal(yahooId(" petr4.sa "), "Y:PETR4.SA");
	assert.equal(yahooId("^bvsp"), "Y:^BVSP");
	assert.equal(yahooId("a/b"), null);
	assert.equal(yahooId(undefined), null);
});

test("YAHOO_INTERVALS: só as velas que o Yahoo dá prontas, com o nome dele", () => {
	assert.deepEqual(Object.keys(YAHOO_INTERVALS), ["1m", "5m", "15m", "30m", "1h", "4h", "1d", "1w", "1M"]);
	assert.equal(YAHOO_INTERVALS["1h"].yahoo, "60m");
	assert.equal(YAHOO_INTERVALS["1w"].yahoo, "1wk");
	assert.equal(YAHOO_INTERVALS["1M"].yahoo, "1mo");
});

test("chartWindows: histórico inteiro em 1d/1w/1M desde 1900 (antes de 1970); intraday dentro da retenção, em fatias no 1m", () => {
	const now = Date.UTC(2026, 11, 24, 18, 0, 0);
	const end = now / 1000;
	assert.deepEqual(chartWindows("1d", now), [{ period1: HISTORY_START, period2: end }]);
	assert.deepEqual(chartWindows("1M", now), [{ period1: HISTORY_START, period2: end }]);
	assert.equal(HISTORY_START, Date.UTC(1900, 0, 1) / 1000);
	assert.deepEqual(chartWindows("1h", now), [{ period1: end - 729 * 86400, period2: end }]);
	assert.deepEqual(chartWindows("15m", now), [{ period1: end - 59 * 86400, period2: end }]);

	const minute = chartWindows("1m", now);
	assert.equal(minute[0].period1, end - 29 * 86400);
	assert.equal(minute.at(-1).period2, end);
	for (const w of minute) assert.ok(w.period2 - w.period1 <= 7 * 86400);
	for (let i = 1; i < minute.length; i++) assert.equal(minute[i].period1, minute[i - 1].period2); // sem buraco
	assert.equal(chartWindows("2h", now), null);
	assert.equal(chartWindows("1s", now), null);
});

test("chartPath: símbolo codificado e nome do intervalo do Yahoo", () => {
	assert.equal(
		chartPath("^GSPC", "1h", { period1: 10, period2: 20 }),
		"/v8/finance/chart/%5EGSPC?interval=60m&period1=10&period2=20&includePrePost=false"
	);
	assert.match(chartPath("GC=F", "1d", { period1: 0, period2: 1 }), /^\/v8\/finance\/chart\/GC%3DF\?interval=1d&/);
});

test("chartToPoints: 1d começa às 00:00 UTC da data da bolsa; volume em dinheiro; sem buyVolume", () => {
	// MSTR em julho de 2024 (horário de verão, pregão às 13:30 UTC), já com o split 10:1 de agosto/2024 ajustado
	const result = {
		meta: { exchangeTimezoneName: "America/New_York", gmtoffset: -18000 },
		timestamp: [1720186200, 1720445400],
		indicators: quoteOf([121.55, 131.453], [129.917, 132.5], [120.232, 125.878], [128.172, 129.058], [15029000, 8736000]),
	};
	assert.deepEqual(chartToPoints(result, "1d"), [
		{ time: utc("2024-07-05T00:00"), open: 121.55, high: 129.917, low: 120.232, close: 128.172, volume: 15029000 * 128.172, buyVolume: null },
		{ time: utc("2024-07-08T00:00"), open: 131.453, high: 132.5, low: 125.878, close: 129.058, volume: 8736000 * 129.058, buyVolume: null },
	]);
});

test("chartToPoints: 1d em São Paulo e índice sem volume", () => {
	const result = {
		meta: { exchangeTimezoneName: "America/Sao_Paulo", gmtoffset: -10800 },
		timestamp: [1797944400, 1798030800],
		indicators: quoteOf([167337, 165946], [167337, 167098], [164592, 165299], [165945, 166987], [null, 0]),
	};
	const points = chartToPoints(result, "1d");
	assert.deepEqual(points.map((p) => p.time), [utc("2026-12-22T00:00"), utc("2026-12-23T00:00")]);
	assert.deepEqual(points.map((p) => p.volume), [0, 0]);
});

test("chartToPoints: vela 'de agora' do 1wk já incluída na semana corrente fica de fora", () => {
	const points = chartToPoints(PETR4_WEEKLY, "1w");
	assert.deepEqual(points.map((p) => p.time), [utc("2026-12-14T00:00"), utc("2026-12-21T00:00")]); // segundas
	const last = points.at(-1);
	assert.deepEqual([last.open, last.high, last.low, last.close], [40.98, 41.7, 40.07, 41.04]);
	assert.equal(last.volume, 124468400 * 41.04); // não soma o volume de hoje de novo
});

test("chartToPoints: vela 'de agora' do 1mo com o pregão de hoje é juntada à do mês", () => {
	const [dec] = chartToPoints(MSTR_MONTHLY, "1M");
	assert.equal(dec.time, utc("2026-12-01T00:00"));
	assert.deepEqual([dec.open, dec.high, dec.low, dec.close], [85.06, 87.41, 51.65, 65.9]);
	assert.equal(dec.volume, 668094300 * 61.41 + 34265664 * 65.9);
});

test("chartToPoints: 1wk no horário de verão (04:00 UTC) e de inverno (05:00 UTC) caem na mesma segunda", () => {
	const result = {
		meta: { exchangeTimezoneName: "America/New_York", gmtoffset: -18000 }, // deslocamento de hoje (inverno)
		timestamp: [Date.UTC(2026, 6, 6, 4) / 1000, Date.UTC(2026, 11, 21, 5) / 1000],
		indicators: quoteOf([1, 2], [1, 2], [1, 2], [1, 2], [0, 0]),
	};
	assert.deepEqual(chartToPoints(result, "1w").map((p) => p.time), [utc("2026-07-06T00:00"), utc("2026-12-21T00:00")]);
});

test("chartToPoints: linhas com null saem; a última em andamento sem fechamento usa o preço de agora", () => {
	const result = {
		meta: { exchangeTimezoneName: "America/New_York", gmtoffset: -18000, regularMarketPrice: 65.9 },
		timestamp: [1797949800, 1798036200, 1798122600],
		indicators: quoteOf([60, null, 63.835], [61, null, null], [59, null, null], [60.5, null, null], [100, null, 34265664]),
	};
	const points = chartToPoints(result, "1d");
	assert.equal(points.length, 2);
	assert.deepEqual(points[1], {
		time: utc("2026-12-24T00:00"),
		open: 63.835,
		high: 65.9,
		low: 63.835,
		close: 65.9,
		volume: 34265664 * 65.9,
		buyVolume: null,
	});
	// a do meio (só nulls) não vira vela; sem preço de agora, a última também sai
	assert.equal(chartToPoints({ ...result, meta: { exchangeTimezoneName: "America/New_York" } }, "1d").length, 1);
});

test("chartToPoints: intraday mantém o horário real, em ordem; resposta vazia = []", () => {
	const result = {
		meta: { exchangeTimezoneName: "America/New_York" },
		timestamp: [1798135200, 1798131600],
		indicators: quoteOf([2, 1], [2, 1], [2, 1], [2, 1], [10, 20]),
	};
	assert.deepEqual(chartToPoints(result, "1h").map((p) => p.time), [1798131600000, 1798135200000]);
	assert.deepEqual(chartToPoints({ meta: {}, indicators: { quote: [{}] } }, "1h"), []);
	assert.deepEqual(chartToPoints(null, "1d"), []);
});

// MSTR e ^GSPC em 24/12/2026 (pregão curto, das 14:30 às 18:00 UTC): o último trecho vem marcado às 18:00
test("chartToPoints: intraday, a vela marcada no fim do pregão de hoje volta para a vela da grade dela", () => {
	const meta = { exchangeTimezoneName: "America/New_York", currentTradingPeriod: { regular: { start: 1798122600, end: 1798135200 } } };
	const h4 = {
		meta,
		timestamp: [1798050600, 1798122600, 1798135200],
		indicators: quoteOf([60.79, 63.835, 65.68], [61.7099, 66.325, 66.16], [60.62, 62.51, 64.21], [61.375, 65.6642, 64.98], [7347849, 26553820, 0]),
	};
	const points = chartToPoints(h4, "4h");
	assert.deepEqual(points.map((p) => p.time), [1798050600000, 1798122600000]);
	assert.deepEqual(points[1], { time: 1798122600000, open: 63.835, high: 66.325, low: 62.51, close: 64.98, volume: 26553820 * 65.6642, buyVolume: null });
	// 1h: a vela das 17:30 veio vazia e o trecho dela, às 18:00
	const h1 = {
		meta,
		timestamp: [1798129800, 1798133400, 1798135200],
		indicators: quoteOf([7434.81, null, 7434.63], [7440, null, 7436], [7430, null, 7429], [7434.76, null, 7430.93], [187977918, null, 414425003]),
	};
	assert.deepEqual(chartToPoints({ ...h1, meta }, "1h").map((p) => p.time), [1798129800000, 1798133400000]);
	// sem o pregão no meta, a grade da vela anterior dá o mesmo resultado no 4h
	assert.deepEqual(chartToPoints({ ...h4, meta: { exchangeTimezoneName: "America/New_York" } }, "4h").map((p) => p.time), [1798050600000, 1798122600000]);
});

// USDBRL=X, 15m em 25/12/2026: com o mercado aberto, a última vela vem com o horário de agora (00:35:41)
test("chartToPoints: intraday, a vela 'de agora' fora da grade volta para a vela da grade dela", () => {
	const result = {
		meta: { exchangeTimezoneName: "Europe/London", currentTradingPeriod: { regular: { start: 1798156800, end: 1798243140 } } },
		timestamp: [1798157700, 1798158600, 1798158941],
		indicators: quoteOf([5.6487, 5.642, 5.642], [5.6487, 5.642, 5.642], [5.6487, 5.642, 5.642], [5.6487, 5.642, 5.642], [0, 0, 0]),
	};
	assert.deepEqual(chartToPoints(result, "15m").map((p) => p.time), [1798157700000, 1798158600000]);
	// na grade já (1m às 00:35 exato): fica onde está
	const onGrid = { ...result, timestamp: [1798158840, 1798158900] };
	assert.deepEqual(chartToPoints(onGrid, "1m").map((p) => p.time), [1798158840000, 1798158900000]);
});

test("aggregateDaily: diárias → semanas (segunda) e meses (dia 1), com volume somado", () => {
	const day = (iso, open, high, low, close, volume) => ({ time: utc(`${iso}T00:00`), open, high, low, close, volume, buyVolume: null });
	const daily = [
		day("2026-11-27", 10, 12, 9, 11, 100), // sexta
		day("2026-11-30", 11, 13, 10, 12, 200), // segunda (novembro)
		day("2026-12-01", 12, 15, 11, 14, 300), // terça (dezembro)
		day("2026-12-02", 14, 14, 8, 9, 400),
	];
	assert.deepEqual(aggregateDaily(daily, "1w"), [
		{ time: utc("2026-11-23T00:00"), open: 10, high: 12, low: 9, close: 11, volume: 100, buyVolume: null },
		{ time: utc("2026-11-30T00:00"), open: 11, high: 15, low: 8, close: 9, volume: 900, buyVolume: null },
	]);
	assert.deepEqual(aggregateDaily(daily, "1M"), [
		{ time: utc("2026-11-01T00:00"), open: 10, high: 13, low: 9, close: 12, volume: 300, buyVolume: null },
		{ time: utc("2026-12-01T00:00"), open: 12, high: 15, low: 8, close: 9, volume: 700, buyVolume: null },
	]);
	assert.equal(aggregateDaily(daily, "1d"), null);
	assert.deepEqual(aggregateDaily([], "1w"), []);
});

test("chartMeta: moeda, nome, tipo, fuso e pregão de hoje", () => {
	const meta = chartMeta({
		meta: {
			currency: "USD",
			symbol: "MSTR",
			instrumentType: "EQUITY",
			exchangeTimezoneName: "America/New_York",
			firstTradeDate: 897571800,
			regularMarketPrice: 65.9,
			chartPreviousClose: 77.55,
			longName: "Strategy Inc",
			shortName: "Strategy Inc",
			priceHint: 2,
			currentTradingPeriod: { regular: { start: 1798122600, end: 1798135200 } },
		},
	});
	assert.deepEqual(meta, {
		symbol: "MSTR",
		currency: "USD",
		name: "Strategy Inc",
		instrumentType: "EQUITY",
		timezone: "America/New_York",
		priceHint: 2,
		firstTradeMs: 897571800000,
		price: 65.9,
		previousClose: 77.55,
		session: { startMs: 1798122600000, endMs: 1798135200000 },
	});
	assert.equal(chartMeta({ meta: { symbol: "^BVSP", shortName: "IBOVESPA" } }).name, "IBOVESPA");
	assert.equal(chartMeta(null).session, null);
});

test("mergeSeries: une por instante, a série nova vence", () => {
	const a = [{ time: 1, close: 1 }, { time: 2, close: 2 }];
	const b = [{ time: 2, close: 20 }, { time: 3, close: 3 }];
	assert.deepEqual(mergeSeries(a, b), [{ time: 1, close: 1 }, { time: 2, close: 20 }, { time: 3, close: 3 }]);
	assert.deepEqual(mergeSeries(null, b), b);
});

test("pageOf: as mais recentes antes de `before`; página curta = começo do histórico", () => {
	const points = Array.from({ length: 10 }, (_, i) => ({ time: i * 100 }));
	assert.deepEqual(pageOf(points, { limit: 3 }).map((p) => p.time), [700, 800, 900]);
	assert.deepEqual(pageOf(points, { before: 500, limit: 3 }).map((p) => p.time), [200, 300, 400]);
	assert.deepEqual(pageOf(points, { before: 250, limit: 3 }).map((p) => p.time), [0, 100, 200]);
	assert.deepEqual(pageOf(points, { before: 0, limit: 3 }), []);
});

test("chartErrorMessage: descrição do chart.error", () => {
	assert.equal(
		chartErrorMessage({ chart: { result: null, error: { code: "Not Found", description: "No data found, symbol may be delisted" } } }),
		"No data found, symbol may be delisted"
	);
	assert.equal(chartErrorMessage({ chart: { result: [], error: null } }), null);
	assert.equal(chartErrorMessage(null), null);
});
