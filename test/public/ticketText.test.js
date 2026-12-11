// Textos e identificadores da boleta (public/components/order-ticket/ticketText.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { describeOpenOrder, describeOrderResult, describeUnresolved, newClientOrderId } from "../../public/components/order-ticket/ticketText.js";

test("newClientOrderId: formato aceito pelo server e diferente a cada chamada", () => {
  const ids = new Set(Array.from({ length: 200 }, () => newClientOrderId()));
  assert.equal(ids.size, 200);
  for (const id of ids) assert.match(id, /^app-[A-Za-z0-9_-]{16}$/);
});

test("newClientOrderId: gerador quebrado = erro (nunca um id previsível)", () => {
  assert.throws(() => newClientOrderId(() => new Uint8Array(4)), /Gerador/);
  assert.throws(() => newClientOrderId(() => [1, 2, 3]), /Gerador/);
});

test("describeOrderResult: aberta, executada, parcial e reconciliada", () => {
  const open = describeOrderResult({ ok: true, order: { orderId: 1, side: "BUY", status: "NEW", origQty: "0.002", executedQty: "0", cummulativeQuoteQty: "0" } }, "BTC");
  assert.deepEqual(open, [{ kind: "ok", text: "Compra aberta no livro: 0,002 BTC. ID 1." }]);
  const filled = describeOrderResult({ ok: true, order: { orderId: 2, side: "SELL", status: "FILLED", origQty: "0.0003", executedQty: "0.0003", cummulativeQuoteQty: "13.97" } }, "BTC");
  assert.match(filled[0].text, /^Venda executada: 0,0003 BTC a preço médio 46\.566,6667 USDT \(13,97 USDT\)\. ID 2\.$/);
  const partial = describeOrderResult({ ok: true, order: { orderId: 3, side: "BUY", status: "PARTIALLY_FILLED", origQty: "1", executedQty: "0.5", cummulativeQuoteQty: "10" } }, "XRP");
  assert.match(partial[0].text, /parcialmente executada: 1 XRP; executado 0,5 XRP a preço médio 20,00 USDT/);
  const rec = describeOrderResult({ ok: true, reconciled: true, order: { orderId: 4, side: "BUY", status: "NEW", origQty: "1" } }, "BTC");
  assert.equal(rec[1].kind, "warning");
});

test("describeOrderResult: resposta sem ordem = erro", () => {
  for (const bad of [null, {}, { ok: true }, { ok: true, order: {} }, { ok: false, order: { orderId: 1 } }]) {
    assert.equal(describeOrderResult(bad, "BTC")[0].kind, "error");
  }
});

test("describeOpenOrder: lado, tipo, preço, quantidade e total", () => {
  const d = describeOpenOrder({ side: "BUY", type: "LIMIT", price: 44000, origQty: 0.002, executedQty: 0, fromApp: true }, "BTC");
  assert.deepEqual(d, { side: "Compra", sideClass: "buy", type: "limite", price: "44.000,00", stop: "", qty: "0,002 BTC", total: "≈ 88,00 USDT", origin: "app" });
  const s = describeOpenOrder({ side: "SELL", type: "STOP_LOSS_LIMIT", price: 40000, stopPrice: 40100, origQty: 0.01, executedQty: 0.004, fromApp: false }, "BTC");
  assert.equal(s.stop, "disparo 40.100,00");
  assert.equal(s.qty, "0,01 BTC (executado 0,004)");
  assert.equal(s.origin, "fora do app");
});

test("describeUnresolved", () => {
  assert.equal(describeUnresolved(null), "");
  assert.match(describeUnresolved({ clientOrderId: "app-x", symbol: "BTCUSDT", reason: "sem confirmação da Binance" }), /app-x.*travadas/);
});
