// Conexão do user data stream (server/trading/userStream.js) com um WebSocket falso e timers simulados.
import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { createUserStream } from "../../server/trading/userStream.js";
import { createSigner } from "../../server/trading/signing.js";

const SECRET = "s".repeat(32);
const CTX = { configured: true, error: null, apiKey: "KEY123", signer: createSigner(SECRET), wsUrl: "wss://ws-api.test/ws-api/v3" };

class FakeWS extends EventTarget {
	constructor(url) {
		super();
		this.url = url;
		this.sent = [];
		this.closed = false;
		FakeWS.all.push(this);
	}
	send(data) {
		if (this.closed) throw new Error("socket fechado");
		this.sent.push(JSON.parse(data));
	}
	close() {
		this.closed = true;
	}
	open() {
		this.dispatchEvent(new Event("open"));
	}
	receive(obj) {
		this.dispatchEvent(new MessageEvent("message", { data: typeof obj === "string" ? obj : JSON.stringify(obj) }));
	}
	serverClose() {
		this.closed = true;
		this.dispatchEvent(new Event("close"));
	}
	last(method) {
		return [...this.sent].reverse().find((m) => m.method === method);
	}
}

function setup(t, ctx = CTX) {
	t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
	FakeWS.all = [];
	const events = [];
	const statuses = [];
	const logs = [];
	const stream = createUserStream({
		WebSocketImpl: FakeWS,
		getContext: () => ctx,
		onEvent: (e) => events.push(e),
		onStatus: (s) => statuses.push(s.status),
		now: () => 1_700_000_000_000,
		log: (m) => logs.push(m),
	});
	const socket = () => FakeWS.all.at(-1);
	// abre a conexão atual e confirma a inscrição
	const subscribe = () => {
		socket().open();
		const sub = socket().last("userDataStream.subscribe.signature");
		socket().receive({ id: sub.id, status: 200, result: { subscriptionId: 0 } });
		return sub;
	};
	return { stream, events, statuses, logs, socket, subscribe, tick: (ms) => t.mock.timers.tick(ms) };
}

const EXEC = { e: "executionReport", s: "BTCUSDT", c: "app-x1y2z3", S: "BUY", o: "LIMIT", q: "0.001", p: "40000", C: "", x: "NEW", X: "NEW", r: "NONE", i: 1, l: "0", z: "0", L: "0", Z: "0", T: 1 };

test("inscrição assinada; só fica 'live' depois da confirmação; avisa resync", (t) => {
	const s = setup(t);
	s.stream.start();
	assert.equal(s.socket().url, CTX.wsUrl);
	assert.deepEqual(s.statuses, ["connecting"]);
	s.socket().open();
	const sub = s.socket().last("userDataStream.subscribe.signature");
	assert.deepEqual(Object.keys(sub.params), ["apiKey", "recvWindow", "timestamp", "signature"]);
	assert.equal(sub.params.signature, crypto.createHmac("sha256", SECRET).update("apiKey=KEY123&recvWindow=5000&timestamp=1700000000000").digest("hex"));
	assert.equal(s.stream.status().status, "connecting");
	s.socket().receive({ id: sub.id, status: 200, result: { subscriptionId: 0 } });
	assert.equal(s.stream.status().status, "live");
	assert.deepEqual(s.events, [{ kind: "resync" }]);
});

test("eventos: antes da confirmação são ignorados; depois, repassados já lidos", (t) => {
	const s = setup(t);
	s.stream.start();
	s.socket().open();
	s.socket().receive({ subscriptionId: 0, event: EXEC });
	assert.equal(s.events.length, 0);
	const sub = s.socket().last("userDataStream.subscribe.signature");
	s.socket().receive({ id: sub.id, status: 200, result: { subscriptionId: 0 } });
	s.socket().receive({ subscriptionId: 0, event: EXEC });
	assert.equal(s.events.at(-1).kind, "execution");
	assert.equal(s.events.at(-1).orderId, "1");
	s.socket().receive({ subscriptionId: 0, event: { e: "algoNovo" } });
	assert.equal(s.events.at(-1).kind, "execution"); // desconhecido não é repassado
});

