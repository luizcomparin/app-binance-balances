// Caminho (public/components/price-chart/chart/path.js): estilo, trechos, seta e validação do desenho salvo.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PATH_DEFAULT, normalizePathStyle, pathArrow, pathSegments } from "../../public/components/price-chart/chart/path.js";
import { copyAtPrice, validDrawing } from "../../public/components/price-chart/chart/drawings.js";

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≠ ${b}`);

test("normalizePathStyle: Padrão é estável, lixo volta ao Padrão e as setas são independentes", () => {
  assert.equal(JSON.stringify(normalizePathStyle(PATH_DEFAULT)), JSON.stringify(PATH_DEFAULT));
  assert.deepEqual(normalizePathStyle(null), PATH_DEFAULT);
  assert.deepEqual(normalizePathStyle({ color: "blue", width: 9, lineStyle: "x", arrowStart: 1, extendLeft: true }), PATH_DEFAULT);
  assert.deepEqual(normalizePathStyle({ width: "4", arrowStart: true, arrowEnd: false }), { ...PATH_DEFAULT, width: 4, arrowStart: true, arrowEnd: false });
});

test("pathSegments: um trecho entre cada par de pontos seguidos", () => {
  const [a, b, c] = [{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 2, y: 0 }];
  assert.deepEqual(pathSegments([a, b, c]), [[a, b], [b, c]]);
});

test("pathArrow: ponta no último ponto, abas para trás e simétricas em relação ao último trecho", () => {
  const [w1, tip, w2] = pathArrow([{ x: 50, y: 90 }, { x: 0, y: 10 }, { x: 100, y: 10 }], 2);
  assert.deepEqual(tip, { x: 100, y: 10 });
  assert.ok(w1.x < 100 && w2.x < 100);
  near(w1.x, w2.x);
  near(w1.y - 10, 10 - w2.y);
});

test("pathArrow: pontos repetidos no fim usam o trecho anterior; todos iguais = sem seta", () => {
  const pts = [{ x: 0, y: 0 }, { x: 100, y: 0 }];
  assert.deepEqual(pathArrow([...pts, { x: 100, y: 0 }], 2), pathArrow(pts, 2));
  assert.equal(pathArrow([{ x: 5, y: 5 }, { x: 5, y: 5 }], 2), null);
});

test("validDrawing: caminho aceita 2 ou mais pontos; os outros continuam com o número fixo", () => {
  const points = (n) => Array.from({ length: n }, (_, i) => ({ ms: i, price: 10 + i }));
  assert.equal(validDrawing({ type: "path", points: points(1) }), false);
  assert.equal(validDrawing({ type: "path", points: points(2) }), true);
  assert.equal(validDrawing({ type: "path", points: points(9) }), true);
  assert.equal(validDrawing({ type: "path", points: [...points(3), { ms: 1, price: null }] }), false);
  assert.equal(validDrawing({ type: "trend", points: points(3) }), false);
});

test("copyAtPrice: move todos os pontos do caminho", () => {
  const d = { type: "path", points: [80, 120, 90].map((price, ms) => ({ ms, price })) };
  assert.deepEqual(copyAtPrice(d, 200).points.map((p) => p.price), [180, 220, 190]);
});
