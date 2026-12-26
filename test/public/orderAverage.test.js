// Preço médio das ordens executadas (public/components/price-chart/chart/orderAverage.js): médias, textos e etiquetas.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ORDER_AVG_DEFAULT,
  formatTotal,
  normalizeOrderAvgStyle,
  orderAverages,
  orderAvgDiffPct,
  orderAvgEmptyText,
  orderAvgEdgeAt,
  orderAvgEdgeIndex,
  orderAvgLabelPlace,
  orderAvgText,
} from "../../public/components/price-chart/chart/orderAverage.js";

const orders = [
  { time: 100, side: "BUY", qty: 1, price: 10 },
  { time: 150, side: "BUY", qty: 3, price: 20 },
  { time: 160, side: "SELL", qty: 2, price: 30 },
  { time: 200, side: "BUY", qty: 1, price: 99 }, // no fim (exclusivo): fora
  { time: 99, side: "SELL", qty: 1, price: 99 }, // antes do início: fora
];

test("orderAverages: média ponderada pela quantidade, por lado", () => {
  const { buy, sell } = orderAverages(orders, 100, 200);
  assert.deepEqual(buy, { avg: 70 / 4, count: 2, qty: 4, total: 70 });
  assert.deepEqual(sell, { avg: 30, count: 1, qty: 2, total: 60 });
});

test("orderAverages: início inclusivo, fim exclusivo", () => {
  assert.equal(orderAverages(orders, 100, 101).buy.count, 1);
  assert.equal(orderAverages(orders, 101, 200).buy.count, 1);
  assert.equal(orderAverages(orders, 200, 201).buy.avg, 99);
});

test("orderAverages: período sem ordens, lista vazia e ordens inválidas", () => {
  assert.deepEqual(orderAverages(orders, 300, 400), { buy: null, sell: null });
  assert.deepEqual(orderAverages(null, 0, 1e9), { buy: null, sell: null });
  const bad = [{ time: 1, side: "BUY", qty: 0, price: 5 }, { time: 1, side: "BUY", qty: 1, price: null }, { time: 1, side: "X", qty: 1, price: 1 }, null];
  assert.deepEqual(orderAverages(bad, 0, 10), { buy: null, sell: null });
});

test("normalizeOrderAvgStyle: Padrão é estável e lixo volta ao Padrão", () => {
  assert.equal(JSON.stringify(normalizeOrderAvgStyle(ORDER_AVG_DEFAULT)), JSON.stringify(ORDER_AVG_DEFAULT));
  assert.deepEqual(normalizeOrderAvgStyle(null), ORDER_AVG_DEFAULT);
  assert.deepEqual(
    normalizeOrderAvgStyle({ showBuys: 1, buyColor: "red", width: 7, lineStyle: "x", fontSize: 13, fillOpacity: "", fillColor: "#12" }),
    ORDER_AVG_DEFAULT
  );
  const s = normalizeOrderAvgStyle({ showSells: false, sellColor: "#112233", width: "3", lineStyle: "dashed", fillOpacity: 5 });
  assert.deepEqual(s, { ...ORDER_AVG_DEFAULT, showSells: false, sellColor: "#112233", width: 3, lineStyle: "dashed", fillOpacity: 1 });
});

test("orderAvgText: valor, número de ordens e quantidade conforme o estilo", () => {
  const stat = { avg: 1234.5, count: 4, qty: 0.02134, total: 356.1234 };
  const fmt = (v) => v.toFixed(2);
  assert.equal(orderAvgText("BUY", stat, ORDER_AVG_DEFAULT, fmt, "USDT"), "Média compras: 1234.50 · 4 ordens · 356,12 USDT");
  assert.equal(orderAvgText("SELL", { ...stat, count: 1 }, { ...ORDER_AVG_DEFAULT, showTotal: false }, fmt), "Média vendas: 1234.50 · 1 ordem");
  assert.equal(orderAvgText("SELL", stat, { ...ORDER_AVG_DEFAULT, showTotal: false, showCount: false }, fmt), "Média vendas: 1234.50");
});

test("orderAvgDiffPct: vendas sobre compras; null sem um dos lados", () => {
  assert.ok(Math.abs(orderAvgDiffPct({ avg: 100 }, { avg: 156 }) - 56) < 1e-9);
  assert.ok(Math.abs(orderAvgDiffPct({ avg: 100 }, { avg: 80 }) + 20) < 1e-9);
  assert.equal(orderAvgDiffPct({ avg: 100 }, undefined), null);
  assert.equal(orderAvgDiffPct(null, { avg: 100 }), null);
});

test("orderAvgText: diferença em % só na etiqueta das vendas e se ligada", () => {
  const stat = { avg: 2, count: 2, qty: 1, total: 2 };
  const fmt = (v) => v.toFixed(2);
  const only = { ...ORDER_AVG_DEFAULT, showCount: false, showTotal: false };
  assert.equal(orderAvgText("SELL", stat, only, fmt, "", 56.412), "Média vendas: 2.00 · +56,41%");
  assert.equal(orderAvgText("SELL", stat, only, fmt, "", -3.5), "Média vendas: 2.00 · -3,50%");
  assert.equal(orderAvgText("SELL", stat, ORDER_AVG_DEFAULT, fmt, "USDT", 56.412), "Média vendas: 2.00 · 2 ordens · 2,00 USDT · +56,41%");
  assert.equal(orderAvgText("BUY", stat, only, fmt, "", 56.412), "Média compras: 2.00");
  assert.equal(orderAvgText("SELL", stat, { ...only, showDiff: false }, fmt, "", 56.412), "Média vendas: 2.00");
  // desenho salvo antes da opção existir: nasce ligada
  assert.equal(normalizeOrderAvgStyle({ showCount: false }).showDiff, true);
});

