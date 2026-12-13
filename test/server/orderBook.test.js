// Livro de ordens: livro em memória (server/lib/orderBook.js) e hub SSE (server/services/orderBook.js), sem rede.
import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { createOrderBook, parseBookStep } from "../../server/lib/orderBook.js";
import { createOrderBookHub } from "../../server/services/orderBook.js";

const SNAPSHOT = {
	lastUpdateId: 100,
	bids: [["10.03", "1"], ["10.01", "2"], ["9.99", "4"]],
	asks: [["10.04", "1"], ["10.10", "3"], ["10.11", "5"]],
};
const event = (U, u, b = [], a = []) => ({ e: "depthUpdate", s: "ABCUSDT", U, u, b, a });

test("foto: ordena da melhor para a pior, com o total em USDT", () => {
	const book = createOrderBook(5000);
	book.applySnapshot(SNAPSHOT);
	const { bids, asks } = book.top(0.01, 2);
	assert.deepEqual(bids, [[10.03, 1, 10.03], [10.01, 2, 20.02]]);
	assert.deepEqual(asks, [[10.04, 1, 10.04], [10.1, 3, 30.3]]);
});

test("agrupamento: compra arredonda para baixo, venda para cima", () => {
	const book = createOrderBook(5000);
	book.applySnapshot(SNAPSHOT);
	const { bids, asks } = book.top(0.1, 10);
	assert.deepEqual(bids.map((r) => r.slice(0, 2)), [[10, 3], [9.9, 4]]);
	assert.deepEqual(asks.map((r) => r.slice(0, 2)), [[10.1, 4], [10.2, 5]]);
});

test("agrupamento em preços muito pequenos não erra por ponto flutuante", () => {
	const book = createOrderBook(5000);
	book.applySnapshot({ lastUpdateId: 1, bids: [["0.00000357", "10"], ["0.00000351", "10"]], asks: [] });
	assert.deepEqual(book.top(0.00000001, 5).bids.map((r) => r[0]), [0.00000357, 0.00000351]);
	assert.deepEqual(book.top(0.0000001, 5).bids.map((r) => r.slice(0, 2)), [[0.0000035, 20]]);
});

test("eventos: altera, remove (quantidade 0), ignora os antigos e acusa buraco na sequência", () => {
	const book = createOrderBook(5000);
	book.applySnapshot(SNAPSHOT);
	assert.equal(book.applyEvent(event(90, 100, [["10.03", "99"]])), true); // já estava na foto
	assert.equal(book.applyEvent(event(99, 102, [["10.03", "0"], ["10.02", "7"]])), true);
	assert.deepEqual(book.top(0.01, 1).bids[0].slice(0, 2), [10.02, 7]);
	assert.equal(book.applyEvent(event(104, 105)), false);
});

test("lado cheio: não mostra faixa incompleta nem níveis além do conhecido", () => {
	const book = createOrderBook(3); // a foto veio com 3 = há mais ofertas além de 9.99 / 10.11
	book.applySnapshot(SNAPSHOT);
	book.applyEvent(event(101, 101, [["9.50", "1"]]));
	assert.deepEqual(book.top(0.01, 10).bids.map((r) => r[0]), [10.03, 10.01, 9.99]);
	assert.deepEqual(book.top(0.1, 10).bids.map((r) => r[0]), [10]); // a faixa 9.9 iria de 9.90 a 9.99: só conhecemos 9.99
	assert.equal(book.isThin(), false);
	book.applyEvent(event(102, 102, [["10.03", "0"], ["10.01", "0"], ["9.99", "0"]]));
	assert.equal(book.isThin(), true);
});

test("foto em formato inesperado = erro", () => {
	assert.throws(() => createOrderBook(5).applySnapshot({ bids: [] }), /formato inesperado/);
});

test("parseBookStep", () => {
	assert.equal(parseBookStep("0.01"), 0.01);
	assert.equal(parseBookStep("100"), 100);
	for (const bad of [undefined, "", "0", "0.00", "-1", "1e3", "abc", "0.000000001", "9999999"]) assert.equal(parseBookStep(bad), null);
});