test("evento com formato inesperado vira { kind: 'invalid' } (a página recarrega tudo)", (t) => {
	const s = setup(t);
	s.stream.start();
	s.subscribe();
	s.socket().receive({ subscriptionId: 0, event: { ...EXEC, i: "abc" } });
	assert.deepEqual(s.events.at(-1), { kind: "invalid" });
	assert.equal(s.stream.status().status, "live");
});

test("mensagem ilegível: invalid e reconexão", (t) => {
	const s = setup(t);
	s.stream.start();
	s.subscribe();
	s.socket().receive("<html>");
	assert.deepEqual(s.events.at(-1), { kind: "invalid" });
	assert.equal(s.stream.status().status, "reconnecting");
	s.tick(1000);
	assert.equal(FakeWS.all.length, 2);
});

test("erro de chave/assinatura na inscrição: para (status error), sem novas tentativas", (t) => {
	const s = setup(t);
	s.stream.start();
	s.socket().open();
	const sub = s.socket().last("userDataStream.subscribe.signature");
	s.socket().receive({ id: sub.id, status: 401, error: { code: -2015, msg: "Invalid API-key, IP, or permissions for action." } });
	assert.equal(s.stream.status().status, "error");
	assert.match(s.stream.status().error, /-2015/);
	s.tick(10 * 60 * 1000);
	assert.equal(FakeWS.all.length, 1);
});

test("outro erro na inscrição: tenta de novo com espera crescente; sucesso zera a espera", (t) => {
	const s = setup(t);
	s.stream.start();
	const fail = () => {
		s.socket().open();
		const sub = s.socket().last("userDataStream.subscribe.signature");
		s.socket().receive({ id: sub.id, status: 429, error: { code: -1003, msg: "Too many requests" } });
	};
	fail();
	s.tick(999);
	assert.equal(FakeWS.all.length, 1);
	s.tick(1);
	assert.equal(FakeWS.all.length, 2); // 1 s
	fail();
	s.tick(1999);
	assert.equal(FakeWS.all.length, 2);
	s.tick(1);
	assert.equal(FakeWS.all.length, 3); // 2 s
	s.subscribe();
	s.socket().serverClose();
	s.tick(1000);
	assert.equal(FakeWS.all.length, 4); // voltou a 1 s
});

test("queda da conexão: reconecta, reinscreve e avisa resync de novo", (t) => {
	const s = setup(t);
	s.stream.start();
	s.subscribe();
	s.socket().serverClose();
	assert.equal(s.stream.status().status, "reconnecting");
	s.tick(1000);
	s.subscribe();
	assert.equal(s.stream.status().status, "live");
	assert.equal(s.events.filter((e) => e.kind === "resync").length, 2);
});

test("eventStreamTerminated e serverShutdown: reconexão imediata", (t) => {
	for (const e of ["eventStreamTerminated", "serverShutdown"]) {
		const s = setup(t);
		s.stream.start();
		s.subscribe();
		s.socket().receive({ subscriptionId: 0, event: { e, E: 1 } });
		assert.equal(s.socket().closed, true, e);
		s.tick(0);
		assert.equal(FakeWS.all.length, 2, e);
		t.mock.timers.reset();
	}
});

test("heartbeat: session.status a cada 60 s; sem resposta em 15 s = reconexão", (t) => {
	const s = setup(t);
	s.stream.start();
	s.subscribe();
	s.tick(60_000);
	const beat = s.socket().last("session.status");
	assert.ok(beat);
	s.socket().receive({ id: beat.id, status: 200, result: { userDataStream: true } });
	s.tick(15_000);
	assert.equal(s.stream.status().status, "live");
	s.tick(45_000); // próximo heartbeat, sem resposta
	s.tick(15_000);
	assert.equal(s.stream.status().status, "reconnecting");
	assert.ok(s.logs.some((l) => /heartbeat/.test(l)));
});

