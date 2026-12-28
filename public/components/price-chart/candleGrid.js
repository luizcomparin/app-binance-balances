// Grade das velas de semanas e meses, e as velas montadas pelo app (funções puras, sem imports: o server também usa).
// A Binance e o Yahoo só têm 1 semana e 1 mês; 2 e 3 semanas e 2, 3, 6 e 12 meses são velas deles juntadas.
//   - meses: calendário UTC, em grupos contados a partir de janeiro (jan-fev, trimestre, semestre, ano);
//   - semanas: começam na segunda 00:00 UTC, em grupos contados a partir da segunda-feira 05/01/1970. A referência é
//     fixa para as velas serem as mesmas em qualquer ativo e página.
// Plano e decisões: docs/specs/velas-montadas.md

const DAY = 24 * 60 * 60 * 1000;
const WEEK = 7 * DAY;
const FIRST_MONDAY = 4 * DAY; // 05/01/1970

/** Velas montadas → a vela pronta de que são feitas */
export const COMPOSED_INTERVALS = { "2w": "1w", "3w": "1w", "2M": "1M", "3M": "1M", "6M": "1M", "12M": "1M" };

export const isComposed = (interval) => Object.hasOwn(COMPOSED_INTERVALS, interval);

/** Vela pronta (Binance/Yahoo) a pedir para `interval`: a base das montadas, ou a própria */
export const baseInterval = (interval) => (isComposed(interval) ? COMPOSED_INTERVALS[interval] : interval);

// ("3M", "M") → 3; 0 se a vela não é dessa unidade
function unitCount(interval, unit) {
  const m = /^(\d+)([wM])$/.exec(interval || "");
  return m && m[2] === unit ? Number(m[1]) : 0;
}

/** Meses de uma vela de meses ("3M" → 3); 0 nas outras */
export const monthsOf = (interval) => unitCount(interval, "M");

// abertura da vela `offset` grupos depois da que contém `ms`; null se a vela não é de semanas nem de meses
function gridAt(ms, interval, offset) {
  const months = monthsOf(interval);
  if (months) {
    const d = new Date(ms);
    const index = Math.floor((d.getUTCFullYear() * 12 + d.getUTCMonth()) / months) + offset;
    return Date.UTC(1970, index * months - 1970 * 12, 1);
  }
  const step = unitCount(interval, "w") * WEEK;
  return step ? FIRST_MONDAY + (Math.floor((ms - FIRST_MONDAY) / step) + offset) * step : null;
}

/** Abertura (ms) da vela de semanas ou meses que contém `ms`; null nas outras velas */
export const gridStart = (ms, interval) => gridAt(ms, interval, 0);

/** Fim (ms, exclusivo) da vela de semanas ou meses que contém `ms`; null nas outras velas */
export const gridEnd = (ms, interval) => gridAt(ms, interval, 1);

/**
 * Junta as velas base (`points`, em ordem de tempo) nas velas de `interval`. O horário é o início do grupo, mesmo que
 * falte a primeira vela base dele (moeda listada no meio). buyVolume fica null se faltar em alguma (Yahoo).
 */
export function composeCandles(points, interval) {
  const out = [];
  for (const p of points || []) {
    const time = gridStart(p.time, interval);
    const last = out.at(-1);
    if (last?.time !== time) {
      out.push({ ...p, time });
      continue;
    }
    last.high = Math.max(last.high, p.high);
    last.low = Math.min(last.low, p.low);
    last.close = p.close;
    last.volume += p.volume;
    last.buyVolume = last.buyVolume === null || p.buyVolume === null ? null : last.buyVolume + p.buyVolume;
  }
  return out;
}
