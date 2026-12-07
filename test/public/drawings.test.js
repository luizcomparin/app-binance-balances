// Copiar e colar desenhos (public/components/price-chart/chart/drawings.js): preços da cópia.
import { test } from "node:test";
import assert from "node:assert/strict";
import { copyAtPrice, midPrice } from "../../public/components/price-chart/chart/drawings.js";

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≠ ${b}`);
const prices = (d) => d.points.map((p) => p.price);
const rect = { id: "a", type: "rect", points: [{ ms: 1, price: 80 }, { ms: 2, price: 120 }] };

test("midPrice: média simples na escala linear e geométrica na log", () => {
  assert.equal(midPrice(rect.points, false), 100);
  near(midPrice([{ price: 10 }, { price: 1000 }], true), 100);
  assert.equal(midPrice([{ price: 7 }], false), 7);
});

test("copyAtPrice: mesma moeda mantém a altura em preço e não altera o original", () => {
  assert.deepEqual(prices(copyAtPrice(rect, 200)), [180, 220]);
  assert.deepEqual(prices(rect), [80, 120]);
});

test("copyAtPrice: em proporção mantém a altura em % com o meio no preço pedido", () => {
  const [a, b] = prices(copyAtPrice(rect, 0.5, { ratio: true }));
  near(a, 0.4);
  near(b, 0.6);
  const log = copyAtPrice(rect, 0.5, { log: true, ratio: true });
  near(midPrice(log.points, true), 0.5);
  near(log.points[1].price / log.points[0].price, 1.5);
});

test("copyAtPrice: a largura do canal em preço acompanha a proporção; em log não muda", () => {
  const channel = { ...rect, type: "channel", dp: 10 };
  near(copyAtPrice(channel, 50, { ratio: true }).dp, 5);
  assert.equal(copyAtPrice(channel, 50).dp, 10);
  assert.equal(copyAtPrice({ ...channel, dp: 0.1, log: true }, 50, { ratio: true }).dp, 0.1);
});