test("heartbeat responde que a sessão perdeu a inscrição: reconecta", (t) => {
	const s = setup(t);
	s.stream.start();
	s.subscribe();
	s.tick(60_000);
	const beat = s.socket().last("session.status");
	s.socket().receive({ id: beat.id, status: 200, result: { userDataStream: false } });
	assert.equal(s.stream.status().status, "reconnecting");
});

test("renova a conexão antes das 24 h", (t) => {
	const s = setup(t);
	s.stream.start();
	s.subscribe();
	// responde todos os heartbeats para isolar a renovação
	const answer = () => {
		const beat = s.socket().last("session.status");
		if (beat && !beat.answered) {
			beat.answered = true;
			s.socket().receive({ id: beat.id, status: 200, result: { userDataStream: true } });
		}
	};
	for (let h = 0; h < 23 * 60; h++) {
		s.tick(60_000);
		answer();
	}
	assert.equal(s.socket().closed, true);
	assert.equal(s.stream.status().status, "reconnecting");
});

test("stop: cancela a inscrição, fecha e não reconecta", (t) => {
	const s = setup(t);
	s.stream.start();
	s.subscribe();
	s.stream.stop();
	assert.ok(s.socket().last("userDataStream.unsubscribe"));
	assert.equal(s.socket().closed, true);
	assert.equal(s.stream.status().status, "off");
	s.tick(10 * 60 * 1000);
	assert.equal(FakeWS.all.length, 1);
});

test("sem chave configurada: status error e nenhuma conexão", (t) => {
	const s = setup(t, { ...CTX, configured: false });
	s.stream.start();
	assert.equal(s.stream.status().status, "error");
	assert.equal(FakeWS.all.length, 0);
});

test("start duas vezes não abre duas conexões", (t) => {
	const s = setup(t);
	s.stream.start();
	s.stream.start();
	assert.equal(FakeWS.all.length, 1);
});

test("assina a inscrição com a hora injetada (a da Binance), não a do PC", (t) => {
	t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
	FakeWS.all = [];
	const stream = createUserStream({ WebSocketImpl: FakeWS, getContext: () => CTX, now: () => 1_700_000_123_456, log: () => {} });
	stream.start();
	FakeWS.all[0].open();
	assert.equal(FakeWS.all[0].last("userDataStream.subscribe.signature").params.timestamp, 1_700_000_123_456);
});

test("-1021 na inscrição: ressincroniza o relógio e tenta de novo; repetido 3 vezes, para com erro claro", async (t) => {
	t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
	FakeWS.all = [];
	let resyncs = 0;
	const stream = createUserStream({ WebSocketImpl: FakeWS, getContext: () => CTX, resyncClock: async () => resyncs++, log: () => {} });
	const clockError = () => {
		const s = FakeWS.all.at(-1);
		s.open();
		s.receive({ id: s.last("userDataStream.subscribe.signature").id, status: 400, error: { code: -1021, msg: "Timestamp for this request is outside of the recvWindow." } });
	};
	const settle = () => new Promise((r) => setImmediate(r)); // a reconexão é agendada quando a ressincronização termina
	stream.start();
	clockError();
	assert.equal(resyncs, 1);
	assert.equal(stream.status().status, "reconnecting");
	await settle();
	t.mock.timers.tick(1000);
	clockError();
	assert.equal(resyncs, 2);
	await settle();
	t.mock.timers.tick(2000);
	clockError();
	assert.equal(stream.status().status, "error");
	assert.match(stream.status().error, /relógio do computador/);
	t.mock.timers.tick(60_000);
	assert.equal(FakeWS.all.length, 3); // parou
});

test("inscrição sem resposta no prazo: reconecta (não fica 'conectando' para sempre)", (t) => {
	const s = setup(t);
	s.stream.start();
	s.socket().open(); // a inscrição sai, mas a resposta nunca chega
	assert.equal(s.stream.status().status, "connecting");
	s.tick(15_000);
	assert.equal(s.stream.status().status, "reconnecting");
	assert.ok(s.logs.some((l) => /sem resposta à inscrição/.test(l)));
	s.tick(1000);
	assert.equal(FakeWS.all.length, 2);
	s.subscribe(); // a nova responde: fica live e o prazo antigo não derruba nada
	s.tick(15_000);
	assert.equal(s.stream.status().status, "live");
});

