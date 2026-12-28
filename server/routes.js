// Rotas da API. Cada handler só valida a entrada e chama o serviço correspondente.
import { getRawBinanceAccount } from "./binance/account.js";
import { buildWalletData } from "./services/wallet.js";
import { buildPositions } from "./services/positions.js";
import { buildPositionHistory } from "./services/positionHistory.js";
import { buildOpenOrders, groupOrdersByAsset } from "./services/openOrders.js";
import { buildExecutedOrders } from "./services/executedOrders.js";
import { buildPriceChart, CHART_INTERVALS } from "./services/priceChart.js";
import { baseInterval } from "../public/components/price-chart/candleGrid.js";
import { isYahooInterval } from "./services/yahooChart.js";
import { isYahooId, parseSearchTerm, parseYahooIds, MAX_QUOTE_IDS, SEARCH_TERM_MAX } from "./lib/yahoo.js";
import { searchYahoo, yahooQuotes } from "./services/yahooMarket.js";
import { buildOrderHistory } from "./services/orderHistory.js";
import { buildAssetTrades } from "./services/assetTrades.js";
import { buildLiquidationMap } from "./services/liquidationMap.js";
import { buildFuturesData, FUTURES_PERIODS } from "./services/futuresData.js";
import { apiKeyStatus, changeApiKey } from "./services/apiKeySettings.js";
import { buildLiquidations, LIQUIDATION_INTERVALS } from "./services/liquidations.js";
import { changeCoinalyzeKey, coinalyzeKeyStatus } from "./services/coinalyzeKeySettings.js";
import { buildFearGreed } from "./services/fearGreed.js";
import { buildMiningCost } from "./services/miningCost.js";
import { buildMarketAssets } from "./services/marketAssets.js";
import { parseWatch } from "./lib/marketAssets.js";
import { clearAllCaches } from "./services/cacheReset.js";
import { alerts } from "./services/alerts.js";
import { openLiveStream } from "./services/live.js";
import { openOrderBook } from "./services/orderBook.js";
import { parseBookStep } from "./lib/orderBook.js";
import {
	acknowledgeUnresolved,
	buildTicketContext,
	cancelAllOrders,
	cancelOrder,
	listOpenOrders,
	openTradingEvents,
	replaceOrder,
	placeOrder,
	setTradingMode,
	testOrder,
	tradingStatus,
} from "./services/trading.js";
import { createTradingGuards, handleTrading } from "./trading/middleware.js";
import { ACCOUNT_LABELS, currentAccount, parseAccount, withAccount } from "./lib/accountScope.js";
import { accountsStatus } from "./lib/accountCredentials.js";
import { getTradingContext } from "./trading/settings.js";
import { SESSION_TOKEN } from "./trading/state.js";
import { hasCredentials, PORT } from "./config.js";
import express from "express";

// Envolve o handler: responde o JSON retornado ou { error } com status 500;
// sem chave da API: 401 com code "API_KEY_MISSING" (o dashboard abre as Configurações);
// conta de Trade indisponível: 409 com code "ACCOUNT_UNAVAILABLE" (e o motivo)
const ERROR_STATUS = { API_KEY_MISSING: 401, ACCOUNT_UNAVAILABLE: 409, ACCOUNT_INVALID: 400 };
const handle = (fn) => async (req, res) => {
	try {
		res.json(await fn(req, res));
	} catch (e) {
		// e.message (sem o prefixo "Error: " do toString), como nas rotas de Configurações
		res.status(ERROR_STATUS[e.code] ?? 500).json({ error: e.message || String(e), code: e.code });
	}
};

// Conta vista pela página (?account=main|trade; ausente = main): a requisição inteira roda no escopo dela
// (server/lib/accountScope.js). Valor desconhecido = 400.
function accountScope(req, res, next) {
	let account;
	try {
		account = parseAccount(req.query.account);
	} catch (e) {
		return res.status(400).json({ error: e.message });
	}
	withAccount(account, () => next());
}

// Moeda da URL (:asset): maiúsculas, só letras e números, até 20 caracteres; vai para req.asset.
// Impede injetar parâmetros nas URLs da Binance.
function validAsset(req, res, next) {
	const asset = String(req.params.asset).toUpperCase();
	if (!/^[A-Z0-9]{1,20}$/.test(asset)) return res.status(400).json({ error: "Moeda inválida" });
	req.asset = asset;
	next();
}

