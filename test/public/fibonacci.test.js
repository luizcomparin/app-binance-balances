// Retração de Fibonacci (public/components/price-chart/chart/fibonacci.js): estilo, preços dos níveis e etiquetas.
import { test } from "node:test";
import assert from "node:assert/strict";
import { FIB_DEFAULT, fibLabels, fibRows, fibSpan, normalizeFibStyle, parseLevel } from "../../public/components/price-chart/chart/fibonacci.js";

const prices = (rows) => rows.map((r) => Number(r.price.toFixed(6)));
// estilo com só estes níveis ligados
const withLevels = (values, extra = {}) =>
  normalizeFibStyle({ ...extra, levels: FIB_DEFAULT.levels.map((l, i) => ({ ...l, on: i < values.length, value: values[i] ?? l.value })) });

test("fibRows: movimento de alta, nível 0 no topo (fim) e 1 no fundo (início)", () => {
  assert.deepEqual(prices(fibRows(100, 200)), [200, 176.4, 161.8, 150, 138.2, 121.4, 100]);
});

test("fibRows: movimento de queda, nível 0 no fundo e 1 no topo", () => {
  assert.deepEqual(prices(fibRows(200, 100)), [100, 123.6, 138.2, 150, 161.8, 178.6, 200]);
});

test("fibRows: projeções acima de 1 e abaixo de 0, em ordem de nível", () => {
  const rows = fibRows(200, 100, withLevels([1.618, 0, 1, -0.618]));
  assert.deepEqual(rows.map((r) => r.value), [-0.618, 0, 1, 1.618]);
  assert.deepEqual(prices(rows), [38.2, 100, 200, 261.8]);
});

test("fibRows: projeção com preço zero ou negativo some sem levar os outros níveis", () => {
  assert.deepEqual(prices(fibRows(100, 200, withLevels([0, 1, 1.618, 2, 4.236]))), [200, 100, 38.2]);
});

test("fibRows: inverter troca o 0 com o 1", () => {
  assert.deepEqual(prices(fibRows(100, 200, withLevels([0, 0.236, 1], { reverse: true }))), [100, 123.6, 200]);
});

test("fibLabels: com espaço, todos; no aperto, só os mais importantes", () => {
  const shown = (height) => fibLabels(fibRows(100, 200).map((r) => ({ ...r, y: r.value * height }))).map((r) => r.value);
  assert.deepEqual(shown(300), [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1]);
  assert.deepEqual(shown(60), [0, 0.382, 0.618, 1]);
  assert.deepEqual(shown(20), [0, 1]);
  assert.deepEqual(shown(0), [0]);
});

test("fibSpan: extensões levam até as bordas, sem encurtar o que já passa delas", () => {
  const [a, b] = [{ x: 300 }, { x: 100 }];
  assert.deepEqual(fibSpan(a, b, 800, FIB_DEFAULT), [100, 300]);
  assert.deepEqual(fibSpan(a, b, 800, { ...FIB_DEFAULT, extendLeft: true, extendRight: true }), [0, 800]);
  assert.deepEqual(fibSpan({ x: -50 }, b, 80, { ...FIB_DEFAULT, extendLeft: true, extendRight: true }), [-50, 100]);
});

test("parseLevel: vírgula ou ponto, negativos e limites; texto inválido = null", () => {
  assert.equal(parseLevel("0,618"), 0.618);
  assert.equal(parseLevel(" -0.272 "), -0.272);
  assert.equal(parseLevel("9999"), 100);
  for (const bad of ["", "abc", null, undefined]) assert.equal(parseLevel(bad), null);
});

test("normalizeFibStyle: Padrão é estável e lixo volta ao Padrão", () => {
  assert.equal(JSON.stringify(normalizeFibStyle(FIB_DEFAULT)), JSON.stringify(FIB_DEFAULT));
  assert.deepEqual(normalizeFibStyle(null), FIB_DEFAULT);
  assert.deepEqual(
    normalizeFibStyle({ levels: [{ on: "x", value: "y", color: "red" }], width: 99, lineStyle: "toString", fillOpacity: "z", trend: 1 }),
    FIB_DEFAULT
  );
  assert.equal(normalizeFibStyle({ width: "3" }).width, 3); // vem do select como texto
});
