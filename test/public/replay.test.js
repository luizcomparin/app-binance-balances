// Replay do gráfico de preço (public/components/price-chart/replay.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  cutData, cutFixedIntervals, cutFutures, cutRows, loadReplayAhead, loadReplayCandles, parseReplayDate, positionAt, randomReplayTime, replayCutoff, visibleCount,
} from "../../public/components/price-chart/replay.js";
import { DAY, INTERVAL_MS } from "../../public/components/price-chart/timeframe.js";

const HOUR = INTERVAL_MS["1h"];
const T0 = Date.UTC(2020, 0, 1);
const candles = (n, ms = DAY, from = T0) => Array.from({ length: n }, (_, i) => ({ time: from + i * ms, close: i + 1 }));
// a rota /price-chart de mentira: até 1000 velas com abertura antes de `before`
const pager = (all, calls = []) => async (before) => {
  calls.push(before);
  return all.filter((p) => before === null || p.time < before).slice(-1000);
};

test("visibleCount: só as velas que já fecharam no cursor", () => {
  const all = candles(10);
  assert.equal(visibleCount(all, T0, "1d"), 0);
  assert.equal(visibleCount(all, T0 + DAY - 1, "1d"), 0, "a vela do dia ainda está aberta");
  assert.equal(visibleCount(all, T0 + DAY, "1d"), 1);
  assert.equal(visibleCount(all, T0 + 3.5 * DAY, "1d"), 3);
  assert.equal(visibleCount(all, T0 + 99 * DAY, "1d"), 10);
  assert.equal(visibleCount([], T0, "1d"), 0);
});

test("visibleCount: semanal e mensal em andamento ficam de fora", () => {
  const monday = Date.UTC(2024, 2, 4);
  const weeks = candles(3, 7 * DAY, monday);
  assert.equal(visibleCount(weeks, monday + 10 * DAY, "1w"), 1);
  const months = [{ time: Date.UTC(2024, 1, 1) }, { time: Date.UTC(2024, 2, 1) }];
  assert.equal(visibleCount(months, Date.UTC(2024, 2, 1), "1M"), 1, "fevereiro tem 29 dias e já fechou");
  assert.equal(visibleCount(months, Date.UTC(2024, 2, 31), "1M"), 1);
});

test("corte das séries: nada a partir do fim da última vela visível", () => {
  const points = candles(3);
  const cutoff = replayCutoff(points, "1d");
  assert.equal(cutoff, T0 + 3 * DAY);
  assert.equal(replayCutoff([], "1d"), 0);
  const rows = [{ t: T0 }, { t: cutoff - 1 }, { t: cutoff }, { t: cutoff + DAY }];
  assert.deepEqual(cutRows(rows, cutoff), rows.slice(0, 2));
  assert.deepEqual(cutRows(undefined, cutoff), []);
  assert.deepEqual(cutData({ available: true, rows }, cutoff), { available: true, rows: rows.slice(0, 2) });
  assert.equal(cutData({ rows: [{ t: cutoff }] }, cutoff), null);
  assert.equal(cutData(null, cutoff), null);
});

test("cutFutures: corta cada série e tira os valores de agora", () => {
  const data = { available: true, oi: [{ t: 1 }, { t: 9 }], globalLS: [{ t: 9 }], topLS: [], funding: [{ t: 2 }], mark: 5, nextFunding: { r: 1, t: 9 } };
  assert.deepEqual(cutFutures(data, 5), { available: true, oi: [{ t: 1 }], globalLS: [], topLS: [], funding: [{ t: 2 }], mark: null, nextFunding: null });
  assert.equal(cutFutures(data, 1), null, "sem nada antes do corte, os painéis somem");
  assert.equal(cutFutures(null, 5), null);
});

test("parseReplayDate: fim do dia em UTC; recusa datas que não existem", () => {
  assert.equal(parseReplayDate("2024-03-12"), Date.UTC(2024, 2, 13));
  for (const bad of ["", null, "12/03/2024", "2024-02-31", "2024-13-01"]) assert.equal(parseReplayDate(bad), null, String(bad));
});