test("sem WebSocket disponível (ex.: Node antigo): erro claro, sem tentar para sempre", (t) => {
	t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
	const stream = createUserStream({ WebSocketImpl: null, getContext: () => CTX, log: () => {} }); // (undefined usaria o padrão)
	stream.start();
	assert.equal(stream.status().status, "error");
	assert.match(stream.status().error, /Node 22/);
});

test("tradingError na configuração: o tempo real da conta não conecta (status error com o motivo)", (t) => {
	const s = setup(t, { ...CTX, tradingError: "Na conta real, defina TRADING_MAX_ORDER_USDT" });
	s.stream.start();
	assert.equal(s.stream.status().status, "error");
	assert.match(s.stream.status().error, /TRADING_MAX_ORDER_USDT/);
	assert.equal(FakeWS.all.length, 0);
});

test("-1021: a reconexão só sai DEPOIS de a ressincronização do relógio terminar", async (t) => {
	t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
	FakeWS.all = [];
	let finishResync;
	const stream = createUserStream({
		WebSocketImpl: FakeWS,
		getContext: () => CTX,
		resyncClock: () => new Promise((r) => (finishResync = r)), // a medição do relógio demora
		log: () => {},
	});
	stream.start();
	const s = FakeWS.all[0];
	s.open();
	s.receive({ id: s.last("userDataStream.subscribe.signature").id, status: 400, error: { code: -1021, msg: "Timestamp outside recvWindow" } });
	assert.equal(stream.status().status, "reconnecting");
	t.mock.timers.tick(10_000);
	assert.equal(FakeWS.all.length, 1, "não reconecta com o relógio ainda sem corrigir");
	finishResync();
	await new Promise((r) => setImmediate(r)); // deixa o .finally rodar
	t.mock.timers.tick(1000);
	assert.equal(FakeWS.all.length, 2);
});

test("reconexão que falha antes de abrir (só error, sem close) não para as tentativas", (t) => {
	const s = setup(t);
	s.stream.start();
	s.subscribe();
	s.socket().serverClose();
	s.tick(1000);
	s.socket().dispatchEvent(new Event("error"));
	s.socket().dispatchEvent(new Event("error")); // o Node repete o error ao fechar: não agenda duas vezes
	assert.equal(s.stream.status().status, "reconnecting");
	s.tick(2000);
	assert.equal(FakeWS.all.length, 3);
	s.subscribe();
	assert.equal(s.stream.status().status, "live");
	assert.deepEqual(s.events, [{ kind: "resync" }, { kind: "resync" }]); // o que se perdeu no intervalo é relido
});

test("error seguido de close conta como uma queda só", (t) => {
	const s = setup(t);
	s.stream.start();
	s.subscribe();
	s.socket().dispatchEvent(new Event("error"));
	FakeWS.all[0].serverClose();
	s.tick(1000);
	assert.equal(FakeWS.all.length, 2);
	s.tick(2000);
	assert.equal(FakeWS.all.length, 2);
});

test("conexão que não abre no prazo é abandonada; a que abre não é derrubada por ele", (t) => {
	const s = setup(t);
	s.stream.start();
	s.tick(15_000);
	assert.equal(FakeWS.all[0].closed, true);
	s.tick(1000);
	assert.equal(FakeWS.all.length, 2);
	FakeWS.all[0].open(); // atrasada: nada é enviado por ela
	assert.equal(FakeWS.all[0].sent.length, 0);
	s.subscribe();
	s.tick(20_000);
	assert.equal(FakeWS.all.length, 2);
	assert.equal(s.stream.status().status, "live");
});

test("desligar o modo com a conexão abrindo ou falhando: fica 'off' e não tenta de novo", (t) => {
	const s = setup(t);
	s.stream.start();
	s.stream.stop();
	s.socket().dispatchEvent(new Event("error"));
	s.tick(60_000);
	assert.equal(FakeWS.all.length, 1);
	assert.equal(s.stream.status().status, "off");
});
