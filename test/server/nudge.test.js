// Releitura da conta disparada por evento (server/lib/nudge.js)
import { test } from "node:test";
import assert from "node:assert/strict";
import { createNudge } from "../../server/lib/nudge.js";

function setup(t) {
	t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
	let runs = 0;
	const nudge = createNudge(() => runs++, { delayMs: 200, minGapMs: 3000 });
	return { nudge, runs: () => runs, tick: (ms) => t.mock.timers.tick(ms) };
}

test("nudge: rajada de eventos vira uma execução, logo depois do primeiro", (t) => {
	const s = setup(t);
	s.nudge();
	s.tick(150);
	s.nudge();
	assert.equal(s.runs(), 0);
	s.tick(50);
	assert.equal(s.runs(), 1);
	s.tick(10000);
	assert.equal(s.runs(), 1);
});

test("nudge: pedido logo depois de uma execução espera o intervalo mínimo, sem se perder", (t) => {
	const s = setup(t);
	s.nudge();
	s.tick(200);
	s.nudge();
	s.tick(2999);
	assert.equal(s.runs(), 1);
	s.tick(1);
	assert.equal(s.runs(), 2);
});

test("nudge: eventos sem parar não adiam a execução para sempre", (t) => {
	const s = setup(t);
	for (let i = 0; i < 100; i++) {
		s.nudge();
		s.tick(100);
	}
	assert.equal(s.runs(), 4); // 0,2 s; 3,2 s; 6,2 s; 9,2 s
});
