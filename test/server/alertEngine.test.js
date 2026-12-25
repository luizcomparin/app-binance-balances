// Motor dos alertas (server/alerts/engine.js) com Binance, arquivo, relógio e notificação falsos.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createAlertEngine, ORDERS_POLL_MS, POLL_MS } from "../../server/alerts/engine.js";
import { emptyData } from "../../server/alerts/store.js";

const MIN = 60_000;
const T0 = 1_000 * MIN;
const flush = () => new Promise((r) => setImmediate(r));
const candle = (time, close, high = close, low = close) => ({ time, high, low, close });

function setup(t, { data = emptyData(), deps = {} } = {}) {
	t.mock.method(console, "log", () => {});
	t.mock.method(console, "warn", () => {});
	const s = {
		clock: T0 + 1000,
		candles: [candle(T0, 100)],
		toasts: [],
		symbols: [],
		account: { main: { open: [], balances: [] }, trade: { open: [], balances: [] } },
		orders: {},
		unavailable: {},
		candleCalls: [],
		seriesCalls: [],
		series: [],
		saves: 0,
		data,
	};
	s.engine = createAlertEngine({
		store: {
			data,
			problem: null,
			save() {
				if (s.saveError) throw new Error(s.saveError);
				s.saves++;
			},
		},
		notify: async (toast) => {
			s.toasts.push(toast);
			if (s.toastError) throw new Error(s.toastError);
		},
		resolveMarket: async (asset) => ({ symbol: `${asset}USDT`, inverted: false, usdtQuoted: false }),
		fetchCandles: async (market, from) => {
			s.candleCalls.push(from);
			if (s.candleError) throw new Error(s.candleError);
			return s.candles.filter((c) => from === null || c.time >= from);
		},
		fetchSeries: async (market, interval) => {
			s.seriesCalls.push(interval);
			if (s.seriesError) throw new Error(s.seriesError);
			return structuredClone(s.series);
		},
		createStream(handlers) {
			s.stream = handlers;
			return { setStreams: (list) => (s.symbols = list.map((x) => (x.interval === "1m" ? x.symbol : `${x.symbol}@${x.interval}`))) };
		},
		checkAccount: (account) => s.unavailable[account] ?? null,
		readAccount: async (account) => {
			if (s.accountError) throw new Error(s.accountError);
			return structuredClone(s.account[account]);
		},
		fetchOrders: async (account, symbol) => {
			if (s.ordersError) throw new Error(s.ordersError);
			return s.orders[symbol] ?? [];
		},
		getSymbolInfo: async () => ({ BTCUSDT: { baseAsset: "BTC", quoteAsset: "USDT" }, ETHUSDT: { baseAsset: "ETH", quoteAsset: "USDT" } }),
		now: () => s.clock,
		...deps,
	});
	s.tick = (point, closed = false, symbol = "BTCUSDT", interval = "1m") => s.stream.onCandle(symbol, interval, () => point, closed);
	return s;
}

const PRICE = { kind: "price", asset: "BTC", direction: "up", target: 110 };
const titles = (s) => s.toasts.map((x) => x.lines[0]);

test("preço: cria, vigia só o necessário, dispara uma vez e desativa", async (t) => {
	const s = setup(t);
	s.engine.start();
	t.after(() => s.engine.stop());
	assert.deepEqual(s.symbols, []); // sem alerta, nada é assinado
	const st = await s.engine.create("trade", { ...PRICE, note: "realizar" });
	assert.equal(st.activeCount, 1);
	assert.deepEqual(s.symbols, ["BTCUSDT"]);

	s.tick(candle(T0, 105, 105, 100));
	assert.equal(s.toasts.length, 0);
	s.tick(candle(T0, 109, 111, 100)); // pavio
	assert.equal(s.toasts.length, 1);
	assert.deepEqual(s.toasts[0].lines, ["BTC/USDT subiu até 110,00", "Preço: 109,00", "Conta Trade · realizar"]);
	assert.equal(s.toasts[0].account, "trade");
	assert.equal(s.engine.state().activeCount, 0);
	assert.equal(s.engine.state().history.length, 1);
	assert.deepEqual(s.symbols, []); // disparou: para de consumir rede
});

test("preço: máxima de antes do alerta, no mesmo minuto, não dispara", async (t) => {
	const s = setup(t);
	s.engine.start();
	t.after(() => s.engine.stop());
	s.candles = [candle(T0, 100, 115, 95)];
	await s.engine.create("main", PRICE);
	s.tick(candle(T0, 101, 115, 95));
	assert.equal(s.toasts.length, 0);
});

