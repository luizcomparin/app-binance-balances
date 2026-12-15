// Projetor de médias (public/components/price-chart/maProjection.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { movingAverage } from "../../public/components/price-chart/chart/movingAverage.js";
import {
  averageSeed,
  continueAverage,
  durationText,
  firstTouch,
  futureTimes,
  logSlope,
  normalizeMaProjection,
  pickFocus,
  pricePath,
  projectMovingAverages,
  solveAcceleration,
} from "../../public/components/price-chart/maProjection.js";

const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `esperado ${b}, veio ${a}`);
const points = (closes) => closes.map((c, i) => ({ time: i, close: c }));
const ma = (type, period, id = `${type}${period}`) => ({ id, kind: "ma", type, period });

test("normalizeMaProjection: padrão e limites", () => {
  assert.deepEqual(normalizeMaProjection(null), { focus: "EMA|200", mode: "deadline", horizon: 20, lookback: 20, curve: false });
  const s = normalizeMaProjection({ focus: "SMA|50", mode: "flat", horizon: 9999, lookback: 1, curve: true });
  assert.deepEqual(s, { focus: "SMA|50", mode: "flat", horizon: 250, lookback: 2, curve: true });
  assert.equal(normalizeMaProjection({ focus: "BB|20" }).focus, "EMA|200");
});

test("pickFocus: exata, mesmo período do outro tipo, maior período", () => {
  const list = [ma("EMA", 20), ma("SMA", 200), ma("EMA", 100)];
  assert.equal(pickFocus(list, "EMA|100").id, "EMA100");
  assert.equal(pickFocus(list, "EMA|200").id, "SMA200");
  assert.equal(pickFocus(list, "EMA|50").id, "SMA200");
  assert.equal(pickFocus([], "EMA|200"), null);
});

test("continueAverage: igual a recalcular a média com as velas futuras", () => {
  const closes = Array.from({ length: 60 }, (_, i) => 100 + 10 * Math.sin(i / 4) + i);
  const future = [150, 140, 160, 155, 170];
  const all = points(closes.concat(future));
  for (const type of ["EMA", "SMA"]) {
    const seed = averageSeed(points(closes), 20, type);
    const got = continueAverage(seed, future);
    const want = movingAverage(all, 20, type).slice(-future.length);
    got.forEach((v, i) => close(v, want[i]));
  }
});

test("averageSeed: null sem velas suficientes", () => {
  assert.equal(averageSeed(points([1, 2, 3]), 5, "EMA"), null);
});

test("logSlope: crescimento constante de 2% por vela", () => {
  const pts = points(Array.from({ length: 30 }, (_, i) => 100 * 1.02 ** i));
  close(Math.exp(logSlope(pts, 10)) - 1, 0.02);
  assert.equal(logSlope(points([5]), 10), 0);
});

test("pricePath: ritmo e aceleração em log", () => {
  const p = pricePath(100, Math.log(1.1), 0, 3);
  p.forEach((v, i) => close(v, 100 * 1.1 ** (i + 1)));
});

test("solveAcceleration: o caminho encontra a média exatamente na vela n", () => {
  const closes = Array.from({ length: 300 }, (_, i) => 200 - i * 0.5); // queda: preço abaixo da média
  const pts = points(closes);
  for (const type of ["EMA", "SMA"]) {
    const seed = averageSeed(pts, 200, type);
    const p0 = closes.at(-1);
    const g = logSlope(pts, 20);
    for (const n of [1, 10, 40]) {
      const c = solveAcceleration(seed, p0, g, n);
      assert.notEqual(c, null);
      const path = pricePath(p0, g, c, n);
      close(path[n - 1], continueAverage(seed, path)[n - 1], 1e-7);
    }
  }
});

test("firstTouch: troca de lado ou dentro da tolerância", () => {
  assert.equal(firstTouch([10, 10, 10], [12, 11, 9], -1, 0), 3);
  assert.equal(firstTouch([10, 10], [12, 10.04], -1, 0.005), 2);
  assert.equal(firstTouch([10, 10], [12, 11], -1, 0), null);
});

