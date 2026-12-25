// Gráfico de preço (rota /price-chart/:asset): velas OHLC em USDT (o USDT em BRL: par USDTBRL), por tamanho de
// vela ou por período. Ativo do Yahoo Finance (id "Y:<símbolo>") vai para services/yahooChart.js.
import { cached } from "../lib/cache.js";
import { publicGet } from "../binance/client.js";
import { getAllPrices } from "../binance/market.js";
import { liveCandle } from "../stream/marketStore.js";
import { klineRowToPoint, mergeLivePoint } from "../lib/klines.js";
import { isYahooId } from "../lib/yahoo.js";
import { buildYahooChart } from "./yahooChart.js";

const CHART_RANGES = {
	"7d": { interval: "1h", limit: 168 },
	"30d": { interval: "4h", limit: 180 },
	"90d": { interval: "1d", limit: 90 },
	"1y": { interval: "1d", limit: 365 },
	all: { interval: "1w", limit: 1000 },
};

// Período customizado: "<n>d" | "<n>m" | "<n>y" (dias, meses, anos).
// Escolhe o menor intervalo de vela que mantém o gráfico em até ~500 pontos.
const CUSTOM_RANGE_UNIT_DAYS = { d: 1, m: 30, y: 365 };
const CUSTOM_RANGE_INTERVALS = [
	{ interval: "1h", hours: 1 },
	{ interval: "4h", hours: 4 },
	{ interval: "1d", hours: 24 },
	{ interval: "1w", hours: 24 * 7 },
];

function parseCustomRange(range) {
	const m = /^(\d{1,4})([dmy])$/.exec(range);
	if (!m) return null;
	const days = Number(m[1]) * CUSTOM_RANGE_UNIT_DAYS[m[2]];
	if (days < 1) return null;

	const totalHours = days * 24;
	const choice =
		CUSTOM_RANGE_INTERVALS.find((c) => totalHours / c.hours <= 500) ||
		CUSTOM_RANGE_INTERVALS.at(-1);
	return {
		interval: choice.interval,
		limit: Math.min(1000, Math.ceil(totalHours / choice.hours)),
	};
}

// Tamanhos de vela aceitos explicitamente: todos os que a Binance oferece (mesma lista de INTERVAL_MS em
// public/components/price-chart/timeframe.js)
export const CHART_INTERVALS = new Set(["1s", "1m", "3m", "5m", "15m", "30m", "1h", "2h", "4h", "6h", "8h", "12h", "1d", "3d", "1w", "1M"]);

// Par do gráfico do USDT: visto em reais, como na Binance
const USDT_CHART_SYMBOL = "USDTBRL";

// Página de velas anteriores (histórico carregado ao arrastar o gráfico para o passado)
const OLDER_PAGE_LIMIT = 500;

// interval: tamanho da vela explícito (senão vem do range); before (ms): velas que terminam antes desse instante
export async function buildPriceChart(asset, { range = "30d", interval = null, limit = null, before = null } = {}) {
	const base = CHART_RANGES[range] || parseCustomRange(range) || CHART_RANGES["30d"];
	const config = interval
		? { interval, limit: limit || 1000 }
		: before
			? { interval: base.interval, limit: OLDER_PAGE_LIMIT }
			: base;
	if (isYahooId(asset)) return buildYahooChart(asset, { interval: config.interval, limit: config.limit, before });
	const endParam = before ? `&endTime=${before - 1}` : "";
	const { symbol, inverted, usdtQuoted } = await resolveChartSymbol(asset);
	const page = await cached(`chart:${symbol}:${config.interval}:${config.limit}:${before || ""}`, 60 * 1000, async () => {
		const rows = await publicGet(
			`/api/v3/klines?symbol=${symbol}&interval=${config.interval}&limit=${config.limit}${endParam}`
		);

		return {
			asset,
			symbol,
			quote: usdtQuoted ? "BRL" : "USDT",
			interval: config.interval,
			points: rows.map((k) => klineRowToPoint(k, { inverted, usdtQuoted })),
		};
	});
	if (before) return page;
	// página mais recente: a vela em andamento vem do stream, quando ele acompanha o par (foto = tempo real)
	const live = liveCandle(symbol, config.interval);
	if (!live) return page;
	const points = mergeLivePoint(page.points, klineRowToPoint(live.row, { inverted, usdtQuoted }));
	return points ? { ...page, points } : page;
}

// Par do gráfico de uma moeda: XUSDT; sem ele, USDTX invertido (1/preço); o USDT é visto como USDT/BRL
export async function resolveChartSymbol(asset) {
	const prices = await getAllPrices();
	// USDT é visto como USDT/BRL, o par como existe na Binance (preço do dólar em reais, sem inverter)
	if (asset === "USDT") {
		if (!prices[USDT_CHART_SYMBOL]) throw new Error("Não existe par USDT/BRL na Binance");
		return { symbol: USDT_CHART_SYMBOL, inverted: false, usdtQuoted: true };
	}
	if (prices[`${asset}USDT`]) return { symbol: `${asset}USDT`, inverted: false, usdtQuoted: false };
	if (!prices[`USDT${asset}`]) throw new Error(`Não existe par ${asset}/USDT na Binance`);
	return { symbol: `USDT${asset}`, inverted: true, usdtQuoted: false };
}
