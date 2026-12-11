// Negociação Spot (ver docs/backlog/negociacao-spot.md):
//   - status: ambiente, se a chave de negociação está configurada e se o modo "Negociável" está ligado;
//   - modo: liga (testando a chave: precisa poder negociar) ou desliga; nunca é gravado;
//   - boleta: dados do par no ambiente de negociação (filtros, preço, saldos da conta de negociação);
//   - ordem de teste: POST /api/v3/order/test (valida sem mandar ao livro).
import { cached } from "../lib/cache.js";
import { lastOrderCounts, tradingRequest, TradingError } from "../trading/client.js";
import { normalizeOrderInput } from "../trading/guards.js";
import { getTradingContext } from "../trading/settings.js";
import { isTradingEnabled, setTradingEnabled } from "../trading/state.js";

const EXCHANGE_INFO_TTL_MS = 10 * 60 * 1000;

const hintOf = (key) => (key ? `…${key.slice(-4)}` : null);

export function tradingStatus() {
	const ctx = getTradingContext();
	return {
		env: ctx.env,
		configured: ctx.configured,
		keyType: ctx.keyType,
		keyHint: hintOf(ctx.apiKey),
		enabled: isTradingEnabled(),
		error: ctx.error,
	};
}

/** Liga ou desliga o modo "Negociável". Ligar exige chave configurada e com permissão de negociar. */
export async function setTradingMode(body) {
	if (typeof body?.enabled !== "boolean") throw new TradingError("Informe enabled: true ou false.");
	if (!body.enabled) {
		setTradingEnabled(false);
		return tradingStatus();
	}
	const account = await tradingRequest("GET", "/api/v3/account", { omitZeroBalances: true });
	if (!account.canTrade) {
		throw new TradingError("Esta chave não pode negociar: ligue a permissão de trading Spot no gerenciamento de API.", { status: 409 });
	}
	setTradingEnabled(true);
	return tradingStatus();
}

export function requireTradingEnabled() {
	if (!isTradingEnabled()) {
		throw new TradingError("O app está em \"Somente leitura\". Ligue o modo Negociável no topo para continuar.", { status: 403 });
	}
}

/** Dados da boleta para MOEDA/USDT no ambiente de negociação. */
export async function buildTicketContext(asset) {
	requireTradingEnabled();
	const { env } = getTradingContext();
	const symbol = `${asset}USDT`;
	const info = await cached(`trading:${env}:exchangeInfo:${symbol}`, EXCHANGE_INFO_TTL_MS, () =>
		tradingRequest("GET", "/api/v3/exchangeInfo", { symbol }, { signed: false })
	).catch((err) => {
		if (err.binanceCode === "-1121") throw new TradingError(`O par ${symbol} não existe no ambiente ${env}.`, { status: 404 });
		throw err;
	});
	const sym = info.symbols?.[0];
	if (!sym) throw new TradingError(`O par ${symbol} não existe no ambiente ${env}.`, { status: 404 });

	const [ticker, account] = await Promise.all([
		tradingRequest("GET", "/api/v3/ticker/price", { symbol }, { signed: false }),
		tradingRequest("GET", "/api/v3/account", { omitZeroBalances: true }),
	]);
	const balanceOf = (a) => {
		const b = account.balances?.find((x) => x.asset === a);
		return { free: Number(b?.free ?? 0), locked: Number(b?.locked ?? 0) };
	};

	return {
		env,
		symbol,
		status: sym.status,
		baseAsset: sym.baseAsset,
		quoteAsset: sym.quoteAsset,
		orderTypes: sym.orderTypes,
		filters: sym.filters,
		price: Number(ticker.price),
		canTrade: account.canTrade,
		balances: { [sym.baseAsset]: balanceOf(sym.baseAsset), [sym.quoteAsset]: balanceOf(sym.quoteAsset) },
	};
}

/** Valida a ordem na Binance sem mandá-la ao livro (devolve também as taxas da ordem). */
export async function testOrder(body) {
	requireTradingEnabled();
	const { params, error } = normalizeOrderInput(body);
	if (error) throw new TradingError(error);
	const commission = await tradingRequest("POST", "/api/v3/order/test", { ...params, computeCommissionRates: true });
	return { ok: true, env: getTradingContext().env, order: params, commission, orderCounts: lastOrderCounts() };
}
