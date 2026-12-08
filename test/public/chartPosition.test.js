// Posição do gráfico de preço (public/components/price-chart/chartPosition.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanPosition, parsePosition, positionPrices, positionWindow, samePlace } from "../../public/components/price-chart/chartPosition.js";
import { exportPayload, parseImport } from "../../public/components/price-chart/chartTemplates.js";
import { DAY } from "../../public/components/price-chart/timeframe.js";

const pos = { asset: "SUI", interval: "1d", range: "90d", bars: 120, right: 30, endMs: null, price: { top: 1.2, bottom: 0.4, last: 0.6 } };

test("cleanPosition / parsePosition: só campos válidos", () => {
  assert.deepEqual(cleanPosition({ ...pos, lixo: 1 }), pos);
  assert.equal(cleanPosition({ ...pos, bars: 0 }), null);
  assert.equal(cleanPosition({ ...pos, interval: "3x" }), null);
  assert.equal(cleanPosition({ ...pos, price: { top: "x" } }).price, null, "preço inválido vira escala automática");
  assert.deepEqual(parsePosition(JSON.stringify(pos)), pos);
  assert.equal(parsePosition("{quebrado"), null);
  assert.equal(parsePosition(null), null);
});

test("samePlace: ignora diferenças mínimas", () => {
  assert.ok(samePlace({ ...pos, bars: 120.8 }, pos));
  assert.ok(!samePlace({ ...pos, right: 31 }, pos));
  assert.ok(!samePlace({ ...pos, bars: 130 }, pos));
  assert.ok(!samePlace({ ...pos, price: null }, pos));
  assert.ok(!samePlace({ ...pos, price: { ...pos.price, top: 1.25 } }, pos));
});

test("positionWindow: relativa a agora ou presa ao passado", () => {
  const now = Date.UTC(2026, 11, 8);
  assert.deepEqual(positionWindow(pos, now), { fromMs: now - 90 * DAY, toMs: null });
  const endMs = Date.UTC(2026, 0, 1);
  assert.deepEqual(positionWindow({ ...pos, right: -300, endMs }, now), { fromMs: endMs - 120 * DAY, toMs: endMs });
});

test("positionPrices: acompanha o preço; no passado fica igual; outra moeda é automática", () => {
  assert.deepEqual(positionPrices(pos, "SUI", 1.2), { top: 2.4, bottom: 0.8 });
  assert.deepEqual(positionPrices({ ...pos, endMs: 1 }, "SUI", 1.2), { top: 1.2, bottom: 0.4 });
  assert.equal(positionPrices(pos, "BTC", 50000), null);
  assert.equal(positionPrices({ ...pos, price: null }, "SUI", 1), null);
});

test("layouts: a posição vai no arquivo exportado e volta na importação", () => {
  const file = JSON.stringify(exportPayload([{ id: "a", name: "T", asset: null, position: pos, prefs: {}, savedAt: 1 }], {}));
  assert.deepEqual(parseImport(file, [])[0].position, pos);
  assert.equal(parseImport({ name: "Antigo", prefs: {} }, [])[0].position, null, "arquivo antigo, sem posição");
});