test("formatTotal: sempre 2 casas", () => {
  assert.equal(formatTotal(1234.5678), "1.234,57");
  assert.equal(formatTotal(5), "5,00");
});

test("orderAvgEmptyText: aviso conforme os lados ligados", () => {
  assert.equal(orderAvgEmptyText(ORDER_AVG_DEFAULT), "Sem ordens executadas no período");
  assert.equal(orderAvgEmptyText({ showBuys: true, showSells: false }), "Sem compras executadas no período");
  assert.equal(orderAvgEmptyText({ showBuys: false, showSells: true }), "Sem vendas executadas no período");
  assert.equal(orderAvgEmptyText({ showBuys: false, showSells: false }), null);
});

test("orderAvgLabelPlace: cabe no período = centralizada, acima ou abaixo da linha", () => {
  const above = orderAvgLabelPlace(100, 400, 200, 100, 800, true, 12, 2);
  assert.equal(above.align, "center");
  assert.equal(above.x, 250);
  assert.equal(above.baseline, "bottom");
  assert.ok(above.y < 200 && above.box[2].y <= 200); // fundo inteiro acima da linha
  const below = orderAvgLabelPlace(100, 400, 200, 100, 800, false, 12, 2);
  assert.equal(below.baseline, "top");
  assert.ok(below.y > 200 && below.box[0].y >= 200);
});

test("orderAvgLabelPlace: período estreito = ao lado (direita; sem espaço, esquerda)", () => {
  const right = orderAvgLabelPlace(100, 120, 200, 100, 800, true, 12);
  assert.equal(right.align, "left");
  assert.ok(right.x > 120);
  assert.equal(right.baseline, "middle");
  assert.equal(right.y, 200);
  const left = orderAvgLabelPlace(700, 720, 200, 100, 800, true, 12);
  assert.equal(left.align, "right");
  assert.ok(left.x < 700);
  assert.ok(left.box[0].x >= 700 - 6 - 100 - 4 - 1e-9);
  // sem espaço em lugar nenhum: centralizada no período mesmo assim
  assert.equal(orderAvgLabelPlace(40, 60, 200, 100, 100, true, 12).align, "center");
});

test("normalizeOrderAvgStyle: posição das etiquetas de compras e vendas", () => {
  const s = normalizeOrderAvgStyle({ buyLabelPos: "below", sellLabelPos: "left" });
  assert.equal(s.buyLabelPos, "below");
  assert.equal(s.sellLabelPos, "left");
  assert.equal(normalizeOrderAvgStyle({ buyLabelPos: "meio" }).buyLabelPos, "auto");
});

test("orderAvgLabelPlace: posição escolhida vale mesmo sem caber ou com espaço", () => {
  // período largo, mas pedida à direita/esquerda: fica ao lado, na altura da linha
  const right = orderAvgLabelPlace(100, 400, 200, 100, 800, true, 12, 2, "right");
  assert.deepEqual([right.align, right.baseline, right.y], ["left", "middle", 200]);
  assert.ok(right.x > 400);
  const left = orderAvgLabelPlace(100, 400, 200, 100, 800, true, 12, 2, "left");
  assert.equal(left.align, "right");
  assert.ok(left.x < 100);
  // período estreito, mas pedida abaixo: centralizada no período, abaixo da linha (above é ignorado)
  const below = orderAvgLabelPlace(100, 120, 200, 100, 800, true, 12, 2, "below");
  assert.deepEqual([below.align, below.x, below.baseline], ["center", 110, "top"]);
  assert.ok(below.y > 200);
  const above = orderAvgLabelPlace(100, 400, 200, 100, 800, false, 12, 2, "above");
  assert.equal(above.baseline, "bottom");
});

test("orderAvgEdgeAt: borda ao alcance do mouse; período estreito = a mais próxima", () => {
  assert.equal(orderAvgEdgeAt(103, 100, 400, 6), "start");
  assert.equal(orderAvgEdgeAt(395, 100, 400, 6), "end");
  assert.equal(orderAvgEdgeAt(250, 100, 400, 6), null);
  assert.equal(orderAvgEdgeAt(90, 100, 400, 6), null);
  assert.equal(orderAvgEdgeAt(101, 100, 104, 6), "start");
  assert.equal(orderAvgEdgeAt(103, 100, 104, 6), "end");
});

test("orderAvgEdgeIndex: pegar a borda não muda a vela; arrastar acompanha e pode inverter", () => {
  // período das velas 10 a 20: bordas em 9,5 e 20,5
  for (const off of [-0.4, 0, 0.4]) {
    assert.equal(orderAvgEdgeIndex(20.5 + off, 10), 20);
    assert.equal(orderAvgEdgeIndex(9.5 + off, 20), 10);
  }
  assert.equal(orderAvgEdgeIndex(23.5, 10), 23);
  assert.equal(orderAvgEdgeIndex(6.5, 20), 7);
  // não passa da outra ponta antes de cruzá-la; depois, o período inverte
  assert.equal(orderAvgEdgeIndex(10.1, 10), 10);
  assert.equal(orderAvgEdgeIndex(9.8, 10), 10);
  assert.equal(orderAvgEdgeIndex(6.5, 10), 7);
});
