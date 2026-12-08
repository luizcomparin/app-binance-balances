// Retração de Fibonacci (public/components/price-chart/chart/fibonacci.js): preços dos níveis e etiquetas.
import { test } from "node:test";
import assert from "node:assert/strict";
import { FIB_LEVELS, fibLabels, fibPrices } from "../../public/components/price-chart/chart/fibonacci.js";

const rounded = (list) => list.map((v) => Number(v.toFixed(6)));

test("fibPrices: movimento de alta, nível 0 no topo (fim) e 1 no fundo (início)", () => {
  assert.deepEqual(rounded(fibPrices(100, 200)), [200, 176.4, 161.8, 150, 138.2, 121.4, 100]);
});

test("fibPrices: movimento de queda, nível 0 no fundo e 1 no topo", () => {
  assert.deepEqual(rounded(fibPrices(200, 100)), [100, 123.6, 138.2, 150, 161.8, 178.6, 200]);
});

test("fibLabels: com espaço, todos; no aperto, só os mais importantes", () => {
  const levels = (height) => fibLabels(FIB_LEVELS.map((l) => l.level * height)).map((i) => FIB_LEVELS[i].level);
  assert.deepEqual(levels(300), [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1]);
  assert.deepEqual(levels(60), [0, 0.382, 0.618, 1]);
  assert.deepEqual(levels(20), [0, 1]);
  assert.deepEqual(levels(0), [0]);
});
