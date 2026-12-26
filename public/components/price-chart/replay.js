// Replay do gráfico de preço (funções puras, sem DOM): o gráfico volta a uma data e as velas seguintes entram uma a
// uma, para treinar a leitura sem ver o que veio depois.
//   - cursor (ms): o "agora" do replay. Só aparecem as velas que já tinham FECHADO nesse instante, em qualquer tamanho
//     de vela (a semanal em andamento, por exemplo, mostraria o resto da semana);
//   - `all`: velas carregadas, inclusive as que ainda não aparecem; o gráfico recebe só o começo (visibleCount).
// Quem guarda o estado e desenha é PriceChartPanel.js; os botões são de replayBar.js.
import { candleCloseMs } from "./chart/axis.js";
import { DAY, INTERVAL_MS } from "./timeframe.js";

export const REPLAY_MIN_CANDLES = 2; // menos que isso antes da data não dá um gráfico
export const REPLAY_AHEAD = 500; // velas depois do cursor carregadas de início
export const REPLAY_AHEAD_MIN = 200; // restando menos que isso, busca a página seguinte
const PAGE = 1000; // velas por página (KLINES_PAGE)

export const REPLAY_SPEEDS = [0.5, 1, 2, 5, 10]; // velas por segundo
export const REPLAY_DEFAULT_SPEED = 1;

/** Instante em que a vela fecha (a partir da abertura dela) */
export const closeOf = (point, interval) => candleCloseMs(point.time, interval);

/** Quantas velas de `all` (em ordem de tempo) já tinham fechado no instante `cursor` */
export function visibleCount(all, cursor, interval) {
  let lo = 0;
  let hi = all.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (closeOf(all[mid], interval) <= cursor) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Fim da última vela visível: dados com instante a partir daqui são futuro para o gráfico (0 sem velas) */
export const replayCutoff = (points, interval) => (points?.length ? closeOf(points.at(-1), interval) : 0);

/** Linhas ({ t, ... }) de uma série (futuros, liquidações, Fear & Greed...) anteriores ao corte */
export const cutRows = (rows, cutoff) => (rows || []).filter((r) => r.t < cutoff);

/** Dados dos painéis de futuros até o corte; null sem nada antes dele. Os valores de agora (mark, próximo funding) saem. */
export function cutFutures(data, cutoff) {
  if (!data) return null;
  const cut = Object.fromEntries(["oi", "globalLS", "topLS", "funding"].map((k) => [k, cutRows(data[k], cutoff)]));
  if (!Object.values(cut).some((rows) => rows.length)) return null;
  return { ...data, ...cut, mark: null, nextFunding: null };
}

/**
 * Velas dos intervalos fixos das médias ({ [intervalo]: velas }) até o corte: só as que abrem antes dele. A vela maior
 * em andamento no corte fica, mas o fechamento final dela não é usado (as médias fixas trocam o fechamento dela pelo
 * da vela do gráfico, ver chart/fixedIntervalMa.js).
 */
export function cutFixedIntervals(byInterval, cutoff) {
  const out = {};
  for (const [interval, points] of Object.entries(byInterval || {})) {
    const cut = points.filter((p) => p.time < cutoff);
    if (cut.length) out[interval] = cut;
  }
  return out;
}

/** Dados com `rows` ({ rows: [{ t }] }) até o corte; null sem nada antes dele */
export function cutData(data, cutoff) {
  if (!data) return null;
  const rows = cutRows(data.rows, cutoff);
  return rows.length ? { ...data, rows } : null;
}

/** Posição da moeda no corte: o passo do último trade antes dele (steps de /position-history); null sem trade até lá */
export function positionAt(steps, cutoff) {
  return (steps || []).findLast((s) => s.t < cutoff) ?? null;
}

/** Data do campo ("AAAA-MM-DD") → cursor no fim desse dia (UTC, como a vela diária); null se inválida */
export function parseReplayDate(text) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text || "");
  if (!m) return null;
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  // 31/02 viraria 03/03: só vale se a data voltar igual
  if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 10) !== text) return null;
  return ms + DAY;
}

/**
 * Data sorteada entre o começo do histórico da moeda e agora, deixando velas antes (para ler o contexto) e depois (para
 * o replay andar): 200 antes e 100 depois ou, com pouco histórico, 30% de cada lado. random() em [0, 1).
 */
export function randomReplayTime({ firstMs, now, interval, random = Math.random }) {
  const span = now - firstMs;
  if (!(span > 0)) return null;
  const from = firstMs + Math.min(200 * INTERVAL_MS[interval], span * 0.3);
  const to = now - Math.min(100 * INTERVAL_MS[interval], span * 0.3);
  return Math.floor(from + random() * (to - from));
}

// só velas já fechadas: a que está em andamento agora não entra no replay
const closed = (points, interval, now) => points.filter((p) => closeOf(p, interval) <= now);

/**
 * Velas para o replay em `cursor`: as que vêm logo depois dele e, para trás, até cobrir `fromMs` mais `warmup` velas
 * (médias móveis) ou `maxBefore` velas. fetchPage(before) → até 1000 velas com abertura antes de `before`, em ordem
 * (null = as mais recentes). Devolve { points, reachedStart, reachedEnd }.
 */
export async function loadReplayCandles({ fetchPage, interval, cursor, fromMs, warmup = 0, maxBefore = 3 * PAGE, now = Date.now() }) {
  const ms = INTERVAL_MS[interval];
  const ahead = cursor + REPLAY_AHEAD * ms;
  const reachedEnd = ahead >= now;
  let before = reachedEnd ? null : ahead;
  let points = [];
  let reachedStart = false;
  while (true) {
    const raw = (await fetchPage(before)) || [];
    const page = points.length ? raw.filter((p) => p.time < points[0].time) : raw;
    points = [...page, ...points];
    if (page.length < PAGE) {
      reachedStart = true;
      break;
    }
    if (points[0].time <= fromMs - warmup * ms || visibleCount(points, cursor, interval) >= maxBefore + warmup) break;
    before = points[0].time;
  }
  return { points: closed(points, interval, now), reachedStart, reachedEnd };
}

/**
 * Velas seguintes a `last` (a última carregada). Pula buracos maiores que uma página (moeda que ficou suspensa).
 * Devolve { points, reachedEnd }.
 */
export async function loadReplayAhead({ fetchPage, interval, last, now = Date.now() }) {
  const step = PAGE * INTERVAL_MS[interval];
  let before = last.time + step;
  while (true) {
    const reachedEnd = before >= now;
    const raw = (await fetchPage(reachedEnd ? null : before)) || [];
    const points = closed(raw.filter((p) => p.time > last.time), interval, now);
    if (points.length || reachedEnd) return { points, reachedEnd };
    before += step;
  }
}
