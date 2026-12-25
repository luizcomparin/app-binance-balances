// Endpoints públicos do Yahoo Finance (velas, busca e cotações de ações, ETFs, índices, futuros e câmbio): sem chave,
// só leitura. A API não é oficial nem documentada: os limites são desconhecidos (40 requisições seguidas passaram em
// 24/12/2026), então ficamos em 60 por minuto, com cache nos serviços. Sem User-Agent o Yahoo responde 429.
// Detalhes e riscos em docs/referencia/integracoes-externas.md.
import { createRateLimiter, limitedFetch } from "../lib/rateLimit.js";
import { chartErrorMessage } from "../lib/yahoo.js";

const BASE_URL = "https://query1.finance.yahoo.com";
const TIMEOUT_MS = 15000;
const HEADERS = { "User-Agent": "Mozilla/5.0", Accept: "application/json" };

const limiter = createRateLimiter({ name: "Yahoo Finance", maxRequests: 60, windowMs: 60000 });

// Erro com a resposta do Yahoo em PT-BR: 422 = período/vela indisponível; 404 = ativo não encontrado
function yahooError(status, body, text) {
	const detail = chartErrorMessage(body) || body?.spark?.error?.description || body?.finance?.error?.description || text.slice(0, 200);
	const message =
		status === 422
			? `Período indisponível no Yahoo Finance: ${detail}`
			: status === 404
				? `Ativo não encontrado no Yahoo Finance: ${detail}`
				: `Yahoo Finance respondeu ${status}: ${detail}`;
	const err = new Error(message);
	err.status = status;
	return err;
}

export async function yahooGet(pathAndQuery) {
	let res;
	try {
		res = await limitedFetch([limiter], `${BASE_URL}${pathAndQuery}`, { headers: HEADERS, signal: AbortSignal.timeout(TIMEOUT_MS) });
	} catch (e) {
		if (e?.code === "RATE_LIMIT") throw e;
		throw new Error(`Yahoo Finance indisponível: ${e?.name === "TimeoutError" || e?.name === "AbortError" ? "sem resposta em 15 s" : e?.message || e}`);
	}
	const text = await res.text();
	let body = null;
	try {
		body = JSON.parse(text);
	} catch {
		// resposta que não é JSON (página de erro): vira a mensagem abaixo
	}
	if (!res.ok) throw yahooError(res.status, body, text);
	if (!body) throw new Error(`Yahoo Finance devolveu uma resposta que não é JSON: ${text.slice(0, 200)}`);
	return body;
}
