// Projetor de médias (funções puras, sem DOM).
// Supõe um caminho para o preço daqui para frente e calcula, vela a vela, onde cada média móvel ativa
// estaria sobre esse caminho. Médias são determinísticas: dado o caminho, os valores futuros são exatos.
// A única suposição é o caminho do preço:
//   - "deadline" (prazo + ritmo atual): parte do preço atual com o ritmo (% por vela) das últimas X
//     velas e uma aceleração constante calculada para encontrar a média de foco exatamente na vela N;
//   - "flat" (preço lateral): o preço fica parado e as médias vêm até ele.
// O caminho é em log (ritmo e aceleração em %): o preço nunca fica negativo, e o ritmo constante vale
// igual para moedas de qualquer preço. NÃO é previsão: é "se o preço fizer isso, as médias fariam aquilo".
import { movingAverage } from "./chart/movingAverage.js";
import { monthsOf } from "./candleGrid.js";
import { INTERVAL_MS } from "./timeframe.js";

export const MAP_DEFAULT = { focus: "EMA|200", mode: "deadline", horizon: 20, lookback: 20, curve: false };
export const MAX_HORIZON = 250; // prazo máximo (velas); a curva de encontro vai até o dobro
const MAX_LOOKBACK = 500;
// preço lateral: até quantas velas procurar o toque, e a distância (em fração do preço) que já conta
// como toque (a EMA só se aproxima do preço, sem nunca chegar exatamente)
export const FLAT_MAX_BARS = 1000;
export const FLAT_TOLERANCE = 0.005;
// limite da aceleração na busca: o fator acumulado até a vela N fica entre e^-50 e e^50
const MAX_LOG_FACTOR = 50;
const BISECT_STEPS = 60;
const CURVE_POINTS = 100;

const clampInt = (v, min, max, fallback) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

/** configurações do projetor (com padrão e limites) */
export function normalizeMaProjection(s) {
  const focus = /^(EMA|SMA)\|\d{1,4}$/.test(s?.focus) ? s.focus : MAP_DEFAULT.focus;
  return {
    focus,
    mode: s?.mode === "flat" ? "flat" : "deadline",
    horizon: clampInt(s?.horizon, 1, MAX_HORIZON, MAP_DEFAULT.horizon),
    lookback: clampInt(s?.lookback, 2, MAX_LOOKBACK, MAP_DEFAULT.lookback),
    curve: s?.curve === true,
  };
}

/** "EMA|200" da média ({ type, period }) */
export const focusKey = (m) => `${m.type}|${m.period}`;

/**
 * Média de foco entre as médias visíveis (mas: indicadores kind "ma"): a escolhida; sem ela, a de mesmo
 * período do outro tipo (EMA ↔ SMA); sem nenhuma das duas, a de maior período. null sem médias.
 */
export function pickFocus(mas, focus) {
  if (!mas.length) return null;
  const exact = mas.find((m) => focusKey(m) === focus);
  if (exact) return exact;
  const period = Number(focus.split("|")[1]);
  return mas.find((m) => m.period === period) || mas.reduce((a, m) => (m.period > a.period ? m : a));
}

/**
 * Estado de uma média na última vela, para continuar sobre um caminho futuro:
 * { type, period, value, tail (últimos `period` fechamentos) } ou null sem velas suficientes.
 */
export function averageSeed(points, period, type) {
  const value = movingAverage(points, period, type).at(-1);
  if (value === null || value === undefined) return null;
  return { type, period, value, tail: points.slice(-period).map((p) => p.close) };
}

/** valores da média após cada preço de path (mesmo tamanho de path) */
export function continueAverage(seed, path) {
  const out = new Array(path.length);
  if (seed.type === "EMA") {
    const k = 2 / (seed.period + 1);
    let v = seed.value;
    for (let i = 0; i < path.length; i++) out[i] = v = path[i] * k + v * (1 - k);
    return out;
  }
  // SMA: janela que anda, entrando o preço do caminho e saindo o mais antigo
  const all = seed.tail.concat(path);
  let sum = seed.tail.reduce((a, c) => a + c, 0);
  for (let i = 0; i < path.length; i++) {
    sum += path[i] - all[i];
    out[i] = sum / seed.period;
  }
  return out;
}

/** ritmo (log por vela): inclinação da regressão linear do log do fechamento nas últimas `lookback` velas */
export function logSlope(points, lookback) {
  const ys = points.slice(-lookback).map((p) => Math.log(p.close)).filter(Number.isFinite);
  const n = ys.length;
  if (n < 2) return 0;
  const mx = (n - 1) / 2;
  const my = ys.reduce((a, y) => a + y, 0) / n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    num += (i - mx) * (ys[i] - my);
    den += (i - mx) ** 2;
  }
  return num / den;
}

/** preços das velas 1..n: p0 · e^(g·i + c·i²/2) (ritmo g e aceleração c constantes, em log) */
export function pricePath(p0, g, c, n) {
  return Array.from({ length: n }, (_, k) => p0 * Math.exp(g * (k + 1) + (c * (k + 1) ** 2) / 2));
}

/**
 * Aceleração c para o caminho (p0, ritmo g) encontrar a média (seed) exatamente na vela n, ou null.
 * Aumentar c sobe mais as velas finais que as do meio, então preço/média na vela n só cresce com c:
 * a busca por bisseção é segura.
 */
