// Velas de ativo do Yahoo na rota do gráfico (server/services/yahooChart.js): série inteira + cauda em cache,
// cortada em páginas com `before`. O Yahoo é trocado por um gerador de velas sintéticas.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { clearCache } from "../../server/lib/cache.js";
import { buildYahooChart, isYahooInterval, joinTail, yahooRecentCandles } from "../../server/services/yahooChart.js";

const NOW = Date.parse("2026-12-24T19:00:00Z");
const FIRST_DAY = Date.parse("2020-01-02T14:30:00Z") / 1000; // primeiro pregão do ativo sintético
const DAY = 86400;
const STEP = { "1d": DAY, "60m": 3600, "1m": 60 };

// Gera a resposta do /v8/finance/chart: velas nos dias úteis, das 14:30 às 21:00 UTC (no 1d, às 14:30). `closeOf`
// dá o fechamento de cada vela (padrão: 100); `calls` registra os caminhos pedidos.
function fakeYahoo({ closeOf = () => 100 } = {}) {
	const calls = [];
	const get = async (path) => {
		calls.push(path);
		const q = new URL(path, "https://x");
		const interval = q.searchParams.get("interval");
		const p1 = Math.max(Number(q.searchParams.get("period1")), FIRST_DAY - (14 * 3600 + 1800));
		const p2 = Number(q.searchParams.get("period2"));
		const timestamp = [];
		// intervalo que o gerador não conhece (1wk, 1mo): série vazia
		for (let day = Math.floor(p1 / DAY) * DAY; STEP[interval] && day <= p2; day += DAY) {
			const weekday = new Date(day * 1000).getUTCDay();
			if (weekday === 0 || weekday === 6) continue;
			const open = day + 14 * 3600 + 1800;
			const end = interval === "1d" ? open + 1 : day + 21 * 3600;
			for (let t = open; t < end; t += STEP[interval]) if (t >= p1 && t <= p2) timestamp.push(t);
		}
		const close = timestamp.map((t) => closeOf(t, interval));
		return {
			chart: {
				result: [
					{
						meta: { symbol: "MSTR", currency: "USD", instrumentType: "EQUITY", exchangeTimezoneName: "America/New_York", gmtoffset: -18000, priceHint: 2, longName: "Strategy Inc" },
						timestamp,
						indicators: { quote: [{ open: close, high: close, low: close, close, volume: timestamp.map(() => 10) }] },
					},
				],
				error: null,
			},
		};
	};
	return { get, calls };
}

const deps = (fake) => ({ get: fake.get, now: () => NOW });

beforeEach(() => clearCache());

test("buildYahooChart 1d: página no formato do gráfico, com moeda e dados do ativo; o resto vem do cache", async () => {
	const fake = fakeYahoo();
	const page = await buildYahooChart("Y:MSTR", { interval: "1d", limit: 1000 }, deps(fake));
	assert.equal(page.asset, "Y:MSTR");
	assert.equal(page.symbol, "MSTR");
	assert.equal(page.source, "yahoo");
	assert.equal(page.quote, "USD");
	assert.equal(page.name, "Strategy Inc");
	assert.equal(page.instrumentType, "EQUITY");
	assert.equal(page.timezone, "America/New_York");
	assert.equal(page.priceHint, 2);
	assert.equal(page.interval, "1d");
	assert.equal(page.points.length, 1000);
	assert.equal(page.points.at(-1).time, Date.parse("2026-12-24T00:00:00Z"));
	assert.deepEqual(Object.keys(page.points[0]), ["time", "open", "high", "low", "close", "volume", "buyVolume"]);
	assert.equal(fake.calls.length, 2); // histórico + cauda
	assert.match(fake.calls.find((c) => c.includes("period1=-2208988800")), /interval=1d/);

	await buildYahooChart("Y:MSTR", { interval: "1d", limit: 1000, before: page.points[0].time }, deps(fake));
	assert.equal(fake.calls.length, 2);
});

test("buildYahooChart: paginar com `before` percorre a série inteira, e a última página vem curta", async () => {
	const fake = fakeYahoo();
	const seen = [];
	let before = null;
	for (let i = 0; i < 10; i++) {
		const { points } = await buildYahooChart("Y:MSTR", { interval: "1d", limit: 1000, before }, deps(fake));
		seen.unshift(...points);
		if (points.length < 1000) break;
		before = points[0].time;
	}
	assert.equal(seen[0].time, Date.parse("2020-01-02T00:00:00Z"));
	assert.equal(seen.at(-1).time, Date.parse("2026-12-24T00:00:00Z"));
	assert.equal(new Set(seen.map((p) => p.time)).size, seen.length); // sem repetidas entre páginas
	assert.ok(seen.length > 1000 && seen.length % 1000 !== 0);
	const empty = await buildYahooChart("Y:MSTR", { interval: "1d", limit: 1000, before: seen[0].time }, deps(fake));
	assert.deepEqual(empty.points, []);
});