test("randomReplayTime: deixa velas antes e depois", () => {
  const now = T0 + 2000 * DAY;
  const at = (r) => randomReplayTime({ firstMs: T0, now, interval: "1d", random: () => r });
  assert.equal(at(0), T0 + 200 * DAY);
  assert.ok(at(0.999999) <= now - 100 * DAY);
  // pouco histórico: 30% de cada lado
  const short = randomReplayTime({ firstMs: T0, now: T0 + 100 * DAY, interval: "1w", random: () => 0 });
  assert.equal(short, T0 + 30 * DAY);
  assert.equal(randomReplayTime({ firstMs: now, now, interval: "1d" }), null);
});

test("loadReplayCandles: vai direto à data, sem baixar do presente até lá", async () => {
  const all = candles(20000, HOUR);
  const calls = [];
  const cursor = T0 + 5000 * HOUR;
  const r = await loadReplayCandles({ fetchPage: pager(all, calls), interval: "1h", cursor, fromMs: cursor - 700 * HOUR, warmup: 200, now: T0 + 20000 * HOUR });
  assert.equal(calls[0], cursor + 500 * HOUR);
  assert.equal(calls.length, 2);
  assert.equal(r.points.at(-1).time, cursor + 499 * HOUR);
  assert.ok(r.points[0].time <= cursor - 900 * HOUR);
  assert.equal(r.points.length, new Set(r.points.map((p) => p.time)).size, "sem velas repetidas");
  assert.equal(r.reachedStart, false);
  assert.equal(r.reachedEnd, false);
});

test("loadReplayCandles: começo do histórico, fim do histórico e limite de velas", async () => {
  const all = candles(300);
  const now = T0 + 299.5 * DAY; // a última vela ainda está aberta
  const r = await loadReplayCandles({ fetchPage: pager(all), interval: "1d", cursor: T0 + 100 * DAY, fromMs: 0, now });
  assert.equal(r.reachedStart, true);
  assert.equal(r.reachedEnd, true);
  assert.equal(r.points.length, 299, "a vela em andamento fica de fora");

  const many = candles(20000, HOUR);
  const big = await loadReplayCandles({ fetchPage: pager(many), interval: "1h", cursor: T0 + 15000 * HOUR, fromMs: 0, maxBefore: 3000, now: T0 + 20000 * HOUR });
  assert.ok(visibleCount(big.points, T0 + 15000 * HOUR, "1h") < 4000);

  const before = await loadReplayCandles({ fetchPage: pager(all), interval: "1d", cursor: T0 - 900 * DAY, fromMs: 0, now });
  assert.equal(before.points.length, 0, "a moeda ainda não existia");
});

test("loadReplayAhead: continua de onde parou, pula buracos e avisa o fim", async () => {
  const now = T0 + 20000 * HOUR;
  const all = candles(20000, HOUR);
  const next = await loadReplayAhead({ fetchPage: pager(all), interval: "1h", last: all[4999], now });
  assert.equal(next.points[0].time, all[5000].time);
  assert.equal(next.reachedEnd, false);

  const gap = [...all.slice(0, 100), ...all.slice(5000)]; // suspensa por 4900 horas
  const after = await loadReplayAhead({ fetchPage: pager(gap), interval: "1h", last: gap[99], now });
  assert.ok(after.points.length > 0);

  const end = await loadReplayAhead({ fetchPage: pager(all), interval: "1h", last: all.at(-1), now });
  assert.deepEqual(end, { points: [], reachedEnd: true });
});

test("positionAt: o último trade antes do corte", () => {
  const steps = [{ t: 10, qty: 1 }, { t: 20, qty: 2 }, { t: 20, qty: 3 }, { t: 30, qty: 0 }];
  assert.equal(positionAt(steps, 10), null, "o trade do próprio instante do corte ainda não aconteceu");
  assert.equal(positionAt(steps, 11).qty, 1);
  assert.equal(positionAt(steps, 25).qty, 3, "trades no mesmo instante: vale o último");
  assert.equal(positionAt(steps, 99).qty, 0);
  assert.equal(positionAt(undefined, 99), null);
});

test("cutFixedIntervals: velas dos intervalos fixos que abrem antes do corte; intervalo sem nenhuma sai", () => {
  const w = (t) => ({ time: t, close: t });
  const byInterval = { "1w": [w(0), w(10), w(20)], "1M": [w(30)] };
  assert.deepEqual(cutFixedIntervals(byInterval, 15), { "1w": [w(0), w(10)] });
  assert.deepEqual(cutFixedIntervals(byInterval, 31), { "1w": [w(0), w(10), w(20)], "1M": [w(30)] });
  assert.deepEqual(cutFixedIntervals(undefined, 10), {});
});
