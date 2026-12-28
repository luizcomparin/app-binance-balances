// Tempo real (rota GET /live, Server-Sent Events): a página abre uma conexão e recebe
//   - "prices": carteira (mesmo formato de /balances) e posições (mesmo formato de /positions) recalculadas com
//     os preços ao vivo, no máximo 1 vez por segundo;
//   - "candle": a vela em andamento do gráfico aberto (?chart=MOEDA&interval=1h), no máximo 1 vez por segundo;
//   - "quotes": { moeda: { price, change24hPct } } das moedas da lista do gráfico (?watch=SOL,LTC), que podem não
//     estar na carteira, no máximo 1 vez por segundo;
//   - "status": estado do stream da Binance ("connecting" | "live" | "reconnecting" | "off");
//   - "account": { balances, orders, assets } quando o polling da conta (a cada 45 s, só com página conectada)
//     vê saldos ou ordens abertas diferentes do que a página buscou, ou logo depois de um evento da conta de
//     negociação (refreshAccount): a página busca de novo o que mudou;
//   - "futures": { asset, mark, nextFunding: { r, t }, oi: { t, v } } do contrato perpétuo da moeda do gráfico
//     (mark price e funding previsto do stream, open interest em USDT por polling a cada 30 s), até 1 vez por segundo;
//   - "alerts": estado dos alertas (mesmo formato de GET /alerts), ao conectar e a cada mudança (services/alerts.js);
//   - "liquidations": { asset, events: [{ t, side, usd, price }] } liquidações da Binance nesse contrato (stream
//     forceOrder: a Binance manda no máximo uma por segundo por contrato, a maior).
// O server mantém UMA conexão WebSocket com a Binance (streams públicos, sem chave) só enquanto houver página
// conectada: miniTicker dos pares que dão preço às moedas da carteira (+ USDTBRL) e kline do par de cada gráfico.
// Cada página vê UMA conta (?account=main|trade, server/lib/accountScope.js): carteira, posições, polling e o aviso
// "account" são por conta; preços, velas e futuros são do mercado (compartilhados).
import { createStreamClient } from "../stream/streamClient.js";
import {
	liveCandle,
	overlayLivePrices,
	parseForceOrder,
	parseKline,
	parseMarkPrice,
	parseMiniTicker,
	setCandle,
	setTicker,
} from "../stream/marketStore.js";
import { fapiGet, getPerpetualFor } from "../binance/futures.js";
import { getTickers24h, lastTickers24h, priceSymbolsInUSDT } from "../binance/market.js";
import { expireTradesFor, getOpenOrders, getRawBinanceAccount, lastOpenOrdersSignature } from "../binance/account.js";
import { hasCredentials } from "../config.js";
import { withAccount } from "../lib/accountScope.js";
import { tradeUnavailableReason } from "../lib/accountCredentials.js";
import { getTradingContext } from "../trading/settings.js";
import { clearCacheWhere } from "../lib/cache.js";
import { changedAssets, ordersSignature } from "../lib/accountSignature.js";
import {
	buildWalletData,
	liveWallet,
	nonZeroBalances,
	onWalletBalances,
	setWalletBalances,
	walletBalances,
	walletBalancesKnown,
} from "./wallet.js";
import { livePositions } from "./positions.js";
import { alerts, onAlertsChange } from "./alerts.js";
import { buildPriceChart, resolveChartSymbol } from "./priceChart.js";
import { baseInterval, gridEnd, isComposed } from "../../public/components/price-chart/candleGrid.js";
import { klineRowToPoint } from "../lib/klines.js";
import { quotesFor, watchSymbol } from "../lib/marketAssets.js";

