// Moedas que o gráfico de preço abre, com preço e variação de 24h, para a lista de moedas (watchlist) e a busca do "+".
// Funções puras, sem chamadas à Binance (quem busca os dados é server/services/marketAssets.js).

const ASSET_REGEX = /^[A-Z0-9]{1,20}$/; // a mesma regra do :asset das rotas
// moedas acompanhadas por página no tempo real (mesmo limite da página, em watchlistStore.js)
export const MAX_WATCH = 50;

// Par do gráfico de uma moeda da lista: XUSDT; o USDT é visto como USDT/BRL
export const watchSymbol = (asset) => (asset === "USDT" ? "USDTBRL" : `${asset}USDT`);

/** "SOL,LTC" (parâmetro ?watch= do /live) → moedas válidas, sem repetição, até MAX_WATCH */
export function parseWatch(value) {
	if (typeof value !== "string") return [];
	const assets = value.toUpperCase().split(",").filter((a) => ASSET_REGEX.test(a));
	return [...new Set(assets)].slice(0, MAX_WATCH);
}

// Preço na cotação do gráfico (USDT; BRL para o USDT) e variação de 24h; null sem cotação
function quoteFor(asset, prices, openPrices) {
	const symbol = watchSymbol(asset);
	const price = prices[symbol];
	if (!(price > 0)) return null;
	const open = openPrices[symbol];
	return { price, change24hPct: open > 0 ? (price / open - 1) * 100 : null };
}

/** { moeda: { price, change24hPct } } das moedas pedidas; as sem cotação ficam de fora */
export function quotesFor(assets, prices, openPrices) {
	const out = {};
	for (const asset of assets) {
		const quote = quoteFor(asset, prices, openPrices);
		if (quote) out[asset] = quote;
	}
	return out;
}

/**
 * Catálogo: moedas com par em USDT em negociação, mais o USDT (USDT/BRL), da de maior volume em 24h para a menor.
 * symbolInfo: SYMBOL → { baseAsset, quoteAsset, status }; os outros mapas: SYMBOL → número.
 */
export function marketAssetRows(symbolInfo, { prices, openPrices, quoteVolumes }) {
	const rows = [];
	for (const [symbol, info] of Object.entries(symbolInfo)) {
		const asset = info.baseAsset;
		if (info.status !== "TRADING" || symbol !== watchSymbol(asset) || !ASSET_REGEX.test(asset)) continue;
		const quote = quoteFor(asset, prices, openPrices);
		if (!quote) continue;
		// volume em USDT (o do USDT/BRL vem em reais)
		const volume = Number(quoteVolumes[symbol]) || 0;
		rows.push({ asset, ...quote, volumeUSDT: asset === "USDT" ? volume / quote.price : volume });
	}
	return rows.sort((a, b) => b.volumeUSDT - a.volumeUSDT);
}
