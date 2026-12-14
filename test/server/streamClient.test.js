import test from "node:test";
import assert from "node:assert/strict";
import { createStreamClient } from "../../server/stream/streamClient.js";

const HOUR = 60 * 60 * 1000;

function setup(t) {
	t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"] });
	const sockets = [];
	const original = globalThis.WebSocket;
	globalThis.WebSocket = class extends EventTarget {
		constructor() {
			super();
			sockets.push(this);
		}
		send() {}
		close() {}
		fire(type, props = {}) {
			this.dispatchEvent(Object.assign(new Event(type), props));
		}
	};
	t.after(() => (globalThis.WebSocket = original));
	const statuses = [];
	const client = createStreamClient({ name: "t", url: "ws://x", onMessage() {}, onStatus: (s) => statuses.push(s) });
	client.setStreams(["btcusdt@miniTicker"]);
	sockets[0].fire("open");
	return { sockets, statuses };
}

test("renovação programada reconecta na hora sem passar por reconnecting", (t) => {
	const { sockets, statuses } = setup(t);
	for (let m = 0; m < 23 * 60; m++) {
		sockets[0].fire("message", { data: "{}" }); // mantém o watchdog quieto
		t.mock.timers.tick(HOUR / 60);
	}
	assert.equal(sockets.length, 2);
	sockets[0].fire("close"); // atrasado: ignorado
	sockets[1].fire("open");
	assert.deepEqual(statuses, ["connecting", "live", "connecting", "live"]);
});

test("queda de verdade passa por reconnecting e reconecta", (t) => {
	const { sockets, statuses } = setup(t);
	sockets[0].fire("close");
	assert.deepEqual(statuses, ["connecting", "live", "reconnecting"]);
	t.mock.timers.tick(1000);
	sockets[1].fire("open");
	assert.equal(statuses.at(-1), "live");
});

test("reconexão que falha antes de abrir (só error, sem close) não para as tentativas", (t) => {
	const { sockets, statuses } = setup(t);
	sockets[0].fire("close");
	t.mock.timers.tick(1000);
	sockets[1].fire("error");
	sockets[1].fire("error"); // o Node repete o error ao fechar: não agenda duas vezes
	t.mock.timers.tick(2000);
	assert.equal(sockets.length, 3);
	sockets[2].fire("error");
	t.mock.timers.tick(4000);
	assert.equal(sockets.length, 4);
	sockets[3].fire("open");
	assert.equal(statuses.at(-1), "live");
});

test("error seguido de close conta como uma queda só", (t) => {
	const { sockets, statuses } = setup(t);
	sockets[0].fire("error");
	sockets[0].fire("close");
	assert.deepEqual(statuses, ["connecting", "live", "reconnecting"]);
	t.mock.timers.tick(1000);
	assert.equal(sockets.length, 2);
});

test("conexão que não abre no prazo é abandonada; a que abre não é derrubada por ele", (t) => {
	const { sockets, statuses } = setup(t);
	sockets[0].fire("close");
	t.mock.timers.tick(1000);
	t.mock.timers.tick(15000); // sockets[1] não abre nem falha
	t.mock.timers.tick(2000);
	assert.equal(sockets.length, 3);
	sockets[1].fire("open"); // atrasado: ignorado
	assert.equal(statuses.at(-1), "reconnecting");
	sockets[2].fire("open");
	t.mock.timers.tick(20000);
	assert.equal(sockets.length, 3);
	assert.equal(statuses.at(-1), "live");
});
