// Alteração de ordem pelo gráfico: regras puras (order-edit/orderEdit.js), troca na lista e a interação com a linha.
import { test } from "node:test";
import assert from "node:assert/strict";
import { editBlocked, freedByCancel, isUnchanged, linkEdit, parseNumber, stopReached } from "../../public/components/order-edit/orderEdit.js";
import { formatQty } from "../../public/core/format.js";
import { placedOpenOrder, withOpenOrder, withoutOpenOrder } from "../../public/components/price-chart/openOrdersOnChart.js";
import { createOrderLines } from "../../public/components/price-chart/chart/orderLines.js";

const ORDER = { symbol: "SHIBUSDT", orderId: 1, orderListId: -1, side: "BUY", type: "LIMIT", status: "NEW", timeInForce: "GTC", price: "0.00000306", origQty: "663398.00", executedQty: "0.00", icebergQty: "0.00" };

test("editBlocked: só o que o app recria por inteiro", () => {
  assert.equal(editBlocked(ORDER), null);
  assert.equal(editBlocked({ ...ORDER, type: "LIMIT_MAKER" }), null);
  assert.equal(editBlocked({ ...ORDER, type: "STOP_LOSS_LIMIT", isWorking: false }), null);
  for (const change of [{ symbol: "SHIBBRL" }, { orderListId: 5 }, { type: "TAKE_PROFIT" }, { status: "PARTIALLY_FILLED" }, { executedQty: "1" }, { status: "CANCELED" }, { icebergQty: "10" }, { trailingDelta: 100 }, { pegPriceType: "PRIMARY_PEG" }, { timeInForce: "FOK" }, { type: "STOP_LOSS_LIMIT", isWorking: true }]) {
    assert.ok(editBlocked({ ...ORDER, ...change }), JSON.stringify(change));
  }
  assert.ok(editBlocked(null));
});

test("stopReached: venda dispara na queda, compra na alta; sem preço, bloqueia", () => {
  const o = { type: "STOP_LOSS_LIMIT", stopPrice: "100" };
  assert.equal(stopReached({ ...o, side: "SELL" }, 101), null);
  assert.ok(stopReached({ ...o, side: "SELL" }, 100));
  assert.equal(stopReached({ ...o, side: "BUY" }, 99), null);
  assert.ok(stopReached({ ...o, side: "BUY" }, 100));
  assert.ok(stopReached({ ...o, side: "BUY" }, undefined));
  assert.equal(stopReached({ ...o, type: "LIMIT", side: "BUY" }, 100), null);
});

test("freedByCancel: USDT na compra, moeda na venda", () => {
  assert.deepEqual(freedByCancel({ side: "BUY", price: "2", origQty: "10", executedQty: "0" }), { base: 0, quote: 20 });
  assert.deepEqual(freedByCancel({ side: "SELL", price: "2", origQty: "10", executedQty: "4" }), { base: 6, quote: 0 });
});

test("linkEdit: quantidade manda no total; total manda na quantidade, no passo do par", () => {
  assert.deepEqual(linkEdit({ price: 2, quantity: 10.7 }, "quantity", "1"), { quantity: "10", total: 20 });
  assert.deepEqual(linkEdit({ price: 2, total: 21 }, "total", "1"), { quantity: "10", total: 20 });
  assert.deepEqual(linkEdit({ price: 2, total: 1 }, "total", "1"), { quantity: "", total: null });
  assert.deepEqual(linkEdit({ price: null, quantity: 10 }, "quantity", "1"), { quantity: "10", total: null });
  assert.equal(linkEdit({ price: null, total: 10 }, "total", "1").quantity, "");
  assert.equal(linkEdit({ price: 2, quantity: null }, "quantity", "1").quantity, "");
});

test("parseNumber: pt-BR, com ponto de milhar; o que a janela mostra volta igual", () => {
  for (const [text, n] of [["556.776", 556776], ["1.663.398", 1663398], ["1.234,56", 1234.56], ["0,00000273", 0.00000273], ["0.00000273", 0.00000273], ["0.005", 0.005], ["5.5", 5.5], ["556776", 556776], ["5,", 5], [",5", 0.5], [" 1 000 ", 1000]]) {
    assert.equal(parseNumber(text), n, text);
  }
  for (const bad of ["", "abc", "-1", "1,000.5", "1.23.456", "1,2,3", "1e5", ".", null]) assert.equal(parseNumber(bad), null, String(bad));
  for (const n of [556776, 0.00000273, 49000.12, 1.234, 1234.5678, 0.00014, 1e9]) assert.equal(parseNumber(formatQty(n)), n);
});

test("isUnchanged compara valores, não textos", () => {
  assert.ok(isUnchanged(ORDER, { price: "0.000003060", quantity: "663398" }));
  assert.ok(!isUnchanged(ORDER, { price: "0.00000307", quantity: "663398" }));
});

test("lista: a ordem antiga sai e a nova entra", () => {
  const placed = placedOpenOrder({ ...ORDER, orderId: 2, price: "0.00000300" }, "SHIB");
  assert.deepEqual(withOpenOrder(withoutOpenOrder([ORDER, { orderId: 7 }], "1"), placed).map((o) => o.orderId), [7, 2]);
});

