// Carteira no `state`: aplica a resposta de /balances (ou a mesma carteira vinda do tempo real) e junta nela o
// P&L de /positions. Um só caminho para os dois, para a foto e o tempo real mostrarem o mesmo.
import { state } from "./state.js";

// data = resposta de /balances (ou payload.wallet do tempo real)
export function applyWalletData(data) {
  state.usdtBrlPrice = Number(data.usdt_brl_price || 0);
  state.usdtBrlChange24hPct = data.usdt_brl_change_24h_pct ?? null;
  state.currentAssets = data.assets.slice();
  mergePositions();
}

// Preços ao vivo (payload de "prices" do /live): carteira e, se o P&L já foi carregado e não está recarregando,
// as posições reprecificadas
export function applyLivePrices({ wallet, positions }) {
  if (positions && state.positionsTotals && !state.positionsLoading && !state.positionsError) {
    state.positions = positions.positions || {};
    state.positionsTotals = positions.totals || null;
  }
  if (wallet) applyWalletData(wallet);
}

// Valor em USDT convertido para reais pela cotação USDT/BRL atual (ao vivo com o tempo real):
// "1.234,56 BRL", ou "--" sem cotação. Usado pelos cards, pela faixa de ativos e pelos gráficos de distribuição.
export function formatBrl(usdt) {
  return state.usdtBrlPrice ? `${(usdt * state.usdtBrlPrice).toFixed(2).formatCurrency()} BRL` : "--";
}

// Junta os dados de /positions em cada linha de saldo (para exibir e ordenar)
export function mergePositions() {
  state.currentAssets = state.currentAssets.map((asset) => {
    const p = state.positions[asset.asset];
    return {
      ...asset,
      avgBuyPriceUSDT: p?.avgBuyPriceUSDT ?? null,
      costBasisUSDT: p?.costBasisUSDT ?? null,
      unrealizedPnlUSDT: p?.unrealizedPnlUSDT ?? null,
      unrealizedPnlPct: p?.unrealizedPnlPct ?? null,
      realizedPnlUSDT: p ? p.realizedPnlUSDT : null,
      coverage: p?.coverage ?? null,
      tradesCount: p?.tradesCount ?? null,
    };
  });
}
