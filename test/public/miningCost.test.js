// Custo de mineração no gráfico: encaixe da série diária nas velas (chart/miningCost.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { alignMiningCost } from "../../public/components/price-chart/chart/miningCost.js";

const DAY = 86400000;
const rows = [
  { t: 10 * DAY, low: 1, high: 2 },
  { t: 11 * DAY, low: 3, high: 4 },
  { t: 12 * DAY, low: 5, high: 6 },
];

test("alignMiningCost: vela diária pega o do dia; antes do primeiro fica vazio", () => {
  const points = [9, 10, 11, 12].map((d) => ({ time: d * DAY }));
  assert.deepEqual(alignMiningCost(points, rows), { low: [null, 1, 3, 5], high: [null, 2, 4, 6] });
});

test("alignMiningCost: vela longa pega o último dia dentro dela; intradiária repete o do dia", () => {
  assert.deepEqual(alignMiningCost([{ time: 10 * DAY }], rows).low, [5]); // vela em andamento: o mais novo
  assert.deepEqual(alignMiningCost([{ time: 10 * DAY }, { time: 12 * DAY }], rows).low, [3, 5]);
  const hours = [0, 6, 12, 24].map((h) => ({ time: 11 * DAY + h * 3600000 }));
  assert.deepEqual(alignMiningCost(hours, rows).low, [3, 3, 3, 5]);
});

test("alignMiningCost: fonte parada há mais de 3 dias não repete o valor velho", () => {
  const points = [12, 14, 16].map((d) => ({ time: d * DAY }));
  assert.deepEqual(alignMiningCost(points, rows).low, [5, 5, null]);
  assert.deepEqual(alignMiningCost(points, []).low, [null, null, null]);
});
