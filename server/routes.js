// Rotas da API. Cada handler só valida a entrada e chama o serviço correspondente.
import { getRawBinanceAccount } from "./binance/account.js";
import { buildWalletData } from "./services/wallet.js";
import { buildPositions } from "./services/positions.js";
import { buildOpenOrders, groupOrdersByAsset } from "./services/openOrders.js";
import { buildExecutedOrders } from "./services/executedOrders.js";
import { buildPriceChart, CHART_INTERVALS } from "./services/priceChart.js";
import { buildOrderHistory } from "./services/orderHistory.js";
import { buildAssetTrades } from "./services/assetTrades.js";
import { buildLiquidationMap } from "./services/liquidationMap.js";
import { buildFuturesData, FUTURES_PERIODS } from "./services/futuresData.js";
import { apiKeyStatus, changeApiKey } from "./services/apiKeySettings.js";
import { buildLiquidations, LIQUIDATION_INTERVALS } from "./services/liquidations.js";
import { changeCoinalyzeKey, coinalyzeKeyStatus } from "./services/coinalyzeKeySettings.js";
import { buildFearGreed } from "./services/fearGreed.js";
import { buildMiningCost } from "./services/miningCost.js";
import { clearAllCaches } from "./services/cacheReset.js";
import { openLiveStream } from "./services/live.js";
import { buildTicketContext, placeOrder, setTradingMode, testOrder, tradingStatus } from "./services/trading.js";
import { isAllowedHost, isAllowedOrigin, tokensMatch } from "./trading/guards.js";
import { SESSION_TOKEN } from "./trading/state.js";
import { PORT } from "./config.js";
import express from "express";

// Envolve o handler: responde o JSON retornado ou { error } com status 500;
// sem chave da API: 401 com code "API_KEY_MISSING" (o dashboard abre as Configurações)
const handle = (fn) => async (req, res) => {
	try {
		res.json(await fn(req, res));
	} catch (e) {
		// e.message (sem o prefixo "Error: " do toString), como nas rotas de Configurações
		res.status(e.code === "API_KEY_MISSING" ? 401 : 500).json({ error: e.message || String(e), code: e.code });
	}
};

// Moeda da URL (:asset): maiúsculas, só letras e números, até 20 caracteres; vai para req.asset.
// Impede injetar parâmetros nas URLs da Binance.
function validAsset(req, res, next) {
	const asset = String(req.params.asset).toUpperCase();
	if (!/^[A-Z0-9]{1,20}$/.test(asset)) return res.status(400).json({ error: "Moeda inválida" });
	req.asset = asset;
	next();
}

// Só o próprio dashboard pode trocar a chave: Origin (quando vem) tem de ser o dashboard e o corpo
// tem de ser JSON (o navegador exige pré-checagem de CORS, então outro site não consegue enviar)
function sameOriginJson(req, res, next) {
	const origin = req.get("origin");
	const allowed = [`http://localhost:${PORT}`, `http://127.0.0.1:${PORT}`];
	if ((origin && !allowed.includes(origin)) || !req.is("application/json")) {
		return res.status(403).json({ error: "Requisição não permitida" });
	}
	next();
}

// ---- Negociação: proteções das rotas (ver docs/backlog/negociacao-spot.md, seção Segurança) ----

// Host do próprio dashboard (barra DNS rebinding) e Origin, quando vem, do próprio dashboard
function localDashboardOnly(req, res, next) {
	if (!isAllowedHost(req.get("host"), PORT) || !isAllowedOrigin(req.get("origin"), PORT)) {
		return res.status(403).json({ error: "Requisição não permitida" });
	}
	next();
}

// Além disso: token da sessão no cabeçalho X-App-Token (outro site não consegue lê-lo)
function tradingToken(req, res, next) {
	if (!tokensMatch(SESSION_TOKEN, req.get("x-app-token"))) {
		return res.status(403).json({ error: "Sessão de negociação inválida: recarregue a página." });
	}
	next();
}

