// Canal SSE da negociação (server/trading/eventHub.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { createEventHub } from "../../server/trading/eventHub.js";

function fakeRes() {
	const res = new EventEmitter();
	res.chunks = [];
	res.ended = false;
	res.writeHead = (code, headers) => (res.head = { code, headers });
	res.write = (c) => {
		if (res.broken) throw new Error("EPIPE");
		res.chunks.push(c);
	};
	res.end = () => (res.ended = true);
	return res;
}

test("add: cabeçalhos SSE, retry e mensagens iniciais", (t) => {
	t.mock.timers.enable({ apis: ["setInterval"] });
	const hub = createEventHub();
	const res = fakeRes();
	hub.add(res, [["status", { status: "live" }]]);
	assert.equal(res.head.headers["Content-Type"], "text/event-stream; charset=utf-8");
	assert.deepEqual(res.chunks, ["retry: 3000\n\n", 'event: status\ndata: {"status":"live"}\n\n']);
	hub.closeAll();
});

test("broadcast chega a todas as páginas; uma conexão quebrada não derruba as outras", (t) => {
	t.mock.timers.enable({ apis: ["setInterval"] });
	const hub = createEventHub();
	const a = fakeRes();
	const b = fakeRes();
	hub.add(a);
	hub.add(b);
	a.broken = true;
	hub.broadcast("account", { kind: "resync" });
	assert.equal(b.chunks.at(-1), 'event: account\ndata: {"kind":"resync"}\n\n');
	hub.closeAll();
});

test("close da página tira o cliente; keep-alive só enquanto há páginas", (t) => {
	t.mock.timers.enable({ apis: ["setInterval"] });
	const hub = createEventHub({ keepAliveMs: 1000 });
	const res = fakeRes();
	hub.add(res);
	t.mock.timers.tick(1000);
	assert.equal(res.chunks.at(-1), ": ping\n\n");
	res.emit("close");
	assert.equal(hub.size(), 0);
	const before = res.chunks.length;
	t.mock.timers.tick(5000);
	assert.equal(res.chunks.length, before);
});

test("closeAll: avisa e encerra todas as conexões", (t) => {
	t.mock.timers.enable({ apis: ["setInterval"] });
	const hub = createEventHub();
	const res = fakeRes();
	hub.add(res);
	hub.closeAll("status", { status: "off" });
	assert.equal(res.chunks.at(-1), 'event: status\ndata: {"status":"off"}\n\n');
	assert.equal(res.ended, true);
	assert.equal(hub.size(), 0);
});
