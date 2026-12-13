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
