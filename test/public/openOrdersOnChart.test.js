// Ordens abertas no gráfico (public/components/price-chart/openOrdersOnChart.js)
import { test } from "node:test";
import assert from "node:assert/strict";
import { placedOpenOrder, splitOpenOrders, withOpenOrder } from "../../public/components/price-chart/openOrdersOnChart.js";

// resposta de POST /api/v3/order (newOrderRespType FULL)
const placed = {
  symbol: "PEPEUSDT", orderId: 5533081411, orderListId: -1, transactTime: 1000, price: "0.00000298", origQty: "681208.00",
  executedQty: "0.00", status: "NEW", type: "LIMIT", side: "BUY",
};

test("ordem recém-criada vira linha de compra com preço, quantidade e horário", () => {
  const order = placedOpenOrder(placed, "PEPE");
  assert.equal(order.time, 1000);
  const { buys, sells, all } = splitOpenOrders("PEPE", withOpenOrder([], order), null);
  assert.equal(all.length, 1);
  assert.equal(sells.length, 0);
  assert.equal(buys[0].priceUSDT, 0.00000298);
  assert.equal(buys[0].qty, 681208);
});

test("executada em parte: só o restante fica aberto; venda vai para as vendas", () => {
  const order = placedOpenOrder({ ...placed, side: "SELL", status: "PARTIALLY_FILLED", executedQty: "81208" }, "PEPE");
  const { buys, sells } = splitOpenOrders("PEPE", [order], null);
  assert.equal(buys.length, 0);
  assert.equal(sells[0].qty, 600000);
});

test("ordem que não ficou aberta, de outro par ou ausente não entra", () => {
  for (const status of ["FILLED", "EXPIRED", "CANCELED", "REJECTED"]) assert.equal(placedOpenOrder({ ...placed, status }, "PEPE"), null);
  assert.equal(placedOpenOrder(placed, "BTC"), null);
  assert.equal(placedOpenOrder(undefined, "PEPE"), null);
});

test("a releitura chegou antes: a ordem não duplica, mesmo com o id em texto", () => {
  const list = [{ orderId: "5533081411" }];
  assert.equal(withOpenOrder(list, placed), list);
});

test("sem cotação para o gráfico: fica na lista, mas sem linha", () => {
  const { buys, all } = splitOpenOrders("PEPE", [{ ...placed, quoteAsset: "XYZ", quotePriceUSDT: null }], null);
  assert.equal(buys.length, 0);
  assert.equal(all.length, 1);
});
