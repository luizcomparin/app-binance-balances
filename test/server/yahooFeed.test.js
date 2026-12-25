// Preço dos alertas de um ativo do Yahoo Finance (server/alerts/yahooFeed.js), com o Yahoo e o relógio falsos.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createYahooFeed } from "../../server/alerts/yahooFeed.js";

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
const NOW = Date.parse("2026-12-28T15:00:00Z");
const OPEN = { startMs: Date.parse("2026-12-28T14:30:00Z"), endMs: Date.parse("2026-12-28T21:00:00Z") };
const bar = (time, close = 100) => ({ time, open: close, high: close, low: close, close, volume: 1, buyVolume: null });

function setup({ session = OPEN, points = [bar(NOW - 2 * MIN), bar(NOW - MIN), bar(NOW)] } = {}) {
	const s = { clock: NOW, recentCalls: 0, pages: [], points, session };
	s.feed = createYahooFeed({
		recent: async () => {
			s.recentCalls++;
			return { points: s.points, meta: { currency: "USD", session: s.session } };
		},
		// série inteira de 1 min (velas a cada minuto nos últimos 10 dias), cortada como o pageOf
		page: async (id, before) => {
			s.pages.push(before);
			const all = Array.from({ length: 10 * 24 * 60 }, (_, i) => bar(NOW - i * MIN)).reverse();
			const upTo = before === null ? all : all.filter((p) => p.time < before);
			return { points: upTo.slice(-1000), session: s.session };
		},
		now: () => s.clock,
	});
	return s;
}

test("resolveMarket: mercado sem stream, com a moeda; recusa id inválido e ativo sem velas", async () => {
	const s = setup();
	assert.deepEqual(await s.feed.resolveMarket("Y:MSTR"), { symbol: "Y:MSTR", polled: true, quote: "USD" });
	await assert.rejects(s.feed.resolveMarket("MSTR"), /inválido/);
	s.points = [];
	await assert.rejects(s.feed.resolveMarket("Y:MSTR"), /não tem velas recentes de MSTR/);
});

test("fetchCandles: as recentes desde `from` (inclusive), ou só as 2 últimas", async () => {
	const s = setup();
	const market = { symbol: "Y:MSTR", polled: true };
	assert.deepEqual((await s.feed.fetchCandles(market, null)).map((p) => p.time), [NOW - MIN, NOW]);
	assert.deepEqual((await s.feed.fetchCandles(market, NOW - MIN)).map((p) => p.time), [NOW - MIN, NOW]);
	assert.equal(s.pages.length, 0);
});

test("fetchCandles: desde antes da cauda (server desligado dias), pagina a série inteira até chegar em `from`", async () => {
	const s = setup();
	const from = NOW - 6 * DAY;
	const points = await s.feed.fetchCandles({ symbol: "Y:MSTR", polled: true }, from);
	assert.equal(points[0].time, from);
	assert.equal(points.at(-1).time, NOW);
	assert.equal(points.length, 6 * 24 * 60 + 1);
	assert.ok(points.every((p, i) => i === 0 || p.time === points[i - 1].time + MIN)); // sem repetir nem pular
	assert.equal(s.pages[0], null);
	assert.equal(s.pages.length, 9);
});

test("pollDue: pregão aberto a cada minuto; encerrado, a vela final e depois nada até o horário do próximo", async () => {
	const s = setup();
	const market = { symbol: "Y:MSTR", polled: true };
	assert.equal(s.feed.pollDue(market), true); // nunca buscou
	await s.feed.fetchCandles(market, null);
	assert.equal(s.feed.pollDue(market), false);
	s.clock += MIN;
	assert.equal(s.feed.pollDue(market), true);

	s.clock = OPEN.endMs - 30_000;
	await s.feed.fetchCandles(market, null);
	s.clock = OPEN.endMs + 30_000;
	assert.equal(s.feed.pollDue(market), false); // antes de 1 min depois do fim
	s.clock = OPEN.endMs + MIN;
	assert.equal(s.feed.pollDue(market), true); // a vela final
	await s.feed.fetchCandles(market, null);
	s.clock = OPEN.endMs + 3 * 60 * MIN; // noite
	assert.equal(s.feed.pollDue(market), false);
	s.clock = OPEN.startMs + DAY; // horário do pregão no dia seguinte: confere se começou
	assert.equal(s.feed.pollDue(market), true);
});

test("pollDue: sem informação do pregão, a cada minuto", async () => {
	const s = setup({ session: null });
	const market = { symbol: "Y:MSTR", polled: true };
	await s.feed.resolveMarket("Y:MSTR");
	assert.equal(s.feed.pollDue(market), false);
	s.clock += MIN;
	assert.equal(s.feed.pollDue(market), true);
});
