// Alertas na página: corpo do formulário, estado na lista e link da notificação.
import { test } from "node:test";
import assert from "node:assert/strict";
import { alertBody, alertInput, alertStatus, chartAlertLines, sideWarning, suggestedTarget } from "../../public/components/price-chart/alerts/alertForm.js";
import { lineAt } from "../../public/components/price-chart/chart/alertLines.js";
import { parseAlertLink } from "../../public/core/alertLink.js";
import { parseAlertInput } from "../../server/alerts/model.js";

const FIELDS = { kind: "price", direction: "up", side: "any", target: "60000.5", note: "", cooldownMin: "5", sound: "Reminder", allAssets: true, repeat: false, insistent: false };

test("alertBody: o server aceita o corpo dos dois tipos", () => {
  const price = parseAlertInput(alertBody(FIELDS, "BTC"));
  assert.equal(price.target, 60000.5);
  assert.equal(price.asset, "BTC");
  assert.equal(parseAlertInput(alertBody({ ...FIELDS, kind: "order" }, "BTC")).asset, null);
  assert.equal(parseAlertInput(alertBody({ ...FIELDS, kind: "order", allAssets: false }, "BTC")).asset, "BTC");
});

test("suggestedTarget: sem preço fica vazio; par invertido não vira dízima", () => {
  assert.equal(suggestedTarget(null), "");
  assert.equal(suggestedTarget(1 / 3), "0.33333333");
  assert.equal(suggestedTarget(98123.45), "98123.45");
});

test("alertStatus", () => {
  const fmt = () => "14/12";
  assert.equal(alertStatus({ active: true, lastFiredAt: null }, fmt).text, "Ativo");
  assert.equal(alertStatus({ active: false, repeat: false, lastFiredAt: 1 }, fmt).text, "Disparou em 14/12");
  assert.equal(alertStatus({ active: false, repeat: true, lastFiredAt: 1 }, fmt).text, "Pausado");
});

test("parseAlertLink: só moeda e conta válidas", () => {
  assert.deepEqual(parseAlertLink("?moeda=BTC&conta=trade"), { asset: "BTC", account: "trade" });
  assert.deepEqual(parseAlertLink("?moeda=<b>&conta=x"), { asset: null, account: null });
  assert.deepEqual(parseAlertLink(""), { asset: null, account: null });
});

const SAVED = { id: "a", kind: "price", account: "main", asset: "BTC", direction: "up", target: 100, cooldownMin: 5, note: "", repeat: false, insistent: false, sound: "Reminder", active: true, label: "x", fireCount: 0 };
const LABELS = { main: "Acumulação", trade: "Trade" };

test("alertInput: mesma configuração, só o preço novo; o server aceita", () => {
  const body = alertInput(SAVED, 120);
  assert.equal(parseAlertInput(body).target, 120);
  assert.equal(body.direction, "up");
  assert.equal("label" in body || "id" in body || "account" in body, false);
  assert.equal(parseAlertInput(alertInput({ ...SAVED, kind: "order", asset: null, side: "BUY" })).side, "BUY");
});

test("chartAlertLines: só os de preço ativos da moeda, com a conta quando é a outra", () => {
  const alerts = [
    SAVED,
    { ...SAVED, id: "b", account: "trade", direction: "cross", note: "realizar" },
    { ...SAVED, id: "c", active: false },
    { ...SAVED, id: "d", asset: "ETH" },
    { ...SAVED, id: "e", kind: "order", asset: "BTC" },
  ];
  assert.deepEqual(chartAlertLines(alerts, "BTC", "main", LABELS), [
    { id: "a", price: 100, title: "Alerta ↑" },
    { id: "b", price: 100, title: "Alerta ↕ Trade · realizar" },
  ]);
});

test("sideWarning: avisa quando o alerta foi para o outro lado do preço", () => {
  assert.match(sideWarning("up", 100, 105), /já está acima/);
  assert.match(sideWarning("down", 100, 95), /já está abaixo/);
  assert.equal(sideWarning("up", 100, 95), null);
  assert.equal(sideWarning("cross", 100, 105), null);
  assert.equal(sideWarning("up", 100, null), null);
});

test("lineAt: a linha mais próxima dentro da tolerância", () => {
  const lines = [{ id: "a", y: 100 }, { id: "b", y: 106 }, { id: "c", y: null }];
  assert.equal(lineAt(lines, 104), "b");
  assert.equal(lineAt(lines, 102), "a");
  assert.equal(lineAt(lines, 120), null);
});
