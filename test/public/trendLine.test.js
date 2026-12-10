// Linha de tendência (public/components/price-chart/chart/trendLine.js): estilo e extensões.
import { test } from "node:test";
import assert from "node:assert/strict";
import { TREND_DEFAULT, normalizeTrendStyle, trendSegment } from "../../public/components/price-chart/chart/trendLine.js";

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
