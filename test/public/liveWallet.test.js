// Carteira no state: foto (/balances) e tempo real pelo mesmo caminho (public/core/wallet.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { state } from "../../public/core/state.js";
import "../../public/core/format.js"; // formatCurrency
import { applyLivePrices, applyWalletData, formatBrl } from "../../public/core/wallet.js";

const wallet = (price) => ({
  usdt_brl_price: 5.5,
  usdt_brl_change_24h_pct: 1,
  assets: [{ asset: "BTC", priceUSDT: price, totalUSDT: price, pct: 100 }],
});
const positions = (pnl) => ({ positions: { BTC: { avgBuyPriceUSDT: 40000, unrealizedPnlUSDT: pnl } }, totals: { unrealizedPnlUSDT: pnl } });

test("applyWalletData: preço, câmbio e P&L juntos em cada linha", () => {
  state.positions = { BTC: { avgBuyPriceUSDT: 40000, unrealizedPnlUSDT: 10000 } };
  applyWalletData(wallet(50000));
  assert.equal(state.usdtBrlPrice, 5.5);
  assert.equal(state.currentAssets[0].priceUSDT, 50000);
  assert.equal(state.currentAssets[0].avgBuyPriceUSDT, 40000);
  assert.equal(state.currentAssets[0].unrealizedPnlUSDT, 10000);
});

test("applyLivePrices: com o P&L já carregado, troca carteira e posições", () => {
  state.positionsTotals = { unrealizedPnlUSDT: 10000 };
  state.positionsLoading = false;
  state.positionsError = null;
  applyLivePrices({ wallet: wallet(51000), positions: positions(11000) });
  assert.equal(state.currentAssets[0].priceUSDT, 51000);
  assert.equal(state.currentAssets[0].unrealizedPnlUSDT, 11000);
  assert.equal(state.positionsTotals.unrealizedPnlUSDT, 11000);
});

test("applyLivePrices: com o P&L carregando, não mexe nas posições", () => {
  state.positionsLoading = true;
  applyLivePrices({ wallet: wallet(52000), positions: positions(12000) });
  assert.equal(state.currentAssets[0].priceUSDT, 52000);
  assert.equal(state.positionsTotals.unrealizedPnlUSDT, 11000);
  state.positionsLoading = false;
});

test("formatBrl: USDT em reais pela cotação do state; sem cotação, --", () => {
  state.usdtBrlPrice = 5;
  assert.match(formatBrl(10), /^50[,.]00 BRL$/);
  state.usdtBrlPrice = 0;
  assert.equal(formatBrl(10), "--");
});
