// Alertas configuráveis (rotas /alerts): liga o motor (server/alerts/engine.js) à Binance, ao arquivo e às
// notificações do Windows. Roda no server, então funciona com a página fechada. Só lê a conta e só avisa.
// Ativo do Yahoo Finance (id "Y:<símbolo>"): só alerta de preço, com as velas de 1 min lidas por polling (yahooFeed.js).
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createAlertEngine } from "../alerts/engine.js";
import { createYahooFeed } from "../alerts/yahooFeed.js";
import { showToast } from "../alerts/notifier.js";
import { openStore } from "../alerts/store.js";
import { buildToastXml } from "../alerts/toast.js";
import { getRawBinanceAccount } from "../binance/account.js";
import { publicGet, signedGet } from "../binance/client.js";
import { getSymbolInfo } from "../binance/market.js";
import { hasCredentials, PORT } from "../config.js";
import { tradeUnavailableReason } from "../lib/accountCredentials.js";
import { withAccount } from "../lib/accountScope.js";
import { klineRowToPoint } from "../lib/klines.js";
import { isYahooId } from "../lib/yahoo.js";
import { parseKline } from "../stream/marketStore.js";
import { createStreamClient } from "../stream/streamClient.js";
import { getTradingContext } from "../trading/settings.js";
import { resolveChartSymbol } from "./priceChart.js";
import { nonZeroBalances } from "./wallet.js";
import { buildYahooChart, yahooRecentCandles } from "./yahooChart.js";

// ALERTS_FILE: outro arquivo, para testar sem mexer nos alertas de verdade
const FILE = process.env.ALERTS_FILE || path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../data/alerts.json");
const STREAM_URL = "wss://stream.binance.com:9443/stream";
const PAGE = 1000; // velas por página (peso 2)

const listeners = new Set();
/** cb() a cada mudança nos alertas (o tempo real repassa às páginas, services/live.js) */
export const onAlertsChange = (cb) => listeners.add(cb);

async function fetchCandles(market, from) {
	const url = `/api/v3/klines?symbol=${market.symbol}&interval=1m`;
	const toPoints = (rows) => rows.map((r) => klineRowToPoint(r, market));
	if (from === null) return toPoints(await publicGet(`${url}&limit=2`));
	const points = [];
	for (let start = from; ; start = points.at(-1).time + 60_000) {
		const rows = await publicGet(`${url}&limit=${PAGE}&startTime=${start}`);
		points.push(...toPoints(rows));
		if (rows.length < PAGE) return points;
	}
}

// ativo do Yahoo: velas de 1 min pelos caches do gráfico (cauda de 60 s; a série inteira só para um buraco longo)
const yahoo = createYahooFeed({
	recent: (id) => yahooRecentCandles(id, "1m"),
	page: (id, before) => buildYahooChart(id, { interval: "1m", limit: 1000, before }),
});

// últimas velas do tempo gráfico de um alerta de indicador (a última é a em andamento)
async function fetchSeries(market, interval) {
	const rows = await publicGet(`/api/v3/klines?symbol=${market.symbol}&interval=${interval}&limit=${PAGE}`);
	return rows.map((r) => klineRowToPoint(r, market));
}

// aberta ao clicar na notificação (lida por public/core/alertLink.js)
function pageUrl(asset, account) {
	const params = new URLSearchParams({ ...(asset ? { moeda: asset } : {}), conta: account });
	return `http://localhost:${PORT}/site/grafico-de-preco?${params}`;
}

export const alerts = createAlertEngine({
	store: openStore(FILE),
	notify: ({ asset, account, ...toast }) => showToast(buildToastXml({ ...toast, url: pageUrl(asset, account) })),
	resolveMarket: (asset) => (isYahooId(asset) ? yahoo.resolveMarket(asset) : resolveChartSymbol(asset)),
	fetchCandles: (market, from) => (market.polled ? yahoo.fetchCandles(market, from) : fetchCandles(market, from)),
	pollDue: (market) => yahoo.pollDue(market),
	fetchSeries,
	createStream({ onCandle, onStatus }) {
		const client = createStreamClient({
			name: "alertas",
			url: STREAM_URL,
			onStatus,
			onMessage(data) {
				const k = parseKline(data);
				if (k) onCandle(k.symbol, k.interval, (market) => klineRowToPoint(k.row, market), k.closed);
			},
		});
		return { setStreams: (list) => client.setStreams(list.map(({ symbol, interval }) => `${symbol.toLowerCase()}@kline_${interval}`)) };
	},
	checkAccount(account) {
		if (account === "main") return hasCredentials() ? null : "chave da API da Binance não configurada (Configurações).";
		return tradeUnavailableReason(getTradingContext());
	},
	// as ordens abertas não passam por getOpenOrders: ela guarda a assinatura que o tempo real compara para avisar a página
	readAccount: (account) =>
		withAccount(account, async () => {
			const [raw, open] = await Promise.all([getRawBinanceAccount(), signedGet("/api/v3/openOrders")]);
			return {
				open: open.map(({ symbol, orderId }) => ({ symbol, orderId })),
				balances: nonZeroBalances(raw.balances).map(({ asset, free, locked }) => ({ asset, free, locked })),
			};
		}),
	fetchOrders: (account, symbol) => withAccount(account, () => signedGet("/api/v3/allOrders", { symbol, limit: 1000 })),
	getSymbolInfo,
	onChange: () => listeners.forEach((cb) => cb()),
});