const SPOT_STREAM_URL = "wss://stream.binance.com:9443/stream";
// streams de mercado dos futuros: a Binance separou os endpoints (/market, /public, /private); o antigo /stream
// aceita a assinatura mas não manda mais markPrice nem forceOrder
const FUTURES_STREAM_URL = "wss://fstream.binance.com/market/stream";
// open interest atual (/fapi/v1/openInterest, peso 1) de cada contrato acompanhado; não há stream dele
const OI_POLL_MS = 30 * 1000;
const OI_POLL_ON_CONNECT_MS = 3 * 1000; // dá tempo de chegar o primeiro mark price (OI em USDT = contratos × mark)
const FLUSH_MS = 1000; // envio para a página: no máximo 1 vez por segundo
const KEEPALIVE_MS = 15 * 1000; // comentário vazio para a conexão SSE não ser dada como parada
// polling da conta: /account (peso 20) + /openOrders (peso 80) a cada 45 s ≈ 133 de peso por minuto (~2% de 6000)
const ACCOUNT_POLL_MS = 45 * 1000;
// página que (re)conecta: confere a conta depois desse tempo (dá tempo de a carga da própria página terminar,
// para não mandar buscar de novo o que ela acabou de buscar), se o último polling foi há mais de 15 s
const ACCOUNT_POLL_ON_CONNECT_MS = 10 * 1000;
const ACCOUNT_POLL_MIN_GAP_MS = 15 * 1000;

// watch = moedas da lista do gráfico (?watch=)
// chart.interval = a vela do gráfico; o stream é o da vela base dela (candleKey)
// { res, account, watch: [], chart: { asset, interval, symbol, inverted, usdtQuoted } | null, futures: { symbol, multiplier } | null }
const clients = new Set();
const walletSymbols = new Map(); // conta -> pares que dão preço às moedas da carteira dela
let status = "off";
let pricesDirty = false;
const dirtyCandles = new Set(); // "SYMBOL|interval" com vela nova a enviar
let flushTimer = null;
let keepAliveTimer = null;
let pollTimer = null;
const lastPollAt = new Map(); // conta -> ms do último polling
const polling = new Map(); // conta -> polling em andamento
let oiTimer = null;
// contrato perpétuo → { mark, funding: { r, t } | null, oi: { t, v } | null, liquidations: [] (a enviar) }
const futuresState = new Map();
const dirtyFutures = new Set(); // contratos com dado novo a enviar

const spot = createStreamClient({
	name: "spot",
	url: SPOT_STREAM_URL,
	onMessage(data) {
		const ticker = parseMiniTicker(data);
		if (ticker) {
			setTicker(ticker);
			pricesDirty = true;
			return;
		}
		const kline = parseKline(data);
		if (kline) {
			setCandle(kline);
			dirtyCandles.add(`${kline.symbol}|${kline.interval}`);
		}
	},
	onStatus(next) {
		status = next;
		broadcast("status", { status });
	},
});

const futures = createStreamClient({
	name: "futures",
	url: FUTURES_STREAM_URL,
	onMessage(data) {
		const mark = parseMarkPrice(data);
		if (mark) {
			const st = futuresOf(mark.symbol);
			st.mark = mark.mark;
			st.funding = mark.funding;
			dirtyFutures.add(mark.symbol);
			return;
		}
		const liq = parseForceOrder(data);
		if (liq) {
			futuresOf(liq.symbol).liquidations.push(liq);
			dirtyFutures.add(liq.symbol);
		}
	},
});

function futuresOf(symbol) {
	let st = futuresState.get(symbol);
	if (!st) futuresState.set(symbol, (st = { mark: null, funding: null, oi: null, liquidations: [] }));
	return st;
}

// contratos dos gráficos abertos
const futuresSymbols = () => [...new Set([...clients].filter((c) => c.futures).map((c) => c.futures.symbol))];

// saldos novos de uma conta (qualquer /balances): passa a acompanhar os pares das moedas que estão nela agora
onWalletBalances((account, balances, prices) => {
	const symbols = new Set(balances.flatMap((b) => priceSymbolsInUSDT(b.asset, prices)));
	if (prices.USDTBRL) symbols.add("USDTBRL");
	walletSymbols.set(account, [...symbols]);
	sync();
});

// contas com página conectada
const connectedAccounts = () => [...new Set([...clients].map((c) => c.account))];