// Ativo do gráfico de preço: moeda da Binance (como em validAsset) ou ativo do Yahoo Finance ("Y:<símbolo>", ex.:
// Y:MSTR, Y:^GSPC; regex fechada em server/lib/yahoo.js). Vai para req.asset. Só a rota das velas aceita id Yahoo.
function validChartAsset(req, res, next) {
	const asset = String(req.params.asset).toUpperCase();
	if (!/^[A-Z0-9]{1,20}$/.test(asset) && !isYahooId(asset)) return res.status(400).json({ error: "Moeda inválida" });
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

// ---- Negociação: proteções das rotas (server/trading/middleware.js; ver docs/funcionalidades/negociacao.md) ----
const { localDashboardOnly, tradingToken, tradingTokenFromQuery, jsonBody } = createTradingGuards({ port: PORT, token: SESSION_TOKEN });
const tradingWrite = (limit) => [localDashboardOnly, tradingToken, jsonBody, express.json({ limit })];

export function registerRoutes(app) {
	app.use(accountScope);

	// Contas que o dashboard pode mostrar (seletor Acumulação | Trade do topo), com o motivo quando indisponível
	app.get("/accounts", (req, res) => res.json(accountsStatus({ mainConfigured: hasCredentials(), trading: getTradingContext(), labels: ACCOUNT_LABELS })));

	// Negociação: status (com o token da sessão), liga/desliga o modo, boleta, ordem de teste, ordem,
	// ordens abertas e cancelamento. Escrita: Host/Origin do dashboard + token + corpo JSON.
	app.get("/trading/status", localDashboardOnly, (req, res) => res.json({ ...tradingStatus(), token: SESSION_TOKEN }));
	app.post("/trading/mode", ...tradingWrite("1kb"), handleTrading((req) => setTradingMode(req.body)));
	app.get("/trading/ticket/:asset", localDashboardOnly, tradingToken, validAsset, handleTrading((req) => buildTicketContext(req.asset)));
	app.post("/trading/order/test", ...tradingWrite("2kb"), handleTrading((req) => testOrder(req.body)));
	app.post("/trading/order", ...tradingWrite("2kb"), handleTrading((req) => placeOrder(req.body)));
	app.post("/trading/order/replace", ...tradingWrite("2kb"), handleTrading((req) => replaceOrder(req.body)));
	app.delete("/trading/order", ...tradingWrite("1kb"), handleTrading((req) => cancelOrder(req.body)));
	// a pessoa conferiu a ordem travada (resultado desconhecido / resposta que não confere) e libera novas ordens
	app.post("/trading/unresolved/ack", ...tradingWrite("1kb"), handleTrading((req) => acknowledgeUnresolved(req.body)));
	app.get("/trading/open-orders/:asset", localDashboardOnly, tradingToken, validAsset, handleTrading((req) => listOpenOrders(req.asset)));
	// corpo com os ids vistos: até 200 ordens abertas por par (MAX_NUM_ORDERS da Binance) × ~25 bytes cabem com folga
	app.delete("/trading/open-orders/:asset", ...tradingWrite("16kb"), validAsset, handleTrading((req) => cancelAllOrders(req.asset, req.body)));
	// erro ao ler o corpo (JSON inválido, grande demais...) nas rotas de negociação: resposta JSON com o motivo, nunca a
	// página HTML padrão do Express
	app.use("/trading", (err, req, res, next) => {
		if (res.headersSent) return next(err);
		const status = Number.isInteger(err?.status) && err.status >= 400 && err.status < 600 ? err.status : 500;
		res.status(status).json({ error: `Requisição inválida: ${err?.message || err}`, kind: "local" });
	});
	// tempo real da conta de negociação (SSE): status do user data stream e eventos (só disparam releituras)
	app.get("/trading/events", localDashboardOnly, tradingTokenFromQuery, (req, res) => {
		try {
			openTradingEvents(res);
		} catch (e) {
			res.status(e.status || 500).json({ error: e.message, kind: e.kind || "unknown" });
		}
	});

	// Alertas (server/services/alerts.js): a conta da página (?account=) é a conta do alerta criado.
	// Toda mudança responde o estado completo, como o GET.
	const alertRoute = (fn) => async (req, res) => {
		try {
			res.json(await fn(req));
		} catch (e) {
			res.status(e.status || 500).json({ error: e.message });
		}
	};
	const alertWrite = [localDashboardOnly, jsonBody, express.json({ limit: "2kb" })];
	app.get("/alerts", localDashboardOnly, alertRoute(() => alerts.state()));
	app.post("/alerts", ...alertWrite, alertRoute((req) => alerts.create(currentAccount(), req.body)));
	app.post("/alerts/test", ...alertWrite, alertRoute((req) => alerts.test(currentAccount(), req.body)));
	app.post("/alerts/muted", ...alertWrite, alertRoute((req) => alerts.setMuted(req.body?.muted)));
	app.delete("/alerts/history", localDashboardOnly, alertRoute(() => alerts.clearHistory()));
	app.put("/alerts/:id", ...alertWrite, alertRoute((req) => alerts.update(req.params.id, req.body)));
	app.post("/alerts/:id/active", ...alertWrite, alertRoute((req) => alerts.setActive(req.params.id, req.body?.active)));
	app.delete("/alerts/:id", localDashboardOnly, alertRoute((req) => alerts.remove(req.params.id)));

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

	// Preço médio e realizado do ciclo de uma moeda logo depois de cada trade (replay do gráfico)
	app.get("/position-history/:asset", validAsset, handle((req) => buildPositionHistory(req.asset)));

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

	// Moedas que o gráfico abre (pares em USDT + USDT/BRL), com preço e 24h: busca do "+" da lista de moedas
	app.get("/market-assets", handle(() => buildMarketAssets()));

	// Busca do "+" da aba Yahoo da lista de moedas: ações, ETFs, índices, futuros e câmbio (sem cripto)
	//   ?q=<ticker ou nome, 1 a 40 caracteres> → { results: [{ id: "Y:MSTR", symbol, name, type, exchange }] }
	app.get("/yahoo/search", (req, res, next) => {
		if (!parseSearchTerm(req.query.q)) return res.status(400).json({ error: `Termo de busca inválido (1 a ${SEARCH_TERM_MAX} caracteres)` });
		return handle(() => searchYahoo(req.query.q))(req, res, next);
	});

	// Cotação de hoje dos ativos da aba Yahoo (a lista pede a cada 60 s; nunca pelo /live)
	//   ?ids=Y:MSTR,Y:PETR4.SA (até 50) → { quotes: { "Y:MSTR": { price, change24hPct, currency, name } } }
	app.get("/yahoo/quotes", (req, res, next) => {
		const ids = parseYahooIds(req.query.ids);
		if (!ids) return res.status(400).json({ error: `Lista de ativos do Yahoo inválida (até ${MAX_QUOTE_IDS} ids Y:<símbolo>)` });
		if (!ids.length) return res.json({ quotes: {} });
		return handle(() => yahooQuotes(ids))(req, res, next);
	});

	// Tempo real (Server-Sent Events): preços da carteira, P&L e a vela em andamento do gráfico
	//   ?chart=MOEDA&interval=<CHART_INTERVALS: 1s…12M> → também a vela do gráfico aberto
	//   ?watch=SOL,LTC → também preço e 24h dessas moedas (lista de moedas do gráfico, fora da carteira)
	app.get("/live", (req, res) => {
		const asset = req.query.chart ? String(req.query.chart).toUpperCase() : null;
		const interval = String(req.query.interval || "");
		const chart = asset && /^[A-Z0-9]{1,20}$/.test(asset) && CHART_INTERVALS.has(interval) ? { asset, interval } : null;
		openLiveStream(res, chart, currentAccount(), parseWatch(req.query.watch));
	});

	// Livro de ordens da boleta (Server-Sent Events): ofertas de MOEDA/USDT agrupadas em faixas de ?step=0.01
	app.get("/order-book/:asset", localDashboardOnly, validAsset, (req, res) => {
		const step = parseBookStep(req.query.step);
		if (step === null) return res.status(400).json({ error: "Agrupamento inválido" });
		return openOrderBook(res, { symbol: `${req.asset}USDT`, step });
	});

	// Ordens executadas (agrupadas a partir dos trades)
	app.get("/executed-orders", handle(() => buildExecutedOrders()));

	// Série de preços de uma moeda em USDT.
	//   ?interval=<CHART_INTERVALS: 1s…12M> [&limit=1..1000] [&before=ms]  → velas desse tamanho (usado pelo gráfico)
	//   ?range=7d|30d|90d|1y|all ou <n>d|<n>m|<n>y [&before=ms] → tamanho escolhido pelo período (compat.)
	//   :asset = moeda da Binance ou ativo do Yahoo "Y:<símbolo>" (só 1m, 5m, 15m, 30m, 1h, 4h, 1d, 1w, 1M e as montadas; moeda nativa)
	app.get("/price-chart/:asset", validChartAsset, (req, res, next) => {
		const interval = req.query.interval ? String(req.query.interval) : null;
		if (interval && !CHART_INTERVALS.has(interval)) {
			return res.status(400).json({ error: "Intervalo inválido" });
		}
		if (interval && isYahooId(req.asset) && !isYahooInterval(baseInterval(interval))) {
			return res.status(400).json({ error: "Tamanho de vela indisponível para este ativo" });
		}
		const before = req.query.before ? Number(req.query.before) : NaN;
		const limit = Number(req.query.limit);

		return handle(() =>
			buildPriceChart(req.asset, {
				range: String(req.query.range || "30d"),
				interval,
				limit: Number.isInteger(limit) ? Math.min(1000, Math.max(1, limit)) : null,
				// ativo do Yahoo pode ter velas antes de 1970 (^GSPC desde 1927): before negativo vale
				before: Number.isFinite(before) && (before > 0 || isYahooId(req.asset)) ? before : null,
			})
		)(req, res, next);
	});
}