test("preço: repetição respeita o intervalo mínimo", async (t) => {
	const s = setup(t);
	s.engine.start();
	t.after(() => s.engine.stop());
	await s.engine.create("main", { ...PRICE, repeat: true, cooldownMin: 5 });
	s.tick(candle(T0, 111, 111, 100));
	s.tick(candle(T0, 105, 111, 100));
	s.tick(candle(T0, 112, 112, 100));
	assert.equal(s.toasts.length, 1);
	s.tick(candle(T0, 105, 112, 100), true);
	s.clock += 5 * MIN;
	s.tick(candle(T0 + MIN, 113, 113, 105));
	assert.equal(s.toasts.length, 2);
	assert.equal(s.engine.state().activeCount, 1);
});

test("preço: buraco de conexão é recuperado pelo REST, com aviso de atraso e sem duplicar", async (t) => {
	const s = setup(t);
	s.engine.start();
	t.after(() => s.engine.stop());
	await s.engine.create("main", PRICE);
	s.candles = [candle(T0, 100), candle(T0 + MIN, 108, 112, 100), candle(T0 + 10 * MIN, 101)];
	s.clock = T0 + 10 * MIN + 1000;
	s.stream.onStatus("live");
	await flush();
	assert.deepEqual(titles(s), ["BTC/USDT subiu até 110,00"]);
	assert.match(s.toasts[0].lines[2], /aconteceu em/);
	assert.equal(s.engine.state().history[0].late, true);
});

test("preço: server desligado no meio retoma de onde parou", async (t) => {
	const first = setup(t);
	first.engine.start();
	await first.engine.create("main", { ...PRICE, repeat: true });
	first.engine.stop();

	const s = setup(t, { data: JSON.parse(JSON.stringify(first.data)) });
	s.candles = [candle(T0, 100), candle(T0 + MIN, 111, 111, 100), candle(T0 + 2 * MIN, 90), candle(T0 + 60 * MIN, 112, 112, 90), candle(T0 + 61 * MIN, 112)];
	s.clock = T0 + 61 * MIN + 1000;
	s.engine.start();
	t.after(() => s.engine.stop());
	await flush();
	assert.equal(s.candleCalls[0], T0);
	assert.equal(s.toasts.length, 1); // duas passagens, um aviso
	assert.match(s.toasts[0].lines[1], /2 vezes no período/);
});

test("preço: falha ao buscar o buraco aparece como problema e é tentada de novo", async (t) => {
	const s = setup(t);
	s.engine.start();
	t.after(() => s.engine.stop());
	await s.engine.create("main", PRICE);
	s.candleError = "sem rede";
	s.stream.onStatus("live");
	await flush();
	assert.match(s.engine.state().problems[0], /sem rede/);
	s.tick(candle(T0, 120, 120, 100)); // antes da hora de tentar: não avalia com buraco
	assert.equal(s.toasts.length, 0);
	s.candleError = null;
	s.candles = [candle(T0, 120, 120, 100)];
	s.clock += 10_000;
	s.tick(candle(T0, 120, 120, 100));
	await flush();
	assert.equal(s.toasts.length, 1);
	assert.deepEqual(s.engine.state().problems, []);
});

test("preço: sem cotação, o alerta não é criado e o erro é claro", async (t) => {
	const s = setup(t);
	s.candleError = "sem rede";
	await assert.rejects(s.engine.create("main", PRICE), (e) => e.status === 502 && /BTC/.test(e.message) && /sem rede/.test(e.message));
	assert.equal(s.engine.state().alerts.length, 0);
	assert.deepEqual(s.engine.state().problems, []);
});

test("pausar, ligar de novo, editar e excluir", async (t) => {
	const s = setup(t);
	s.engine.start();
	t.after(() => s.engine.stop());
	const { alerts: [a] } = await s.engine.create("main", PRICE);
	await s.engine.setActive(a.id, false);
	s.tick(candle(T0, 120, 120, 100));
	assert.equal(s.toasts.length, 0);
	s.candles = [candle(T0, 120, 120, 100)];
	await s.engine.setActive(a.id, true); // já acima: espera voltar
	s.tick(candle(T0, 121, 121, 100));
	assert.equal(s.toasts.length, 0);
	const edited = await s.engine.update(a.id, { ...PRICE, target: 130 });
	assert.equal(edited.alerts[0].target, 130);
	assert.equal(edited.alerts[0].account, "main");
	await assert.rejects(s.engine.update(a.id, { kind: "order", asset: null }), /outro/);
	assert.equal(s.engine.remove(a.id).alerts.length, 0);
	assert.throws(() => s.engine.remove(a.id), (e) => e.status === 404);
});

