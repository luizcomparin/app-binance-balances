// Gráfico de preço de um ativo do Yahoo Finance (id "Y:<símbolo>", na rota /price-chart/:asset): velas na moeda
// nativa do ativo (MSTR em USD, PETR4.SA em BRL). Plano em docs/specs/acoes-yahoo-finance.md.
//
// O Yahoo não pagina por quantidade de velas (só por período do calendário, e um pregão de 6,5 h dá poucas velas
// por dia). Por isso a série inteira de cada (símbolo, vela) fica em cache e é cortada em páginas aqui, como a
// Binance pagina: as `limit` mais recentes antes de `before`. Página com menos de `limit` = começo do histórico.
//
// Duas partes, cada uma no seu cache:
//   - histórico: tudo o que o Yahoo guarda nesse tamanho de vela (1d/1w/1M desde 1900; intraday dentro da
//     retenção), 1 h em 1d/1w/1M e 15 min no intraday;
//   - cauda: as velas recentes, 60 s, fundidas por cima do histórico. Em 1d/1w/1M é uma busca só de velas diárias
//     (70 dias), da qual saem a semana e o mês correntes: pedido direto no 1wk/1mo com início no meio do período,
//     o Yahoo devolve só a vela "de hoje", não a do período inteiro.
import { cached } from "../lib/cache.js";
import { yahooGet } from "../yahoo/client.js";
import { aggregateDaily, chartMeta, chartPath, chartToPoints, chartWindows, mergeSeries, pageOf, parseYahooId, YAHOO_INTERVALS } from "../lib/yahoo.js";

const HISTORY_DAILY_MS = 60 * 60 * 1000;
const HISTORY_INTRADAY_MS = 15 * 60 * 1000;
const TAIL_MS = 60 * 1000;
const DAILY_TAIL_DAYS = 70; // cobre o mês anterior inteiro: a vela do mês corrente sai completa das diárias
const INTRADAY_TAIL_DAYS = 5; // cobre um fim de semana prolongado (no 1m, abaixo do máximo de 8 dias por busca)
const DAILY_OR_MORE = new Set(["1d", "1w", "1M"]);

/** O ativo tem esse tamanho de vela no Yahoo */
export const isYahooInterval = (interval) => Object.hasOwn(YAHOO_INTERVALS, interval);

// Uma janela do /v8/finance/chart → { points, meta }
async function fetchWindow(get, symbol, interval, window) {
	const body = await get(chartPath(symbol, interval, window));
	const result = body?.chart?.result?.[0];
	if (!result) throw new Error(`Yahoo Finance não devolveu velas de ${symbol}`);
	return { points: chartToPoints(result, interval), meta: chartMeta(result) };
}

// Histórico inteiro de (símbolo, vela): as janelas de chartWindows, em sequência (o 1m tem 5)
function loadHistory(get, symbol, interval, nowMs) {
	const ttl = DAILY_OR_MORE.has(interval) ? HISTORY_DAILY_MS : HISTORY_INTRADAY_MS;
	return cached(`yahoo:history:${symbol}:${interval}`, ttl, async () => {
		let points = [];
		let meta = null;
		for (const window of chartWindows(interval, nowMs)) {
			const part = await fetchWindow(get, symbol, interval, window);
			points = mergeSeries(points, part.points);
			meta = part.meta;
		}
		return { points, meta };
	});
}

// Velas recentes: diárias (70 dias) para 1d/1w/1M, ou do próprio tamanho de vela (5 dias) no intraday
function loadTail(get, symbol, interval, nowMs) {
	const tailInterval = DAILY_OR_MORE.has(interval) ? "1d" : interval;
	const days = tailInterval === "1d" ? DAILY_TAIL_DAYS : INTRADAY_TAIL_DAYS;
	return cached(`yahoo:tail:${symbol}:${tailInterval}`, TAIL_MS, () => {
		const period2 = Math.floor(nowMs / 1000);
		return fetchWindow(get, symbol, tailInterval, { period1: period2 - days * 86400, period2 });
	});
}

/**
 * Velas recentes de um ativo do Yahoo, sem o histórico: a mesma cauda do gráfico (no intraday, os últimos 5 dias;
 * em cache por 60 s, dividido com o gráfico) → { points, meta }. Usada pelos alertas de preço (server/alerts/yahooFeed.js).
 * deps (testes): { get = yahooGet, now = Date.now }.
 */
export async function yahooRecentCandles(id, interval, { get = yahooGet, now = Date.now } = {}) {
	const symbol = parseYahooId(id);
	if (!symbol) throw new Error("Ativo do Yahoo inválido");
	if (!isYahooInterval(interval) || DAILY_OR_MORE.has(interval)) throw new Error("Tamanho de vela indisponível para este ativo");
	return loadTail(get, symbol, interval, now());
}

/**
 * Série inteira (histórico + cauda) e meta do ativo. Em 1w/1M, as velas montadas das diárias só substituem as
 * do histórico a partir do período da última vela dele (o corrente), e nunca a primeira montada (pode estar
 * incompleta).
 */
export function joinTail(history, tail, interval) {
	if (interval === "1d" || !DAILY_OR_MORE.has(interval)) return mergeSeries(history, tail);
	const lastTime = history.length ? history[history.length - 1].time : -Infinity;
	const recent = aggregateDaily(tail, interval)
		.slice(1)
		.filter((p) => p.time >= lastTime);
	return mergeSeries(history, recent);
}

/**
 * Velas de um ativo do Yahoo no formato de buildPriceChart ({ asset, symbol, quote, interval, points }), mais
 * { source: "yahoo", name, instrumentType, timezone, priceHint, session }. `quote` é a moeda do ativo.
 * deps (testes): { get = yahooGet, now = Date.now }.
 */
export async function buildYahooChart(id, { interval, limit = 1000, before = null }, { get = yahooGet, now = Date.now } = {}) {
	const symbol = parseYahooId(id);
	if (!symbol) throw new Error("Ativo do Yahoo inválido");
	if (!isYahooInterval(interval)) throw new Error("Tamanho de vela indisponível para este ativo");
	const nowMs = now();
	const [history, tail] = await Promise.all([loadHistory(get, symbol, interval, nowMs), loadTail(get, symbol, interval, nowMs)]);
	const series = joinTail(history.points, tail.points, interval);
	const meta = { ...history.meta, ...tail.meta };
	return {
		asset: id,
		symbol,
		source: "yahoo",
		quote: meta.currency,
		name: meta.name,
		instrumentType: meta.instrumentType,
		timezone: meta.timezone,
		priceHint: meta.priceHint,
		session: meta.session,
		interval,
		points: pageOf(series, { before, limit }),
	};
}
