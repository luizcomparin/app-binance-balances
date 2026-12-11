// Posição comprada/vendida (public/components/price-chart/chart/position.js): estilo, ordem dos preços,
// quantidade e risco/retorno, resultado do trade nas velas, etiquetas e forma.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  POSITION_DEFAULT,
  clampPositionPrices,
  normalizePositionStyle,
  positionLabels,
  positionOutcome,
  positionShape,
  positionStats,
  validPositionPrices,
} from "../../public/components/price-chart/chart/position.js";

test("normalizePositionStyle: Padrão é estável e lixo volta ao Padrão", () => {
  assert.equal(JSON.stringify(normalizePositionStyle(POSITION_DEFAULT)), JSON.stringify(POSITION_DEFAULT));
  assert.deepEqual(normalizePositionStyle(null), POSITION_DEFAULT);
  assert.deepEqual(
    normalizePositionStyle({ accountSize: -5, riskMode: "x", risk: "abc", qtyDecimals: 9, profitColor: "green", labels: "never", showStop: 1, fontSize: 13 }),
    POSITION_DEFAULT
  );
});

test("normalizePositionStyle: números de texto viram número e o risco em % vai até 100", () => {
  const s = normalizePositionStyle({ accountSize: "5000", risk: "250", qtyDecimals: "2", fillOpacity: 3 });
  assert.equal(s.accountSize, 5000);
  assert.equal(s.risk, 100);
  assert.equal(s.qtyDecimals, 2);
  assert.equal(s.fillOpacity, 1);
  assert.equal(normalizePositionStyle({ riskMode: "amount", risk: 250 }).risk, 250);
});

test("validPositionPrices: ordem do lado e preços positivos", () => {
  assert.ok(validPositionPrices(100, 110, 95, "long"));
  assert.ok(!validPositionPrices(100, 95, 110, "long"));
  assert.ok(validPositionPrices(100, 95, 110, "short"));
  assert.ok(!validPositionPrices(100, 110, 95, "short"));
  assert.ok(!validPositionPrices(100, 110, 0, "long"));
});

test("clampPositionPrices: o preço editado não passa da entrada nem de zero", () => {
  const base = { entry: 100, target: 110, stop: 90 };
  assert.ok(clampPositionPrices({ ...base, target: 80 }, "long", 1).target > 100);
  assert.ok(clampPositionPrices({ ...base, stop: 120 }, "long", 2).stop < 100);
  assert.ok(clampPositionPrices({ ...base, stop: -5 }, "long", 2).stop > 0);
  const e = clampPositionPrices({ ...base, entry: 200 }, "long", 0).entry;
  assert.ok(e < 110 && e > 109);
  // short: alvo embaixo, stop em cima
  const short = { entry: 100, target: 90, stop: 110 };
  assert.ok(clampPositionPrices({ ...short, target: 120 }, "short", 1).target < 100);
  assert.ok(clampPositionPrices({ ...short, target: -1 }, "short", 1).target > 0);
  assert.ok(clampPositionPrices({ ...short, stop: 50 }, "short", 2).stop > 100);
  // sem edição de preço (mover o fim): nada muda
  assert.deepEqual(clampPositionPrices(base, "long", null), base);
});

test("positionStats: quantidade pelo risco, valores e risco/retorno", () => {
  // conta 1000, risco 1% = 10; stop a 5 da entrada → 2 unidades
  const s = positionStats(100, 112, 95, POSITION_DEFAULT);
  assert.equal(s.qty, 2);
  assert.equal(s.stopAmount, 10);
  assert.equal(s.targetAmount, 24);
  assert.equal(s.rr, 2.4);
  assert.ok(Math.abs(s.targetPct - 12) < 1e-9);
  // risco em valor e quantidade arredondada para baixo
  const v = positionStats(100, 90, 103, { ...POSITION_DEFAULT, riskMode: "amount", risk: 10, qtyDecimals: 2 });
  assert.equal(v.qty, 3.33);
});

test("positionOutcome: aguardando, em aberto, alvo e stop", () => {
  const c = (time, low, high, close = (low + high) / 2) => ({ time, low, high, close });
  const range = { startMs: 2, endMs: 10, entry: 100, target: 110, stop: 95 };
  const candles = [c(1, 99, 101), c(2, 102, 105), c(3, 99, 103, 102), c(4, 101, 106, 104)];
  assert.deepEqual(positionOutcome(candles, range, "long"), { status: "open", entryMs: 3, price: 104 });
  assert.deepEqual(positionOutcome(candles.slice(0, 2), range, "long"), { status: "waiting" });
  assert.deepEqual(positionOutcome([...candles, c(5, 104, 111)], range, "long"), { status: "target", entryMs: 3, exitMs: 5 });
  // alvo e stop na mesma vela: conta o stop
  assert.equal(positionOutcome([...candles, c(5, 90, 111)], range, "long").status, "stop");
  // velas depois do fim não contam
  assert.equal(positionOutcome([...candles, c(11, 104, 111)], range, "long").status, "open");
  // short: alvo embaixo
  const short = { startMs: 2, endMs: 10, entry: 100, target: 90, stop: 105 };
  assert.equal(positionOutcome([c(2, 98, 101), c(3, 89, 99)], short, "short").status, "target");
  assert.equal(positionOutcome([c(2, 98, 106)], short, "short").status, "stop");
});

test("positionLabels: textos e resultado", () => {
  const stats = positionStats(100, 112, 95, POSITION_DEFAULT);
  const fmt = (v) => v.toFixed(2);
  const open = positionLabels(stats, { status: "open", price: 103 }, 100, "long", POSITION_DEFAULT, fmt);
  assert.equal(open.target, "Alvo: 12.00 (12,00%), Valor: 24,00");
  assert.equal(open.stop, "Stop: 5.00 (5,00%), Valor: 10,00");
  assert.deepEqual(open.center, ["P&L aberto: +6,00, Qtd: 2", "Risco/retorno: 2,40"]);
  assert.equal(open.pnl, 6);
  assert.equal(positionLabels(stats, { status: "open", price: 103 }, 100, "short", POSITION_DEFAULT, fmt).pnl, -6);
  assert.equal(positionLabels(stats, { status: "stop" }, 100, "long", POSITION_DEFAULT, fmt).center[0], "Stop atingido: -10,00, Qtd: 2");
  assert.equal(positionLabels(stats, { status: "waiting" }, 100, "long", POSITION_DEFAULT, fmt).center[0], "Aguardando entrada, Qtd: 2");
});

test("positionShape: bordas e área, com o fim antes ou depois do início", () => {
  const g = positionShape(300, 100, 50, 20, 80);
  assert.equal(g.left, 100);
  assert.equal(g.right, 300);
  assert.equal(g.segs.length, 5);
  assert.deepEqual(g.poly[0], { x: 100, y: 20 });
  assert.deepEqual(g.poly[2], { x: 300, y: 80 });
});
