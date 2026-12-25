// Atualização periódica da última vela de um ativo do Yahoo (public/components/price-chart/yahooRefresh.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { mergeLatestPage, sessionState, YAHOO_PROBE_MS, YAHOO_REFRESH_MS, yahooRefreshDue } from "../../public/components/price-chart/yahooRefresh.js";

const MIN = 60 * 1000;
const H = 60 * MIN;
const DAY = 24 * H;
// pregão da MSTR em 24/12/2026: 14:30 a 18:00 UTC (dia curto)
const start = Date.UTC(2026, 11, 24, 14, 30);
const end = Date.UTC(2026, 11, 24, 18, 0);
const session = { startMs: start, endMs: end };

test("sessionState: antes, aberto, encerrado e sem informação", () => {
  assert.equal(sessionState(session, start - 1), "before");
  assert.equal(sessionState(session, start), "open");
  assert.equal(sessionState(session, end - 1), "open");
  assert.equal(sessionState(session, end), "after");
  assert.equal(sessionState(null, start), null);
  assert.equal(sessionState({ startMs: end, endMs: start }, start), null);
  assert.equal(sessionState({ startMs: start }, start), null);
});

test("yahooRefreshDue: pregão aberto recarrega a cada 60 s (com folga do timer)", () => {
  const now = start + H;
  assert.equal(yahooRefreshDue(session, now, now - YAHOO_REFRESH_MS), true);
  assert.equal(yahooRefreshDue(session, now, now - YAHOO_REFRESH_MS + 3000), true); // timer adiantado
  assert.equal(yahooRefreshDue(session, now, now - 30 * 1000), false);
  assert.equal(yahooRefreshDue(session, now, undefined), true);
});

test("yahooRefreshDue: antes de abrir ou sem pregão conhecido, não recarrega", () => {
  assert.equal(yahooRefreshDue(session, start - MIN, start - H), false);
  assert.equal(yahooRefreshDue(null, start + H, 0), false);
});

test("yahooRefreshDue: uma última vez um minuto depois do fim (a vela final)", () => {
  assert.equal(yahooRefreshDue(session, end + 30 * 1000, end - 10 * 1000), false); // a cauda do server ainda é a mesma
  assert.equal(yahooRefreshDue(session, end + MIN, end - 10 * 1000), true);
  assert.equal(yahooRefreshDue(session, end + 2 * MIN, end + MIN), false); // já buscou depois do fim
  assert.equal(yahooRefreshDue(session, end + 5 * H, end + MIN), false); // noite: nada
});

test("yahooRefreshDue: pregão encerrado confere o horário dele nos dias seguintes, a cada 15 min", () => {
  const nextDay = start + DAY + 10 * MIN; // 14:40 do dia seguinte
  assert.equal(yahooRefreshDue(session, nextDay, end + MIN), true);
  assert.equal(yahooRefreshDue(session, nextDay, nextDay - YAHOO_PROBE_MS + MIN), false);
  assert.equal(yahooRefreshDue(session, nextDay, nextDay - YAHOO_PROBE_MS), true);
  assert.equal(yahooRefreshDue(session, start + DAY - MIN, end + MIN), false); // antes do horário
  assert.equal(yahooRefreshDue(session, end + DAY, end + MIN), false); // depois do horário
  assert.equal(yahooRefreshDue(session, start + 3 * DAY + H, end + MIN), true); // segunda depois do fim de semana
});

test("yahooRefreshDue: câmbio (pregão de quase 24 h) recarrega logo depois da meia-noite", () => {
  const fx = { startMs: Date.UTC(2026, 11, 25, 0, 0), endMs: Date.UTC(2026, 11, 25, 23, 59) };
  assert.equal(yahooRefreshDue(fx, fx.endMs + MIN, fx.endMs - 30 * 1000), true);
});

test("mergeLatestPage: as velas antes da página ficam e o resto vem dela", () => {
  const points = [1, 2, 3, 4].map((t) => ({ time: t, open: 1, high: 1, low: 1, close: t, volume: 0 }));
  const page = [
    { time: 3, open: 1, high: 2, low: 1, close: 3.5, volume: 0 },
    { time: 4, open: 1, high: 1, low: 1, close: 4, volume: 0 },
    { time: 5, open: 1, high: 1, low: 1, close: 5, volume: 0 },
  ];
  const r = mergeLatestPage(points, page);
  assert.deepEqual(r.map((p) => p.time), [1, 2, 3, 4, 5]);
  assert.equal(r[2].close, 3.5);
  assert.equal(r[0], points[0]);
});

test("mergeLatestPage: nada mudou devolve o mesmo array; sem emenda devolve null", () => {
  const points = [1, 2, 3].map((t) => ({ time: t, open: 1, high: 1, low: 1, close: t, volume: 0 }));
  assert.equal(mergeLatestPage(points, points.slice(1).map((p) => ({ ...p }))), points);
  assert.equal(mergeLatestPage(points, []), points);
  assert.equal(mergeLatestPage(points, [{ time: 9, open: 1, high: 1, low: 1, close: 1, volume: 0 }]), null);
});
