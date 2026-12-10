// Estado de mercado ao vivo, alimentado pelos streams da Binance: último preço e abertura de 24 h por par
// (miniTicker) e vela atual por par + tamanho de vela (kline). É a fonte única do "agora": as fotos REST
// (/balances, /positions, /price-chart) sobrepõem estes valores aos do cache, para foto e tempo real não divergirem.

// dado do stream mais velho que isso não vale mais (conexão caiu e ainda não voltou)
export const LIVE_FRESH_MS = 30 * 1000;

const tickers = new Map(); // SYMBOL -> { price, open, at }
const candles = new Map(); // "SYMBOL|interval" -> { row, closed, at }

// Evento 24hrMiniTicker → { symbol, price, open } (open = preço de 24 h atrás) ou null
export function parseMiniTicker(d) {
	if (d?.e !== "24hrMiniTicker") return null;
	const price = Number(d.c);
	const open = Number(d.o);
	if (!(price > 0)) return null;
	return { symbol: d.s, price, open: open > 0 ? open : null };
}

// Vela do stream (objeto k) no mesmo formato de linha do REST /api/v3/klines
export function klineToRow(k) {
	return [k.t, k.o, k.h, k.l, k.c, k.v, k.T, k.q, k.n, k.V, k.Q];
}

// Evento kline → { symbol, interval, row, closed } ou null
export function parseKline(d) {
	if (d?.e !== "kline" || !d.k) return null;
	return { symbol: d.s, interval: d.k.i, row: klineToRow(d.k), closed: !!d.k.x };
}

// Futuros: evento markPriceUpdate (stream <par>@markPrice@1s) → { symbol, mark, funding: { r, t } } ou null
// (r = taxa prevista para a próxima cobrança, t = quando ela acontece, em ms)
export function parseMarkPrice(d) {
	if (d?.e !== "markPriceUpdate") return null;
	const mark = Number(d.p);
	if (!(mark > 0)) return null;
	const r = Number(d.r);
	return { symbol: d.s, mark, funding: Number.isFinite(r) && d.T ? { r, t: Number(d.T) } : null };
}

// Futuros: evento forceOrder (liquidação na Binance) → { symbol, t, side, usd, price } ou null.
// Ordem forçada de VENDA = posição comprada (long) liquidada; de COMPRA = vendida (short). Valor = preço médio ×
// quantidade executada (vale também para contratos em lote, ex.: 1000PEPE: preço e quantidade compensam).
export function parseForceOrder(d) {
	const o = d?.e === "forceOrder" ? d.o : null;
	if (!o) return null;
	const price = Number(o.ap) || Number(o.p);
	const qty = Number(o.z) || Number(o.q);
	if (!(price > 0) || !(qty > 0)) return null;
	return { symbol: o.s, t: Number(o.T) || Number(d.E), side: o.S === "SELL" ? "long" : "short", usd: price * qty, price };
}

export function setTicker({ symbol, price, open }, now = Date.now()) {
	tickers.set(symbol, { price, open, at: now });
}

export function setCandle({ symbol, interval, row, closed }, now = Date.now()) {
	candles.set(`${symbol}|${interval}`, { row, closed, at: now });
}

// Vela atual de um par (linha no formato do REST) se ainda for recente; senão null
export function liveCandle(symbol, interval, now = Date.now()) {
	const c = candles.get(`${symbol}|${interval}`);
	return c && now - c.at <= LIVE_FRESH_MS ? c : null;
}

// Cópias de `prices` e `openPrices` (SYMBOL -> número) com os valores ao vivo por cima, quando são mais novos
// que eles (baseAt = quando o mapa foi buscado na Binance). Vale o mais recente dos dois, sem prazo: o miniTicker
// só chega quando há negócio, então numa moeda parada o último valor do stream continua sendo o atual, e
// descartá-lo por idade faria o preço voltar para uma foto mais velha.
export function overlayLivePrices(prices, openPrices, baseAt = 0) {
	const p = { ...prices };
	const o = { ...openPrices };
	for (const [symbol, t] of tickers) {
		if (t.at <= baseAt) continue;
		p[symbol] = t.price;
		if (t.open) o[symbol] = t.open;
	}
	return { prices: p, openPrices: o };
}

export function clearMarketStore() {
	tickers.clear();
	candles.clear();
}
