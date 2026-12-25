// Motor dos alertas: vigia preços e ordens enquanto houver alerta ativo, com ou sem página aberta, e notifica.
// Não lê .env nem rede por conta própria: tudo vem de fora (server/services/alerts.js), e por isso é testado em
// test/server/alertEngine.test.js. Só avisa: nunca cria nem cancela ordens.
//   - Preço: velas de 1 min pelo WebSocket; qualquer buraco (queda, suspensão, server desligado) é buscado no REST.
//     Mercado sem stream (`market.polled`, ativo do Yahoo Finance): as velas de 1 min são lidas a cada POLL_MS,
//     quando deps.pollDue(market) diz que é hora (pregão aberto), pelo mesmo caminho da recuperação (catchUp).
//   - Indicadores: as últimas SERIES_MAX velas do tempo gráfico do alerta pelo REST, e a vela em formação pelo WebSocket.
//   - Ordens: a conta é lida a cada ORDERS_POLL_MS.
import crypto from "node:crypto";
import { mapLimit } from "../lib/cache.js";
import { mergeLivePoint } from "../lib/klines.js";
import { accountLabel, alertError, describeAlert, indicatorEventText, MAX_ALERTS, orderEventText, parseAlertInput, parseSound, priceEventText, SOUNDS } from "./model.js";
import { describeIndicator, INDICATOR_INTERVALS, INTERVAL_MS, indicatorStates, scanIndicator } from "./indicatorRule.js";
import { isExecuted, matchesOrder, orderKey, symbolsToCheck } from "./orderRule.js";
import { evaluatePrice, isContiguous, mergeCandle, newRange, positionOf } from "./priceRule.js";

export const ORDERS_POLL_MS = 45_000;
export const POLL_MS = 60_000; // mercado sem stream (Yahoo): leitura das velas de 1 min
const BAR_MS = 60_000;
const SAVE_MS = 60_000; // grava até onde conferiu
const RETRY_MS = 10_000; // nova busca de velas depois de uma falha
const LATE_MS = 2 * 60_000; // disparo mais velho que isso é avisado como atrasado
const MAX_CATCH_UP_MS = 30 * 24 * 60 * 60_000;
const ORDERS_OVERLAP_MS = 10 * 60_000; // a leitura da conta pode vir do cache: olha um pouco antes da última
const HISTORY_MAX = 50;
const SEEN_MAX = 500;
const SERIES_MAX = 1000; // velas guardadas por par e tempo gráfico (uma página do REST)
const TOASTS_PER_POLL = 3; // ordens demais de uma vez: o resto vai numa notificação só

/**
 * deps: { store,
 *   notify({ lines, asset, account, sound, insistent, muted }): Promise,
 *   resolveMarket(asset): Promise<{ symbol, inverted, usdtQuoted }> (mercado sem stream, Yahoo: { symbol, polled: true, quote }),
 *   fetchCandles(market, fromMs | null): Promise<[{ time, high, low, close }]> (a última é a em andamento; null = só as últimas),
 *   pollDue(market): boolean (mercado sem stream: hora de ler de novo?),
 *   fetchSeries(market, interval): Promise<velas> (as últimas SERIES_MAX; a última é a em andamento),
 *   createStream({ onCandle(symbol, interval, market => vela, closed), onStatus(status) }): { setStreams([{ symbol, interval }]) },
 *   checkAccount(account): motivo de não poder ler a conta, ou null,
 *   readAccount(account): Promise<{ open: [{ symbol, orderId }], balances }>,
 *   fetchOrders(account, symbol): Promise<ordens>,
 *   getSymbolInfo(): Promise<{ [par]: { baseAsset, quoteAsset } }>, onChange(), now() }
 */
