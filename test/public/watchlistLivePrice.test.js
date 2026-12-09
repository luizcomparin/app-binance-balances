// Preço da lista de moedas sincronizado com o gráfico (withLivePrice em public/components/price-chart/watchlist.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { withLivePrice } from "../../public/components/price-chart/watchlist.js";

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `esperado ${b}, veio ${a}`);

test("withLivePrice: troca o preço e recalcula a variação sobre a mesma abertura de 24h", () => {
  // 110 com +10% → abertura 100; no gráfico 121 → +21%
  const r = withLivePrice({ asset: "BTC", priceUSDT: 110, change24hPct: 10 }, 121);
  assert.equal(r.priceUSDT, 121);
  close(r.change24hPct, 21);
  assert.equal(r.asset, "BTC");
});

test("withLivePrice: sem preço do gráfico, devolve o item como veio", () => {
  const item = { asset: "XRP", priceUSDT: 0.8, change24hPct: 2 };
  assert.equal(withLivePrice(item, null), item);
  assert.equal(withLivePrice(item, NaN), item);
});

test("withLivePrice: sem variação conhecida, só troca o preço", () => {
  const r = withLivePrice({ asset: "SOL", priceUSDT: 60, change24hPct: null }, 61);
  assert.equal(r.priceUSDT, 61);
  assert.equal(r.change24hPct, null);
});
