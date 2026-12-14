// Evolução da posição de uma moeda (rota /position-history/:asset): o preço médio e o realizado do ciclo logo depois de
// cada trade. É a mesma conta de /positions (computePosition), guardando cada passo; o replay do gráfico escolhe o da data.
import { resolveSymbol } from "../binance/market.js";
import { cached } from "../lib/cache.js";
import { accountKey } from "../lib/accountScope.js";
import { loadRawAssetTrades } from "./assetTrades.js";
import { computePosition } from "./positionMath.js";
import { NO_PNL_ASSETS, rateToUSDTAt } from "./tradeHistory.js";

const CACHE_MS = 30 * 1000;

export function buildPositionHistory(asset) {
	return cached(accountKey(`positionHistory:${asset}`), CACHE_MS, async () => {
		const steps = [];
		// estáveis e BRL não têm P&L
		if (NO_PNL_ASSETS.has(asset)) return { asset, steps, errors: [], generatedAt: Date.now() };
		const { raw, errors, symbolInfo, prices } = await loadRawAssetTrades(asset);
		raw.sort((a, b) => a.time - b.time || a.id - b.id);
		computePosition(asset, raw, {
			quoteAssetOf: (symbol) => resolveSymbol(symbol, symbolInfo).quoteAsset,
			rateAt: (a, time) => rateToUSDTAt(a, time, prices),
			onStep: (step) => steps.push(step),
		});
		return { asset, steps, errors, generatedAt: Date.now() };
	});
}
