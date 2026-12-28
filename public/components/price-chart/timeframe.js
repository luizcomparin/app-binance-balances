// Período ↔ tamanho de vela (funções puras, sem DOM).
//   - período (7d, 30d, 6m, 1y, 2y, all ou <n>d|<n>m|<n>y) define a janela visível;
//   - cada período tem uma vela recomendada (até ~500 velas na tela);
//   - uma janela não pode pedir mais que MAX_CANDLES velas de uma vez.
import { KLINES_PAGE } from "./chartData.js";

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;
// Tamanhos de vela: todos os que a Binance oferece e os montados pelo app (2w, 3w, 2M, 3M, 6M, 12M; ver candleGrid.js).
// Duração aproximada de cada vela (mês ≈ 30 dias) — só para estimar quantidade de velas
export const INTERVAL_MS = {
  "1s": SECOND,
  "1m": MINUTE,
  "3m": 3 * MINUTE,
  "5m": 5 * MINUTE,
  "15m": 15 * MINUTE,
  "30m": 30 * MINUTE,
  "1h": HOUR,
  "2h": 2 * HOUR,
  "4h": 4 * HOUR,
  "6h": 6 * HOUR,
  "8h": 8 * HOUR,
  "12h": 12 * HOUR,
  "1d": DAY,
  "3d": 3 * DAY,
  "1w": 7 * DAY,
  "2w": 14 * DAY,
  "3w": 21 * DAY,
  "1M": 30 * DAY,
  "2M": 61 * DAY,
  "3M": 91 * DAY,
  "6M": 182 * DAY,
  "12M": 365 * DAY,
};
// Velas favoritas do menu Intervalo: valor salvo (JSON) → lista válida, da menor vela para a maior
export function parseFavoriteIntervals(raw) {
  let saved = null;
  try {
    saved = JSON.parse(raw);
  } catch {}
  return Array.isArray(saved) ? Object.keys(INTERVAL_MS).filter((i) => saved.includes(i)) : [];
}

// põe a vela nas favoritas, ou tira se já estava (mantém a ordem da menor para a maior)
export function toggleFavoriteInterval(favorites, interval) {
  return Object.keys(INTERVAL_MS).filter((i) => (i === interval) !== favorites.includes(i));
}

// vela menor que um dia: hora local no eixo (ver chart/axis.js)
export const isIntraday = (interval) => INTERVAL_MS[interval] < DAY;

// Período dos dados de futuros e das liquidações (a Binance e a Coinalyze são pedidas só em 1h, 4h e 1d) para
// uma vela: o maior entre eles que não passa da vela (velas menores que 1h usam 1h; maiores que 1d, o diário)
export function sourcePeriod(interval) {
  const ms = INTERVAL_MS[interval] ?? DAY;
  return ms >= DAY ? "1d" : ms >= 4 * HOUR ? "4h" : "1h";
}
// limite de velas carregadas de uma vez ao enquadrar uma janela (3 páginas da Binance)
export const MAX_CANDLES = 3 * KLINES_PAGE;
const PRESET_DAYS = { "7d": 7, "30d": 30, "90d": 90, "6m": 182, "1y": 365, "2y": 730, all: Infinity };
const CUSTOM_UNIT_DAYS = { d: 1, m: 30, y: 365 };

export function rangeDays(range) {
  if (range in PRESET_DAYS) return PRESET_DAYS[range];
  const m = /^(\d{1,4})([dmy])$/.exec(range);
  return m ? Number(m[1]) * CUSTOM_UNIT_DAYS[m[2]] : 30;
}

// Período que corresponde ao trecho visível depois de rolar/dar zoom: o botão mais próximo (em proporção)
// ou, de ~2,5 anos para cima, "<n>y". "all" só com o histórico inteiro na tela (whole).
// Perto do período atual (±15%) ele é mantido, para não piscar nem descartar um personalizado.
export function rangeForSpan(days, current, whole = false) {
  const currentDays = rangeDays(current);
  // moeda com menos histórico que o período atual: já está tudo na tela, o período continua valendo
  if (whole) return currentDays >= days * 1.1 ? current : "all";
  if (Math.abs(currentDays / days - 1) <= 0.15) return current;
  const years = Math.round(days / 365);
  if (years > 2) return `${years}y`;
  const distance = (range) => Math.abs(Math.log(PRESET_DAYS[range] / days));
  return Object.keys(PRESET_DAYS).reduce((best, range) => (distance(range) < distance(best) ? range : best));
}

// Vela recomendada para um período: a menor que deixa o gráfico com até ~500 velas
export function recommendedInterval(days) {
  if (days === Infinity) return "1w";
  const totalMs = days * DAY;
  return ["1h", "4h", "1d", "1w"].find((i) => totalMs / INTERVAL_MS[i] <= 500) || "1w";
}

// Janela de tempo de um período, terminando agora: { fromMs, toMs: null } (fromMs 0 = tudo)
export function rangeWindow(range) {
  const days = rangeDays(range);
  return { fromMs: days === Infinity ? 0 : Date.now() - days * DAY, toMs: null };
}

// Janela que a vela escolhida comporta: encurta o início para no máximo MAX_CANDLES velas
export function clampWindow(win, interval) {
  const end = win.toMs ?? Date.now();
  return { ...win, fromMs: Math.max(win.fromMs, end - MAX_CANDLES * INTERVAL_MS[interval]) };
}