const order = (id, over = {}) => ({ symbol: "BTCUSDT", orderId: id, side: "BUY", status: "FILLED", executedQty: "1", cummulativeQuoteQty: "100", updateTime: T0 + MIN, ...over });

// relógio dos intervalos falso: cada rodada é uma leitura da conta
async function orderSetup(t, body = { kind: "order", asset: null }, account = "main") {
	const s = setup(t);
	t.mock.timers.enable({ apis: ["setInterval"] });
	s.account[account] = { open: [{ symbol: "BTCUSDT", orderId: 1 }], balances: [] };
	s.engine.start();
	t.after(() => s.engine.stop());
	await s.engine.create(account, body);
	s.poll = async () => {
		s.clock += ORDERS_POLL_MS;
		t.mock.timers.tick(ORDERS_POLL_MS);
		for (let i = 0; i < 5; i++) await flush();
	};
	return s;
}

test("ordem: limite executada avisa uma vez, com a conta; cancelada não avisa", async (t) => {
	const s = await orderSetup(t, { kind: "order", asset: null }, "trade");
	await s.poll();
	assert.equal(s.toasts.length, 0);
	s.account.trade.open = [];
	s.orders.BTCUSDT = [order(1)];
	await s.poll();
	await s.poll();
	assert.deepEqual(titles(s), ["Compra de BTC executada"]);
	assert.match(s.toasts[0].lines[2], /Conta Trade/);

	s.account.trade.open = [{ symbol: "BTCUSDT", orderId: 2 }];
	await s.poll();
	s.account.trade.open = [];
	s.orders.BTCUSDT = [order(1), order(2, { status: "CANCELED", executedQty: "0" })];
	await s.poll();
	assert.equal(s.toasts.length, 1);
});

test("ordem: a mercado é vista pela mudança de saldo; as de antes do alerta não contam", async (t) => {
	const s = await orderSetup(t);
	s.account.main.balances = [
		{ asset: "ETH", free: "1", locked: "0" },
		{ asset: "USDT", free: "5", locked: "0" },
	];
	s.orders.ETHUSDT = [order(8, { symbol: "ETHUSDT", updateTime: T0 - MIN }), order(9, { symbol: "ETHUSDT", side: "SELL" })];
	await s.poll();
	assert.deepEqual(titles(s), ["Venda de ETH executada"]);
});

test("ordem: falha na leitura não perde a execução", async (t) => {
	const s = await orderSetup(t);
	s.account.main.open = [];
	s.orders.BTCUSDT = [order(1)];
	s.ordersError = "fora do ar";
	await s.poll();
	assert.equal(s.toasts.length, 0);
	assert.match(s.engine.state().problems[0], /Acumulação.*fora do ar/);
	s.ordersError = null;
	await s.poll();
	assert.equal(s.toasts.length, 1);
	assert.deepEqual(s.engine.state().problems, []);
});

test("ordem: mais de um alerta na mesma ordem = um aviso, o insistente; muitas ordens são agrupadas", async (t) => {
	const s = await orderSetup(t);
	await s.engine.create("main", { kind: "order", asset: "BTC", insistent: true });
	s.account.main.open = [];
	s.orders.BTCUSDT = [order(1)];
	await s.poll();
	assert.equal(s.toasts.length, 1);
	assert.equal(s.toasts[0].insistent, true);

	s.account.main.open = [{ symbol: "BTCUSDT", orderId: 10 }];
	await s.poll();
	s.account.main.open = [];
	s.orders.BTCUSDT = [10, 11, 12, 13, 14].map((id) => order(id, { updateTime: s.clock }));
	await s.poll();
	assert.equal(s.toasts.length, 4); // 2 + a do resto
	assert.equal(titles(s).at(-1), "Mais 3 ordens executadas");
	assert.equal(s.engine.state().history.length, 6);
});

test("ordem: conta indisponível não cria o alerta", async (t) => {
	const s = setup(t);
	s.unavailable.trade = "chave não configurada.";
	await assert.rejects(s.engine.create("trade", { kind: "order", asset: null }), (e) => e.status === 409 && /Trade.*chave/.test(e.message));
	s.accountError = "sem rede";
	await assert.rejects(s.engine.create("main", { kind: "order", asset: null }), (e) => e.status === 502);
	assert.equal(s.engine.state().alerts.length, 0);
	assert.deepEqual(s.engine.state().problems, []);
});

