// Atualização no lugar das listas do tempo real (patchKeyedList em public/core/dom.js), com um DOM falso mínimo.
import { test } from "node:test";
import assert from "node:assert/strict";
import { patchKeyedList } from "../../public/core/dom.js";

// linha falsa: data-key e células [data-cell] com innerHTML/className
function fakeRow(key, cells) {
  const els = Object.entries(cells).map(([name, html]) => ({ dataset: { cell: name }, innerHTML: html, className: "" }));
  return { dataset: { key }, querySelectorAll: () => els, els };
}
function fakeContainer(rows) {
  return { children: rows, rebuilt: null, set innerHTML(v) { this.rebuilt = v; } };
}
const opts = (extra = {}) => ({
  key: (i) => i.id,
  html: (i) => `<li data-key="${i.id}">${i.v}</li>`,
  cells: (i) => ({ v: { html: String(i.v), cls: i.v > 0 ? "pos" : "neg" } }),
  ...extra,
});

test("mesmas chaves na mesma ordem: troca só as células que mudaram", () => {
  const rows = [fakeRow("A", { v: "1" }), fakeRow("B", { v: "2" })];
  const box = fakeContainer(rows);
  assert.equal(patchKeyedList(box, [{ id: "A", v: 1 }, { id: "B", v: -3 }], opts()), "patched");
  assert.equal(box.rebuilt, null);
  assert.equal(rows[0].els[0].innerHTML, "1");
  assert.equal(rows[1].els[0].innerHTML, "-3");
  assert.equal(rows[1].els[0].className, "neg");
});

test("chaves diferentes (moeda nova, outra ordem): refaz tudo", () => {
  const box = fakeContainer([fakeRow("A", { v: "1" })]);
  assert.equal(patchKeyedList(box, [{ id: "B", v: 1 }, { id: "A", v: 1 }], opts()), "rebuilt");
  assert.equal(box.rebuilt, '<li data-key="B">1</li><li data-key="A">1</li>');
});

test("canRebuild falso: não refaz (deixa para a próxima)", () => {
  const box = fakeContainer([fakeRow("A", { v: "1" })]);
  assert.equal(patchKeyedList(box, [{ id: "B", v: 1 }], opts({ canRebuild: () => false })), "skipped");
  assert.equal(box.rebuilt, null);
});
