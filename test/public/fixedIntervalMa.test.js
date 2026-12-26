// Média móvel com intervalo fixo (public/components/price-chart/chart/fixedIntervalMa.js) e a carga das velas
// maiores (public/components/price-chart/fixedIntervalData.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  alignToHigherTimeframe,
  effectiveFixedInterval,
  fixedIntervalMovingAverage,
  fixedIntervalNeeds,
  htfIsStale,
  htfNeedsOlder,
} from "../../public/components/price-chart/chart/fixedIntervalMa.js";
import { movingAverage } from "../../public/components/price-chart/chart/movingAverage.js";
import { createFixedIntervalLoader } from "../../public/components/price-chart/fixedIntervalData.js";

const H = 3600 * 1000;
const D = 24 * H;
const close = (x) => 100 + 10 * Math.sin(x / 3) + x / 5; // preço que sobe e desce

// velas de `step` ms a partir de `start`, com fechamento por close(i)
const candles = (count, step, start = 0) => Array.from({ length: count }, (_, i) => ({ time: start + i * step, close: close(i) }));

// velas maiores montadas a partir das menores: abertura da primeira, fechamento da última de cada grupo
function aggregate(points, groupOf) {
  const out = [];
  for (const p of points) {
    const t = groupOf(p.time);
    if (out.at(-1)?.time === t) out.at(-1).close = p.close;
    else out.push({ time: t, close: p.close });
  }
  return out;
}

const near = (a, b, msg) => assert.ok((a === null && b === null) || Math.abs(a - b) < 1e-9, `${msg}: esperado ${b}, veio ${a}`);

test("mesmo intervalo do gráfico: igual à média normal (SMA e EMA, suave e escada)", () => {
  const pts = candles(60, H);
  for (const type of ["SMA", "EMA"]) {
    const expected = movingAverage(pts, 10, type);
    for (const smooth of [true, false]) {
      const got = fixedIntervalMovingAverage(pts, pts, { period: 10, type, smooth, interval: "1h", htfInterval: "1h" });
      got.forEach((v, i) => near(v, expected[i], `${type} ${smooth ? "suave" : "escada"} [${i}]`));
    }
  }
});

test("alinhamento: cada vela de 1h fica com a vela de 4h que a contém", () => {
  const pts = candles(10, H);
  const htf = aggregate(pts, (t) => Math.floor(t / (4 * H)) * 4 * H);
  assert.deepEqual(alignToHigherTimeframe(pts, htf, "1h", "4h"), [0, 0, 0, 0, 1, 1, 1, 1, 2, 2]);
});

test("suave: no fim de cada vela maior bate com a média dela; no meio, anda da anterior até o valor ao vivo", () => {
  const pts = candles(4 * 30, H);
  const htf = aggregate(pts, (t) => Math.floor(t / (4 * H)) * 4 * H);
  for (const type of ["SMA", "EMA"]) {
    const ma = movingAverage(htf, 5, type);
    const got = fixedIntervalMovingAverage(pts, htf, { period: 5, type, smooth: true, interval: "1h", htfInterval: "4h" });
    for (let i = 3; i < pts.length; i += 4) near(got[i], ma[(i - 3) / 4], `${type} fim da vela maior [${i}]`);
    // 2ª hora da 10ª vela maior (j = 9): metade do caminho entre o valor final da 9ª e o valor ao vivo (a média com o
    // fechamento da 10ª trocado pelo da hora)
    const i = 9 * 4 + 1;
    const swapped = htf.map((p, j) => (j === 9 ? { ...p, close: pts[i].close } : p));
    const live = movingAverage(swapped, 5, type)[9];
    near(got[i], ma[8] + (2 / 4) * (live - ma[8]), `${type} meio da vela maior`);
    // antes de 5 velas maiores não há valor
    assert.equal(got[4 * 4 - 1], null);
    assert.notEqual(got[4 * 4], null);
  }
});