test("falha na notificação e na gravação aparecem; silenciar tira o som, menos do teste", async (t) => {
	const s = setup(t);
	s.engine.start();
	t.after(() => s.engine.stop());
	await s.engine.create("main", PRICE);
	s.engine.setMuted(true);
	s.toastError = "desligadas no Windows";
	s.tick(candle(T0, 111, 111, 100));
	await flush();
	assert.equal(s.toasts[0].muted, true);
	assert.match(s.engine.state().problems[0], /desligadas/);
	await assert.rejects(s.engine.test("main", {}), /desligadas/);
	s.toastError = null;
	await s.engine.test("main", {});
	assert.equal(s.toasts.at(-1).muted, false);
	assert.deepEqual(s.engine.state().problems, []);

	s.saveError = "disco cheio";
	await assert.rejects(s.engine.create("main", PRICE), /não foi gravada no disco/);
	assert.match(s.engine.state().problems[0], /disco cheio/);
});

const H = 3_600_000;
const hourBars = (closes) => closes.map((close, i) => ({ time: T0 - (closes.length - 1 - i) * H, open: close, high: close, low: close, close, volume: 1 }));
const RSI = { kind: "indicator", asset: "BTC", interval: "1h", indicator: "rsi", period: 3, level: 60, direction: "above" };

test("indicador: liga sem disparar o que já vale, dispara na vela em formação, uma vez por vela", async (t) => {
	const s = setup(t);
	s.engine.start();
	t.after(() => s.engine.stop());
	s.series = hourBars([10, 9, 8, 7, 6, 5]); // caindo: RSI baixo
	const st = await s.engine.create("trade", RSI);
	assert.equal(st.alerts[0].label, "BTC/USDT: RSI 3 cruzar acima de 60 · 1h");
	assert.equal(st.alerts[0].repeat, true); // padrão dos indicadores
	assert.ok(s.symbols.includes("BTCUSDT@1h"));

	const tick = (close) => s.tick({ time: T0, open: 5, high: Math.max(5, close), low: Math.min(5, close), close, volume: 1 }, false, "BTCUSDT", "1h");
	tick(5.5);
	assert.equal(s.toasts.length, 0);
	tick(9); // RSI exatamente 60: ainda não passou
	assert.equal(s.toasts.length, 0);
	tick(12); // a vela em formação puxa o RSI para cima
	assert.equal(s.toasts.length, 1);
	assert.equal(s.toasts[0].lines[0], "BTC/USDT: RSI 3 cruzou acima de 60 · 1h");
	assert.match(s.toasts[0].lines[1], /^RSI \d.* · preço 12,00$/);
	assert.match(s.toasts[0].lines[2], /Conta Trade/);
	tick(5); // apaga
	tick(12); // acende de novo na mesma vela
	assert.equal(s.toasts.length, 1);
	// vela seguinte: depois de apagar, pode disparar de novo
	s.tick({ time: T0, open: 5, high: 12, low: 5, close: 12, volume: 1 }, true, "BTCUSDT", "1h");
	s.tick({ time: T0 + H, open: 12, high: 12, low: 4, close: 4, volume: 1 }, false, "BTCUSDT", "1h");
	s.tick({ time: T0 + H, open: 12, high: 20, low: 4, close: 20, volume: 1 }, false, "BTCUSDT", "1h");
	assert.equal(s.toasts.length, 2);
});

test("indicador: histórico insuficiente e falha de leitura não criam o alerta", async (t) => {
	const s = setup(t);
	s.series = hourBars([10, 9]);
	await assert.rejects(s.engine.create("main", RSI), (e) => e.status === 400 && /Histórico insuficiente.*2 velas/.test(e.message));
	s.seriesError = "sem rede";
	await assert.rejects(s.engine.create("main", RSI), (e) => e.status === 502 && /sem rede/.test(e.message));
	assert.equal(s.engine.state().alerts.length, 0);
	await assert.rejects(s.engine.create("main", { ...RSI, indicator: "nada" }), (e) => e.status === 400);
});

