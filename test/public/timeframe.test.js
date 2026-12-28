// Período × tamanho de vela (public/components/price-chart/timeframe.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  clampWindow,
  DAY,
  INTERVAL_MS,
  isIntraday,
  MAX_CANDLES,
  parseFavoriteIntervals,
  rangeDays,
  rangeForSpan,
  rangeWindow,
  recommendedInterval,
  sourcePeriod,
  toggleFavoriteInterval,
} from "../../public/components/price-chart/timeframe.js";
import { CHART_INTERVALS } from "../../server/services/priceChart.js";

test("velas favoritas: leitura tolerante e ordem da menor para a maior", () => {
  assert.deepEqual(parseFavoriteIntervals(null), []);
  assert.deepEqual(parseFavoriteIntervals("{quebrado"), []);
  assert.deepEqual(parseFavoriteIntervals('{"a":1}'), []);
  assert.deepEqual(parseFavoriteIntervals('["1M","4h","lixo","1m","4h"]'), ["1m", "4h", "1M"]);
});

test("toggleFavoriteInterval: põe, tira e ignora vela desconhecida", () => {
  assert.deepEqual(toggleFavoriteInterval([], "1d"), ["1d"]);
  assert.deepEqual(toggleFavoriteInterval(["1d"], "15m"), ["15m", "1d"]);
  assert.deepEqual(toggleFavoriteInterval(["15m", "1d"], "15m"), ["1d"]);
  assert.deepEqual(toggleFavoriteInterval(["1d"], "lixo"), ["1d"]);
});

test("rangeDays: presets, personalizado e padrão", () => {
  assert.equal(rangeDays("7d"), 7);
  assert.equal(rangeDays("6m"), 182);
  assert.equal(rangeDays("2y"), 730);
  assert.equal(rangeDays("all"), Infinity);
  assert.equal(rangeDays("3m"), 90, "mês = 30 dias");
  assert.equal(rangeDays("2y"), 730);
  assert.equal(rangeDays("10d"), 10);
  assert.equal(rangeDays("lixo"), 30, "valor inválido cai em 30 dias");
});

test("rangeForSpan: período que corresponde ao trecho visível", () => {
  assert.equal(rangeForSpan(8, "1y"), "7d");
  assert.equal(rangeForSpan(0.5, "1y"), "7d", "menos que o menor botão");
  assert.equal(rangeForSpan(200, "1y"), "6m");
  assert.equal(rangeForSpan(700, "1y"), "2y");
  assert.equal(rangeForSpan(4 * 365, "1y"), "4y", "acima de 2 anos: personalizado em anos");
  assert.equal(rangeForSpan(48, "45d"), "45d", "perto do período atual: mantém o personalizado");
  assert.equal(rangeForSpan(45, "1y"), "30d");
  assert.equal(rangeForSpan(3400, "9y", true), "all", "histórico inteiro na tela");
  assert.equal(rangeForSpan(3000, "all"), "8y", "saiu do Tudo");
  assert.equal(rangeForSpan(100, "1y", true), "1y", "moeda nova: o período já cobre todo o histórico");
});

test("recommendedInterval: a menor vela com até ~500 velas na tela", () => {
  assert.equal(recommendedInterval(7), "1h", "168 velas de 1h");
  assert.equal(recommendedInterval(30), "4h", "720 de 1h é demais; 180 de 4h");
  assert.equal(recommendedInterval(365), "1d");
  assert.equal(recommendedInterval(730), "1w", "730 diárias é demais");
  assert.equal(recommendedInterval(Infinity), "1w");
});

test("rangeWindow: termina agora; 'all' começa em 0", () => {
  assert.deepEqual(rangeWindow("all"), { fromMs: 0, toMs: null });
  const w = rangeWindow("7d");
  assert.equal(w.toMs, null);
  assert.ok(Math.abs(w.fromMs - (Date.now() - 7 * DAY)) < 1000);
});

test("clampWindow: encurta o início para caber em MAX_CANDLES da vela escolhida", () => {
  assert.equal(MAX_CANDLES, 3000);
  const w = clampWindow({ fromMs: 0, toMs: null }, "1h");
  assert.ok(Math.abs(w.fromMs - (Date.now() - MAX_CANDLES * INTERVAL_MS["1h"])) < 1000);
  assert.equal(clampWindow({ fromMs: 0, toMs: null }, "1w").fromMs, 0, "'Tudo' em semanal cabe inteiro");
  const end = Date.UTC(2026, 0, 1);
  const curta = clampWindow({ fromMs: end - 10 * DAY, toMs: end }, "1d");
  assert.equal(curta.fromMs, end - 10 * DAY, "janela que já cabe não muda");
});

test("tamanhos de vela: os da Binance, iguais aos aceitos pelo server", () => {
  const all = Object.keys(INTERVAL_MS);
  assert.deepEqual(all, ["1s", "1m", "3m", "5m", "15m", "30m", "1h", "2h", "4h", "6h", "8h", "12h", "1d", "3d", "1w", "2w", "3w", "1M", "2M", "3M", "6M", "12M"]);
  assert.deepEqual([...CHART_INTERVALS].sort(), [...all].sort());
});

test("isIntraday: velas menores que 1 dia", () => {
  for (const i of ["1s", "15m", "1h", "12h"]) assert.equal(isIntraday(i), true, i);
  for (const i of ["1d", "3d", "1w", "1M"]) assert.equal(isIntraday(i), false, i);
});

test("sourcePeriod: futuros e liquidações em 1h, 4h ou 1d sem passar da vela", () => {
  for (const i of ["1s", "1m", "30m", "1h", "2h"]) assert.equal(sourcePeriod(i), "1h", i);
  for (const i of ["4h", "6h", "8h", "12h"]) assert.equal(sourcePeriod(i), "4h", i);
  for (const i of ["1d", "3d", "1w", "1M"]) assert.equal(sourcePeriod(i), "1d", i);
});