test("projectMovingAverages: prazo — toca a média de foco no prazo e as médias param no toque", () => {
  const closes = Array.from({ length: 400 }, (_, i) => (i < 300 ? 100 + i : 400 - (i - 300) * 2)); // subiu e está caindo
  const mas = [ma("EMA", 20), ma("EMA", 200)];
  const r = projectMovingAverages(points(closes), mas, normalizeMaProjection({ focus: "EMA|200", horizon: 15 }));
  assert.equal(r.focus.id, "EMA200");
  assert.ok(r.bars >= 1 && r.bars <= 15);
  assert.equal(r.price.length, r.bars + 1);
  for (const a of r.averages) assert.equal(a.values.length, r.bars + 1);
  close(r.price.at(-1), r.touchPrice, 1e-6);
  assert.equal(r.price[0], closes.at(-1));
});

test("projectMovingAverages: preço lateral — a SMA chega ao preço em até `period` velas", () => {
  const closes = Array.from({ length: 100 }, (_, i) => (i < 90 ? 200 : 100));
  const r = projectMovingAverages(points(closes), [ma("SMA", 50)], normalizeMaProjection({ focus: "SMA|50", mode: "flat" }));
  assert.equal(r.touched, true);
  assert.ok(r.bars <= 50);
  assert.ok(r.price.every((p) => p === 100));
});

test("projectMovingAverages: curva de encontro até o dobro do prazo", () => {
  const closes = Array.from({ length: 300 }, (_, i) => 300 - i * 0.6);
  const r = projectMovingAverages(points(closes), [ma("SMA", 100)], normalizeMaProjection({ focus: "SMA|100", horizon: 10, curve: true }));
  assert.equal(r.curve.length, 20);
  assert.deepEqual(r.curve.map((c) => c.bars), Array.from({ length: 20 }, (_, i) => i + 1));
  // prazo longo: no máximo ~100 pontos, terminando no dobro do prazo
  const long = projectMovingAverages(points(closes), [ma("SMA", 100)], normalizeMaProjection({ focus: "SMA|100", horizon: 120, curve: true }));
  assert.ok(long.curve.length <= 100);
  assert.equal(long.curve.at(-1).bars, 240);
});

test("projectMovingAverages: sem médias, aquecimento e preço já na média", () => {
  assert.equal(projectMovingAverages(points([1, 2]), [], normalizeMaProjection()), null);
  assert.equal(projectMovingAverages(points([1, 2, 3]), [ma("EMA", 200)], normalizeMaProjection()).reason, "warmup");
  const flat = points(Array(250).fill(100));
  assert.equal(projectMovingAverages(flat, [ma("EMA", 200)], normalizeMaProjection()).reason, "at-average");
});

test("futureTimes: passo fixo e mensal no dia 1", () => {
  assert.deepEqual(futureTimes(0, "1h", 2), [3600000, 7200000]);
  assert.deepEqual(futureTimes(Date.UTC(2026, 10, 1), "1M", 3), [Date.UTC(2026, 11, 1), Date.UTC(2027, 0, 1), Date.UTC(2027, 1, 1)]);
});

test("durationText: velas e tempo aproximado", () => {
  assert.equal(durationText(12, "1w"), "12 velas (~3 meses)");
  assert.equal(durationText(1, "4h"), "1 vela (~4 horas)");
  assert.equal(durationText(20, "1d"), "20 velas (~20 dias)");
  assert.equal(durationText(30, "1M"), "30 velas (~3 anos)");
  assert.equal(durationText(10, "3m"), "10 velas (~30 minutos)");
  assert.equal(durationText(20, "1s"), "20 velas (~20 segundos)");
  assert.equal(durationText(5, "3d"), "5 velas (~15 dias)");
});
