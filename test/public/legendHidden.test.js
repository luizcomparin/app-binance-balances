// Itens escondidos pela legenda do gráfico de preço (localStorage).
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

const KEY = "priceChartLegendHidden";
const data = new Map();
globalThis.window ??= {};
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
  },
});
const { readHiddenItems, saveHiddenItems } = await import("../../public/components/price-chart/chart/legend.js");

beforeEach(() => data.clear());

test("sem nada salvo ou com valor inválido, tudo visível", () => {
  for (const raw of [null, "{quebrado", "null", '{"avg":true}']) {
    if (raw !== null) data.set(KEY, raw);
    assert.ok(Object.values(readHiddenItems()).every((v) => v === false));
  }
});

test("salva e lê os itens escondidos, ignorando chaves desconhecidas", () => {
  saveHiddenItems({ ...readHiddenItems(), avg: true, openSells: true, outro: true });
  assert.equal(data.get(KEY), '["avg","openSells"]');
  const hidden = readHiddenItems();
  assert.equal(hidden.avg, true);
  assert.equal(hidden.openSells, true);
  assert.equal(hidden.myBuys, false);
});

test("tudo visível apaga a chave", () => {
  data.set(KEY, '["avg"]');
  saveHiddenItems({ ...readHiddenItems(), avg: false });
  assert.equal(data.has(KEY), false);
});
