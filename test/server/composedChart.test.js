// Velas montadas pelo app: grade (public/components/price-chart/candleGrid.js), contas da página que dependem dela e
// a página de velas do server (buildComposedChart em server/services/priceChart.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { baseInterval, COMPOSED_INTERVALS, composeCandles, gridEnd, gridStart, monthsOf } from "../../public/components/price-chart/candleGrid.js";
import { candleCloseMs } from "../../public/components/price-chart/chart/axis.js";
import { alignToHigherTimeframe } from "../../public/components/price-chart/chart/fixedIntervalMa.js";
import { measureLines } from "../../public/components/price-chart/chart/measureTool.js";
import { durationText, futureTimes } from "../../public/components/price-chart/maProjection.js";
import { visibleCount } from "../../public/components/price-chart/replay.js";
import { mergeLivePoint } from "../../public/components/price-chart/liveCandle.js";
import { INTERVAL_MS } from "../../public/components/price-chart/timeframe.js";
import { nearestYahooInterval, yahooChange } from "../../public/components/price-chart/yahooAsset.js";
import { buildComposedChart, CHART_INTERVALS } from "../../server/services/priceChart.js";

const at = (day) => Date.parse(`${day}T00:00:00Z`);
const WEEK = 7 * 86400_000;
const candle = (time, open, high, low, close, volume = 1, buyVolume = 0.5) => ({ time, open, high, low, close, volume, buyVolume });

test("baseInterval e monthsOf: 3m (minutos) não é 3M (meses)", () => {
	assert.equal(baseInterval("3w"), "1w");
	assert.equal(baseInterval("12M"), "1M");
	assert.equal(baseInterval("4h"), "4h");
	assert.equal(monthsOf("3M"), 3);
	assert.equal(monthsOf("3m"), 0);
	for (const i of Object.keys(COMPOSED_INTERVALS)) assert.ok(CHART_INTERVALS.has(i) && INTERVAL_MS[i], i);
});

test("grade de meses: grupos contados de janeiro, na virada do ano e antes de 1970", () => {
	const dec = at("2026-12-28");
	assert.equal(gridStart(dec, "2M"), at("2026-11-01"));
	assert.equal(gridStart(dec, "3M"), at("2026-10-01"));
	assert.equal(gridStart(dec, "6M"), at("2026-07-01"));
	assert.equal(gridStart(dec, "12M"), at("2026-01-01"));
	for (const i of ["1M", "2M", "3M", "6M", "12M"]) assert.equal(gridEnd(dec, i), at("2027-01-01"), i);
	assert.equal(gridStart(at("1927-12-30"), "3M"), at("1927-10-01"));
	assert.equal(gridStart(at("1969-12-31"), "12M"), at("1969-01-01"));
});

test("grade de semanas: abre na segunda, sem buracos, com 2 e 3 semanas", () => {
	for (const [i, n] of [["1w", 1], ["2w", 2], ["3w", 3]]) {
		for (const t of [at("1927-12-30"), at("2026-12-28"), at("2026-12-28") + 5 * WEEK + 1]) {
			const start = gridStart(t, i);
			assert.equal(new Date(start).getUTCDay(), 1, i);
			assert.equal(gridEnd(t, i) - start, n * WEEK, i);
			assert.ok(start <= t && t < gridEnd(t, i), i);
			assert.equal(gridStart(gridEnd(t, i), i), gridEnd(t, i), "o fim é o começo da seguinte");
		}
	}
	assert.equal(gridStart(at("2026-12-28"), "4h"), null);
});

test("composeCandles: abertura da primeira, extremos, fechamento da última e volumes somados", () => {
	const months = [candle(at("2026-08-01"), 10, 12, 9, 11), candle(at("2026-09-01"), 11, 20, 10, 15), candle(at("2026-10-01"), 15, 16, 5, 8)];
	const copy = structuredClone(months);
	assert.deepEqual(composeCandles(months, "3M"), [
		candle(at("2026-07-01"), 10, 20, 9, 15, 2, 1), // listada em agosto: o grupo abre em julho
		candle(at("2026-10-01"), 15, 16, 5, 8),
	]);
	assert.deepEqual(months, copy, "não altera as velas base");
	assert.equal(composeCandles([{ ...months[0], buyVolume: null }, months[1]], "3M")[0].buyVolume, null);
	assert.deepEqual(composeCandles([], "2w"), []);
});

