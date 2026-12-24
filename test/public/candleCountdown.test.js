// Eixo de tempo: contagem regressiva até o fechamento da vela e datas futuras (public/components/price-chart/chart/axis.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { candleCloseMs, formatCountdown, futureBarCount, FUTURE_BARS_MAX, FUTURE_BARS_MIN } from "../../public/components/price-chart/chart/axis.js";

const at = (iso) => Date.parse(iso);

test("candleCloseMs: fronteiras UTC da Binance", () => {
  const now = at("2026-11-29T13:25:10Z"); // domingo
  assert.equal(candleCloseMs(now, "1h"), at("2026-11-29T14:00:00Z"));
  assert.equal(candleCloseMs(now, "4h"), at("2026-11-29T16:00:00Z"));
  assert.equal(candleCloseMs(now, "1d"), at("2026-11-30T00:00:00Z"));
  assert.equal(candleCloseMs(now, "1w"), at("2026-11-30T00:00:00Z"), "semana fecha na segunda 00:00 UTC");
  assert.equal(candleCloseMs(at("2026-11-30T00:00:00Z"), "1w"), at("2026-12-07T00:00:00Z"), "na virada já conta a próxima");
  assert.equal(candleCloseMs(now, "1M"), at("2026-12-01T00:00:00Z"));
  assert.equal(candleCloseMs(at("2026-12-15T00:00:00Z"), "1M"), at("2027-01-01T00:00:00Z"), "dezembro vira o ano");
  assert.equal(candleCloseMs(now, "lixo"), null, "tamanho desconhecido");
});

test("candleCloseMs: demais tamanhos de vela da Binance", () => {
  const now = at("2026-11-29T13:25:10Z");
  assert.equal(candleCloseMs(now, "1s"), at("2026-11-29T13:25:11Z"));
  assert.equal(candleCloseMs(now, "1m"), at("2026-11-29T13:26:00Z"));
  assert.equal(candleCloseMs(now, "3m"), at("2026-11-29T13:27:00Z"));
  assert.equal(candleCloseMs(now, "15m"), at("2026-11-29T13:30:00Z"));
  assert.equal(candleCloseMs(now, "30m"), at("2026-11-29T13:30:00Z"));
  assert.equal(candleCloseMs(now, "2h"), at("2026-11-29T14:00:00Z"));
  assert.equal(candleCloseMs(now, "6h"), at("2026-11-29T18:00:00Z"));
  assert.equal(candleCloseMs(now, "8h"), at("2026-11-29T16:00:00Z"));
  assert.equal(candleCloseMs(now, "12h"), at("2026-11-30T00:00:00Z"));
});

test("candleCloseMs: vela de 3 dias com a grade da Binance (abre em 07/12, 10/12, 13/12/2026)", () => {
  assert.equal(candleCloseMs(at("2026-12-15T04:36:00Z"), "3d"), at("2026-12-16T00:00:00Z"));
  assert.equal(candleCloseMs(at("2026-12-13T00:00:00Z"), "3d"), at("2026-12-16T00:00:00Z"), "na abertura conta a vela inteira");
  assert.equal(candleCloseMs(at("2026-12-12T23:59:59Z"), "3d"), at("2026-12-13T00:00:00Z"));
});

test("formatCountdown: mm:ss, hh:mm:ss e dias", () => {
  assert.equal(formatCountdown(65_000), "01:05");
  assert.equal(formatCountdown(3 * 3600_000 + 5_000), "03:00:05");
  assert.equal(formatCountdown(2 * 86400_000 + 3600_000), "2d 01:00:00");
  assert.equal(formatCountdown(999), "00:00", "frações de segundo arredondam para baixo");
  assert.equal(formatCountdown(-5), "00:00");
});

test("futureBarCount: velas vazias das datas futuras do eixo", () => {
  assert.equal(futureBarCount(0), FUTURE_BARS_MIN);
  assert.equal(futureBarCount(120), FUTURE_BARS_MIN, "poucas velas: o mínimo");
  assert.equal(futureBarCount(1500), 1500, "tantas quanto as velas carregadas");
  assert.equal(futureBarCount(9000), FUTURE_BARS_MAX, "teto");
  assert.equal(futureBarCount(NaN), FUTURE_BARS_MIN);
});