// Escrita: também exige corpo JSON (força a pré-checagem de CORS no navegador)
function jsonBody(req, res, next) {
	if (!req.is("application/json")) return res.status(403).json({ error: "Requisição não permitida" });
	next();
}

// Responde o JSON ou o erro da negociação ({ error, kind, code, clientOrderId }), com o status do TradingError
const handleTrading = (fn) => async (req, res) => {
	try {
		res.json(await fn(req, res));
	} catch (e) {
		res.status(e.status || 500).json({
			error: e.message || String(e),
			kind: e.kind,
			code: e.binanceCode,
			clientOrderId: e.clientOrderId,
		});
	}
};

export function registerRoutes(app) {
	// Negociação: status (com o token da sessão), liga/desliga o modo, dados da boleta e ordem de teste
	app.get("/trading/status", localDashboardOnly, (req, res) => res.json({ ...tradingStatus(), token: SESSION_TOKEN }));
	app.post(
		"/trading/mode",
		localDashboardOnly,
		tradingToken,
		jsonBody,
		express.json({ limit: "1kb" }),
		handleTrading((req) => setTradingMode(req.body))
	);
	app.get("/trading/ticket/:asset", localDashboardOnly, tradingToken, validAsset, handleTrading((req) => buildTicketContext(req.asset)));
	app.post(
		"/trading/order/test",
		localDashboardOnly,
		tradingToken,
		jsonBody,
		express.json({ limit: "2kb" }),
		handleTrading((req) => testOrder(req.body))
	);
	app.post(
		"/trading/order",
		localDashboardOnly,
		tradingToken,
		jsonBody,
		express.json({ limit: "2kb" }),
		handleTrading((req) => placeOrder(req.body))
	);

	// Chave da API da Binance (painel Configurações): status e troca (o secret nunca é devolvido)
	app.get("/settings/api-key", (req, res) => res.json(apiKeyStatus()));
	app.post("/settings/api-key", sameOriginJson, express.json({ limit: "2kb" }), async (req, res) => {
		try {
			const { status, warnings, persist } = await changeApiKey(req.body);
			// grava no .env depois de responder (em modo dev o nodemon reinicia ao ver o .env mudar)
			res.on("finish", () => {
				try {
					persist();
				} catch (err) {
					console.error("Erro ao gravar as chaves no .env:", err.message);
				}
			});
			res.json({ ...status, warnings });
		} catch (e) {
			res.status(e.status === 400 ? 400 : 500).json({ error: e.message });
		}
	});

	// Chave da Coinalyze (opcional, liquidações reais no gráfico): status e troca (vazia = remove)
	app.get("/settings/coinalyze-key", (req, res) => res.json(coinalyzeKeyStatus()));
	app.post("/settings/coinalyze-key", sameOriginJson, express.json({ limit: "2kb" }), async (req, res) => {
		try {
			const { status, persist } = await changeCoinalyzeKey(req.body);
			res.on("finish", () => {
				try {
					persist();
				} catch (err) {
					console.error("Erro ao gravar a chave da Coinalyze no .env:", err.message);
				}
			});
			res.json(status);
		} catch (e) {
			res.status(e.status === 400 ? 400 : 500).json({ error: e.message });
		}
	});

	// "Limpar cache" do topo: apaga o cache do server para a próxima leitura vir da Binance
	app.post("/cache/clear", sameOriginJson, (req, res) => {
		clearAllCaches();
		res.json({ ok: true });
	});

	// JSON cru da conta na Binance
	app.get("/raw", handle(() => getRawBinanceAccount()));

	// Carteira com valores em USDT, participação e variação de 24h
	app.get("/balances", handle(() => buildWalletData()));

	// Preço médio, custo e P&L (realizado e não realizado) por moeda
	app.get("/positions", handle(() => buildPositions()));

	// Compat: mapa asset -> preço médio de compra (USDT)
	app.get(
		"/avg-buy-prices",
		handle(async () => {
			const { positions } = await buildPositions();
			const map = {};
			for (const p of Object.values(positions)) map[p.asset] = p.avgBuyPriceUSDT;
			return map;
		})
	);

	// Ordens abertas agrupadas por moeda
	app.get("/orders", handle(async () => groupOrdersByAsset(await buildOpenOrders())));

	// Ordens abertas de uma moeda
	app.get(
		"/orders/:asset",
		validAsset,
		handle(async (req) => {
			const grouped = groupOrdersByAsset(await buildOpenOrders());
			return grouped[req.asset] || [];
		})
	);

	// Histórico de ordens de uma moeda (executadas, canceladas, expiradas), com as execuções de cada uma
	app.get("/order-history/:asset", validAsset, handle((req) => buildOrderHistory(req.asset)));

	// Histórico de trades (execuções) de uma moeda, com taxa, maker/taker e total em USDT
	app.get("/trade-history/:asset", validAsset, handle((req) => buildAssetTrades(req.asset)));

	// Mapa de liquidação estimado de uma moeda (futuros perpétuos: open interest + long/short, 30 dias)
	app.get("/liquidation-map/:asset", validAsset, handle((req) => buildLiquidationMap(req.asset)));

	// Dados de futuros de uma moeda: open interest, long/short e funding (?period=1h|4h|1d)
	app.get("/futures-data/:asset", validAsset, (req, res, next) => {
		const period = String(req.query.period || "1d");
		if (!FUTURES_PERIODS.has(period)) return res.status(400).json({ error: "Período inválido" });
		return handle(() => buildFuturesData(req.asset, period))(req, res, next);
	});

	// Liquidações reais (Binance + Bybit + OKX, via Coinalyze) por período (?interval=1h|4h|1d|1w|1M)
	app.get("/liquidations/:asset", validAsset, (req, res, next) => {
		const interval = String(req.query.interval || "1d");
		if (!LIQUIDATION_INTERVALS.has(interval)) return res.status(400).json({ error: "Intervalo inválido" });
		return handle(() => buildLiquidations(req.asset, interval))(req, res, next);
	});

	// Crypto Fear & Greed Index (Alternative.me): histórico diário do mercado, o mesmo para todas as moedas
	app.get("/fear-greed", handle(() => buildFearGreed()));

	// Custo de mineração do Bitcoin (energia por BTC; hashrate da mempool.space): faixa diária com dois cenários
	app.get("/mining-cost", handle(() => buildMiningCost()));

	// Tempo real (Server-Sent Events): preços da carteira, P&L e a vela em andamento do gráfico
	//   ?chart=MOEDA&interval=1h|4h|1d|1w|1M → também a vela do gráfico aberto
	app.get("/live", (req, res) => {
		const asset = req.query.chart ? String(req.query.chart).toUpperCase() : null;
		const interval = String(req.query.interval || "");
		const chart = asset && /^[A-Z0-9]{1,20}$/.test(asset) && CHART_INTERVALS.has(interval) ? { asset, interval } : null;
		openLiveStream(res, chart);
	});

	// Ordens executadas (agrupadas a partir dos trades)
	app.get("/executed-orders", handle(() => buildExecutedOrders()));

	// Série de preços de uma moeda em USDT.
	//   ?interval=1h|4h|1d|1w|1M [&limit=1..1000] [&before=ms]  → velas desse tamanho (usado pelo gráfico)
	//   ?range=7d|30d|90d|1y|all ou <n>d|<n>m|<n>y [&before=ms] → tamanho escolhido pelo período (compat.)
	app.get("/price-chart/:asset", validAsset, (req, res, next) => {
		const interval = req.query.interval ? String(req.query.interval) : null;
		if (interval && !CHART_INTERVALS.has(interval)) {
			return res.status(400).json({ error: "Intervalo inválido" });
		}
		const before = Number(req.query.before);
		const limit = Number(req.query.limit);

		return handle(() =>
			buildPriceChart(req.asset, {
				range: String(req.query.range || "30d"),
				interval,
				limit: Number.isInteger(limit) ? Math.min(1000, Math.max(1, limit)) : null,
				before: Number.isFinite(before) && before > 0 ? before : null,
			})
		)(req, res, next);
	});
}