test("buildComposedChart: lê todas as páginas da base, corta por before/limit e mantém os dados do ativo", async () => {
	const all = Array.from({ length: 2300 }, (_, i) => candle(at("1980-01-07") + i * WEEK, i, i + 1, i - 1, i));
	const calls = [];
	const loadBase = async (before) => {
		calls.push(before);
		return { asset: "X", quote: "USD", interval: "1w", points: all.filter((p) => before === null || p.time < before).slice(-1000) };
	};
	const full = await buildComposedChart(loadBase, "2w");
	assert.equal(calls.length, 3);
	assert.equal(full.interval, "2w");
	assert.equal(full.quote, "USD");
	assert.equal(full.points.length, 1000);
	const older = await buildComposedChart(loadBase, "2w", { before: full.points[0].time });
	assert.deepEqual([...older.points, ...full.points], composeCandles(all, "2w"), "as páginas emendam sem repetir nem faltar");
	assert.ok(older.points.length < 1000, "página incompleta = começo do histórico");
	assert.deepEqual((await buildComposedChart(loadBase, "2w", { limit: 1 })).points, full.points.slice(-1));
});

test("contas da página: contagem regressiva, datas futuras, régua, projetor e replay", () => {
	assert.equal(candleCloseMs(at("2026-12-28"), "3M"), at("2027-01-01"));
	assert.equal(candleCloseMs(at("2026-12-28"), "2w"), gridEnd(at("2026-12-28"), "2w"));
	assert.deepEqual(futureTimes(at("2026-10-01"), "3M", 2), [at("2027-01-01"), at("2027-04-01")]);
	assert.equal(futureTimes(at("2026-12-21"), "3w", 1)[0], at("2027-01-11"));
	const pts = [candle(at("2026-07-01"), 1, 1, 1, 1), candle(at("2026-10-01"), 2, 2, 2, 2)];
	assert.equal(measureLines(pts, 0, 1, 1, 2, "3M").lines[1], "1 barra, 3 meses");
	assert.equal(durationText(2, "6M"), "2 velas (~12 meses)");
	assert.equal(durationText(3, "12M"), "3 velas (~3 anos)");
	assert.equal(visibleCount(pts, at("2026-12-31"), "3M"), 1, "o trimestre aberto não aparece");
	assert.equal(visibleCount(pts, at("2027-01-01"), "3M"), 2);
});

test("média mensal fixa num gráfico trimestral: cada vela pega o último mês dela", () => {
	const months = ["2026-07-01", "2026-08-01", "2026-09-01", "2026-10-01"].map((d) => ({ time: at(d) }));
	assert.deepEqual(alignToHigherTimeframe([{ time: at("2026-07-01") }, { time: at("2026-10-01") }], months, "3M", "1M"), [2, 3]);
});

test("vela ao vivo: a virada do grupo entra no fim, sem ser tomada por buraco", () => {
	for (const i of Object.keys(COMPOSED_INTERVALS)) {
		let t = gridStart(at("2023-12-28"), i);
		for (let n = 0; n < 12; n++, t = gridEnd(t, i)) {
			assert.equal(mergeLivePoint([{ time: t }], { time: gridEnd(t, i) }, INTERVAL_MS[i]).length, 2, i);
			assert.equal(mergeLivePoint([{ time: t }], { time: gridEnd(gridEnd(t, i), i) }, INTERVAL_MS[i]), "gap", i);
		}
	}
});

test("Yahoo: as montadas existem e a variação usa a vela anterior", () => {
	assert.equal(nearestYahooInterval("2w"), "2w");
	assert.equal(nearestYahooInterval("3d"), "1w", "as montadas não mudam a escolha das outras");
	assert.deepEqual(yahooChange([{ time: 0, close: 100 }, { time: 1, close: 110 }], "12M").label, "no ano");
});
