// Catálogo de moedas do gráfico de preço (rota /market-assets): busca do "+" da lista de moedas e preço das que não
// estão na carteira. Usa só o ticker 24h e o exchangeInfo que o app já busca e guarda em cache. Não lê a conta.
import { getSymbolInfo, getTickers24h } from "../binance/market.js";
import { marketAssetRows } from "../lib/marketAssets.js";
import { overlayLivePrices } from "../stream/marketStore.js";

export async function buildMarketAssets() {
	const [symbolInfo, tickers] = await Promise.all([getSymbolInfo(), getTickers24h()]);
	const { prices, openPrices } = overlayLivePrices(tickers.prices, tickers.openPrices, tickers.at);
	return { assets: marketAssetRows(symbolInfo, { prices, openPrices, quoteVolumes: tickers.quoteVolumes }) };
}
