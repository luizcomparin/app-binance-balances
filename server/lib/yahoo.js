// Yahoo Finance → gráfico de preço. Funções puras, sem chamadas ao Yahoo (quem busca é server/yahoo/client.js).
// Ativos do Yahoo (ações, ETFs, índices, futuros, câmbio) têm id próprio, "Y:<símbolo>" (ex.: Y:MSTR, Y:PETR4.SA,
// Y:^GSPC), para nunca se confundir com uma moeda da Binance. Plano completo em docs/specs/acoes-yahoo-finance.md.

const DAY_MS = 24 * 60 * 60 * 1000;
// Início das buscas do histórico inteiro: 01/01/1900. Com period1=0 o Yahoo corta em 1970 (o ^GSPC vai até 1927)
export const HISTORY_START = -2208988800;

// Símbolo do Yahoo: letras, números e . ^ = - (PETR4.SA, ^GSPC, GC=F, BRK-B), até 20 caracteres
const SYMBOL = /^[A-Z0-9.^=-]{1,20}$/;
const ID_PREFIX = "Y:";

/** Símbolo do Yahoo de um id "Y:<símbolo>" (ex.: "Y:MSTR" → "MSTR"); null se não for um id Yahoo válido */
export function parseYahooId(id) {
	if (typeof id !== "string" || !id.startsWith(ID_PREFIX)) return null;
	const symbol = id.slice(ID_PREFIX.length);
	return SYMBOL.test(symbol) ? symbol : null;
}

/** id é de um ativo do Yahoo ("Y:<símbolo>" válido) */
export const isYahooId = (id) => parseYahooId(id) !== null;

/** id de um símbolo do Yahoo ("mstr" → "Y:MSTR"); null se o símbolo for inválido */
export function yahooId(symbol) {
	const s = typeof symbol === "string" ? symbol.trim().toUpperCase() : "";
	return SYMBOL.test(s) ? `${ID_PREFIX}${s}` : null;
}

/**
 * Tamanhos de vela do app que o Yahoo dá prontos → { yahoo: nome no Yahoo, retentionDays: até quantos dias atrás
 * existe (null = tudo), maxSpanDays: maior período por requisição (null = sem limite) }.
 * Limites medidos em 24/12/2026, um dia abaixo do que o Yahoo aceita (no limite exato ele responde 422).
 */
export const YAHOO_INTERVALS = {
	"1m": { yahoo: "1m", retentionDays: 29, maxSpanDays: 7 },
	"5m": { yahoo: "5m", retentionDays: 59, maxSpanDays: null },
	"15m": { yahoo: "15m", retentionDays: 59, maxSpanDays: null },
	"30m": { yahoo: "30m", retentionDays: 59, maxSpanDays: null },
	"1h": { yahoo: "60m", retentionDays: 729, maxSpanDays: null },
	"4h": { yahoo: "4h", retentionDays: 729, maxSpanDays: null },
	"1d": { yahoo: "1d", retentionDays: null, maxSpanDays: null },
	"1w": { yahoo: "1wk", retentionDays: null, maxSpanDays: null },
	"1M": { yahoo: "1mo", retentionDays: null, maxSpanDays: null },
};

const DAILY_OR_MORE = new Set(["1d", "1w", "1M"]);

/**
 * Janelas { period1, period2 } (segundos) que cobrem todo o histórico disponível de `interval` até `nowMs`, da mais
 * antiga para a mais nova. 1d/1w/1M: uma janela desde HISTORY_START (nunca `range=max`, que troca a vela por mensal).
 * null se o Yahoo não tiver esse tamanho de vela.
 */
export function chartWindows(interval, nowMs) {
	const spec = YAHOO_INTERVALS[interval];
	if (!spec) return null;
	const end = Math.floor(nowMs / 1000);
	if (spec.retentionDays == null) return [{ period1: HISTORY_START, period2: end }];
	const start = end - spec.retentionDays * 86400;
	const span = (spec.maxSpanDays ?? spec.retentionDays) * 86400;
	const windows = [];
	for (let from = start; from < end; from += span) windows.push({ period1: from, period2: Math.min(from + span, end) });
	return windows;
}