// ---------- linha no gráfico (DOM falso: 1 px = 1 de preço, y = 100 - preço) ----------

function setup(t, { orders = [{ id: "1", price: 50, movable: true }], enabled = true } = {}) {
  const target = () => {
    const handlers = {};
    return { handlers, addEventListener: (type, fn) => (handlers[type] ??= []).push(fn) };
  };
  const win = target();
  const doc = target();
  const classes = new Set();
  const container = Object.assign(target(), {
    getBoundingClientRect: () => ({ left: 0, top: 0 }),
    classList: { toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)), remove: (c) => classes.delete(c) },
  });
  const old = { window: globalThis.window, document: globalThis.document };
  Object.assign(globalThis, { window: win, document: doc });
  t.after(() => Object.assign(globalThis, old));
  const edits = [];
  const state = { orders, busy: false };
  const lines = createOrderLines({
    container,
    getSeries: () => ({ priceToCoordinate: (p) => 100 - p, coordinateToPrice: (y) => 100 - y }),
    getOrders: () => state.orders,
    inPane: () => true,
    isBusy: () => state.busy,
    round: Math.round,
    redraw: () => {},
    onEdit: (id, price) => edits.push([id, price]),
  });
  lines.setEnabled(enabled);
  // dispara no container e depois na window; devolve quem foi barrado
  const fire = (type, y, extra = {}) => {
    const e = { clientX: 10, clientY: y, button: 0, stopped: false, prevented: false, stopImmediatePropagation() { this.stopped = true; }, preventDefault() { this.prevented = true; }, ...extra };
    for (const h of container.handlers[type] ?? []) if (!e.stopped) h(e);
    if (type.startsWith("pointer")) for (const h of win.handlers[type] ?? []) h(e);
    return e;
  };
  const press = (y) => (fire("pointerdown", y), fire("mousedown", y));
  const click = (y) => (press(y), fire("pointerup", y));
  const esc = () => doc.handlers.keydown.forEach((h) => h({ key: "Escape" }));
  return { lines, edits, state, fire, press, click, esc, classes };
}

test("linha: o primeiro clique seleciona; só o segundo, arrastando, move o preço e abre a janela ao soltar", (t) => {
  const s = setup(t);
  assert.equal(s.press(50).prevented, false); // não selecionada: o arraste é do gráfico
  s.fire("pointermove", 30);
  s.fire("pointerup", 30);
  assert.equal(s.lines.active(), null);
  s.click(50);
  assert.deepEqual(s.lines.active(), { id: "1", price: null });
  assert.equal(s.press(50).prevented, true);
  s.fire("pointermove", 40);
  assert.deepEqual(s.lines.active(), { id: "1", price: 60 });
  assert.deepEqual(s.edits, []);
  s.fire("pointerup", 40);
  assert.deepEqual(s.edits, [["1", 60]]);
  assert.deepEqual(s.lines.active(), { id: "1", price: 60 }); // fica onde foi solta até a janela fechar
  s.lines.release();
  assert.deepEqual(s.lines.active(), { id: "1", price: null });
});

test("linha: clique duplo abre a janela sem mudar o preço", (t) => {
  const s = setup(t);
  s.click(50);
  s.click(51);
  s.fire("dblclick", 51);
  assert.deepEqual(s.edits, [["1", null]]);
});

test("linha: voltar ao lugar, Esc, ou a ordem sumir durante o arraste não abre nada", (t) => {
  const s = setup(t);
  s.click(50);
  s.press(50);
  s.fire("pointermove", 40);
  s.fire("pointermove", 50);
  s.fire("pointerup", 50);
  s.press(50);
  s.fire("pointermove", 40);
  s.esc();
  s.fire("pointerup", 40);
  s.press(50);
  s.fire("pointermove", 40);
  s.state.orders = [];
  s.fire("pointerup", 40);
  assert.deepEqual(s.edits, []);
  assert.equal(s.lines.active()?.price ?? null, null);
});

test("linha: ordem que não pode ser alterada não arrasta, mas o clique duplo explica o motivo", (t) => {
  const s = setup(t, { orders: [{ id: "1", price: 50, movable: false }] });
  s.click(50);
  assert.equal(s.press(50).prevented, false);
  s.fire("pointermove", 40);
  s.fire("pointerup", 40);
  assert.deepEqual(s.edits, []);
  s.fire("dblclick", 50);
  assert.deepEqual(s.edits, [["1", null]]);
});

test("linha: cursor de clique só com o modo ligado e fora de outra ferramenta; desligar solta tudo", (t) => {
  const s = setup(t, { enabled: false });
  s.fire("pointermove", 50);
  assert.equal(s.classes.has("is-order-hover"), false);
  s.click(50);
  s.fire("dblclick", 50);
  assert.deepEqual([s.lines.active(), s.edits], [null, []]);
  s.lines.setEnabled(true);
  s.fire("pointermove", 50);
  assert.equal(s.classes.has("is-order-hover"), true);
  s.fire("pointermove", 80);
  assert.equal(s.classes.has("is-order-hover"), false);
  s.state.busy = true;
  s.click(50);
  assert.equal(s.lines.active(), null);
  s.state.busy = false;
  s.click(50);
  s.lines.setEnabled(false);
  assert.equal(s.lines.active(), null);
});