export function createAlertEngine(deps) {
	const { store, notify, onChange = () => {}, now = Date.now, pollDue = () => true } = deps;
	const { data } = store;
	const catching = new Map(); // par -> busca de velas em andamento
	const retryAt = new Map(); // par -> a partir de quando tentar de novo (a última busca falhou)
	const polling = new Map(); // conta -> leitura em andamento
	const problems = new Map(); // origem -> mensagem (a página mostra)
	if (store.problem) problems.set("arquivo", store.problem);
	let timers = [];
	let ordersTimer = null;
	let started = false;

	const stream = deps.createStream({
		onCandle,
		onStatus(status) {
			if (status !== "live") return;
			// o que passou sem conexão
			for (const symbol of streamedMarkets()) quietly(catchUp(symbol));
			for (const key of indicatorSeries().keys()) quietly(loadSeries(key));
		},
	});

	const activeAlerts = (kind) => data.alerts.filter((a) => a.active && a.kind === kind);
	const priceMarkets = () => new Map(activeAlerts("price").map((a) => [a.market.symbol, a.market]));
	const streamedMarkets = () => [...priceMarkets().values()].filter((m) => !m.polled).map((m) => m.symbol);
	const polledMarkets = () => [...priceMarkets().values()].filter((m) => m.polled);
	const seriesKey = (a) => `${a.market.symbol}|${a.interval}`;
	// par e tempo gráfico de cada alerta de indicador ativo: chave -> { market, interval }
	const indicatorSeries = () => new Map(activeAlerts("indicator").map((a) => [seriesKey(a), { market: a.market, interval: a.interval }]));
	const series = new Map(); // chave -> velas
	const loadingSeries = new Map(); // chave -> busca em andamento
	const seriesRetryAt = new Map(); // chave -> quando tentar de novo
	const orderAccounts = () => [...new Set(activeAlerts("order").map((a) => a.account))];
	// falha já registrada em `problems`
	const quietly = (promise) => promise.catch(() => {});

	function setProblem(key, message) {
		if ((problems.get(key) ?? null) === message) return;
		if (message) {
			problems.set(key, message);
			console.warn(`[alertas] ${message}`);
		} else problems.delete(key);
		onChange();
	}

	/** Grava o arquivo; devolve o erro, se houver */
	function save() {
		try {
			store.save();
			setProblem("gravação", null);
			return null;
		} catch (err) {
			setProblem("gravação", `Não foi possível gravar os alertas no disco: ${err.message}`);
			return err;
		}
	}

	// acompanha só o que tem alerta ativo
	function sync() {
		const markets = priceMarkets();
		for (const symbol of Object.keys(data.candles)) if (!markets.has(symbol)) delete data.candles[symbol];
		for (const symbol of [...retryAt.keys()]) if (!markets.has(symbol)) retryAt.delete(symbol);
		if (!retryAt.size) setProblem("preço", null);
		const wantedSeries = indicatorSeries();
		for (const key of [...series.keys()]) if (!wantedSeries.has(key)) series.delete(key);
		for (const key of [...seriesRetryAt.keys()]) if (!wantedSeries.has(key)) seriesRetryAt.delete(key);
		if (!seriesRetryAt.size) setProblem("indicador", null);
		const accounts = orderAccounts();
		for (const account of Object.keys(data.orders)) if (!accounts.includes(account)) delete data.orders[account];
		for (const key of [...problems.keys()]) {
			const account = key.startsWith("ordens:") && key.slice("ordens:".length);
			if (account && !accounts.includes(account)) setProblem(key, null);
		}
		if (!started) return;
		stream.setStreams([
			...streamedMarkets().map((symbol) => ({ symbol, interval: "1m" })),
			...[...wantedSeries.values()].map(({ market, interval }) => ({ symbol: market.symbol, interval })),
		]);
		if (accounts.length) ordersTimer ??= setInterval(() => orderAccounts().forEach((a) => quietly(pollOrders(a))), ORDERS_POLL_MS);
		else {
			clearInterval(ordersTimer);
			ordersTimer = null;
		}
	}

	// ---- preço ----

	// lê uma vela e chama hit(alerta, evento) para cada alerta que disparou
	function feed(symbol, point, closed, hit, at) {
		const prev = data.candles[symbol];
		const range = newRange(prev, point);
		if (!range) return;
		data.candles[symbol] = mergeCandle(prev, point, closed);
		for (const a of activeAlerts("price")) {
			if (a.market.symbol !== symbol) continue;
			const { fired, position } = evaluatePrice(a.position, a.target, a.direction, range);
			a.position = position;
			if (!fired) continue;
			// repetição: respeita o intervalo desde o último disparo (os de antes de religar o alerta não contam)
			if (a.lastFiredAt >= a.since && at - a.lastFiredAt < a.cooldownMin * 60_000) continue;
			markFired(a, at);
			hit(a, { fired, price: range.close, at });
		}
	}

	function markFired(a, at) {
		a.lastFiredAt = at;
		a.fireCount++;
		if (!a.repeat) a.active = false;
	}

	function onCandle(symbol, interval, toPoint, closed) {
		if (interval === "1m") onPriceCandle(symbol, toPoint, closed);
		else onSeriesCandle(`${symbol}|${interval}`, toPoint);
	}

	function onPriceCandle(symbol, toPoint, closed) {
		const market = priceMarkets().get(symbol);
		if (!market || catching.has(symbol)) return;
		const point = toPoint(market);
		if (retryAt.has(symbol) || !isContiguous(data.candles[symbol], point)) {
			if (now() >= (retryAt.get(symbol) ?? 0)) quietly(catchUp(symbol));
			return;
		}
		const fired = [];
		feed(symbol, point, closed, (a, e) => fired.push([a, e]), now());
		for (const [a, e] of fired) announcePrice(a, e);
		if (fired.length) changed();
	}

	// Lê no REST o que passou desde a última vela conferida. Várias passagens no período viram um aviso só, com a conta.
	function catchUp(symbol, market = priceMarkets().get(symbol)) {
		if (catching.has(symbol)) return catching.get(symbol);
		if (!market) return Promise.resolve();
		const run = readCandles(symbol, market)
			.then(
				() => {
					retryAt.delete(symbol);
					if (!retryAt.size) setProblem("preço", null);
				},
				(err) => {
					// par ainda sem alerta ligado (criação): quem pediu recebe o erro
					if (priceMarkets().has(symbol)) {
						retryAt.set(symbol, now() + (market.polled ? POLL_MS : RETRY_MS));
						setProblem("preço", `Alertas de preço sem dados de ${symbol} no momento (tentando de novo): ${err.message}`);
					}
					throw err;
				}
			)
			.finally(() => catching.delete(symbol));
		catching.set(symbol, run);
		return run;
	}

	async function readCandles(symbol, market) {
		const last = data.candles[symbol];
		const points = await deps.fetchCandles(market, last ? Math.max(last.time, now() - MAX_CATCH_UP_MS) : null);
		if (!points.length) throw new Error(`${market.polled ? "o Yahoo Finance" : "a Binance"} não devolveu velas`);
		const fired = new Map();
		points.forEach((p, i) => {
			const open = i === points.length - 1; // a última ainda está em andamento
			const hit = (a, e) => fired.set(a, { ...e, times: (fired.get(a)?.times ?? 0) + 1 });
			feed(symbol, p, !open, hit, open ? now() : p.time + BAR_MS);
		});
		for (const [a, e] of fired) announcePrice(a, e);
		if (fired.size) changed();
	}

	// mercado sem stream: lê as velas quando é hora (pregão aberto); falha = retryAt, tentada no timer de RETRY_MS
	function pollPrices() {
		for (const market of polledMarkets()) {
			if (retryAt.has(market.symbol) || catching.has(market.symbol) || !pollDue(market)) continue;
			quietly(catchUp(market.symbol, market));
		}
	}

	function announcePrice(alert, event) {
		const { title, text } = priceEventText(alert, event);
		const times = event.times > 1 ? ` (${event.times} vezes no período; esta é a última)` : "";
		announce([alert], { title, text: text + times, at: event.at, asset: alert.asset });
	}

	// ---- indicadores ----

	function onSeriesCandle(key, toPoint) {
		const spec = indicatorSeries().get(key);
		if (!spec || loadingSeries.has(key)) return;
		const s = series.get(key);
		if (!s || seriesRetryAt.has(key)) {
			if (now() >= (seriesRetryAt.get(key) ?? 0)) quietly(loadSeries(key));
			return;
		}
		// vela mais velha ou faltando velas no meio: busca tudo de novo
		const merged = mergeLivePoint(s.points, toPoint(spec.market));
		if (!merged) return quietly(loadSeries(key));
		s.points = merged.length > SERIES_MAX ? merged.slice(-SERIES_MAX) : merged;
		evaluateSeries(key);
	}

	// Busca as velas no REST e avalia os alertas da série, inclusive as velas fechadas desde a última avaliação
	function loadSeries(key, spec = indicatorSeries().get(key)) {
		if (loadingSeries.has(key)) return loadingSeries.get(key);
		if (!spec) return Promise.resolve();
		const [symbol, interval] = key.split("|");
		const run = deps
			.fetchSeries(spec.market, spec.interval)
			.then((points) => {
				if (!points.length) throw new Error("a Binance não devolveu velas");
				series.set(key, { points: points.slice(-SERIES_MAX) });
				seriesRetryAt.delete(key);
				if (!seriesRetryAt.size) setProblem("indicador", null);
				evaluateSeries(key, { catchUp: true });
			})
			.catch((err) => {
				// série ainda sem alerta ligado (criação): quem pediu recebe o erro
				if (indicatorSeries().has(key)) {
					seriesRetryAt.set(key, now() + RETRY_MS);
					setProblem("indicador", `Alertas de indicador sem velas de ${symbol} (${INDICATOR_INTERVALS[interval]}) no momento (tentando de novo): ${err.message}`);
				}
				throw err;
			})
			.finally(() => loadingSeries.delete(key));
		loadingSeries.set(key, run);
		return run;
	}

	// Avalia os alertas de uma série. Várias passagens recuperadas viram um aviso só, com a conta.
	function evaluateSeries(key, { catchUp = false } = {}) {
		const { points } = series.get(key);
		const fired = [];
		for (const a of activeAlerts("indicator")) {
			if (seriesKey(a) !== key) continue;
			const states = indicatorStates(a, points);
			const r = scanIndicator(a, points, states, { catchUp });
			a.on = r.on;
			a.checkedBar = r.checkedBar;
			a.lastBar = r.lastBar;
			if (!r.events.length) continue;
			const { index } = a.repeat ? r.events.at(-1) : r.events[0];
			const at = index === points.length - 1 ? now() : points[index].time + INTERVAL_MS[a.interval];
			markFired(a, at);
			fired.push([a, { value: states[index].value, price: points[index].close, at, times: a.repeat ? r.events.length : 1 }]);
		}
		for (const [a, e] of fired) {
			const { title, text } = indicatorEventText(a, e);
			const times = e.times > 1 ? ` (${e.times} vezes no período; esta é a última)` : "";
			announce([a], { title, text: text + times, at: e.at, asset: a.asset });
		}
		if (fired.length) changed();
	}

	// ---- ordens ----

	function pollOrders(account) {
		if (polling.has(account)) return polling.get(account);
		const run = checkOrders(account)
			.then(
				() => setProblem(`ordens:${account}`, null),
				(err) => {
					if (orderAccounts().includes(account)) {
						setProblem(`ordens:${account}`, `Alertas de ordens da ${accountLabel(account)} sem leitura no momento (tentando de novo): ${err.message}`);
					}
					throw err;
				}
			)
			.finally(() => polling.delete(account));
		polling.set(account, run);
		return run;
	}

	async function checkOrders(account) {
		const reason = deps.checkAccount(account);
		if (reason) throw new Error(reason);
		const at = now();
		const next = await deps.readAccount(account);
		const prev = data.orders[account];
		if (!prev) {
			data.orders[account] = { ...next, seen: [], at };
			return;
		}
		const info = await deps.getSymbolInfo();
		// uma falha aqui mantém a leitura anterior: a próxima tentativa procura as mesmas ordens
		const lists = await mapLimit(symbolsToCheck(prev, next, info), 4, (symbol) => deps.fetchOrders(account, symbol));
		const seen = new Set(prev.seen);
		const executed = lists
			.flat()
			.filter((o) => isExecuted(o) && !seen.has(orderKey(o)) && Number(o.updateTime) >= prev.at - ORDERS_OVERLAP_MS)
			.sort((a, b) => a.updateTime - b.updateTime);
		for (const o of executed) seen.add(orderKey(o));
		data.orders[account] = { ...next, seen: [...seen].slice(-SEEN_MAX), at };

		// ordem que serve a mais de um alerta: um aviso só, com o som do insistente
		const loudestFirst = (a, b) => b.insistent - a.insistent;
		const hits = [];
		for (const order of executed) {
			const market = info[order.symbol] ?? { baseAsset: order.symbol, quoteAsset: "" };
			const alerts = activeAlerts("order").filter((a) => a.account === account && matchesOrder(a, order, market.baseAsset));
			if (!alerts.length) continue;
			alerts.sort(loudestFirst).forEach((a) => markFired(a, Number(order.updateTime)));
			hits.push({ alerts, ...orderEventText(order, market), at: Number(order.updateTime), asset: market.baseAsset });
		}
		const extra = hits.length > TOASTS_PER_POLL ? hits.slice(TOASTS_PER_POLL - 1) : [];
		for (const h of hits) announce(h.alerts, h, { toast: !extra.includes(h) });
		if (extra.length) {
			const [loudest] = extra.flatMap((h) => h.alerts).sort(loudestFirst);
			sendToast(loudest, { title: `Mais ${extra.length} ordens executadas`, text: "Veja a lista em Alertas, no gráfico de preço.", at: extra.at(-1).at, asset: extra.at(-1).asset });
		}
		if (executed.length) changed();
	}

	// ---- disparo ----

	function announce([alert], { title, text, at, asset }, { toast = true } = {}) {
		const entry = { id: crypto.randomUUID(), account: alert.account, asset, title, text, note: alert.note, at, late: now() - at > LATE_MS };
		data.history.unshift(entry);
		data.history.length = Math.min(data.history.length, HISTORY_MAX);
		console.log(`[alertas] ${accountLabel(alert.account)}: ${title}. ${text}`);
		if (toast) sendToast(alert, entry);
	}

	function sendToast(alert, { title, text, at, asset }) {
		const when = new Date(at).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
		const extras = [accountLabel(alert.account), alert.note, now() - at > LATE_MS && `aconteceu em ${when}`].filter(Boolean);
		const lines = [title, text, extras.join(" · ")];
		notify({ lines, asset, account: alert.account, sound: alert.sound, insistent: alert.insistent, muted: data.muted }).then(
			() => setProblem("notificação", null),
			(err) => setProblem("notificação", `A última notificação falhou: ${err.message}`)
		);
	}

	function changed() {
		sync();
		const err = save();
		onChange();
		return err;
	}

	// mudança pedida pela pessoa: se não foi gravada, ela precisa saber
	function commit() {
		const err = changed();
		if (err) throw alertError(`A mudança vale agora, mas não foi gravada no disco: ${err.message}`, 500);
		return state();
	}

	// ponto de partida de um alerta ligado agora: o que já aconteceu não conta
	async function arm(alert) {
		alert.since = now();
		if (alert.kind === "order") {
			const reason = deps.checkAccount(alert.account);
			if (reason) throw alertError(`Não é possível ler a ${accountLabel(alert.account)}: ${reason}`, 409);
			// com outros alertas na conta, a leitura deles já serve de base
			if (data.orders[alert.account]) return;
			try {
				await pollOrders(alert.account);
			} catch (err) {
				throw alertError(`Não foi possível ler a ${accountLabel(alert.account)} para ligar o alerta: ${err.message}`, 502);
			}
			return;
		}
		if (alert.kind === "indicator") return armIndicator(alert);
		try {
			alert.market = await deps.resolveMarket(alert.asset);
			await catchUp(alert.market.symbol, alert.market);
			alert.position = positionOf(data.candles[alert.market.symbol].close, alert.target);
		} catch (err) {
			throw alertError(`Não foi possível ler o preço de ${alert.asset} para ligar o alerta: ${err.message}`, 502);
		}
	}

	async function armIndicator(alert) {
		try {
			alert.market = await deps.resolveMarket(alert.asset);
			const key = seriesKey(alert);
			// só reaproveita a série que já está sendo acompanhada (a de uma tentativa que falhou ficou parada)
			if (!indicatorSeries().has(key) || !series.has(key) || seriesRetryAt.has(key)) await loadSeries(key, { market: alert.market, interval: alert.interval });
		} catch (err) {
			throw alertError(`Não foi possível ler as velas de ${alert.asset} para ligar o alerta: ${err.message}`, 502);
		}
		const { points } = series.get(seriesKey(alert));
		const current = indicatorStates(alert, points).at(-1);
		if (!current) {
			throw alertError(`Histórico insuficiente para "${describeIndicator(alert)}": ${alert.asset} tem ${points.length} velas nesse tempo gráfico.`);
		}
		alert.on = current.on; // se já vale agora, só dispara depois de deixar de valer e voltar
		alert.checkedBar = points.at(-2)?.time ?? null;
		alert.lastBar = null;
	}

	function find(id) {
		const alert = data.alerts.find((a) => a.id === id);
		if (!alert) throw alertError("Este alerta não existe mais.", 404);
		return alert;
	}

	function state() {
		return {
			activeCount: data.alerts.filter((a) => a.active).length,
			muted: data.muted,
			sounds: SOUNDS,
			problems: [...problems.values()],
			history: data.history,
			alerts: data.alerts.map(({ market, position, since, on, checkedBar, lastBar, ...a }) => ({ ...a, label: describeAlert({ ...a, market }) })),
		};
	}

	return {
		state,

		start() {
			started = true;
			sync();
			for (const symbol of priceMarkets().keys()) quietly(catchUp(symbol));
			for (const key of indicatorSeries().keys()) quietly(loadSeries(key));
			for (const account of orderAccounts()) quietly(pollOrders(account));
			timers = [
				setInterval(() => data.alerts.some((a) => a.active) && save(), SAVE_MS),
				// moeda parada pode não mandar vela: a nova tentativa não depende dela
				setInterval(() => {
					for (const [symbol, at] of retryAt) if (now() >= at) quietly(catchUp(symbol));
					for (const [key, at] of seriesRetryAt) if (now() >= at) quietly(loadSeries(key));
				}, RETRY_MS),
				setInterval(pollPrices, POLL_MS),
			];
		},

		stop() {
			started = false;
			for (const t of [...timers, ordersTimer]) clearInterval(t);
			timers = [];
			ordersTimer = null;
			stream.setStreams([]);
		},

		async create(account, body) {
			const input = parseAlertInput(body);
			if (data.alerts.length >= MAX_ALERTS) throw alertError(`O limite é de ${MAX_ALERTS} alertas. Exclua algum para criar outro.`);
			const alert = { id: crypto.randomUUID(), account, ...input, active: true, createdAt: now(), lastFiredAt: null, fireCount: 0 };
			await arm(alert);
			data.alerts.unshift(alert);
			return commit();
		},

		/** Troca a configuração (corpo completo, como na criação) e liga o alerta de novo. A conta não muda. */
		async update(id, body) {
			const old = find(id);
			const input = parseAlertInput(body);
			if (input.kind !== old.kind) throw alertError("Não dá para trocar o tipo de um alerta: crie outro.");
			const next = { ...old, ...input, active: true };
			await arm(next);
			data.alerts[data.alerts.indexOf(find(id))] = next; // pode ter sido excluído durante a leitura
			return commit();
		},

		async setActive(id, active) {
			if (typeof active !== "boolean") throw alertError("Estado do alerta inválido.");
			const alert = find(id);
			if (active && !alert.active) {
				const next = { ...alert };
				await arm(next);
				Object.assign(find(id), next, { active: true });
			} else alert.active = active;
			return commit();
		},

		remove(id) {
			data.alerts.splice(data.alerts.indexOf(find(id)), 1);
			return commit();
		},

		clearHistory() {
			data.history = [];
			return commit();
		},

		setMuted(muted) {
			if (typeof muted !== "boolean") throw alertError("Opção de som inválida.");
			data.muted = muted;
			return commit();
		},

		/** Notificação de teste com o som escolhido (toca mesmo com os alertas silenciados) */
		async test(account, body) {
			const sound = parseSound(body ?? {});
			const lines = ["Teste de alerta", "Assim você será avisado quando um alerta disparar.", accountLabel(account)];
			try {
				await notify({ lines, asset: null, account, ...sound, muted: false });
			} catch (err) {
				throw alertError(err.message, 500);
			}
			setProblem("notificação", null);
			return { ok: true };
		},
	};
}