/** Caminho do /v8/finance/chart para `symbol` (já validado) numa janela de `chartWindows` */
export function chartPath(symbol, interval, { period1, period2 }) {
	const spec = YAHOO_INTERVALS[interval];
	return `/v8/finance/chart/${encodeURIComponent(symbol)}?interval=${spec.yahoo}&period1=${period1}&period2=${period2}&includePrePost=false`;
}

// "YYYY-MM-DD" do instante `ms` no fuso da bolsa (com horário de verão); sem fuso válido, pelo deslocamento fixo
const dateFormatters = new Map();
function localDate(ms, timezone, gmtoffset) {
	if (timezone) {
		let fmt = dateFormatters.get(timezone);
		if (fmt === undefined) {
			try {
				fmt = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" });
			} catch {
				fmt = null; // fuso desconhecido
			}
			dateFormatters.set(timezone, fmt);
		}
		if (fmt) return fmt.format(new Date(ms));
	}
	return new Date(ms + (gmtoffset || 0) * 1000).toISOString().slice(0, 10);
}

// Vela de 1d/1w/1M → início do período às 00:00 UTC, como na Binance: dia da bolsa; semana a partir da segunda;
// mês a partir do dia 1
function periodStart(ms, interval, timezone, gmtoffset) {
	const [y, m, d] = localDate(ms, timezone, gmtoffset).split("-").map(Number);
	if (interval === "1M") return Date.UTC(y, m - 1, 1);
	const day = Date.UTC(y, m - 1, d);
	if (interval === "1d") return day;
	const weekday = new Date(day).getUTCDay(); // 0 = domingo
	return day - ((weekday + 6) % 7) * DAY_MS;
}

// Duas velas do mesmo período (o Yahoo acrescenta ao 1wk/1mo uma vela "de agora", além da do período corrente).
// Se a do período já inclui a outra (mesmo fechamento, dentro da máxima e da mínima), fica com ela; senão junta as
// duas (abertura da primeira, fechamento da segunda, volumes somados).
function mergeSamePeriod(a, b) {
	const included = a.close === b.close && b.high <= a.high && b.low >= a.low;
	if (included) return a;
	return {
		time: a.time,
		open: a.open,
		high: Math.max(a.high, b.high),
		low: Math.min(a.low, b.low),
		close: b.close,
		volume: a.volume + b.volume,
		buyVolume: null,
	};
}

const isNum = (v) => typeof v === "number" && Number.isFinite(v);

// Início (ms) da vela da grade que contém `ms`, contada a partir de uma vela anterior (`prevMs`); null sem anterior.
// Um dia tem um número inteiro de velas de qualquer tamanho intraday, então a grade passa de um dia para o outro
function gridSlot(ms, prevMs, stepSec) {
	if (prevMs == null || ms <= prevMs) return null;
	return prevMs + Math.floor((ms - prevMs) / (stepSec * 1000)) * stepSec * 1000;
}

// Duração (s) das velas intraday, para achar a vela da grade do pregão
const INTRADAY_STEP_SEC = { "1m": 60, "5m": 300, "15m": 900, "30m": 1800, "1h": 3600, "4h": 14400 };

// Vela marcada com o horário do fim do pregão regular (até uma vela depois dele) → início (ms) da vela da grade em
// que cai o último trecho do pregão (contada a partir da abertura); null se não for esse caso
function sessionEndSlot(t, session, stepSec) {
	if (!session || !isNum(session.start) || !isNum(session.end) || t < session.end || t >= session.end + stepSec) return null;
	const slot = session.start + Math.floor((session.end - 1 - session.start) / stepSec) * stepSec;
	return slot === t ? null : slot * 1000;
}

