// Média móvel com intervalo fixo (ex.: EMA 50 do semanal), desenhada em qualquer tempo gráfico — funções puras, sem DOM.
// Plano e decisões: docs/specs/media-movel-intervalo-fixo.md
//
// Cada vela do gráfico fica com a vela do intervalo fixo ("vela maior") que contém o fim dela. O valor é o da média
// das velas maiores com o fechamento da vela maior dela trocado por um fechamento do gráfico:
//   - suave (smooth): o fechamento da própria vela do gráfico, ou seja, o valor que a média tinha naquele momento.
//     Sem degraus (no fim da vela maior o valor é o dela) e sem usar dado futuro;
//   - escada: o fechamento da última vela do gráfico dentro da vela maior. Nas velas maiores já fechadas é o próprio
//     fechamento dela (degraus, como o TradingView mostra o histórico); na que está aberta, o preço mais recente
//     (tempo real) ou o do corte do replay, sem entregar o futuro.
import { INTERVAL_MS } from "../timeframe.js";

// fim (exclusivo) de uma vela que abre em `openMs`: o mês é de calendário (UTC), as outras pela duração
function candleEndMs(openMs, interval) {
  if (interval === "1M") {
    const d = new Date(openMs);
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes());
  }
  return openMs + (INTERVAL_MS[interval] ?? 0);
}

/**
 * Índice, em `htfPoints`, da vela maior que contém o fim de cada vela do gráfico (-1 sem nenhuma), alinhado a `points`.
 * Usa o horário de abertura que vem nos dados (meses irregulares, semana na segunda, pregões do Yahoo). O fim da vela
 * do gráfico é o menor entre a abertura da seguinte e a duração dela: num buraco (fim de semana, noite do pregão), a
 * vela maior que abre no buraco não pega a vela de antes dele. Sem `interval`, vale só a abertura da seguinte.
 * Com `htfInterval`, uma vela do gráfico que abre depois do fim da vela maior achada fica com -1: falta a vela maior
 * dela nos dados (ex.: começou uma semana nova e as velas semanais ainda não foram recarregadas).
 */
export function alignToHigherTimeframe(points, htfPoints, interval, htfInterval) {
  const n = points?.length || 0;
  const out = new Array(n).fill(-1);
  const htf = htfPoints || [];
  let j = -1;
  for (let i = 0; i < n; i++) {
    const nextOpen = i + 1 < n ? points[i + 1].time : Infinity;
    const end = interval && INTERVAL_MS[interval] ? Math.min(nextOpen, candleEndMs(points[i].time, interval)) : nextOpen;
    while (j + 1 < htf.length && htf[j + 1].time < end) j++;
    out[i] = j >= 0 && htfInterval && INTERVAL_MS[htfInterval] && points[i].time >= candleEndMs(htf[j].time, htfInterval) ? -1 : j;
  }
  return out;
}

/**
 * Média móvel de `period` velas maiores, alinhada a `points` (mesmo tamanho; null onde ainda não há `period` velas
 * maiores até a da vela). type: "SMA" | "EMA" (a EMA começa pela SMA das primeiras `period`, como movingAverage).
 * smooth: true = suave, false = escada (ver o topo do arquivo). interval: tamanho da vela do gráfico; htfInterval: o
 * das velas maiores (opcional; sem ele, não há o corte de vela maior faltando de alignToHigherTimeframe).
 */
export function fixedIntervalMovingAverage(points, htfPoints, { period, type = "SMA", smooth = true, interval, htfInterval } = {}) {
  const n = points?.length || 0;
  const out = new Array(n).fill(null);
  const htf = htfPoints || [];
  if (!n || period < 1 || htf.length < period) return out;

  const closes = htf.map((p) => p.close ?? 0);
  // soma acumulada dos fechamentos: sum(a, b) = soma de closes[a..b-1]
  const acc = [0];
  for (const c of closes) acc.push(acc.at(-1) + c);
  const sum = (a, b) => acc[b] - acc[a];

  // EMA de cada vela maior já fechada (o valor de j é usado para a vela j + 1)
  const ema = new Array(htf.length).fill(null);
  if (type === "EMA") {
    const k = 2 / (period + 1);
    ema[period - 1] = sum(0, period) / period;
    for (let j = period; j < htf.length; j++) ema[j] = closes[j] * k + ema[j - 1] * (1 - k);
  }

  // valor da média na vela maior j com o fechamento dela trocado por `close`
  const valueAt = (j, close) => {
    if (j < period - 1) return null;
    if (type === "EMA" && j >= period) {
      const k = 2 / (period + 1);
      return close * k + ema[j - 1] * (1 - k);
    }
    // SMA (e a primeira EMA, que é uma SMA): as period - 1 anteriores + o fechamento trocado
    return (sum(j - period + 1, j) + close) / period;
  };

  const idx = alignToHigherTimeframe(points, htf, interval, htfInterval);
  if (smooth) {
    for (let i = 0; i < n; i++) out[i] = idx[i] < 0 ? null : valueAt(idx[i], points[i].close);
    return out;
  }
  // escada: o fechamento da última vela do gráfico dentro da mesma vela maior vale para o grupo todo
  for (let end = n - 1; end >= 0; ) {
    const j = idx[end];
    let start = end;
    while (start > 0 && idx[start - 1] === j) start--;
    const v = j < 0 ? null : valueAt(j, points[end].close);
    for (let i = start; i <= end; i++) out[i] = v;
    end = start - 1;
  }
  return out;
}

/**
 * Intervalo fixo que vale para a média no ativo aberto: o salvo (`m.interval`), ou null (o do gráfico) quando não
 * há, quando não é uma média do preço ou quando o ativo não tem esse intervalo (`allowed`, ex.: as velas do Yahoo).
 * O salvo não muda: voltando a um ativo que o tem, ele volta a valer.
 */
export function effectiveFixedInterval(m, allowed = null) {
  if (m?.kind !== "ma" || !m.interval) return null;
  return !allowed || allowed.includes(m.interval) ? m.interval : null;
}

/**
 * Velas maiores que as médias visíveis precisam: [{ interval, period }] com o maior período por intervalo. As médias
 * com o mesmo intervalo do gráfico ficam de fora (são a média normal). `indicators` já com o intervalo efetivo.
 */
export function fixedIntervalNeeds(indicators, chartInterval) {
  const byInterval = new Map();
  for (const m of indicators || []) {
    if (!m.visible || m.kind !== "ma" || !m.interval || m.interval === chartInterval) continue;
    byInterval.set(m.interval, Math.max(byInterval.get(m.interval) ?? 0, m.period));
  }
  return [...byInterval].map(([interval, period]) => ({ interval, period }));
}

/**
 * As velas maiores começam tarde demais para a média de `period` já ter valor na primeira vela do gráfico? (a vela
 * maior que contém a primeira vela do gráfico precisa de period - 1 velas maiores antes dela)
 */
export function htfNeedsOlder(points, htfPoints, period) {
  if (!points?.length || !htfPoints?.length || period < 1) return false;
  const t0 = points[0].time;
  let j0 = -1;
  while (j0 + 1 < htfPoints.length && htfPoints[j0 + 1].time <= t0) j0++;
  return j0 < period - 1;
}
