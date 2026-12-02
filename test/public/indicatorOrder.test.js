// Reordenar as pílulas de indicadores arrastando (reorderByIds em public/components/price-chart/indicatorControls.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { reorderByIds } from "../../public/components/price-chart/indicatorControls.js";

const list = [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }];
const ids = (l) => l.map((m) => m.id);

test("segue a ordem nova da tela", () => {
  assert.deepEqual(ids(reorderByIds(list, ["c", "a", "d", "b"])), ["c", "a", "d", "b"]);
});

test("mesma ordem: mantém os mesmos objetos, na mesma ordem", () => {
  const out = reorderByIds(list, ["a", "b", "c", "d"]);
  assert.ok(out.every((m, i) => m === list[i]));
});

test("itens fora de ids vão para o fim na ordem original; ids desconhecidos são ignorados", () => {
  assert.deepEqual(ids(reorderByIds(list, ["d", "x", "b"])), ["d", "b", "a", "c"]);
});

test("não altera a lista recebida", () => {
  reorderByIds(list, ["d", "c", "b", "a"]);
  assert.deepEqual(ids(list), ["a", "b", "c", "d"]);
});
