// Busca e cotações do Yahoo Finance para a lista de moedas do gráfico de preço (aba Yahoo): rotas /yahoo/search e
// /yahoo/quotes. Só leitura, sem conta. Plano em docs/specs/acoes-yahoo-finance.md (E4).
import { cached } from "../lib/cache.js";
import { yahooGet } from "../yahoo/client.js";
import { parseSearchTerm, searchPath, searchResults, SPARK_MAX_SYMBOLS, sparkPath, sparkQuotes, tickerResult, yahooId } from "../lib/yahoo.js";

const SEARCH_TTL_MS = 10 * 60 * 1000;
const QUOTES_TTL_MS = 60 * 1000;

/**
 * Ativos do Yahoo que batem com `q` (ticker ou nome): { results: [{ id, symbol, name, type, exchange }] }.
 * Se o termo tem forma de ticker e a busca não o trouxe (ex.: "USDBRL=X"), confere o ticker no spark e, se existir
 * (e não for cripto), ele vem em primeiro. Cache de 10 min por termo (sem diferenciar maiúsculas).
 * deps (testes): { get = yahooGet }.
 */
export async function searchYahoo(q, { get = yahooGet } = {}) {
	const term = parseSearchTerm(q);
	if (!term) throw new Error("Termo de busca inválido");
	const results = await cached(`yahoo:search:${term.toLowerCase()}`, SEARCH_TTL_MS, async () => {
		const found = searchResults(await get(searchPath(term)));
		const id = yahooId(term);
		if (!id || found.some((r) => r.id === id)) return found;
		const exact = await get(sparkPath([id.slice(2)])).then((body) => tickerResult(body, id), () => null); // 404 = não existe
		return exact ? [exact, ...found.slice(0, 19)] : found;
	});
	return { results };
}

/**
 * Cotação de hoje dos ids do Yahoo (já validados, até 50): { quotes: { id: { price, change24hPct, currency, name } } }.
 * O spark aceita até 20 símbolos: vai em grupos de 20, cada grupo em cache por 60 s. Id sem cotação fica de fora.
 */
export async function yahooQuotes(ids, { get = yahooGet } = {}) {
	const symbols = ids.map((id) => id.slice(2)).sort();
	const groups = [];
	for (let i = 0; i < symbols.length; i += SPARK_MAX_SYMBOLS) groups.push(symbols.slice(i, i + SPARK_MAX_SYMBOLS));
	const parts = await Promise.all(
		groups.map((group) => cached(`yahoo:spark:${group.join(",")}`, QUOTES_TTL_MS, async () => sparkQuotes(await get(sparkPath(group)))))
	);
	return { quotes: Object.assign({}, ...parts) };
}
