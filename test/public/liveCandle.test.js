// Vela do tempo real encaixada nas velas carregadas (public/components/price-chart/liveCandle.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { mergeLivePoint, nextDailyCloseAt } from "../../public/components/price-chart/liveCandle.js";

const H = 3600000;
const pts = [{ time: 0, close: 1 }, { time: H, close: 2 }];

test("mergeLivePoint: mesma abertura substitui a última vela", () => {
  const r = mergeLivePoint(pts, { time: H, close: 3 }, H);
  assert.deepEqual(r, [{ time: 0, close: 1 }, { time: H, close: 3 }]);
  assert.notEqual(r, pts); // novo array (o gráfico compara por referência)
});

test("mergeLivePoint: a vela seguinte entra no fim", () => {
  assert.equal(mergeLivePoint(pts, { time: 2 * H, close: 4 }, H).length, 3);
});

test("mergeLivePoint: faltando velas no meio → gap", () => {
  assert.equal(mergeLivePoint(pts, { time: 3 * H, close: 4 }, H), "gap");
});

test("mergeLivePoint: vela antiga, sem velas ou sem ponto → null", () => {
  assert.equal(mergeLivePoint(pts, { time: 0, close: 4 }, H), null);
  assert.equal(mergeLivePoint([], { time: 0 }, H), null);
  assert.equal(mergeLivePoint(pts, null, H), null);
});

test("mergeLivePoint: vela de 1 mês com 31 dias não é buraco", () => {
  const M = 30 * 24 * H;
  const day = 24 * H;
  assert.equal(mergeLivePoint([{ time: 0 }], { time: 31 * day }, M).length, 2);
});

test("nextDailyCloseAt: 90 s depois do próximo 00:00 UTC", () => {
  const now = Date.UTC(2026, 11, 9, 15, 30);
  assert.equal(nextDailyCloseAt(now), Date.UTC(2026, 11, 10, 0, 1, 30));
  assert.equal(nextDailyCloseAt(Date.UTC(2026, 11, 10, 0, 0, 0), 0), Date.UTC(2026, 11, 11));
});
