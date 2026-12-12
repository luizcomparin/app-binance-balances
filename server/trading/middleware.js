// Proteções das rotas de negociação (sem .env: porta e token recebidos), testadas em
// test/server/tradingMiddleware.test.js. Ver docs/funcionalidades/negociacao.md, "Proteções das rotas".
import { isAllowedHost, isAllowedOrigin, tokensMatch } from "./guards.js";

export function createTradingGuards({ port, token }) {
	const forbidden = (res, error) => res.status(403).json({ error, kind: "local" });

	return {
		// Host do próprio dashboard (barra DNS rebinding) e Origin, quando vem, do próprio dashboard
		localDashboardOnly(req, res, next) {
			if (!isAllowedHost(req.get("host"), port) || !isAllowedOrigin(req.get("origin"), port)) {
				return forbidden(res, "Requisição não permitida");
			}
			next();
		},
		// Token da sessão no cabeçalho X-App-Token (outro site não consegue lê-lo)
		tradingToken(req, res, next) {
			if (!tokensMatch(token, req.get("x-app-token"))) return forbidden(res, "Sessão de negociação inválida: recarregue a página.");
			next();
		},
		// Canal SSE (GET /trading/events): o EventSource não manda cabeçalhos, então o token vem em ?token=
		tradingTokenFromQuery(req, res, next) {
			if (!tokensMatch(token, typeof req.query?.token === "string" ? req.query.token : "")) {
				return forbidden(res, "Sessão de negociação inválida: recarregue a página.");
			}
			next();
		},
		// Escrita: corpo JSON (força a pré-checagem de CORS no navegador)
		jsonBody(req, res, next) {
			if (!req.is("application/json")) return forbidden(res, "Requisição não permitida");
			next();
		},
	};
}

// Responde o JSON ou o erro da negociação ({ error, kind, code, clientOrderId }), com o status do TradingError.
// Erro sem status conhecido = 500 e kind "unknown" (nunca parece sucesso).
export const handleTrading = (fn) => async (req, res) => {
	try {
		res.json(await fn(req, res));
	} catch (e) {
		res.status(Number.isInteger(e?.status) ? e.status : 500).json({
			error: e?.message || String(e),
			kind: e?.kind || "unknown",
			code: e?.binanceCode ?? null,
			clientOrderId: e?.clientOrderId ?? null,
		});
	}
};
