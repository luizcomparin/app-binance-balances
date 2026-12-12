// Dados públicos de mercado: cotações, ticker 24h, pares (exchangeInfo) e conversão para USDT.
import { cached, SHORT_CACHE_MS } from "../lib/cache.js";
import { publicGet } from "./client.js";

// Busca TODAS as cotações
export async function getAllPrices() {
	return cached("prices", SHORT_CACHE_MS, fetchAllPrices);
}

// quando as últimas cotações foram buscadas (o tempo real só sobrepõe valores mais novos que isso)
let pricesAt = 0;
export const allPricesFetchedAt = () => pricesAt;

async function fetchAllPrices() {
	pricesAt = Date.now();
	const list = await publicGet("/api/v3/ticker/price");
	const priceMap = {};
	for (const item of list) {
		priceMap[item.symbol] = Number(item.price);
	}
	return priceMap;
}

// Cotações atuais + preço de 24h atrás (abertura da janela móvel de 24h)
export async function getTickers24h() {
	return cached("tickers24h", SHORT_CACHE_MS, fetchTickers24h);
}

// último ticker 24h recebido (base dos preços ao vivo: os pares sem stream ficam com o valor dele)
let lastTickers = null;
export const lastTickers24h = () => lastTickers;

async function fetchTickers24h() {
	const requestedAt = Date.now();
	const list = await publicGet("/api/v3/ticker/24hr?type=MINI");
	const prices = {};
	const openPrices = {};
	const quoteVolumes = {}; // volume de 24h na moeda de cotação do par
	for (const t of list) {
		prices[t.symbol] = Number(t.lastPrice);
		openPrices[t.symbol] = Number(t.openPrice);
		quoteVolumes[t.symbol] = Number(t.quoteVolume);
	}
	lastTickers = { prices, openPrices, quoteVolumes, at: requestedAt };
	return lastTickers;
}

// conversão para USDT (funções puras, em server/lib/priceConversion.js)
export { getPriceInUSDT, priceSymbolsInUSDT } from "../lib/priceConversion.js";

// Mapa symbol → { baseAsset, quoteAsset }, com cache (exchangeInfo é pesado)
const SYMBOL_INFO_TTL_MS = 6 * 60 * 60 * 1000;
let symbolInfoCache = null;
let symbolInfoFetchedAt = 0;

export async function getSymbolInfo() {
	if (symbolInfoCache && Date.now() - symbolInfoFetchedAt < SYMBOL_INFO_TTL_MS) {
		return symbolInfoCache;
	}

	const { symbols } = await publicGet("/api/v3/exchangeInfo");
	const map = {};
	for (const s of symbols) {
		map[s.symbol] = { baseAsset: s.baseAsset, quoteAsset: s.quoteAsset, status: s.status };
	}

	symbolInfoCache = map;
	symbolInfoFetchedAt = Date.now();
	return map;
}

const KNOWN_QUOTES_REGEX =
	/^(.+?)(USDT|FDUSD|USDC|BUSD|BTC|ETH|BNB|BRL|EUR|TRY)$/;

export function resolveSymbol(symbol, symbolInfo) {
	if (symbolInfo?.[symbol]) return symbolInfo[symbol];

	// fallback caso exchangeInfo falhe: identifica a moeda de cotação pelo sufixo
	const match = symbol.match(KNOWN_QUOTES_REGEX);
	if (match) return { baseAsset: match[1], quoteAsset: match[2] };
	return { baseAsset: symbol, quoteAsset: null };
}