test("indicador: vela faltando ou reconexão buscam de novo e avisam o que passou, com atraso", async (t) => {
	const s = setup(t);
	s.engine.start();
	t.after(() => s.engine.stop());
	s.series = hourBars([10, 9, 8, 7, 6, 5]);
	await s.engine.create("main", { ...RSI, repeat: false });
	// a conexão caiu; nesse meio tempo uma vela fechou com o RSI alto
	s.series = [...hourBars([10, 9, 8, 7, 6, 5]), { time: T0 + H, open: 5, high: 12, low: 5, close: 12, volume: 1 }, { time: T0 + 2 * H, open: 12, high: 12, low: 11, close: 11, volume: 1 }];
	s.clock = T0 + 2 * H + 10 * MIN; // a vela T0+H fechou há 10 min
	s.tick({ time: T0 + 2 * H, open: 12, high: 12, low: 11, close: 11, volume: 1 }, false, "BTCUSDT", "1h"); // pulou a vela T0
	await flush();
	assert.equal(s.toasts.length, 1);
	assert.match(s.toasts[0].lines[2], /aconteceu em/);
	assert.equal(s.engine.state().activeCount, 0); // sem repetir: desliga
	assert.ok(!s.symbols.includes("BTCUSDT@1h"));
});

test("indicador: falha ao buscar as velas aparece como problema e é tentada de novo", async (t) => {
	const s = setup(t);
	s.engine.start();
	t.after(() => s.engine.stop());
	s.series = hourBars([10, 9, 8, 7, 6, 5]);
	await s.engine.create("main", RSI);
	s.seriesError = "fora do ar";
	s.stream.onStatus("live");
	await flush();
	assert.match(s.engine.state().problems[0], /indicador.*1h.*fora do ar/);
	s.seriesError = null;
	s.clock += 10_000;
	s.tick({ time: T0, open: 5, high: 5, low: 5, close: 5, volume: 1 }, false, "BTCUSDT", "1h");
	await flush();
	assert.deepEqual(s.engine.state().problems, []);
});

// ativo do Yahoo Finance: mercado sem stream, lido a cada POLL_MS quando pollDue deixa (pregão aberto)
test("preço (Yahoo): sem stream, lê as velas a cada minuto só quando é hora, dispara e para", async (t) => {
	t.mock.timers.enable({ apis: ["setInterval"] });
	let due = true;
	const s = setup(t, {
		deps: {
			resolveMarket: async (asset) => ({ symbol: asset, polled: true, quote: "USD" }),
			pollDue: () => due,
		},
	});
	s.engine.start();
	t.after(() => s.engine.stop());
	const st = await s.engine.create("main", { ...PRICE, asset: "Y:MSTR" });
	assert.equal(st.alerts[0].label, "MSTR/USD subir até 110,00");
	assert.deepEqual(s.symbols, []); // nenhuma conexão com a Binance
	assert.equal(s.candleCalls.length, 1);

	due = false; // pregão fechado: nada sai
	t.mock.timers.tick(POLL_MS);
	await flush();
	assert.equal(s.candleCalls.length, 1);

	due = true;
	s.candles = [candle(T0, 100), candle(T0 + MIN, 108, 111, 100)];
	s.clock = T0 + MIN + 1000;
	t.mock.timers.tick(POLL_MS);
	await flush();
	assert.equal(s.candleCalls.at(-1), T0); // desde a última vela lida
	assert.deepEqual(titles(s), ["MSTR/USD subiu até 110,00"]);
	assert.equal(s.toasts[0].asset, "Y:MSTR");
	assert.equal(s.engine.state().activeCount, 0);

	t.mock.timers.tick(POLL_MS); // disparou e desligou: não lê mais
	await flush();
	assert.equal(s.candleCalls.length, 2);
});

test("preço (Yahoo): falha na leitura vira problema e só é tentada de novo depois de um minuto", async (t) => {
	t.mock.timers.enable({ apis: ["setInterval"] });
	const s = setup(t, { deps: { resolveMarket: async (asset) => ({ symbol: asset, polled: true, quote: "USD" }) } });
	s.engine.start();
	t.after(() => s.engine.stop());
	await s.engine.create("main", { ...PRICE, asset: "Y:MSTR" });
	s.candleError = "Yahoo Finance indisponível";
	t.mock.timers.tick(POLL_MS);
	await flush();
	assert.match(s.engine.state().problems[0], /Y:MSTR.*Yahoo Finance indisponível/);
	const calls = s.candleCalls.length;
	s.clock += 10_000;
	t.mock.timers.tick(10_000); // o timer das novas tentativas roda, mas ainda não é hora
	await flush();
	assert.equal(s.candleCalls.length, calls);
	s.candleError = null;
	s.clock += POLL_MS;
	t.mock.timers.tick(POLL_MS);
	await flush();
	assert.deepEqual(s.engine.state().problems, []);
});