function wantedStreams() {
	if (!clients.size) return [];
	const symbols = connectedAccounts().flatMap((a) => walletSymbols.get(a) || []);
	const streams = new Set(symbols.map((s) => `${s.toLowerCase()}@miniTicker`));
	for (const c of clients) for (const a of c.watch) streams.add(`${watchSymbol(a).toLowerCase()}@miniTicker`);
	for (const c of clients) if (c.chart) streams.add(`${c.chart.symbol.toLowerCase()}@kline_${baseInterval(c.chart.interval)}`);
	return [...streams];
}

function sync() {
	spot.setStreams(wantedStreams());
	const symbols = futuresSymbols();
	futures.setStreams(symbols.flatMap((s) => [`${s.toLowerCase()}@markPrice@1s`, `${s.toLowerCase()}@forceOrder`]));
	for (const s of futuresState.keys()) if (!symbols.includes(s)) futuresState.delete(s); // dado parado não vale
}

// escreve só em conexão ainda aberta (a página pode ter fechado no mesmo instante)
function write(client, text) {
	if (!client.res.writableEnded && !client.res.destroyed) client.res.write(text);
}

function send(client, event, data) {
	write(client, `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

function broadcast(event, data) {
	for (const c of clients) send(c, event, data);
}

onAlertsChange(() => clients.size && broadcast("alerts", alerts.state()));

// carteira e posições da conta com os preços ao vivo; null antes da primeira carteira dela
function pricesPayload(account) {
	const base = lastTickers24h();
	if (!base) return null;
	const { prices, openPrices } = overlayLivePrices(base.prices, base.openPrices, base.at);
	return withAccount(account, () => {
		const wallet = liveWallet(prices, openPrices);
		if (!wallet) return null;
		return { wallet, positions: livePositions(prices), at: Date.now() };
	});
}

// preço e 24h das moedas da lista do gráfico desta página
function sendQuotes(client) {
	const base = lastTickers24h();
	if (!client.watch.length || !base) return;
	const { prices, openPrices } = overlayLivePrices(base.prices, base.openPrices, base.at);
	send(client, "quotes", quotesFor(client.watch, prices, openPrices));
}

function broadcastTo(account, event, data) {
	for (const c of clients) if (c.account === account) send(c, event, data);
}

const candleKey = (chart) => `${chart.symbol}|${baseInterval(chart.interval)}`;

// Vela em andamento do gráfico, ou null. Vela montada (2w, 3M…): a última de buildPriceChart, que junta as velas base
// (cache de 60 s) com a do stream por cima
async function candlePayload(chart) {
	const live = liveCandle(chart.symbol, baseInterval(chart.interval));
	if (!live) return null;
	if (isComposed(chart.interval)) {
		const point = (await buildPriceChart(chart.asset, { interval: chart.interval, limit: 1 })).points.at(-1);
		if (!point) return null;
		const closed = live.closed && gridEnd(live.row[0], baseInterval(chart.interval)) === gridEnd(point.time, chart.interval);
		return { asset: chart.asset, interval: chart.interval, point, closed };
	}
	return {
		asset: chart.asset,
		interval: chart.interval,
		point: klineRowToPoint(live.row, chart),
		closed: live.closed,
	};
}

// falha ao montar a vela (REST fora): fica sem este envio, o próximo segundo tenta de novo
function sendCandle(client) {
	const { chart } = client;
	return candlePayload(chart)
		.then((payload) => payload && clients.has(client) && send(client, "candle", payload))
		.catch((err) => console.warn(`[live] vela ${chart.interval} de ${chart.asset} falhou: ${err.message}`));
}

function flush() {
	if (pricesDirty) {
		pricesDirty = false;
		for (const account of connectedAccounts()) {
			const payload = pricesPayload(account);
			if (payload) broadcastTo(account, "prices", payload);
		}
		for (const c of clients) sendQuotes(c);
	}
	if (dirtyCandles.size) {
		for (const c of clients) {
			if (c.chart && dirtyCandles.has(candleKey(c.chart))) sendCandle(c);
		}
		dirtyCandles.clear();
	}
	flushFutures();
}

// preços do contrato divididos pelo multiplicador (contratos em lote, ex.: 1000PEPE) = preço da moeda no spot
function flushFutures() {
	for (const symbol of dirtyFutures) {
		const st = futuresState.get(symbol);
		if (!st) continue;
		const liquidations = st.liquidations;
		st.liquidations = [];
		for (const c of clients) {
			if (c.futures?.symbol !== symbol) continue;
			const m = c.futures.multiplier;
			if (st.mark) send(c, "futures", { asset: c.chart.asset, mark: st.mark / m, nextFunding: st.funding, oi: st.oi });
			if (liquidations.length) {
				const events = liquidations.map((e) => ({ t: e.t, side: e.side, usd: e.usd, price: e.price / m }));
				send(c, "liquidations", { asset: c.chart.asset, events });
			}
		}
	}
	dirtyFutures.clear();
}

// open interest atual de cada contrato acompanhado, em USDT (contratos × mark price). Uma rodada por vez: a do
// timer e a de uma página que acabou de conectar não se sobrepõem
let oiPolling = false;
async function pollOpenInterest() {
	if (oiPolling) return;
	oiPolling = true;
	try {
		await pollOpenInterestOnce();
	} finally {
		oiPolling = false;
	}
}

async function pollOpenInterestOnce() {
	for (const symbol of futuresSymbols()) {
		try {
			const r = await fapiGet(`/fapi/v1/openInterest?symbol=${symbol}`);
			const st = futuresState.get(symbol);
			const contracts = Number(r.openInterest);
			if (!st?.mark || !(contracts > 0)) continue;
			st.oi = { t: Number(r.time) || Date.now(), v: contracts * st.mark };
			dirtyFutures.add(symbol);
		} catch (err) {
			console.warn(`[live] open interest de ${symbol} falhou: ${err.message}`);
		}
	}
}

// a conta pode ser lida agora? (principal: com chave; Trade: com TRADING_ENV=real e a chave configurada)
const accountReadable = (account) => (account === "main" ? hasCredentials() : tradeUnavailableReason(getTradingContext()) === null);

function pollAccounts() {
	for (const account of connectedAccounts()) pollAccount(account);
}

// Confere saldos e ordens abertas de UMA conta. Saldo diferente: guarda os novos (a carteira ao vivo passa a
// usá-los), faz os pares das moedas que mudaram sincronizarem os trades na próxima consulta e avisa as páginas
// DESSA conta com "account".
// fresh = a conta avisou que mudou: ignora os caches de 15 s, espera um polling em andamento (que pode ter lido
// antes da mudança) e sempre manda buscar as ordens
function pollAccount(account, { fresh = false } = {}) {
	if (!connectedAccounts().includes(account) || !accountReadable(account)) return;
	const running = polling.get(account);
	if (running) {
		if (fresh) running.then(() => pollAccount(account, { fresh }));
		return;
	}
	if (fresh) clearCacheWhere((key) => key === `${account}:account` || key === `${account}:openOrders`);
	lastPollAt.set(account, Date.now());
	const run = withAccount(account, async () => {
		const before = walletBalances();
		const ordersBefore = lastOpenOrdersSignature();
		const [raw, orders] = await Promise.all([getRawBinanceAccount(), getOpenOrders()]);
		const nonZero = nonZeroBalances(raw.balances);
		const assets = before ? changedAssets(before, nonZero) : [];
		const ordersChanged = fresh || (ordersBefore !== null && ordersBefore !== ordersSignature(orders));
		if (assets.length) {
			const base = lastTickers24h() || (await getTickers24h());
			expireTradesFor(assets);
			setWalletBalances(nonZero, base.prices);
			pricesDirty = true;
		}
		if (!assets.length && !ordersChanged) return;
		// históricos DESTA conta guardados no server (allOrders 60 s, trades por moeda 30 s): a página vai pedir de novo
		clearCacheWhere((key) => key.startsWith(`${account}:allOrders:`) || key.startsWith(`${account}:assetTrades:`) || key.startsWith(`${account}:positionHistory:`));
		broadcastTo(account, "account", { balances: assets.length > 0, orders: ordersChanged, assets });
	})
		.catch((err) => console.warn(`[live] polling da conta ${account} falhou: ${err.message}`))
		.finally(() => polling.delete(account));
	polling.set(account, run);
}

/** A conta mudou agora (evento do user data stream da negociação): relê e avisa as páginas que a mostram. */
export const refreshAccount = (account) => pollAccount(account, { fresh: true });

function startTimers() {
	flushTimer ??= setInterval(flush, FLUSH_MS);
	pollTimer ??= setInterval(pollAccounts, ACCOUNT_POLL_MS);
	oiTimer ??= setInterval(pollOpenInterest, OI_POLL_MS);
	keepAliveTimer ??= setInterval(() => {
		for (const c of clients) write(c, ": ping\n\n");
	}, KEEPALIVE_MS);
}

function stopTimers() {
	clearInterval(flushTimer);
	clearInterval(keepAliveTimer);
	clearInterval(pollTimer);
	clearInterval(oiTimer);
	flushTimer = keepAliveTimer = pollTimer = oiTimer = null;
}

/** Abre a conexão SSE de uma página. account = "main" | "trade"; chart = { asset, interval } (gráfico aberto) ou null;
 * watch = moedas da lista do gráfico */
export async function openLiveStream(res, chart, account, watch = []) {
	res.writeHead(200, {
		"Content-Type": "text/event-stream; charset=utf-8",
		"Cache-Control": "no-cache",
		Connection: "keep-alive",
	});
	res.write("retry: 3000\n\n"); // o EventSource reconecta sozinho depois de 3 s se a conexão cair

	const client = { res, account, watch, chart: null, futures: null };
	clients.add(client);
	startTimers();
	res.on("error", () => {}); // conexão cortada no meio de uma escrita: o "close" abaixo cuida
	// "close" da resposta = a página desconectou (o do req pode vir antes, quando a requisição termina de ser lida)
	res.on("close", () => {
		clients.delete(client);
		if (!clients.size) stopTimers();
		sync();
	});

	send(client, "status", { status });
	send(client, "alerts", alerts.state());
	if (withAccount(account, walletBalancesKnown)) {
		sync();
		const payload = pricesPayload(account);
		if (payload) send(client, "prices", payload);
	} else if (accountReadable(account)) {
		// server recém-iniciado com a página já aberta: busca os saldos uma vez (o listener acima assina os pares)
		withAccount(account, buildWalletData).catch(() => sync());
	}
	if (watch.length) {
		sync();
		// server recém-iniciado: o ticker 24h é a base da variação das moedas da lista
		const ready = lastTickers24h() ? Promise.resolve() : getTickers24h();
		ready
			.then(() => clients.has(client) && sendQuotes(client))
			.catch((err) => console.warn(`[live] preços da lista de moedas falharam: ${err.message}`));
	}
	// voltou depois de um tempo fora (aba escondida, computador suspenso): confere a conta logo
	setTimeout(() => {
		if (clients.has(client) && Date.now() - (lastPollAt.get(account) || 0) > ACCOUNT_POLL_MIN_GAP_MS) pollAccount(account);
	}, ACCOUNT_POLL_ON_CONNECT_MS);

	if (!chart) return;
	try {
		const resolved = await resolveChartSymbol(chart.asset);
		if (!clients.has(client)) return; // a página fechou enquanto resolvia
		client.chart = { ...chart, ...resolved };
		sync();
		sendCandle(client);
	} catch {
		return; // moeda sem par: segue só com os preços
	}
	// contrato perpétuo da moeda (painéis de futuros e liquidações); sem contrato ou com a fapi fora, segue sem
	const contract = await getPerpetualFor(chart.asset).catch(() => null);
	if (!contract || !clients.has(client)) return;
	client.futures = contract;
	sync();
	setTimeout(() => clients.has(client) && pollOpenInterest(), OI_POLL_ON_CONNECT_MS);
}
