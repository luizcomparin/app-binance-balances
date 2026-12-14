// Alertas na página: corpo do formulário, estado na lista e link da notificação.
import { test } from "node:test";
import assert from "node:assert/strict";
import { alertBody, alertStatus, suggestedTarget } from "../../public/components/price-chart/alerts/alertForm.js";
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
