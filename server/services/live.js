// Tempo real (rota GET /live, Server-Sent Events): a página abre uma conexão e recebe
//   - "prices": carteira (mesmo formato de /balances) e posições (mesmo formato de /positions) recalculadas com
//     os preços ao vivo, no máximo 1 vez por segundo;
//   - "candle": a vela em andamento do gráfico aberto (?chart=MOEDA&interval=1h), no máximo 1 vez por segundo;
//   - "status": estado do stream da Binance ("connecting" | "live" | "reconnecting" | "off").
// O server mantém UMA conexão WebSocket com a Binance (streams públicos, sem chave) só enquanto houver página
// conectada: miniTicker dos pares que dão preço às moedas da carteira (+ USDTBRL) e kline do par de cada gráfico.
import { createStreamClient } from "../stream/streamClient.js";
import { liveCandle, overlayLivePrices, parseKline, parseMiniTicker, setCandle, setTicker } from "../stream/marketStore.js";
import { lastTickers24h, priceSymbolsInUSDT } from "../binance/market.js";
import { buildWalletData, liveWallet, onWalletBalances, walletBalancesKnown } from "./wallet.js";
import { livePositions } from "./positions.js";
import { resolveChartSymbol } from "./priceChart.js";
import { klineRowToPoint } from "../lib/klines.js";

const SPOT_STREAM_URL = "wss://stream.binance.com:9443/stream";
const FLUSH_MS = 1000; // envio para a página: no máximo 1 vez por segundo
const KEEPALIVE_MS = 15 * 1000; // comentário vazio para a conexão SSE não ser dada como parada

const clients = new Set(); // { res, chart: { asset, interval, symbol, inverted, usdtQuoted } | null }
let walletSymbols = []; // pares que dão preço às moedas da carteira
let status = "off";
let pricesDirty = false;
const dirtyCandles = new Set(); // "SYMBOL|interval" com vela nova a enviar
let flushTimer = null;
let keepAliveTimer = null;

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

// saldos novos (qualquer /balances): passa a acompanhar os pares das moedas que estão na carteira agora
onWalletBalances((balances, prices) => {
	const symbols = new Set(balances.flatMap((b) => priceSymbolsInUSDT(b.asset, prices)));
	if (prices.USDTBRL) symbols.add("USDTBRL");
	walletSymbols = [...symbols];
	sync();
});

function wantedStreams() {
	if (!clients.size) return [];
	const streams = new Set(walletSymbols.map((s) => `${s.toLowerCase()}@miniTicker`));
	for (const c of clients) if (c.chart) streams.add(`${c.chart.symbol.toLowerCase()}@kline_${c.chart.interval}`);
	return [...streams];
}

function sync() {
	spot.setStreams(wantedStreams());
}

function send(client, event, data) {
	client.res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

function broadcast(event, data) {
	for (const c of clients) send(c, event, data);
}

// carteira e posições com os preços ao vivo; null antes da primeira carteira
function pricesPayload() {
	const base = lastTickers24h();
	if (!base) return null;
	const { prices, openPrices } = overlayLivePrices(base.prices, base.openPrices);
	const wallet = liveWallet(prices, openPrices);
	if (!wallet) return null;
	return { wallet, positions: livePositions(prices), at: Date.now() };
}

function candlePayload(chart) {
	const live = liveCandle(chart.symbol, chart.interval);
	if (!live) return null;
	return {
		asset: chart.asset,
		interval: chart.interval,
		point: klineRowToPoint(live.row, chart),
		closed: live.closed,
	};
}

function flush() {
	if (pricesDirty) {
		pricesDirty = false;
		const payload = pricesPayload();
		if (payload) broadcast("prices", payload);
	}
	if (!dirtyCandles.size) return;
	for (const c of clients) {
		if (!c.chart || !dirtyCandles.has(`${c.chart.symbol}|${c.chart.interval}`)) continue;
		const payload = candlePayload(c.chart);
		if (payload) send(c, "candle", payload);
	}
	dirtyCandles.clear();
}

function startTimers() {
	flushTimer ??= setInterval(flush, FLUSH_MS);
	keepAliveTimer ??= setInterval(() => {
		for (const c of clients) c.res.write(": ping\n\n");
	}, KEEPALIVE_MS);
}

function stopTimers() {
	clearInterval(flushTimer);
	clearInterval(keepAliveTimer);
	flushTimer = keepAliveTimer = null;
}

/** Abre a conexão SSE de uma página. chart = { asset, interval } (gráfico aberto) ou null */
export async function openLiveStream(req, res, chart) {
	res.writeHead(200, {
		"Content-Type": "text/event-stream; charset=utf-8",
		"Cache-Control": "no-cache",
		Connection: "keep-alive",
	});
	res.write("retry: 3000\n\n"); // o EventSource reconecta sozinho depois de 3 s se a conexão cair

	const client = { res, chart: null };
	clients.add(client);
	startTimers();
	req.on("close", () => {
		clients.delete(client);
		if (!clients.size) stopTimers();
		sync();
	});

	send(client, "status", { status });
	if (walletBalancesKnown()) {
		sync();
		const payload = pricesPayload();
		if (payload) send(client, "prices", payload);
	} else {
		// server recém-iniciado com a página já aberta: busca os saldos uma vez (o listener acima assina os pares)
		buildWalletData().catch(() => sync());
	}

	if (!chart) return;
	try {
		const resolved = await resolveChartSymbol(chart.asset);
		if (!clients.has(client)) return; // a página fechou enquanto resolvia
		client.chart = { ...chart, ...resolved };
		sync();
		const payload = candlePayload(client.chart);
		if (payload) send(client, "candle", payload);
	} catch {
		// moeda sem par: segue só com os preços
	}
}