/**
 * Resultado do /v8/finance/chart (`chart.result[0]`) → pontos do gráfico { time (ms), open, high, low, close, volume,
 * buyVolume }, em ordem de tempo, no mesmo formato de klineRowToPoint (server/lib/klines.js):
 *   - linhas com OHLC faltando saem; só a última, se for a vela em andamento sem fechamento, é completada com o
 *     preço de agora (meta.regularMarketPrice);
 *   - 1d/1w/1M começam às 00:00 UTC da data da bolsa (o Yahoo marca a abertura do pregão); velas do mesmo
 *     período são juntadas;
 *   - intraday: a última vela pode vir fora da grade das velas. Com o pregão encerrado, o Yahoo marca o último
 *     trecho com o horário do fim (ex.: 18:00 UTC numa sessão que termina às 18:00); com o mercado aberto, com o
 *     horário de agora (ex.: 00:35 no 15m do câmbio). Ela volta para a vela da grade em que cai (a de 4h das 14:30,
 *     a de 1h das 17:30, a de 15m das 00:30) e é juntada a ela;
 *   - volume em dinheiro, na moeda do ativo (ações × fechamento); sem volume (índice, câmbio) = 0;
 *   - buyVolume: null (o Yahoo não informa as compras agressivas; sem CVD).
 */
export function chartToPoints(result, interval) {
	const times = result?.timestamp || [];
	const quote = result?.indicators?.quote?.[0] || {};
	const meta = result?.meta || {};
	const daily = DAILY_OR_MORE.has(interval);
	const session = meta.currentTradingPeriod?.regular;
	const stepSec = INTRADAY_STEP_SEC[interval];
	const byTime = new Map();
	let lastTime = null; // início da vela anterior (a grade do intraday)
	for (let i = 0; i < times.length; i++) {
		let open = quote.open?.[i];
		let high = quote.high?.[i];
		let low = quote.low?.[i];
		let close = quote.close?.[i];
		if (!isNum(close) && i === times.length - 1 && isNum(open) && isNum(meta.regularMarketPrice)) {
			close = meta.regularMarketPrice;
			high = Math.max(isNum(high) ? high : close, open, close);
			low = Math.min(isNum(low) ? low : close, open, close);
		}
		if (![open, high, low, close].every(isNum) || !isNum(times[i])) continue;
		const shares = quote.volume?.[i];
		const ms = times[i] * 1000;
		let time = daily ? periodStart(ms, interval, meta.exchangeTimezoneName, meta.gmtoffset) : ms;
		if (stepSec && i === times.length - 1) time = sessionEndSlot(times[i], session, stepSec) ?? gridSlot(ms, lastTime, stepSec) ?? time;
		lastTime = time;
		const point = { time, open, high, low, close, volume: isNum(shares) ? shares * close : 0, buyVolume: null };
		const prev = byTime.get(time);
		byTime.set(time, prev ? mergeSamePeriod(prev, point) : point);
	}
	return [...byTime.values()].sort((a, b) => a.time - b.time);
}

/**
 * Dados do ativo no `meta` do /v8/finance/chart: moeda, nome, tipo, fuso, casas decimais e o pregão regular de hoje
 * (início e fim em ms, para saber se está aberto).
 */
export function chartMeta(result) {
	const m = result?.meta || {};
	const regular = m.currentTradingPeriod?.regular;
	return {
		symbol: m.symbol ?? null,
		currency: m.currency ?? null,
		name: m.longName || m.shortName || m.symbol || null,
		instrumentType: m.instrumentType ?? null,
		timezone: m.exchangeTimezoneName ?? null,
		priceHint: isNum(m.priceHint) ? m.priceHint : null,
		firstTradeMs: isNum(m.firstTradeDate) ? m.firstTradeDate * 1000 : null,
		price: isNum(m.regularMarketPrice) ? m.regularMarketPrice : null,
		previousClose: isNum(m.chartPreviousClose) ? m.chartPreviousClose : null,
		session: regular && isNum(regular.start) && isNum(regular.end) ? { startMs: regular.start * 1000, endMs: regular.end * 1000 } : null,
	};
}

