// Posição do tooltip do app (public/core/tooltip.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { placeTooltip } from "../../public/core/tooltip.js";

const viewport = { width: 1000, height: 800 };
const tip = { width: 300, height: 100 };

test("placeTooltip: abre abaixo do elemento, alinhado à esquerda", () => {
  const anchor = { left: 100, right: 180, top: 50, bottom: 70 };
  assert.deepEqual(placeTooltip(anchor, tip, viewport), { left: 100, top: 76 });
});

test("placeTooltip: sem espaço embaixo, abre em cima", () => {
  const anchor = { left: 100, right: 180, top: 740, bottom: 760 };
  assert.deepEqual(placeTooltip(anchor, tip, viewport), { left: 100, top: 634 });
});

test("placeTooltip: sem espaço nem em cima nem embaixo, fica embaixo", () => {
  const anchor = { left: 100, right: 180, top: 60, bottom: 80 };
  const tall = { width: 300, height: 760 };
  assert.equal(placeTooltip(anchor, tall, viewport).top, 86);
});

test("placeTooltip: perto da borda direita, é empurrado para dentro da janela", () => {
  const anchor = { left: 900, right: 980, top: 50, bottom: 70 };
  assert.equal(placeTooltip(anchor, tip, viewport).left, 692);
});

test("placeTooltip: nunca passa da margem esquerda", () => {
  const anchor = { left: -20, right: 40, top: 50, bottom: 70 };
  assert.equal(placeTooltip(anchor, tip, viewport).left, 8);
});
