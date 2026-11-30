// Contagem regressiva até o fechamento da vela (public/components/price-chart/chart/axis.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { candleCloseMs, formatCountdown } from "../../public/components/price-chart/chart/axis.js";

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
  assert.equal(candleCloseMs(now, "15m"), null);
});

test("formatCountdown: mm:ss, hh:mm:ss e dias", () => {
  assert.equal(formatCountdown(65_000), "01:05");
  assert.equal(formatCountdown(3 * 3600_000 + 5_000), "03:00:05");
  assert.equal(formatCountdown(2 * 86400_000 + 3600_000), "2d 01:00:00");
  assert.equal(formatCountdown(999), "00:00", "frações de segundo arredondam para baixo");
  assert.equal(formatCountdown(-5), "00:00");
});
