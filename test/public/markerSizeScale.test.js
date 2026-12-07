// Tamanho das bolinhas das ordens realizadas (public/components/price-chart/chart/overlays.js).
import { test } from "node:test";
import assert from "node:assert/strict";

globalThis.window ??= {}; // overlays.js lê window.LightweightCharts ao carregar
const { markerSizeScale } = await import("../../public/components/price-chart/chart/overlays.js");

const sizes = (totals, values = totals) => values.map((totalUSDT) => markerSizeScale(totals)({ order: { totalUSDT } }));

test("ordens de valor parecido ficam com tamanho praticamente igual", () => {
  for (const size of sizes([19.8, 19.9, 19.91, 19.93])) assert.ok(Math.abs(size - 1) < 0.01);
});

test("a área acompanha o valor: 4x a mediana = 2x o diâmetro", () => {
  assert.deepEqual(sizes([20, 20, 80]), [1, 1, 2]);
});

test("respeita os tamanhos mínimo e máximo", () => {
  assert.deepEqual(sizes([1, 20, 2000]), [0.6, 1, 2.4]);
});

test("quantidade par de ordens: mediana é a média das duas do meio", () => {
  assert.deepEqual(sizes([10, 30, 10, 30], [20]), [1]);
});

test("sem valor em USDT ou sem ordens: tamanho 1", () => {
  assert.deepEqual(sizes([20, 80], [null]), [1]);
  assert.deepEqual(sizes([], [20]), [1]);
  assert.equal(markerSizeScale()({ order: { totalUSDT: 20 } }), 1);
});