/**
 * Velas diárias (já às 00:00 UTC da data da bolsa, saída de chartToPoints "1d") → velas de 1w (a partir da segunda)
 * ou 1M (a partir do dia 1), no mesmo formato. A primeira vela pode estar incompleta, se as diárias começarem no meio
 * do período: quem chama decide se a usa.
 */
export function aggregateDaily(points, interval) {
	if (interval !== "1w" && interval !== "1M") return null;
	const byPeriod = new Map();
	for (const p of points || []) {
		const d = new Date(p.time);
		const time =
			interval === "1M"
				? Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)
				: p.time - ((d.getUTCDay() + 6) % 7) * DAY_MS - (p.time % DAY_MS);
		const prev = byPeriod.get(time);
		byPeriod.set(
			time,
			prev
				? { time, open: prev.open, high: Math.max(prev.high, p.high), low: Math.min(prev.low, p.low), close: p.close, volume: prev.volume + p.volume, buyVolume: null }
				: { time, open: p.open, high: p.high, low: p.low, close: p.close, volume: p.volume, buyVolume: null }
		);
	}
	return [...byPeriod.values()].sort((a, b) => a.time - b.time);
}

/** Junta duas séries de pontos (ex.: histórico + velas recentes); no mesmo instante vale a de `newer` */
export function mergeSeries(older, newer) {
	const byTime = new Map();
	for (const p of older || []) byTime.set(p.time, p);
	for (const p of newer || []) byTime.set(p.time, p);
	return [...byTime.values()].sort((a, b) => a.time - b.time);
}

/**
 * Uma página de velas, como a Binance pagina: as `limit` mais recentes que começam antes de `before` (ms; null = as
 * mais recentes de todas). Página com menos de `limit` = começo do histórico disponível.
 */
export function pageOf(points, { before = null, limit = 1000 } = {}) {
	const upTo = before == null ? points : points.filter((p) => p.time < before);
	return upTo.slice(Math.max(0, upTo.length - limit));
}

/** Mensagem de erro do /v8/finance/chart (`chart.error`), ou null */
export function chartErrorMessage(body) {
	const e = body?.chart?.error;
	if (!e) return null;
	return e.description || e.code || "erro desconhecido";
}

// ---------------------------------------------------------------------------
// busca e cotações (lista de moedas do gráfico, aba Yahoo)
// ---------------------------------------------------------------------------

// Tipos de ativo que a busca devolve (quoteType do Yahoo). Cripto (CRYPTOCURRENCY) fica fora: a Binance já cobre,
// com tempo real e dados de futuros. Opções e outros tipos também ficam fora.
export const SEARCH_TYPES = new Set(["EQUITY", "ETF", "INDEX", "FUTURE", "CURRENCY", "MUTUALFUND"]);
export const SEARCH_TERM_MAX = 40;
export const MAX_QUOTE_IDS = 50; // mesmo limite da lista do Yahoo no front (MAX_YAHOO em watchlistStore.js)
export const SPARK_MAX_SYMBOLS = 20; // o /v7/finance/spark recusa mais de 20 símbolos por requisição (400)

/** Termo da busca, sem espaços nas pontas; null se vazio ou com mais de SEARCH_TERM_MAX caracteres */
export function parseSearchTerm(q) {
	const term = typeof q === "string" ? q.trim() : "";
	return term && term.length <= SEARCH_TERM_MAX ? term : null;
}

/** Caminho do /v1/finance/search para `term` (só ativos, sem notícias) */
export const searchPath = (term) => `/v1/finance/search?q=${encodeURIComponent(term)}&quotesCount=20&newsCount=0&listsCount=0`;

/**
 * Resposta do /v1/finance/search → [{ id, symbol, name, type, exchange }], na ordem do Yahoo (relevância), só dos
 * tipos de SEARCH_TYPES e com símbolo válido, sem repetir.
 */
