// Resumo das ordens abertas fora da tela (public/components/price-chart/chart/overlays.js), com o eixo
// de preço normal e invertido.
import { test } from "node:test";
import assert from "node:assert/strict";

globalThis.window ??= {}; // overlays.js lê window.LightweightCharts ao carregar
const { offscreenSummary } = await import("../../public/components/price-chart/chart/overlays.js");

const orders = {
  buys: [{ priceUSDT: 50 }, { priceUSDT: 90 }],
  sells: [{ priceUSDT: 150 }, { priceUSDT: 160 }, { priceUSDT: 110 }],
};
const none = {};

test("eixo normal: as mais caras em cima, as mais baratas embaixo", () => {
  // tela mostra de 80 (embaixo) a 120 (em cima)
  assert.deepEqual(offscreenSummary(orders, none, 120, 80), {
    top: "↑ 2 vendas acima",
    bottom: "↓ 1 compra abaixo",
  });
});

test("eixo invertido: as mais baratas em cima, as mais caras embaixo", () => {
  // invertido: o preço da borda de cima (80) é menor que o da de baixo (120)
  assert.deepEqual(offscreenSummary(orders, none, 80, 120), {
    top: "↑ 1 compra abaixo",
    bottom: "↓ 2 vendas acima",
  });
});

test("ordens ocultas não contam e nada fora dá strings vazias", () => {
  assert.deepEqual(offscreenSummary(orders, { openSells: true, openBuys: true }, 80, 120), { top: "", bottom: "" });
  assert.deepEqual(offscreenSummary(orders, none, 200, 10), { top: "", bottom: "" });
});

test("borda desconhecida (null): conta só o lado conhecido, como no eixo normal", () => {
  assert.deepEqual(offscreenSummary(orders, none, null, 80), { top: "", bottom: "↓ 1 compra abaixo" });
});
