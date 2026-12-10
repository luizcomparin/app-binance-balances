// Retângulo (public/components/price-chart/chart/rectangle.js): estilo e forma com as extensões.
import { test } from "node:test";
import assert from "node:assert/strict";
import { RECT_DEFAULT, normalizeRectStyle, rectShape } from "../../public/components/price-chart/chart/rectangle.js";

test("normalizeRectStyle: Padrão é estável e lixo volta ao Padrão", () => {
  assert.equal(JSON.stringify(normalizeRectStyle(RECT_DEFAULT)), JSON.stringify(RECT_DEFAULT));
  assert.deepEqual(normalizeRectStyle(null), RECT_DEFAULT);
  assert.deepEqual(
    normalizeRectStyle({ color: "red", width: 99, lineStyle: "toString", fill: 1, fillColor: "#12", fillOpacity: "z", midline: "x" }),
    RECT_DEFAULT
  );
});

test("normalizeRectStyle: completa o que falta e limita a opacidade", () => {
  const s = normalizeRectStyle({ color: "#ff0000", width: "3", fillOpacity: 5, extendRight: true });
  assert.deepEqual(s, { ...RECT_DEFAULT, color: "#ff0000", width: 3, fillOpacity: 1, extendRight: true });
  assert.equal(normalizeRectStyle({ fillOpacity: 0 }).fillOpacity, 0.05);
});

test("rectShape: cantos em qualquer ordem, 4 arestas sem extensão", () => {
  const g = rectShape({ x: 300, y: 50 }, { x: 100, y: 150 }, 800, RECT_DEFAULT);
  assert.deepEqual(g.span, [100, 300]);
  assert.equal(g.top, 50);
  assert.equal(g.bottom, 150);
  assert.equal(g.segs.length, 4);
  assert.deepEqual(g.poly[0], { x: 100, y: 50 });
});

test("rectShape: lado estendido vai até a borda e perde a aresta vertical", () => {
  const a = { x: 100, y: 50 };
  const b = { x: 300, y: 150 };
  const right = rectShape(a, b, 800, { ...RECT_DEFAULT, extendRight: true });
  assert.deepEqual(right.span, [100, 800]);
  assert.equal(right.segs.length, 3);
  assert.ok(right.segs.every(([p, q]) => !(p.x === 800 && q.x === 800)));
  const both = rectShape(a, b, 800, { ...RECT_DEFAULT, extendLeft: true, extendRight: true });
  assert.deepEqual(both.span, [0, 800]);
  assert.equal(both.segs.length, 2);
});