test("suave: sem degrau na virada da vela maior, mesmo com o preço longe da média", () => {
  // preço caindo forte: a EMA 50 semanal fica bem acima, e cada semana "fecha" um degrau grande na escada
  const trend = Array.from({ length: 4 * 80 }, (_, i) => ({ time: i * H, close: 1000 - 2 * i }));
  const htf = aggregate(trend, (t) => Math.floor(t / (4 * H)) * 4 * H);
  const opts = { period: 50, type: "EMA", interval: "1h", htfInterval: "4h" };
  const maxStep = (arr) => Math.max(...arr.slice(1).map((v, i) => (v === null || arr[i] === null ? 0 : Math.abs(v - arr[i]))));
  const smooth = maxStep(fixedIntervalMovingAverage(trend, htf, { ...opts, smooth: true }));
  const stair = maxStep(fixedIntervalMovingAverage(trend, htf, { ...opts, smooth: false }));
  // só o "valor ao vivo" (sem andar da anterior) teria o degrau do tamanho do da escada na virada
  assert.ok(smooth < stair / 3, `suave ${smooth} × escada ${stair}`);
});

test("suave na vela maior aberta: a fração vem do tempo (sem saber quantas velas a semana terá)", () => {
  const pts = candles(4 * 10 + 1, H); // 1ª hora da 11ª vela maior
  const htf = aggregate(pts, (t) => Math.floor(t / (4 * H)) * 4 * H);
  const ma = movingAverage(htf, 3, "SMA");
  const got = fixedIntervalMovingAverage(pts, htf, { period: 3, type: "SMA", smooth: true, interval: "1h", htfInterval: "4h" });
  near(got.at(-1), ma[9] + (1 / 4) * (ma[10] - ma[9]), "1/4 da vela maior");
  // sem a duração das velas maiores, vale o valor ao vivo
  const noHtf = fixedIntervalMovingAverage(pts, htf, { period: 3, type: "SMA", smooth: true, interval: "1h" });
  near(noHtf.at(-1), ma[10], "ao vivo");
});

test("escada: a vela maior inteira fica com o valor do fim dela; a aberta, com o último fechamento", () => {
  const pts = candles(4 * 10 + 2, H); // a última vela maior tem só 2 horas (está aberta)
  const htf = aggregate(pts, (t) => Math.floor(t / (4 * H)) * 4 * H);
  const ma = movingAverage(htf, 3, "SMA");
  const got = fixedIntervalMovingAverage(pts, htf, { period: 3, type: "SMA", smooth: false, interval: "1h", htfInterval: "4h" });
  for (let i = 0; i < pts.length; i++) near(got[i], ma[Math.floor(i / 4)], `[${i}]`);
});

test("escada no replay: as velas cortadas não vazam para o degrau da vela maior aberta", () => {
  const all = candles(4 * 10, H);
  const htfAll = aggregate(all, (t) => Math.floor(t / (4 * H)) * 4 * H);
  const pts = all.slice(0, 4 * 9 + 2); // replay parado na 2ª hora da 10ª vela maior
  const htf = htfAll.slice(0, 10); // a 10ª ainda tem o fechamento final (futuro)
  const got = fixedIntervalMovingAverage(pts, htf, { period: 3, type: "SMA", smooth: false, interval: "1h", htfInterval: "4h" });
  const expected = (htfAll[7].close + htfAll[8].close + pts.at(-1).close) / 3;
  near(got.at(-1), expected, "última");
  near(got.at(-2), expected, "penúltima, no mesmo degrau");
});

test("gráfico maior que o intervalo fixo: a vela diária fica com a última vela de 4h do dia", () => {
  const h4 = candles(6 * 20, 4 * H);
  const daily = aggregate(h4, (t) => Math.floor(t / D) * D);
  assert.deepEqual(alignToHigherTimeframe(daily.slice(0, 3), h4, "1d", "4h"), [5, 11, 17]);
  const ma = movingAverage(h4, 6, "EMA");
  const got = fixedIntervalMovingAverage(daily, h4, { period: 6, type: "EMA", smooth: true, interval: "1d", htfInterval: "4h" });
  got.forEach((v, d) => near(v, ma[d * 6 + 5], `dia ${d}`));
});

