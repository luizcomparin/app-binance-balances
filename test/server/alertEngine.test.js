// Motor dos alertas (server/alerts/engine.js) com Binance, arquivo, relógio e notificação falsos.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createAlertEngine, ORDERS_POLL_MS } from "../../server/alerts/engine.js";
import { emptyData } from "../../server/alerts/store.js";

const MIN = 60_000;
const T0 = 1_000 * MIN;
const flush = () => new Promise((r) => setImmediate(r));
const candle = (time, close, high = close, low = close) => ({ time, high, low, close });

function setup(t, { data = emptyData() } = {}) {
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
		createStream(handlers) {
			s.stream = handlers;
			return { setSymbols: (list) => (s.symbols = list) };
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
	});
	s.tick = (point, closed = false, symbol = "BTCUSDT") => s.stream.onCandle(symbol, () => point, closed);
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