test("buildYahooChart: a cauda (60 s) vence o histórico (1 h) nas velas recentes", async () => {
	let version = 1;
	const fake = fakeYahoo({ closeOf: () => version });
	await buildYahooChart("Y:MSTR", { interval: "1d", limit: 5 }, deps(fake));
	version = 2; // o preço mudou; só a cauda é buscada de novo depois de 60 s
	const later = { get: fake.get, now: () => NOW + 61 * 1000 };
	const realNow = Date.now;
	Date.now = () => realNow() + 61 * 1000; // o cache conta o tempo pelo relógio
	try {
		const page = await buildYahooChart("Y:MSTR", { interval: "1d", limit: 300 }, later);
		assert.equal(fake.calls.length, 3);
		assert.equal(page.points.at(-1).close, 2);
		assert.equal(page.points[0].close, 1); // mais de 70 dias atrás: do histórico
	} finally {
		Date.now = realNow;
	}
});

test("buildYahooChart 1w: semana corrente montada das diárias da cauda; as anteriores do histórico", async () => {
	const fake = fakeYahoo({ closeOf: (t, interval) => (interval === "1d" ? t : -1) });
	// o gerador não tem 1wk: o histórico vem vazio e a cauda (diárias) dá as semanas recentes
	const page = await buildYahooChart("Y:MSTR", { interval: "1w", limit: 3 }, deps(fake));
	assert.deepEqual(page.points.map((p) => p.time), ["2026-12-07", "2026-12-14", "2026-12-21"].map((d) => Date.parse(`${d}T00:00:00Z`)));
	const week = page.points.at(-1);
	assert.equal(week.open, Date.parse("2026-12-21T14:30:00Z") / 1000);
	assert.equal(week.close, Date.parse("2026-12-24T14:30:00Z") / 1000);
	assert.equal(week.volume, 4 * 10 * week.close - 10 * (3 * DAY + 2 * DAY + DAY)); // 4 pregões: Σ ações × fechamento
});

test("joinTail: em 1w/1M, só substitui a partir do período corrente e descarta a primeira montada", () => {
	const day = (iso, close) => ({ time: Date.parse(`${iso}T00:00:00Z`), open: close, high: close, low: close, close, volume: 1, buyVolume: null });
	const history = [day("2026-11-01", 50), day("2026-12-01", 60)]; // meses do Yahoo
	const tail = [day("2026-10-20", 1), day("2026-11-03", 2), day("2026-12-01", 3), day("2026-12-24", 4)];
	const joined = joinTail(history, tail, "1M");
	assert.deepEqual(joined.map((p) => p.close), [50, 4]); // outubro (incompleto) fora; novembro fica o do Yahoo
	assert.equal(joined[1].open, 3);
	// 1d: a cauda vence direto
	assert.deepEqual(joinTail([day("2026-12-23", 1), day("2026-12-24", 1)], [day("2026-12-24", 9)], "1d").map((p) => p.close), [1, 9]);
});

test("buildYahooChart 1m: histórico em 5 janelas de até 7 dias; cauda de 5 dias", async () => {
	const fake = fakeYahoo();
	const page = await buildYahooChart("Y:MSTR", { interval: "1m", limit: 1000 }, deps(fake));
	assert.equal(page.points.length, 1000);
	assert.equal(page.points.at(-1).time, Date.parse("2026-12-24T19:00:00Z"));
	const history = fake.calls.filter((c) => !c.includes(`period1=${NOW / 1000 - 5 * DAY}&`));
	assert.equal(history.length, 5);
	assert.equal(fake.calls.length, 6);
});

test("buildYahooChart: vela fora do Yahoo e id inválido dão erro, sem chamar o Yahoo", async () => {
	const fake = fakeYahoo();
	assert.equal(isYahooInterval("1h"), true);
	assert.equal(isYahooInterval("2h"), false);
	assert.equal(isYahooInterval("toString"), false);
	await assert.rejects(buildYahooChart("Y:MSTR", { interval: "2h" }, deps(fake)), /Tamanho de vela indisponível/);
	await assert.rejects(buildYahooChart("MSTR", { interval: "1d" }, deps(fake)), /inválido/);
	assert.equal(fake.calls.length, 0);
});

test("buildYahooChart: erro do Yahoo chega a quem chamou e não fica em cache", async () => {
	let fail = true;
	const fake = fakeYahoo();
	const get = async (path) => {
		if (fail) throw new Error("Yahoo Finance indisponível: sem resposta em 15 s");
		return fake.get(path);
	};
	await assert.rejects(buildYahooChart("Y:MSTR", { interval: "1h", limit: 10 }, { get, now: () => NOW }), /Yahoo Finance indisponível/);
	fail = false;
	const page = await buildYahooChart("Y:MSTR", { interval: "1h", limit: 10 }, { get, now: () => NOW });
	assert.equal(page.points.length, 10);
});

test("yahooRecentCandles (alertas): só a cauda de 1 min, no mesmo cache do gráfico; sem vela diária", async () => {
	const fake = fakeYahoo();
	const { points, meta } = await yahooRecentCandles("Y:MSTR", "1m", deps(fake));
	assert.equal(fake.calls.length, 1);
	assert.match(fake.calls[0], /interval=1m/);
	assert.equal(meta.currency, "USD");
	assert.ok(points.length > 0 && points.at(-1).time <= NOW);
	await buildYahooChart("Y:MSTR", { interval: "1m", limit: 1000 }, deps(fake));
	assert.equal(fake.calls.length, 1 + 5); // só as 5 janelas do histórico: a cauda veio do cache
	await assert.rejects(yahooRecentCandles("Y:MSTR", "1d", deps(fake)), /indisponível/);
	await assert.rejects(yahooRecentCandles("MSTR", "1m", deps(fake)), /inválido/);
});