test("buraco (fim de semana do pregão): a sexta não vai para a semana que abre na segunda", () => {
  const monday = Date.UTC(2026, 11, 7); // segunda-feira
  const friday16 = monday - 3 * D + 16 * H;
  const pts = [
    { time: friday16 - H, close: 1 },
    { time: friday16, close: 2 },
    { time: monday + 14 * H, close: 3 }, // segunda 14h
  ];
  const weeks = [
    { time: monday - 7 * D, close: 2 },
    { time: monday, close: 3 },
  ];
  assert.deepEqual(alignToHigherTimeframe(pts, weeks, "1h", "1w"), [0, 0, 1]);
  // sem a duração da vela do gráfico, a sexta 16h cairia na semana seguinte
  assert.deepEqual(alignToHigherTimeframe(pts, weeks), [0, 1, 1]);
});

test("mês de calendário: 31/01 fica em janeiro e 01/02 em fevereiro (e o 1M do gráfico pega a última semana do mês)", () => {
  const jan = Date.UTC(2026, 0, 1);
  const feb = Date.UTC(2026, 1, 1);
  const months = [
    { time: jan, close: 10 },
    { time: feb, close: 20 },
  ];
  const days = [
    { time: Date.UTC(2026, 0, 31), close: 1 },
    { time: feb, close: 2 },
  ];
  assert.deepEqual(alignToHigherTimeframe(days, months, "1d", "1M"), [0, 1]);
  // gráfico mensal com velas semanais: janeiro fica com a última semana que abre nele (26/01) e fevereiro, a última
  // vela do gráfico, com a de 02/02 (a de 02/03 já é de março)
  const weeks = [
    { time: Date.UTC(2026, 0, 26), close: 1 },
    { time: Date.UTC(2026, 1, 2), close: 2 },
    { time: Date.UTC(2026, 2, 2), close: 3 },
  ];
  assert.deepEqual(alignToHigherTimeframe([{ time: jan }, { time: feb }], weeks, "1M", "1w"), [0, 1]);
});

test("vela maior faltando nos dados: a seguinte à última vira uma vela maior virtual; mais longe, sem valor", () => {
  const pts = candles(16, D);
  const allWeeks = aggregate(pts, (t) => Math.floor(t / (7 * D)) * 7 * D);
  const weeks = allWeeks.slice(0, 1); // só a 1ª semana: a 2ª começou e ainda não foi recarregada
  const idx = alignToHigherTimeframe(pts, weeks, "1d", "1w");
  assert.deepEqual(idx, [0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, -1, -1]);
  // a semana virtual dá o mesmo valor que a semana real daria (o fechamento é o do gráfico)
  for (const smooth of [true, false]) {
    const got = fixedIntervalMovingAverage(pts.slice(0, 14), weeks, { period: 1, type: "SMA", smooth, interval: "1d", htfInterval: "1w" });
    const real = fixedIntervalMovingAverage(pts.slice(0, 14), allWeeks.slice(0, 2), { period: 1, type: "SMA", smooth, interval: "1d", htfInterval: "1w" });
    got.forEach((v, i) => near(v, real[i], `${smooth ? "suave" : "escada"} [${i}]`));
  }
  assert.equal(fixedIntervalMovingAverage(pts, weeks, { period: 1, interval: "1d", htfInterval: "1w" }).at(-1), null);
  // buraco no meio dos dados: sem valor
  const holed = [allWeeks[0], allWeeks[2]];
  assert.deepEqual(alignToHigherTimeframe(pts, holed, "1d", "1w").slice(6, 15), [0, -1, -1, -1, -1, -1, -1, -1, 1]);
});

test("htfIsStale: a última vela do gráfico abre depois do fim da última vela maior", () => {
  const weeks = candles(2, 7 * D);
  assert.equal(htfIsStale(candles(14, D), weeks, "1w"), false);
  assert.equal(htfIsStale(candles(15, D), weeks, "1w"), true);
  assert.equal(htfIsStale([], weeks, "1w"), false);
});

