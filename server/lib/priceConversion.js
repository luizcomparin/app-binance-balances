// Conversão de uma moeda para USDT a partir de um mapa de cotações (SYMBOL -> preço). Funções puras, sem
// chamadas à Binance (quem busca as cotações é server/binance/market.js, que reexporta estas funções).

// Moedas usadas como "ponte" quando não existe par direto com USDT
const BRIDGE_QUOTES = ["BTC", "ETH", "BNB", "FDUSD", "USDC"];

// Saldo do Simple Earn (LDBTC, LDUSDT...)? O prefixo "LD" sozinho não basta: LDO é uma moeda de verdade.
// É Earn só quando nenhum par spot tem o ativo como base (symbolInfo: SYMBOL -> { baseAsset, ... }).
export function isEarnAsset(asset, symbolInfo) {
	if (!asset.startsWith("LD") || asset.length <= 2) return false;
	return !Object.values(symbolInfo || {}).some((info) => info.baseAsset === asset);
}

// Converte 1 unidade de `asset` para USDT usando o mapa de cotações.
// Ordem: par direto (XUSDT) → par invertido (USDTX, ex.: BRL) → via moeda ponte
// (X/BTC * BTC/USDT) → ativos do Simple Earn (LDBTC → BTC). Retorna null se não achar.
export function getPriceInUSDT(asset, prices) {
	if (asset === "USDT") return 1;

	if (prices[`${asset}USDT`]) return prices[`${asset}USDT`];
	if (prices[`USDT${asset}`]) return 1 / prices[`USDT${asset}`];

	for (const quote of BRIDGE_QUOTES) {
		const pairPrice = prices[`${asset}${quote}`];
		const quoteUSDT = prices[`${quote}USDT`];
		if (pairPrice && quoteUSDT) return pairPrice * quoteUSDT;
	}

	if (asset.startsWith("LD") && asset.length > 2) {
		return getPriceInUSDT(asset.slice(2), prices);
	}

	// stablecoin descontinuada, sem pares ativos
	if (asset === "BUSD") return 1;

	return null;
}

// Pares que getPriceInUSDT usa para converter `asset` (os que precisam de stream para o preço ficar ao vivo).
// Mesma ordem de busca de getPriceInUSDT; [] para USDT e para moedas sem cotação.
export function priceSymbolsInUSDT(asset, prices) {
	if (asset === "USDT") return [];
	if (prices[`${asset}USDT`]) return [`${asset}USDT`];
	if (prices[`USDT${asset}`]) return [`USDT${asset}`];
	for (const quote of BRIDGE_QUOTES) {
		if (prices[`${asset}${quote}`] && prices[`${quote}USDT`]) return [`${asset}${quote}`, `${quote}USDT`];
	}
	if (asset.startsWith("LD") && asset.length > 2) return priceSymbolsInUSDT(asset.slice(2), prices);
	return [];
}
