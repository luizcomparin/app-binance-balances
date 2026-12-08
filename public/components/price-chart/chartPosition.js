// Posição do gráfico de preço (funções puras): o trecho de velas na tela e, com a escala de preço manual,
// a faixa de preço. Gravada enquanto a pessoa mexe (volta no F5) e copiada para o layout ao salvar.
//   { asset, interval, range, bars, right, endMs, price: { top, bottom, last } | null }
//   - bars: velas que cabem na tela; right: velas da última até a borda direita (> 0 = espaço vazio);
//   - endMs: instante da borda direita quando a última vela está fora da tela (olhando o passado); senão null;
//   - price: preços no topo e na base do painel e o último preço na hora; null = escala automática.
import { INTERVAL_MS } from "./timeframe.js";

export const POSITION_STORAGE_KEY = "priceChartPosition";

// posição salva/importada → objeto só com os campos válidos, ou null
export function cleanPosition(p) {
  if (!p || typeof p !== "object") return null;
  const { asset, interval, range, bars, right, endMs, price } = p;
  if (typeof asset !== "string" || !(interval in INTERVAL_MS) || typeof range !== "string") return null;
  if (!(Number.isFinite(bars) && bars > 0) || !Number.isFinite(right)) return null;
  const validPrice = price && [price.top, price.bottom, price.last].every(Number.isFinite) && price.top !== price.bottom && price.last > 0;
  return {
    asset,
    interval,
    range,
    bars,
    right,
    endMs: Number.isFinite(endMs) ? endMs : null,
    price: validPrice ? { top: price.top, bottom: price.bottom, last: price.last } : null,
  };
}

export function parsePosition(text) {
  try {
    return cleanPosition(JSON.parse(text));
  } catch {
    return null;
  }
}

// A pessoa moveu o gráfico? Ignora diferenças mínimas (o eixo de preço muda de largura sozinho).
export function samePlace(a, b) {
  if (!a || !b) return a === b;
  if (Math.abs(a.bars - b.bars) > b.bars * 0.01 || Math.abs(a.right - b.right) > b.bars * 0.003) return false;
  if (!a.price || !b.price) return !a.price && !b.price;
  const tolerance = Math.abs(b.price.top - b.price.bottom) * 0.003;
  return Math.abs(a.price.top - b.price.top) <= tolerance && Math.abs(a.price.bottom - b.price.bottom) <= tolerance;
}

// janela de tempo a carregar para mostrar a posição
export function positionWindow(p, now = Date.now()) {
  const ms = INTERVAL_MS[p.interval];
  const end = p.endMs ?? now + p.right * ms;
  return { fromMs: Math.max(1, end - p.bars * ms), toMs: p.endMs };
}

// Faixa de preço a mostrar: olhando o passado, a mesma; com a última vela na tela, acompanha o preço
// (ele fica na mesma altura da tela). De outra moeda → null (escala automática).
export function positionPrices(p, asset, last) {
  if (!p.price || p.asset !== asset || !(last > 0)) return null;
  const k = p.endMs === null ? last / p.price.last : 1;
  return { top: p.price.top * k, bottom: p.price.bottom * k };
}