test("sem velas maiores suficientes, antes delas ou parâmetros inválidos: null", () => {
  const pts = candles(8, H);
  const htf = aggregate(pts, (t) => Math.floor(t / (4 * H)) * 4 * H);
  assert.deepEqual(fixedIntervalMovingAverage(pts, htf, { period: 3, interval: "1h" }), new Array(8).fill(null));
  assert.deepEqual(fixedIntervalMovingAverage(pts, [], { period: 1, interval: "1h" }), new Array(8).fill(null));
  assert.deepEqual(fixedIntervalMovingAverage(pts, htf, { period: 0, interval: "1h" }), new Array(8).fill(null));
  // velas do gráfico antes da primeira vela maior
  const late = htf.slice(1);
  assert.deepEqual(alignToHigherTimeframe(pts, late, "1h", "4h"), [-1, -1, -1, -1, 0, 0, 0, 0]);
  assert.deepEqual(fixedIntervalMovingAverage([], htf, { period: 1 }), []);
});

test("effectiveFixedInterval: o salvo, salvo se o ativo não o tiver ou não for média do preço", () => {
  assert.equal(effectiveFixedInterval({ kind: "ma", interval: "1w" }), "1w");
  assert.equal(effectiveFixedInterval({ kind: "ma", interval: null }), null);
  assert.equal(effectiveFixedInterval({ kind: "ma", interval: "3d" }, ["1h", "1d", "1w"]), null, "Yahoo sem 3 dias");
  assert.equal(effectiveFixedInterval({ kind: "ma", interval: "1w" }, ["1h", "1d", "1w"]), "1w");
  assert.equal(effectiveFixedInterval({ kind: "bb", interval: "1w" }), null);
});

test("fixedIntervalNeeds: maior período por intervalo, só médias visíveis de outro intervalo", () => {
  const list = [
    { kind: "ma", visible: true, interval: "1w", period: 50 },
    { kind: "ma", visible: true, interval: "1w", period: 200 },
    { kind: "ma", visible: false, interval: "1M", period: 20 },
    { kind: "ma", visible: true, interval: "1d", period: 20 }, // = vela do gráfico: média normal
    { kind: "ma", visible: true, interval: null, period: 20 },
    { kind: "bb", visible: true, period: 20 },
  ];
  assert.deepEqual(fixedIntervalNeeds(list, "1d"), [{ interval: "1w", period: 200 }]);
  assert.deepEqual(fixedIntervalNeeds([], "1d"), []);
});

test("htfNeedsOlder: precisa de period - 1 velas maiores antes da que contém a primeira vela do gráfico", () => {
  const weeks = candles(10, 7 * D);
  const pts = candles(30, D, 5 * 7 * D + D); // começa no 2º dia da 6ª semana (índice 5)
  assert.equal(htfNeedsOlder(pts, weeks, 6), false, "5 antes: basta para 6");
  assert.equal(htfNeedsOlder(pts, weeks, 7), true);
  assert.equal(htfNeedsOlder(candles(3, D), weeks.slice(2), 1), true, "gráfico começa antes das velas maiores");
  assert.equal(htfNeedsOlder([], weeks, 50), false);
});

