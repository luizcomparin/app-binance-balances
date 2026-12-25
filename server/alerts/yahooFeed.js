// Preço dos alertas de um ativo do Yahoo Finance (id "Y:<símbolo>", ex.: Y:MSTR). O Yahoo não tem stream: o motor
// (engine.js) lê as velas de 1 min por polling, a cada POLL_MS, e só quando pollDue diz que é hora (pregão aberto,
// pela `session` que vem com as velas; mesma regra da atualização da última vela no gráfico, yahooRefresh.js).
// Quem busca no Yahoo é injetado (server/services/alerts.js; falsos em test/server/yahooFeed.test.js).
import { YAHOO_REFRESH_MS, yahooRefreshDue } from "../../public/components/price-chart/yahooRefresh.js";
import { isYahooId, parseYahooId } from "../lib/yahoo.js";

const DAY_MS = 24 * 60 * 60 * 1000;
// a cauda de 1 min tem 5 dias (yahooChart.js); desde antes disso (server desligado), as páginas da série inteira
const RECENT_COVER_MS = 4 * DAY_MS;
const PAGE = 1000;
const SLACK_MS = 5000; // o timer de 60 s pode disparar um pouco antes do minuto cheio

/**
 * deps: { recent(id): Promise<{ points, meta }> (velas de 1 min recentes; meta.session, meta.currency),
 *   page(id, before | null): Promise<{ points, session }> (as PAGE velas de 1 min antes de `before`), now() }
 * Devolve { resolveMarket, fetchCandles, pollDue } no formato que o motor espera.
 */
export function createYahooFeed({ recent, page, now = Date.now }) {
	const seen = new Map(); // id -> { session, fetchedAt }: quando buscou pela última vez e o pregão que veio

	const remember = (id, session) => seen.set(id, { session: session ?? null, fetchedAt: now() });

	// velas de 1 min desde `from`, quando ele é mais antigo que a cauda: páginas da série inteira, até chegar nele
	async function since(id, from) {
		const points = [];
		let before = null;
		for (;;) {
			const r = await page(id, before);
			if (before === null) remember(id, r.session);
			points.unshift(...r.points);
			if (r.points.length < PAGE || r.points[0].time <= from) return points;
			before = r.points[0].time;
		}
	}

	return {
		/** Ativo do alerta → { symbol: id, polled: true, quote: moeda } (confere que o Yahoo tem velas dele) */
		async resolveMarket(id) {
			if (!isYahooId(id)) throw new Error("Ativo do Yahoo inválido");
			const { points, meta } = await recent(id);
			if (!points.length) throw new Error(`o Yahoo Finance não tem velas recentes de ${parseYahooId(id)}`);
			remember(id, meta?.session);
			return { symbol: id, polled: true, quote: meta?.currency ?? null };
		},

		/** Velas de 1 min desde `from` (inclusive; null = só as 2 últimas). A última pode estar em andamento. */
		async fetchCandles(market, from) {
			let points;
			if (from === null || from >= now() - RECENT_COVER_MS) {
				const r = await recent(market.symbol);
				remember(market.symbol, r.meta?.session);
				points = r.points;
			} else points = await since(market.symbol, from);
			return from === null ? points.slice(-2) : points.filter((p) => p.time >= from);
		},

		/** Hora de ler de novo? Pregão aberto: a cada minuto; encerrado: a vela final e a conferência do pregão novo */
		pollDue(market) {
			const s = seen.get(market.symbol);
			if (!s) return true; // nunca buscou (não deveria acontecer: o alerta só liga depois de ler as velas)
			// sem informação do pregão, a cada minuto: melhor gastar uma busca do que deixar o alerta sem vigiar
			if (!s.session) return now() - s.fetchedAt >= YAHOO_REFRESH_MS - SLACK_MS;
			return yahooRefreshDue(s.session, now(), s.fetchedAt);
		},
	};
}
