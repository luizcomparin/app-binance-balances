// Custo de mineração do Bitcoin: modelo de energia por BTC (server/services/miningCost.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { efficiencyAt, heightAt, miningCostRows, subsidyAt } from "../../server/services/miningCost.js";

const DAY = 86400; // s
const T0 = Date.parse("2025-01-01T00:00:00Z") / 1000;
const table = [
	{ t: Date.parse("2024-01-01T00:00:00Z"), j: 40 },
	{ t: Date.parse("2026-01-01T00:00:00Z"), j: 10 },
];

test("efficiencyAt: pontas fixas e interpolação em escala log", () => {
	assert.equal(efficiencyAt(Date.parse("2020-01-01"), table), 40);
	assert.equal(efficiencyAt(Date.parse("2030-01-01"), table), 10);
	// no meio do caminho (em log) entre 40 e 10 fica 20
	const mid = (table[0].t + table[1].t) / 2;
	assert.ok(Math.abs(efficiencyAt(mid, table) - 20) < 1e-9);
});

test("subsidyAt: 50 BTC por bloco, metade a cada 210.000 blocos", () => {
	assert.equal(subsidyAt(0), 50);
	assert.equal(subsidyAt(209999), 50);
	assert.equal(subsidyAt(210000), 25);
	assert.equal(subsidyAt(840000), 3.125);
	assert.equal(subsidyAt(1050000), 1.5625);
});

test("heightAt: interpola entre ajustes e segue a 144 blocos/dia depois do último", () => {
	const adj = [
		{ t: 1000 * DAY * 1000, height: 100000 },
		{ t: 1010 * DAY * 1000, height: 101000 },
	];
	assert.equal(heightAt(0, adj), 0);
	assert.equal(heightAt(1005 * DAY * 1000, adj), 100500);
	assert.equal(heightAt(1012 * DAY * 1000, adj), 101000 + 2 * 144);
	assert.equal(heightAt(5, []), 0);
});

test("miningCostRows: energia por BTC nos dois cenários, com média do hashrate", () => {
	// 1 EH/s = 1e18 H/s = 1e6 TH/s; altura 900.000 → 3,125 BTC por bloco → 450 BTC por dia
	const raw = {
		hashrates: [
			{ timestamp: T0, avgHashrate: 1e18 },
			{ timestamp: T0 + DAY, avgHashrate: 3e18 },
		],
		difficulty: [{ time: T0 - 10 * DAY, height: 900000 }],
	};
	const flat = [{ t: 0, j: 20 }];
	const rows = miningCostRows(raw, { kwhLow: 0.04, kwhHigh: 0.06, smoothDays: 2, table: flat });
	// dia 1: 1e6 TH/s × 20 J/TH = 2e7 W → 480.000 kWh/dia; × 0,04 = 19.200 US$ ÷ 450 BTC
	assert.deepEqual(rows[0], { t: T0 * 1000, low: Math.round((19200 / 450) * 100) / 100, high: Math.round((28800 / 450) * 100) / 100 });
	// dia 2: média de 1 e 3 EH/s = 2 EH/s → o dobro
	assert.equal(rows[1].low, Math.round((38400 / 450) * 100) / 100);
});

test("miningCostRows: descarta dias sem hashrate e os anteriores à tabela de eficiência", () => {
	const raw = {
		hashrates: [
			{ timestamp: T0 - 400 * DAY, avgHashrate: 1e18 }, // antes de 2024
			{ timestamp: T0, avgHashrate: 0 },
			{ timestamp: "abc", avgHashrate: 1e18 },
			{ timestamp: T0 + DAY, avgHashrate: 1e18 },
		],
		difficulty: [{ time: T0 - 10 * DAY, height: 900000 }],
	};
	const rows = miningCostRows(raw, { table });
	assert.deepEqual(rows.map((r) => r.t), [(T0 + DAY) * 1000]);
	assert.ok(rows[0].high > rows[0].low);
	assert.deepEqual(miningCostRows(null), []);
});