// carga falsa: guarda os pedidos e responde quando o teste mandar
function fakeLoad() {
  const calls = [];
  const load = (asset, interval, before) =>
    new Promise((resolve, reject) => calls.push({ asset, interval, before, resolve, reject }));
  return { calls, load };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

test("loader: carrega a página mais recente uma vez e entrega no próximo sync", async () => {
  const { calls, load } = fakeLoad();
  let loaded = 0;
  const loader = createFixedIntervalLoader({ load, pageSize: 3, onLoaded: () => loaded++ });
  const needs = [{ interval: "1w", period: 2 }];
  const pts = candles(5, D, 14 * D); // dentro da 3ª semana
  assert.deepEqual(loader.sync({ asset: "BTC", points: pts, needs }), {});
  loader.sync({ asset: "BTC", points: pts, needs }); // já a caminho: não pede de novo
  assert.equal(calls.length, 1);
  assert.deepEqual([calls[0].asset, calls[0].interval, calls[0].before], ["BTC", "1w", null]);
  const weeks = candles(3, 7 * D);
  calls[0].resolve(weeks);
  await tick();
  assert.equal(loaded, 1);
  assert.equal(loader.sync({ asset: "BTC", points: pts, needs })["1w"], weeks);
  assert.equal(calls.length, 1, "cobertas: nada a pedir");
});

test("loader: volta páginas enquanto a média não alcança a primeira vela do gráfico, até o começo do histórico", async () => {
  const { calls, load } = fakeLoad();
  const loader = createFixedIntervalLoader({ load, pageSize: 2 });
  const needs = [{ interval: "1w", period: 4 }];
  const pts = candles(5, D, 3 * 7 * D); // começa na semana 3: precisa das semanas 0 a 3
  const all = candles(6, 7 * D);
  loader.sync({ asset: "BTC", points: pts, needs });
  calls[0].resolve(all.slice(4)); // semanas 4 e 5
  await tick();
  loader.sync({ asset: "BTC", points: pts, needs });
  assert.equal(calls[1].before, all[4].time);
  calls[1].resolve(all.slice(2, 4));
  await tick();
  loader.sync({ asset: "BTC", points: pts, needs });
  calls[2].resolve(all.slice(1, 2)); // menos que uma página: começo do histórico
  await tick();
  const got = loader.sync({ asset: "BTC", points: pts, needs })["1w"];
  assert.deepEqual(got.map((p) => p.time), all.slice(1).map((p) => p.time));
  assert.equal(calls.length, 3, "chegou ao começo: não pede mais");
});

test("loader: teto de páginas, troca de ativo no meio e nova tentativa só depois da espera", async () => {
  const { calls, load } = fakeLoad();
  let t = 0;
  const loader = createFixedIntervalLoader({ load, pageSize: 1, maxPages: 2, retryMs: 1000, now: () => t });
  const needs = [{ interval: "1w", period: 50 }];
  const pts = candles(2, D, 100 * 7 * D);
  loader.sync({ asset: "BTC", points: pts, needs });
  calls[0].resolve([{ time: 100 * 7 * D, close: 1 }]);
  await tick();
  loader.sync({ asset: "BTC", points: pts, needs });
  calls[1].resolve([{ time: 99 * 7 * D, close: 1 }]);
  await tick();
  loader.sync({ asset: "BTC", points: pts, needs });
  assert.equal(calls.length, 2, "2 páginas: para, mesmo sem alcançar");

  // trocou de ativo com a página a caminho: a resposta velha é descartada
  loader.sync({ asset: "ETH", points: pts, needs });
  loader.sync({ asset: "SOL", points: pts, needs });
  calls[2].resolve([{ time: 0, close: 1 }]);
  await tick();
  assert.deepEqual(loader.sync({ asset: "SOL", points: pts, needs }), {});

  // erro: espera retryMs para pedir de novo
  calls[3].reject(new Error("falhou"));
  await tick();
  loader.sync({ asset: "SOL", points: pts, needs });
  assert.equal(calls.length, 4);
  t = 1000;
  loader.sync({ asset: "SOL", points: pts, needs });
  assert.equal(calls.length, 5);
  loader.reset();
});

test("loader: vela maior nova recarrega a página mais recente sem cache, mantendo as anteriores, no máximo a cada freshGapMs", async () => {
  const { calls, load } = fakeLoad();
  let t = 0;
  const loader = createFixedIntervalLoader({ load, pageSize: 2, freshGapMs: 1000, now: () => t });
  const needs = [{ interval: "1w", period: 1 }];
  const weeks = candles(4, 7 * D);
  const pts = candles(7, D, 3 * 7 * D); // dentro da 4ª semana
  loader.sync({ asset: "BTC", points: pts, needs });
  calls[0].resolve(weeks);
  await tick();
  const later = [...pts, ...candles(1, D, 4 * 7 * D)]; // abriu a 5ª semana
  loader.sync({ asset: "BTC", points: later, needs });
  assert.equal(calls.length, 2);
  assert.equal(calls[1].before, null);
  calls[1].resolve([]); // o server ainda não tem a semana nova
  await tick();
  loader.sync({ asset: "BTC", points: later, needs });
  assert.equal(calls.length, 2, "espera freshGapMs para tentar de novo");
  t = 1000;
  loader.sync({ asset: "BTC", points: later, needs });
  assert.equal(calls.length, 3);
  calls[2].resolve(candles(2, 7 * D, 3 * 7 * D)); // semanas 4 e 5
  await tick();
  const got = loader.sync({ asset: "BTC", points: later, needs })["1w"];
  assert.deepEqual(got.map((p) => p.time / (7 * D)), [0, 1, 2, 3, 4]);
});
