// Aparência das linhas das ordens abertas (public/components/price-chart/chart/openOrderStyle.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { isTemplateKey } from "../../public/components/price-chart/chartTemplates.js";
import {
  normalizeOrderLineSettings,
  openOrderTitle,
  ORDER_LINE_DEFAULT,
  orderLineOptions,
} from "../../public/components/price-chart/chart/openOrderStyle.js";

const order = { qty: 0.5, order: { quoteAsset: "USDT", price: "100" } };
const withSettings = (changes) => normalizeOrderLineSettings({ ...ORDER_LINE_DEFAULT, ...changes });

test("normalizeOrderLineSettings: sem nada salvo, o padrão; campos inválidos voltam ao padrão", () => {
  for (const raw of [null, undefined, "x", {}]) assert.deepEqual(normalizeOrderLineSettings(raw), ORDER_LINE_DEFAULT);
  const bad = { buyColor: "red", buyOpacity: "x", buyWidth: 9, buyStyle: "toString", showLabel: 0, sideText: "constructor" };
  assert.deepEqual(normalizeOrderLineSettings(bad), ORDER_LINE_DEFAULT);
});

test("normalizeOrderLineSettings: aceita valores válidos (espessura em texto, vinda do select) e limita a opacidade", () => {
  const s = withSettings({ buyColor: "#112233", buyWidth: "3", sellStyle: "dashed", sellOpacity: 7, buyOpacity: 0, showQty: false });
  assert.deepEqual([s.buyColor, s.buyWidth, s.sellStyle, s.sellOpacity, s.buyOpacity, s.showQty], ["#112233", 3, "dashed", 1, 0.05, false]);
  assert.equal(s.sellColor, ORDER_LINE_DEFAULT.sellColor); // um lado não mexe no outro
});

test("orderLineOptions: o padrão é a linha pontilhada de 1 px; cada lado usa o seu estilo", () => {
  assert.deepEqual(orderLineOptions(ORDER_LINE_DEFAULT, "buy", false), {
    color: "rgba(82, 255, 168, 0.6)",
    lineWidth: 1,
    lineStyle: "dotted",
    axisLabelVisible: true,
    axisLabelColor: "",
    axisLabelTextColor: "",
  });
  const s = withSettings({ sellColor: "#0000ff", sellOpacity: 1, sellLabelCustom: true, sellLabelColor: "#111111", sellLabelTextColor: "#eeeeee" });
  const sell = orderLineOptions(s, "sell", false);
  assert.deepEqual([sell.color, sell.axisLabelColor, sell.axisLabelTextColor], ["rgba(0, 0, 255, 1)", "#111111", "#eeeeee"]);
});

test("orderLineOptions: selecionada, fica contínua, opaca, mais grossa (até 4 px) e com a etiqueta", () => {
  const s = withSettings({ buyWidth: 4, showLabel: false });
  assert.equal(orderLineOptions(s, "buy", false).axisLabelVisible, false);
  const on = orderLineOptions(s, "buy", true);
  assert.deepEqual([on.color, on.lineWidth, on.lineStyle, on.axisLabelVisible], ["#52ffa8", 4, "solid", true]);
  assert.equal(orderLineOptions(ORDER_LINE_DEFAULT, "sell", true).lineWidth, 2);
});

test("openOrderTitle: só as partes ligadas; o total acompanha o preço do arraste", () => {
  assert.equal(openOrderTitle(ORDER_LINE_DEFAULT, "buy", order), "C 0,5 · 50,00 USDT");
  assert.equal(openOrderTitle(ORDER_LINE_DEFAULT, "sell", order, 200), "V 0,5 · 100,00 USDT");
  assert.equal(openOrderTitle(withSettings({ sideText: "word", showQty: false }), "sell", order), "Venda 50,00 USDT");
  assert.equal(openOrderTitle(withSettings({ sideText: "none", showTotal: false }), "buy", order), "0,5");
  assert.equal(openOrderTitle(withSettings({ sideText: "none", showTotal: false, showQty: false }), "buy", order), "");
});

test("openOrderTitle: ordem alterável começa com o lápis, mesmo com as outras partes desligadas", () => {
  assert.equal(openOrderTitle(ORDER_LINE_DEFAULT, "buy", order, null, true), "✎ C 0,5 · 50,00 USDT");
  assert.equal(openOrderTitle(withSettings({ sideText: "none", showTotal: false, showQty: false }), "buy", order, null, true), "✎");
});

test("as configurações entram nos layouts do gráfico", () => {
  assert.ok(isTemplateKey("priceChartOrderLines"));
});
