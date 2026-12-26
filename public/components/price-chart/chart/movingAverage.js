// Médias móveis sobre as velas (fechamento ou volume) — funções puras, sem DOM e sem imports (o server também usa).

/**
 * Média móvel de `period` velas, alinhada a `points` (mesmo tamanho):
 * null nas primeiras velas, enquanto ainda não há histórico suficiente.
 * type: "SMA" (simples) | "EMA" (exponencial, começa pela SMA das primeiras `period` velas)
 * field: campo da vela usado ("close" ou "volume")
 */
export function movingAverage(points, period, type = "SMA", field = "close") {
  const out = new Array(points.length).fill(null);
  if (period < 1 || points.length < period) return out;

  let sum = 0;
  const v = (i) => points[i][field] ?? 0;
  for (let i = 0; i < period; i++) sum += v(i);
  out[period - 1] = sum / period;

  if (type === "EMA") {
    const k = 2 / (period + 1);
    for (let i = period; i < points.length; i++) out[i] = v(i) * k + out[i - 1] * (1 - k);
  } else {
    for (let i = period; i < points.length; i++) {
      sum += v(i) - v(i - period);
      out[i] = sum / period;
    }
  }
  return out;
}

// cor da linha com a opacidade escolhida: "#ffd166" + 0.5 → "rgba(255, 209, 102, 0.5)"
export function maColor({ color, opacity = 1 }) {
  const n = parseInt(color.slice(1), 16);
  return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${opacity})`;
}

// fundo do gráfico (--card em core/base.css)
const CHART_BG = 0x11172e;

// cor da etiqueta no eixo, com a mesma opacidade da linha. O Lightweight Charts ignora o alfa nas etiquetas,
// então a cor já vai misturada com o fundo do gráfico: "#ffffff" + 0.5 → "rgb(136, 139, 151)"
export function maLabelColor({ color, opacity = 1 }) {
  const n = parseInt(color.slice(1), 16);
  const mix = (shift) => Math.round(((n >> shift) & 255) * opacity + ((CHART_BG >> shift) & 255) * (1 - opacity));
  return `rgb(${mix(16)}, ${mix(8)}, ${mix(0)})`;
}

// Intervalos que uma média móvel do preço pode fixar (o item guarda `interval`; null = o do gráfico)
export const FIXED_MA_INTERVALS = ["1h", "4h", "1d", "3d", "1w", "1M"];
// nome no editor e sufixo curto do rótulo ("EMA 50 · S")
export const FIXED_MA_INTERVAL_NAMES = { "1h": "1 hora", "4h": "4 horas", "1d": "Diário", "3d": "3 dias", "1w": "Semanal", "1M": "Mensal" };
const FIXED_MA_SHORT = { "1h": "1h", "4h": "4h", "1d": "D", "3d": "3D", "1w": "S", "1M": "M" };

/** intervalo fixo salvo → um de FIXED_MA_INTERVALS ou null (o do gráfico) */
export const normalizeFixedInterval = (interval) => (FIXED_MA_INTERVALS.includes(interval) ? interval : null);

/** sufixo do rótulo da média: " · S" com intervalo fixo semanal, "" sem intervalo fixo */
export const fixedIntervalSuffix = (interval) => (FIXED_MA_SHORT[interval] ? ` · ${FIXED_MA_SHORT[interval]}` : "");

// "EMA 50"; com intervalo fixo, "EMA 50 · S" (ver fixedIntervalMa.js)
export const maLabel = (ma) => `${ma.type} ${ma.period}${fixedIntervalSuffix(ma.interval)}`;