// ---- hub ----
function fakeRes() {
	const res = new EventEmitter();
	res.events = [];
	res.writeHead = () => {};
	res.write = (chunk) => {
		const m = /^event: (\w+)\ndata: (.*)\n\n$/.exec(chunk);
		if (m) res.events.push([m[1], JSON.parse(m[2])]);
	};
	res.of = (type) => res.events.filter((e) => e[0] === type).map((e) => e[1]);
	return res;
}
const settle = async () => {
	for (let i = 0; i < 10; i++) await Promise.resolve();
};
function setup(t, snapshots) {
	t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"] });
	const ctx = { streams: [], calls: 0 };
	ctx.hub = createOrderBookHub({
		createStream(handlers) {
			Object.assign(ctx, handlers);
			return { setStreams: (list) => (ctx.streams = list) };
		},
		async getSnapshot() {
			const s = snapshots[Math.min(ctx.calls++, snapshots.length - 1)];
			if (s instanceof Error) throw s;
			return s;
		},
	});
	return ctx;
}

test("hub: foto só depois do primeiro evento, aplica o buffer e manda o livro", async (t) => {
	const ctx = setup(t, [SNAPSHOT]);
	const res = fakeRes();
	ctx.hub.open(res, { symbol: "ABCUSDT", step: 0.01 });
	assert.deepEqual(ctx.streams, ["abcusdt@depth@100ms", "abcusdt@miniTicker"]);
	ctx.onStatus("live");
	assert.equal(ctx.calls, 0);
	ctx.onMessage(event(99, 101, [["10.02", "7"]]));
	await settle();
	assert.equal(ctx.calls, 1);
	assert.equal(res.of("status").at(-1).status, "live");
	assert.deepEqual(res.of("book").at(-1).bids.map((r) => r[0]), [10.03, 10.02, 10.01, 9.99]);
	ctx.onMessage({ e: "24hrMiniTicker", s: "ABCUSDT", c: "10.03", o: "9" });
	t.mock.timers.tick(500);
	assert.equal(res.of("book").at(-1).last, 10.03);
});

test("hub: par parado busca a foto mesmo sem evento", async (t) => {
	const ctx = setup(t, [{ ...SNAPSHOT, last: 10.02 }]);
	const res = fakeRes();
	ctx.hub.open(res, { symbol: "ABCUSDT", step: 0.01 });
	ctx.onStatus("live");
	t.mock.timers.tick(1500);
	await settle();
	assert.equal(res.of("book").length, 1);
	assert.equal(res.of("book")[0].last, 10.02); // sem negócio ainda: o último preço vem com a foto
});

test("hub: buraco na sequência busca outra foto, com espera", async (t) => {
	const ctx = setup(t, [SNAPSHOT, { ...SNAPSHOT, lastUpdateId: 200 }]);
	const res = fakeRes();
	ctx.hub.open(res, { symbol: "ABCUSDT", step: 0.01 });
	ctx.onStatus("live");
	ctx.onMessage(event(100, 101));
	await settle();
	ctx.onMessage(event(150, 151));
	assert.equal(res.of("status").at(-1).status, "connecting");
	ctx.onMessage(event(152, 201));
	assert.equal(ctx.calls, 1);
	t.mock.timers.tick(1000);
	await settle();
	assert.equal(ctx.calls, 2);
	assert.equal(res.of("status").at(-1).status, "live");
});

test("hub: erro da Binance vira status com o motivo e tenta de novo", async (t) => {
	const ctx = setup(t, [new Error('{"code":-1121,"msg":"Invalid symbol."}'), SNAPSHOT]);
	const res = fakeRes();
	ctx.hub.open(res, { symbol: "ABCUSDT", step: 0.01 });
	ctx.onStatus("live");
	t.mock.timers.tick(1500);
	await settle();
	assert.deepEqual(res.of("status").at(-1), { status: "error", message: "Livro de ordens indisponível: par inexistente na Binance." });
	t.mock.timers.tick(1000);
	await settle();
	assert.equal(res.of("status").at(-1).status, "live");
});

test("hub: sem página, descarta o livro depois de 10 s; reabrir antes disso reaproveita", async (t) => {
	const ctx = setup(t, [SNAPSHOT]);
	const a = fakeRes();
	ctx.hub.open(a, { symbol: "ABCUSDT", step: 0.01 });
	ctx.onStatus("live");
	t.mock.timers.tick(1500);
	await settle();
	a.emit("close");
	t.mock.timers.tick(5000);
	const b = fakeRes();
	ctx.hub.open(b, { symbol: "ABCUSDT", step: 0.1 });
	assert.equal(b.of("book").length, 1);
	assert.equal(ctx.calls, 1);
	t.mock.timers.tick(20000);
	assert.equal(ctx.streams.length, 2);
	b.emit("close");
	t.mock.timers.tick(10000);
	assert.deepEqual(ctx.streams, []);
});