export function searchResults(body, limit = 20) {
	const out = [];
	const seen = new Set();
	for (const q of Array.isArray(body?.quotes) ? body.quotes : []) {
		const id = yahooId(q?.symbol);
		if (!id || seen.has(id) || !SEARCH_TYPES.has(q.quoteType)) continue;
		seen.add(id);
		const text = (v) => (typeof v === "string" && v.trim() ? v.trim() : null);
		out.push({ id, symbol: id.slice(ID_PREFIX.length), name: text(q.longname) || text(q.shortname), type: q.quoteType, exchange: text(q.exchDisp) || text(q.exchange) });
		if (out.length >= limit) break;
	}
	return out;
}

/**
 * Lista de ids da query (?ids=Y:MSTR,Y:PETR4.SA) → ids válidos, sem repetir (maiúsculas). null se algum for inválido
 * ou se passar de MAX_QUOTE_IDS. Vazio → [].
 */
export function parseYahooIds(raw) {
	const parts = String(raw ?? "")
		.split(",")
		.map((s) => s.trim().toUpperCase())
		.filter(Boolean);
	if (parts.some((id) => !isYahooId(id))) return null;
	const ids = [...new Set(parts)];
	return ids.length <= MAX_QUOTE_IDS ? ids : null;
}

/** Caminho do /v7/finance/spark para até SPARK_MAX_SYMBOLS símbolos (cotação de hoje de cada um) */
export const sparkPath = (symbols) => `/v7/finance/spark?symbols=${symbols.map(encodeURIComponent).join(",")}&range=1d&interval=1d`;

/**
 * Resposta do /v7/finance/spark → { id: { price, change24hPct, currency, name } }. A variação é a do pregão
 * (`regularMarketChangePercent`); sem ela, sobre o fechamento anterior (`chartPreviousClose`, que no range=1d às vezes
 * repete o preço de agora: por isso fica em segundo lugar). Símbolo inexistente não vem na resposta.
 */
export function sparkQuotes(body) {
	const out = {};
	for (const item of Array.isArray(body?.spark?.result) ? body.spark.result : []) {
		const meta = item?.response?.[0]?.meta;
		const id = yahooId(item?.symbol);
		const price = meta?.regularMarketPrice;
		if (!id || !isNum(price) || price <= 0) continue;
		const prev = meta.chartPreviousClose ?? meta.previousClose;
		const change = isNum(meta.regularMarketChangePercent)
			? meta.regularMarketChangePercent
			: isNum(prev) && prev > 0
				? (price / prev - 1) * 100
				: null;
		const name = typeof meta.longName === "string" && meta.longName ? meta.longName : typeof meta.shortName === "string" && meta.shortName ? meta.shortName : null;
		out[id] = { price, change24hPct: change, currency: typeof meta.currency === "string" ? meta.currency : null, name };
	}
	return out;
}

/**
 * A busca do Yahoo nem sempre acha o próprio ticker (ex.: "USDBRL=X" → nada; o canônico é "BRL=X"). Dada a resposta
 * do spark para o ticker digitado, devolve o resultado da busca para ele ({ id, symbol, name, type, exchange }), ou
 * null se o ativo não existe ou é de um tipo fora de SEARCH_TYPES (ex.: cripto).
 */
export function tickerResult(sparkBody, id) {
	const item = (Array.isArray(sparkBody?.spark?.result) ? sparkBody.spark.result : []).find((r) => yahooId(r?.symbol) === id);
	const meta = item?.response?.[0]?.meta;
	if (!meta || !isNum(meta.regularMarketPrice) || !SEARCH_TYPES.has(meta.instrumentType)) return null;
	const text = (v) => (typeof v === "string" && v.trim() ? v.trim() : null);
	return { id, symbol: id.slice(ID_PREFIX.length), name: text(meta.longName) || text(meta.shortName), type: meta.instrumentType, exchange: text(meta.fullExchangeName) || text(meta.exchangeName) };
}