export function solveAcceleration(seed, p0, g, n) {
  const gap = (c) => {
    const path = pricePath(p0, g, c, n);
    return Math.log(path[n - 1]) - Math.log(continueAverage(seed, path)[n - 1]);
  };
  const cMax = (2 * MAX_LOG_FACTOR) / (n * n);
  let lo = -cMax;
  let hi = cMax;
  const gLo = gap(lo);
  const gHi = gap(hi);
  if (!(gLo <= 0 && gHi >= 0)) return null;
  for (let i = 0; i < BISECT_STEPS; i++) {
    const mid = (lo + hi) / 2;
    if (gap(mid) < 0) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/**
 * Primeira vela (1..path.length) em que o preço encontra a média: troca de lado (contando o agora, diff0)
 * ou distância até `tolerance` do preço. null se não encontra.
 */
export function firstTouch(path, avg, diff0, tolerance) {
  let prev = diff0;
  for (let i = 0; i < path.length; i++) {
    const diff = path[i] - avg[i];
    if (Math.abs(diff) <= tolerance * path[i] || Math.sign(diff) !== Math.sign(prev)) return i + 1;
    prev = diff;
  }
  return null;
}

/**
 * Projeção completa.
 *   points: velas (a última é a vela aberta; o fechamento dela é o preço atual)
 *   mas: médias visíveis ([{ id, type, period, color, opacity }])
 *   settings: normalizeMaProjection
 * Retorna null (sem velas/médias) | { reason } (não dá para projetar) | {
 *   mode, focus (a média de foco), p0, focusNow, rate (ritmo, fração por vela), bars (velas até o toque),
 *   touched (encontrou dentro do limite?), touchPrice, price: [p0, ...caminho até o toque],
 *   averages: [{ ma, values: [agora, ...até o toque] }], curve: [{ bars, price }] | null }
 */
export function projectMovingAverages(points, mas, settings) {
  if (!points?.length || !mas?.length) return null;
  const focus = pickFocus(mas, settings.focus);
  const seeds = mas.map((ma) => ({ ma, seed: averageSeed(points, ma.period, ma.type) }));
  const focusSeed = seeds.find((s) => s.ma === focus)?.seed;
  if (!focusSeed) return { reason: "warmup", focus };
  const p0 = points.at(-1).close;
  const focusNow = focusSeed.value;

  let rate = 0;
  let path;
  let bars;
  let touched = true;
  if (Math.abs(p0 - focusNow) <= FLAT_TOLERANCE * p0) return { reason: "at-average", focus, p0, focusNow };
  if (settings.mode === "flat") {
    const full = new Array(FLAT_MAX_BARS).fill(p0);
    bars = firstTouch(full, continueAverage(focusSeed, full), p0 - focusNow, FLAT_TOLERANCE);
    if (bars === null) {
      bars = FLAT_MAX_BARS;
      touched = false;
    }
    path = full.slice(0, bars);
  } else {
    const g = logSlope(points, settings.lookback);
    rate = Math.exp(g) - 1;
    const c = solveAcceleration(focusSeed, p0, g, settings.horizon);
    if (c === null) return { reason: "no-solution", focus, p0, focusNow, rate };
    const full = pricePath(p0, g, c, settings.horizon);
    // o caminho pode cruzar a média antes do prazo: as linhas param no primeiro toque
    bars = firstTouch(full, continueAverage(focusSeed, full), p0 - focusNow, 1e-9) ?? settings.horizon;
    path = full.slice(0, bars);
  }

  const averages = seeds
    .filter((s) => s.seed)
    .map(({ ma, seed }) => ({ ma, values: [seed.value, ...continueAverage(seed, path)] }));
  const focusValues = averages.find((a) => a.ma === focus).values;

  let curve = null;
  if (settings.mode === "deadline" && settings.curve) {
    const g = Math.log(1 + rate);
    curve = [];
    // até ~CURVE_POINTS pontos (cada um é uma busca): prazos longos pulam velas, sempre terminando no dobro
    const last = settings.horizon * 2;
    const step = Math.ceil(last / CURVE_POINTS);
    for (let n = step; n <= last; n = n === last ? last + 1 : Math.min(n + step, last)) {
      const c = solveAcceleration(focusSeed, p0, g, n);
      if (c !== null) curve.push({ bars: n, price: pricePath(p0, g, c, n)[n - 1] });
    }
  }

  return {
    mode: settings.mode,
    focus,
    p0,
    focusNow,
    rate,
    bars,
    touched,
    touchPrice: focusValues.at(-1),
    price: [p0, ...path],
    averages,
    curve,
  };
}

const HOUR = 3600 * 1000;

/** abertura (ms) das próximas n velas depois da vela que abriu em lastMs; nas de meses, dia 1 (UTC) */
export function futureTimes(lastMs, interval, n) {
  const months = monthsOf(interval);
  if (months) {
    const d = new Date(lastMs);
    return Array.from({ length: n }, (_, i) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months * (i + 1), 1));
  }
  const step = INTERVAL_MS[interval] ?? 24 * HOUR;
  return Array.from({ length: n }, (_, i) => lastMs + step * (i + 1));
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** "12 velas (~3 meses)": quantidade de velas e o tempo aproximado */
export function durationText(bars, interval) {
  const candles = plural(bars, "vela", "velas");
  const hours = (bars * (INTERVAL_MS[interval] ?? 30 * 24 * HOUR)) / HOUR;
  const days = hours / 24;
  const months = bars * monthsOf(interval);
  let time;
  if (months) time = months >= 24 ? plural(Math.round(months / 12), "ano", "anos") : plural(months, "mês", "meses");
  else if (hours * 60 < 1) time = plural(Math.round(hours * 3600), "segundo", "segundos");
  else if (hours < 1) time = plural(Math.round(hours * 60), "minuto", "minutos");
  else if (hours < 48) time = plural(Math.round(hours), "hora", "horas");
  else if (days < 60) time = plural(Math.round(days), "dia", "dias");
  else if (days < 730) time = plural(Math.round(days / 30), "mês", "meses");
  else time = plural(Math.round(days / 365), "ano", "anos");
  return `${candles} (~${time})`;
}
