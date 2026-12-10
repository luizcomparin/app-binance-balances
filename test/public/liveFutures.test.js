// Futuros do tempo real encaixados nos dados do REST (public/components/price-chart/liveFutures.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { addLiveLiquidations, fundingCountdownText, liveOnlyLiquidations, withLiveOi } from "../../public/components/price-chart/liveFutures.js";

const H = 3600000;

test("withLiveOi: valor atual no fim; o ponto ao vivo anterior sai", () => {
  const oi = [{ t: 0, v: 10 }, { t: H, v: 11 }];
  const a = withLiveOi(oi, { t: H + 5, v: 12 });
  assert.deepEqual(a.at(-1), { t: H + 5, v: 12, live: true });
  const b = withLiveOi(a, { t: H + 10, v: 13 });
  assert.equal(b.length, 3);
  assert.equal(b.at(-1).v, 13);
  assert.deepEqual(withLiveOi(b, null), oi);
  // mais antigo que o último do histórico: não entra
  assert.deepEqual(withLiveOi(oi, { t: H, v: 99 }), oi);
});

test("addLiveLiquidations: soma no período da liquidação, também em by.Binance", () => {
  const rows = [{ t: 0, long: 100, short: 50, by: { Binance: { long: 60, short: 20 }, Bybit: { long: 40, short: 30 } } }];
  const r = addLiveLiquidations(rows, [{ t: 10 * 60000, side: "long", usd: 5 }], H, 1000);
  assert.equal(r[0].long, 105);
  assert.equal(r[0].by.Binance.long, 65);
  assert.equal(r[0].by.Bybit.long, 40);
  assert.equal(rows[0].long, 100); // não altera o original
});

test("addLiveLiquidations: período novo vira linha nova no fim", () => {
  const rows = [{ t: 0, long: 1, short: 1, by: {} }];
  const r = addLiveLiquidations(rows, [{ t: H + 1, side: "short", usd: 7 }], H, 0);
  assert.deepEqual(r[1], { t: H, long: 0, short: 7, by: { Binance: { long: 0, short: 7 } } });
});

test("addLiveLiquidations: antes de `since` (já na Coinalyze) ou sem eventos, devolve as mesmas linhas", () => {
  const rows = [{ t: 0, long: 1, short: 1, by: {} }];
  assert.equal(addLiveLiquidations(rows, [{ t: 500, side: "long", usd: 3 }], H, 1000), rows);
  assert.equal(addLiveLiquidations(rows, [], H, 0), rows);
});

test("fundingCountdownText: horas e minutos até a cobrança", () => {
  assert.equal(fundingCountdownText(H * 2 + 13 * 60000, 0), "em 2h13");
  assert.equal(fundingCountdownText(7 * 60000 - 1, 0), "em 7 min");
  assert.equal(fundingCountdownText(0, 5), "");
  assert.equal(fundingCountdownText(undefined, 0), "");
});

test("liveOnlyLiquidations: vazio, só Binance, e recebe as liquidações posteriores", () => {
  const d = liveOnlyLiquidations("BTC", 1000);
  assert.equal(d.available, true);
  assert.equal(d.reason, "no-key");
  const rows = addLiveLiquidations(d.rows, [{ t: 500, side: "long", usd: 9 }, { t: 2000, side: "short", usd: 4 }], H, d.generatedAt);
  assert.deepEqual(rows, [{ t: 0, long: 0, short: 4, by: { Binance: { long: 0, short: 4 } } }]);
});
