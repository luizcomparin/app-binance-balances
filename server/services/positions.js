// Posições / P&L (rotas /positions e /avg-buy-prices): preço médio, custo, P&L realizado e não realizado.
import { allPricesFetchedAt, getPriceInUSDT, resolveSymbol } from "../binance/market.js";
import { loadTradeHistory, rateToUSDTAt } from "./tradeHistory.js";
import { computePosition } from "./positionMath.js";
import { overlayLivePrices } from "../stream/marketStore.js";

// Última posição calculada (sem a parte que depende do preço): o tempo real reprecifica a cada preço novo
let lastBase = null; // { base: { ASSET: {...} }, errors }

// a chave da Binance mudou: as posições guardadas eram da outra conta
export function clearPositionsSnapshot() {
	lastBase = null;
}

export async function buildPositions() {
	const { holdings, prices, symbolInfo, tradesByAsset, errors } = await loadTradeHistory();

	const base = {};
	for (const h of holdings) {
		const trades = [...(tradesByAsset[h.asset] || [])].sort(
			(a, b) => a.time - b.time || a.id - b.id
		);
		const pos = computePosition(h.asset, trades, {
			quoteAssetOf: (symbol) => resolveSymbol(symbol, symbolInfo).quoteAsset,
			rateAt: (asset, time) => rateToUSDTAt(asset, time, prices),
		});

		base[h.asset] = {
			asset: h.asset,
			qty: h.qty,
			avgBuyPriceUSDT: pos.avgBuyPriceUSDT,
			avgSellPriceUSDT: pos.avgSellPriceUSDT,
			// quantidade vendida no ciclo atual (base do preço médio de venda)
			soldQtyCycle: pos.soldQtyCycle,
			realizedPnlUSDT: pos.realizedPnlUSDT,
			// realizado só no ciclo atual (desde a compra que reabriu a posição zerada)
			realizedPnlCycleUSDT: pos.realizedPnlCycleUSDT,
			investedUSDT: pos.investedUSDT,
			// quanto da quantidade atual é explicada pelos trades (depósitos/Convert/Earn não entram)
			coverage: h.qty > 0 ? Math.min(pos.trackedQty / h.qty, 1) : 0,
			tradesCount: trades.length,
			symbols: [...new Set(trades.map((t) => t.symbol))],
		};
	}

	lastBase = { base, errors };
	return pricePositions(base, overlayLivePrices(prices, {}, allPricesFetchedAt()).prices, errors);
}

// Posições da última carga reprecificadas com `prices` (tempo real); null se nunca foram calculadas
export function livePositions(prices) {
	return lastBase ? pricePositions(lastBase.base, prices, lastBase.errors) : null;
}

// Resposta de /positions: cada posição de `base` com preço atual, custo, valor e P&L não realizado, e os totais
export function pricePositions(base, prices, errors = []) {
	const positions = {};
	for (const b of Object.values(base)) {
		const currentPrice = getPriceInUSDT(b.asset, prices);
		const avg = b.avgBuyPriceUSDT;
		const costBasisUSDT = avg !== null ? avg * b.qty : null;
		const marketValueUSDT = currentPrice !== null ? currentPrice * b.qty : null;
		const unrealizedPnlUSDT =
			costBasisUSDT !== null && marketValueUSDT !== null
				? marketValueUSDT - costBasisUSDT
				: null;

		positions[b.asset] = {
			...b,
			currentPriceUSDT: currentPrice,
			costBasisUSDT,
			marketValueUSDT,
			unrealizedPnlUSDT,
			unrealizedPnlPct:
				unrealizedPnlUSDT !== null && costBasisUSDT
					? (unrealizedPnlUSDT / costBasisUSDT) * 100
					: null,
		};
	}

	const withCost = Object.values(positions).filter((p) => p.costBasisUSDT !== null);
	const total = (list, key) => list.reduce((acc, p) => acc + (p[key] ?? 0), 0);
	const totalCost = total(withCost, "costBasisUSDT");
	const totalUnrealized = total(withCost, "unrealizedPnlUSDT");

	return {
		positions,
		totals: {
			costBasisUSDT: totalCost,
			marketValueUSDT: total(withCost, "marketValueUSDT"),
			unrealizedPnlUSDT: totalUnrealized,
			unrealizedPnlPct: totalCost ? (totalUnrealized / totalCost) * 100 : null,
			realizedPnlUSDT: total(Object.values(positions), "realizedPnlUSDT"),
		},
		errors,
		generatedAt: Date.now(),
	};
}
