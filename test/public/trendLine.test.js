// Linha de tendência e raio (public/components/price-chart/chart/trendLine.js): estilo e extensões.
import { test } from "node:test";
import assert from "node:assert/strict";
import { RAY_DEFAULT, TREND_DEFAULT, normalizeRayStyle, normalizeTrendStyle, snapAngle, trendSegment } from "../../public/components/price-chart/chart/trendLine.js";

test("normalizeTrendStyle: Padrão é estável e lixo volta ao Padrão", () => {
  assert.equal(JSON.stringify(normalizeTrendStyle(TREND_DEFAULT)), JSON.stringify(TREND_DEFAULT));
  assert.deepEqual(normalizeTrendStyle(null), TREND_DEFAULT);
  assert.deepEqual(normalizeTrendStyle({ color: "blue", width: 7, lineStyle: "toString", extendLeft: 1 }), TREND_DEFAULT);
  assert.deepEqual(normalizeTrendStyle({ width: "3", extendRight: true }), { ...TREND_DEFAULT, width: 3, extendRight: true });
});

test("trendSegment: sem extensão, os próprios pontos", () => {
  const a = { x: 100, y: 100 };
  const b = { x: 200, y: 50 };
  assert.deepEqual(trendSegment(a, b, 1000, TREND_DEFAULT), [a, b]);
});

test("trendSegment: extensões prolongam pela esquerda e pela direita, em qualquer ordem dos pontos", () => {
  const a = { x: 200, y: 50 };
  const b = { x: 100, y: 100 };
  const len = Math.hypot(100, 50);
  const right = trendSegment(a, b, len, { ...TREND_DEFAULT, extendRight: true });
  assert.deepEqual(right, [b, { x: 300, y: 0 }]);
  const left = trendSegment(a, b, len, { ...TREND_DEFAULT, extendLeft: true });
  assert.deepEqual(left, [{ x: 0, y: 150 }, a]);
});

test("trendSegment: pontos iguais não quebram", () => {
  const a = { x: 10, y: 10 };
  assert.deepEqual(trendSegment(a, { ...a }, 1000, { ...TREND_DEFAULT, extendLeft: true, extendRight: true }), [a, a]);
});

test("normalizeRayStyle: Padrão é estável, lixo volta ao Padrão e não há extensões", () => {
  assert.equal(JSON.stringify(normalizeRayStyle(RAY_DEFAULT)), JSON.stringify(RAY_DEFAULT));
  assert.deepEqual(normalizeRayStyle(null), RAY_DEFAULT);
  assert.deepEqual(normalizeRayStyle({ color: "#ff0000", width: 9, extendLeft: true }), { ...RAY_DEFAULT, color: "#ff0000" });
});

test("snapAngle: trava no eixo x, no eixo y ou na diagonal de 45° mais próxima", () => {
  const a = { x: 100, y: 100 };
  assert.deepEqual(snapAngle(a, { x: 200, y: 110 }), { x: 200, y: 100, dir: "h" });
  assert.deepEqual(snapAngle(a, { x: 20, y: 90 }), { x: 20, y: 100, dir: "h" });
  assert.deepEqual(snapAngle(a, { x: 95, y: 10 }), { x: 100, y: 10, dir: "v" });
  assert.deepEqual(snapAngle(a, { x: 104, y: 180 }), { x: 100, y: 180, dir: "v" });
  const d = snapAngle(a, { x: 160, y: 140 }); // projeta na diagonal (para baixo e à direita)
  assert.equal(d.dir, "d");
  assert.ok(Math.abs(d.x - 150) < 1e-9 && Math.abs(d.y - 150) < 1e-9);
  const u = snapAngle(a, { x: 40, y: 50 }); // para cima e à esquerda
  assert.equal(u.dir, "d");
  assert.ok(Math.abs(u.x - 45) < 1e-9 && Math.abs(u.y - 45) < 1e-9);
  assert.deepEqual(snapAngle(a, a), { x: 100, y: 100, dir: "h" });
});
