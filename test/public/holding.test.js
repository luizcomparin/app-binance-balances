// Saldo da moeda no topo do gráfico de preço (public/components/price-chart/holding.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { holdingSummary } from "../../public/components/price-chart/holding.js";

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≠ ${b}`);

test("holdingSummary: livre e em vendas pelo preço atual do gráfico", () => {
  // 10 AVAX, 4 bloqueados; a carteira tinha preço 5, o gráfico está em 6
  const row = { qty: 10, priceUSDT: 5, freeUSDT: 30, lockedUSDT: 20 };
  const h = holdingSummary(row, 6, "USDT", [{ order: { totalUSDT: 100 } }, { order: { totalUSDT: 50 } }]);
  close(h.totalUSDT, 60);
  close(h.freeQty, 6);
  close(h.sellsQty, 4);
  close(h.freeUSDT, 36);
  close(h.sellsUSDT, 24);
  close(h.buysUSDT, 150);
});

test("holdingSummary: no gráfico USDT/BRL o próprio USDT vale 1", () => {
  const h = holdingSummary({ qty: 200, priceUSDT: 1, freeUSDT: 200, lockedUSDT: 0 }, 5.4, "BRL", []);
  close(h.totalUSDT, 200);
  close(h.sellsUSDT, 0);
});

test("holdingSummary: sem saldo, só com compras abertas, e sem nada", () => {
  const h = holdingSummary(undefined, 6, "USDT", [{ order: { totalUSDT: 80 } }, { order: { totalUSDT: null } }]);
  close(h.totalUSDT, 0);
  close(h.buysUSDT, 80);
  assert.equal(holdingSummary(undefined, 6, "USDT", null), null);
  assert.equal(holdingSummary({ qty: 0, freeUSDT: 0, lockedUSDT: 0 }, 6, "USDT", []), null);
});
