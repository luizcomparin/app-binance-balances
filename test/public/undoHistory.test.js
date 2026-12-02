// Histórico de desfazer/refazer (public/components/price-chart/chart/undoHistory.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createUndoHistory } from "../../public/components/price-chart/chart/undoHistory.js";

test("vazio: nada a desfazer nem a refazer", () => {
  const h = createUndoHistory();
  assert.equal(h.canUndo(), false);
  assert.equal(h.canRedo(), false);
  assert.equal(h.undo(["agora"]), null);
  assert.equal(h.redo(["agora"]), null);
});

test("desfaz e refaz na ordem certa", () => {
  const h = createUndoHistory();
  // estados: [] → [a] → [a, b]
  h.push([]);
  h.push(["a"]);
  let state = ["a", "b"];
  state = h.undo(state);
  assert.deepEqual(state, ["a"]);
  state = h.undo(state);
  assert.deepEqual(state, []);
  assert.equal(h.canUndo(), false);
  state = h.redo(state);
  assert.deepEqual(state, ["a"]);
  state = h.redo(state);
  assert.deepEqual(state, ["a", "b"]);
  assert.equal(h.canRedo(), false);
  assert.equal(h.canUndo(), true);
});

test("mudança nova depois de desfazer apaga o refazer", () => {
  const h = createUndoHistory();
  h.push([]);
  let state = h.undo(["a"]);
  assert.equal(h.canRedo(), true);
  h.push(state);
  assert.equal(h.canRedo(), false);
  assert.deepEqual(h.undo(["c"]), []);
});

test("limite: descarta os passos mais antigos", () => {
  const h = createUndoHistory(2);
  h.push([1]);
  h.push([2]);
  h.push([3]);
  assert.deepEqual(h.undo([4]), [3]);
  assert.deepEqual(h.undo([3]), [2]);
  assert.equal(h.undo([2]), null);
});
