// Saldo da moeda no topo do gráfico de preço (public/components/price-chart/holding.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { breakevenFitsAxis, holdingSummary, missingAvgStatus } from "../../public/components/price-chart/holding.js";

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

test("holdingSummary: custo no preço médio dinâmico e P&L não realizado", () => {
  const row = { qty: 10, priceUSDT: 5, freeUSDT: 50, lockedUSDT: 0 };
  const h = holdingSummary(row, 6, "USDT", [], 8);
  close(h.costUSDT, 80);
  close(h.pnlUSDT, -20);
  close(h.pnlPct, -25);
  const noAvg = holdingSummary(row, 6, "USDT", []);
  assert.equal(noAvg.costUSDT, null);
  assert.equal(noAvg.pnlUSDT, null);
  assert.equal(noAvg.pnlPct, null);
  assert.equal(holdingSummary(undefined, 6, "USDT", [{ order: { totalUSDT: 80 } }], 8).costUSDT, null, "sem saldo, sem custo");
});

test("holdingSummary: realizado do ciclo, resultado total e preço de empate", () => {
  // comprou 10 por 10 e vendeu 5 por 16 (realizado +30); restam 5, preço em 6
  const row = { qty: 5, priceUSDT: 6, freeUSDT: 30, lockedUSDT: 0 };
  const h = holdingSummary(row, 6, "USDT", [], 10, 30);
  close(h.pnlUSDT, -20);
  close(h.realizedCycleUSDT, 30);
  close(h.totalPnlUSDT, 10);
  close(h.breakevenUSDT, 4, "(50 − 30) ÷ 5");
  close(h.toRecoverUSDT, 20, "investiu 100, recebeu 80");
  close(holdingSummary(row, 6, "USDT", [], 10, 60).toRecoverUSDT, -10, "já tirou 10 a mais do que colocou");
  close(holdingSummary(row, 6, "USDT", [], 10, 60).breakevenUSDT, -2, "realizado maior que o custo: empate ≤ 0");
  const noCycle = holdingSummary(row, 6, "USDT", [], 10);
  assert.equal(noCycle.totalPnlUSDT, null);
  assert.equal(noCycle.breakevenUSDT, null);
  assert.equal(holdingSummary(row, 6, "USDT", [], null, 30).realizedCycleUSDT, null, "sem médio, sem ciclo");
});

test("breakevenPrice: médio − realizado do ciclo ÷ quantidade", async () => {
  const { breakevenPrice } = await import("../../public/components/price-chart/holding.js");
  close(breakevenPrice(10, 5, 30), 4);
  close(breakevenPrice(10, 5, -10), 12, "vendas no prejuízo sobem o empate");
  close(breakevenPrice(10, 5, 0), 10, "sem vendas no ciclo: igual ao médio");
  assert.equal(breakevenPrice(null, 5, 30), null);
  assert.equal(breakevenPrice(10, 0, 30), null);
  assert.equal(breakevenPrice(10, 5, null), null);
});

test("missingAvgStatus: só é carregando antes de as posições chegarem", () => {
  const status = (s) => missingAvgStatus({ positionsTotals: null, positionsError: null, positionsFailedPairs: 0, ...s });
  assert.equal(status({}), "loading");
  // conta sem nenhuma compra: /positions responde sem posições, mas com os totais
  assert.equal(status({ positionsTotals: { costBasisUSDT: 0 } }), "none");
  assert.equal(status({ positionsError: "falhou" }), "error");
  assert.equal(status({ positionsTotals: { costBasisUSDT: 0 }, positionsFailedPairs: 2 }), "error");
});

test("breakevenFitsAxis: empate muito acima do médio não estica o eixo", () => {
  assert.equal(breakevenFitsAxis(12, 10), true);
  assert.equal(breakevenFitsAxis(4, 10), true, "abaixo do médio entra");
  assert.equal(breakevenFitsAxis(30, 10), true, "no limite de 3×");
  assert.equal(breakevenFitsAxis(30.1, 10), false);
  assert.equal(breakevenFitsAxis(158.35, 0.1586), false, "resto de 0,0875 MAGIC depois de vendas no prejuízo");
  assert.equal(breakevenFitsAxis(null, 10), false);
  assert.equal(breakevenFitsAxis(12, null), false);
});
