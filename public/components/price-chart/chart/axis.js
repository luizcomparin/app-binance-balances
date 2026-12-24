// Eixos do gráfico: conversão de tempo (fuso) e formato/precisão de preço.
import { formatPrice } from "../../../core/format.js";
import { INTERVAL_MS, isIntraday } from "../timeframe.js";

// Velas intradiárias (menores que 1 dia) são exibidas no horário local; diárias/semanais seguem o dia UTC (igual à Binance)
export const INTRADAY = new Set(Object.keys(INTERVAL_MS).filter(isIntraday));

// O Lightweight Charts mostra o tempo como UTC: desloca pelo fuso para exibir hora local
export function toChartTime(ms, interval) {
  const shift = INTRADAY.has(interval) ? new Date(ms).getTimezoneOffset() * 60000 : 0;
  return Math.floor((ms - shift) / 1000);
}

// Inverso de toChartTime (aproximado no fuso atual; suficiente para enquadrar janelas)
export function fromChartTime(t, interval) {
  const ms = t * 1000;
  return INTRADAY.has(interval) ? ms + new Date(ms).getTimezoneOffset() * 60000 : ms;
}

// Tempo do gráfico (já deslocado) formatado como data, com hora nas velas intradiárias (e segundos na de 1s)
export function formatChartTime(t, withTime = true, withSeconds = false) {
  return new Date(t * 1000).toLocaleString("pt-BR", {
    timeZone: "UTC",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}),
    ...(withTime && withSeconds ? { second: "2-digit" } : {}),
  });
}

// Casas decimais do eixo conforme a grandeza do preço (BTC 2 casas, PEPE 8+)
export function priceFormatFor(price) {
  const p = Math.abs(price || 0);
  const precision = p >= 1000 ? 2 : p >= 1 ? 4 : p > 0 ? Math.min(12, Math.ceil(-Math.log10(p)) + 3) : 4;
  return { type: "price", precision, minMove: 10 ** -precision };
}

// Valores do eixo/mira arredondados à precisão da moeda: evita resíduos de ponto flutuante
// como 0,0000000000000002776 na marca que deveria ser 0
export function formatAxisPrice(p, precision) {
  const rounded = Number(Number(p).toFixed(precision));
  return formatPrice(Object.is(rounded, -0) ? 0 : rounded);
}

// ---------------------------------------------------------------------------
// contagem regressiva até o fechamento da vela atual
// ---------------------------------------------------------------------------

const HOUR_MS = 3600 * 1000;
const DAY_MS = 24 * HOUR_MS;
// a vela semanal da Binance abre na segunda-feira 00:00 UTC (05/01/1970 foi segunda: 4 dias após a época)
const WEEK_OFFSET_MS = 4 * DAY_MS;
// a vela de 3 dias da Binance abre 1 dia depois de um múltiplo de 3 dias desde a época (ex.: 13/12/2026 00:00 UTC)
const THREE_DAY_OFFSET_MS = DAY_MS;

// próxima fronteira depois de nowMs numa grade de passo `step` deslocada de `offset` desde a época
const nextBoundary = (nowMs, step, offset) => Math.floor((nowMs - offset) / step) * step + offset + step;

// Instante (ms) em que fecha a vela aberta agora, nas fronteiras UTC da Binance (1s a 1d, 3d, S, M).
// null para tamanho de vela desconhecido.
export function candleCloseMs(nowMs, interval) {
  if (interval === "3d") return nextBoundary(nowMs, 3 * DAY_MS, THREE_DAY_OFFSET_MS);
  if (interval === "1w") return nextBoundary(nowMs, 7 * DAY_MS, WEEK_OFFSET_MS);
  if (isIntraday(interval) || interval === "1d") return nextBoundary(nowMs, INTERVAL_MS[interval], 0);
  if (interval === "1M") {
    const d = new Date(nowMs);
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
  }
  return null;
}

// Tempo restante como no TradingView: "mm:ss", "hh:mm:ss" ou, com mais de um dia, "3d 04:05:06"
export function formatCountdown(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(total / 86400);
  const h = Math.floor((total % 86400) / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = total % 60;
  const pad = (n) => String(n).padStart(2, "0");
  const clock = h || days ? `${pad(h)}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`;
  return days ? `${days}d ${clock}` : clock;
}

// Datas futuras no eixo de tempo: quantas velas vazias (só o tempo) entram depois da última vela, para o eixo
// mostrar as datas à direita dela (a biblioteca só escreve datas onde há ponto). Ao menos 500 e até 5.000;
// entre os dois, tantas quanto as velas carregadas, para o gráfico afastado também ter datas ao rolar para a direita.
export const FUTURE_BARS_MIN = 500;
export const FUTURE_BARS_MAX = 5000;
export function futureBarCount(candles) {
  return Math.min(FUTURE_BARS_MAX, Math.max(FUTURE_BARS_MIN, Math.round(candles) || 0));
}
