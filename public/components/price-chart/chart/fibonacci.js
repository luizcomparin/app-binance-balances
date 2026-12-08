// Retração de Fibonacci (ferramenta "fib" da barra de desenhos, em drawings.js): configurações, níveis e pintura.
// Como no TradingView: o 1º ponto é o início do movimento (nível 1) e o 2º é o fim dele (nível 0).
// Níveis acima de 1 ou abaixo de 0 ficam fora do movimento e servem de projeção.

const GRAY = "#9aa3b8";
const level = (value, color, on = false) => ({ on, value, color });

/** Estilo Padrão. Todo valor e cor de nível é editável; os desligados são sugestões ou espaços livres. */
export const FIB_DEFAULT = {
  levels: [
    level(0, GRAY, true),
    level(0.236, "#f23645", true),
    level(0.382, "#ff9800", true),
    level(0.5, "#4caf50", true),
    level(0.618, "#00bca0", true),
    level(0.786, "#00bcd4", true),
    level(1, GRAY, true),
    level(1.272, "#ffb74d"),
    level(1.618, "#2962ff"),
    level(2.618, "#f23645"),
    level(3.618, "#9c27b0"),
    level(4.236, "#e91e63"),
    level(1.414, "#4caf50"),
    level(2, "#00bcd4"),
    level(-0.272, "#ffb74d"),
    level(-0.618, "#2962ff"),
  ],
  width: 1.5,
  lineStyle: "solid",
  trend: true,
  trendColor: GRAY,
  fill: true,
  fillOpacity: 0.1,
  extendLeft: false,
  extendRight: false,
  showLevel: true,
  showPrice: true,
  labelSide: "left",
  reverse: false,
};

export const FIB_WIDTHS = [1, 1.5, 2, 3];
const DASH = { solid: [], dashed: [6, 4], dotted: [2, 3] };
const MAX_LEVEL = 100; // limite (em módulo) do valor de um nível

const isHex = (c) => /^#[0-9a-f]{6}$/i.test(c);

/** "0,618" ou "0.618" → 0.618 (null se não for número) */
export function parseLevel(text) {
  const s = String(text ?? "").trim().replace(",", ".");
  const n = Number(s);
  return s && Number.isFinite(n) ? Math.min(MAX_LEVEL, Math.max(-MAX_LEVEL, Math.round(n * 10000) / 10000)) : null;
}
export const formatLevel = (value) => String(value).replace(".", ",");

/** Estilo completo e válido a partir de um salvo ou importado (o que faltar ou for inválido vem do Padrão) */
export function normalizeFibStyle(raw) {
  const s = raw && typeof raw === "object" ? raw : {};
  const d = FIB_DEFAULT;
  const bool = (k) => (typeof s[k] === "boolean" ? s[k] : d[k]);
  const opacity = Number(s.fillOpacity ?? d.fillOpacity);
  return {
    levels: d.levels.map((def, i) => {
      const l = s.levels?.[i];
      return {
        on: typeof l?.on === "boolean" ? l.on : def.on,
        value: parseLevel(l?.value) ?? def.value,
        color: isHex(l?.color) ? l.color : def.color,
      };
    }),
    width: FIB_WIDTHS.includes(Number(s.width)) ? Number(s.width) : d.width,
    lineStyle: Object.hasOwn(DASH, s.lineStyle) ? s.lineStyle : d.lineStyle,
    trend: bool("trend"),
    trendColor: isHex(s.trendColor) ? s.trendColor : d.trendColor,
    fill: bool("fill"),
    fillOpacity: Number.isFinite(opacity) ? Math.min(1, Math.max(0.05, opacity)) : d.fillOpacity,
    extendLeft: bool("extendLeft"),
    extendRight: bool("extendRight"),
    showLevel: bool("showLevel"),
    showPrice: bool("showPrice"),
    labelSide: s.labelSide === "right" ? "right" : "left",
    reverse: bool("reverse"),
  };
}

/**
 * Níveis ligados, em ordem, com o preço de cada um: [{ value, color, price }]. É proporção do preço, em
 * qualquer escala do gráfico. Projeção que daria preço zero ou negativo fica de fora (só aquele nível).
 */
export function fibRows(start, end, style = FIB_DEFAULT) {
  const [one, zero] = style.reverse ? [end, start] : [start, end];
  return style.levels
    .filter((l) => l.on)
    .map(({ value, color }) => ({ value, color, price: zero + (one - zero) * value }))
    .filter((r) => r.price > 0)
    .sort((a, b) => a.value - b.value);
}

const LABEL_PRIORITY = [0, 1, 0.618, 0.5, 0.382, 0.786, 0.236];
const LABEL_GAP = 13; // px: níveis mais próximos que isso não cabem com as duas etiquetas

/** Níveis (rows com y em px) que ganham etiqueta: no aperto, ficam os mais importantes */
export function fibLabels(rows) {
  const rank = (r) => (LABEL_PRIORITY.includes(r.value) ? LABEL_PRIORITY.indexOf(r.value) : LABEL_PRIORITY.length);
  const shown = [];
  for (const r of [...rows].sort((a, b) => rank(a) - rank(b))) {
    if (shown.every((k) => Math.abs(k.y - r.y) >= LABEL_GAP)) shown.push(r);
  }
  return rows.filter((r) => shown.includes(r));
}

/** Começo e fim (px) das linhas dos níveis, com as extensões até as bordas do gráfico */
export function fibSpan(a, b, paneWidth, style) {
  const left = Math.min(a.x, b.x);
  const right = Math.max(a.x, b.x);
  return [style.extendLeft ? Math.min(left, 0) : left, style.extendRight ? Math.max(right, paneWidth) : right];
}

const rgba = (hex, opacity) => `rgba(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(", ")}, ${opacity})`;

/**
 * Desenha os níveis. scope = parâmetro de useBitmapCoordinateSpace; a, b = início e fim do movimento,
 * span = de fibSpan, rows = de fibRows com y e text (preço formatado); tudo em px de mídia.
 */
export function paintFib(scope, a, b, span, rows, style) {
  const { context: ctx, bitmapSize, horizontalPixelRatio: hr, verticalPixelRatio: vr } = scope;
  const [left, right] = span.map((x) => x * hr);

  // faixa entre cada nível e o anterior
  if (style.fill) {
    for (let i = 1; i < rows.length; i++) {
      const [y1, y2] = [rows[i - 1].y * vr, rows[i].y * vr];
      ctx.fillStyle = rgba(rows[i].color, style.fillOpacity);
      ctx.fillRect(left, Math.min(y1, y2), right - left, Math.abs(y2 - y1));
    }
  }
  ctx.lineWidth = style.width * vr;
  ctx.setLineDash(DASH[style.lineStyle].map((n) => n * hr));
  for (const r of rows) {
    ctx.strokeStyle = r.color;
    ctx.beginPath();
    ctx.moveTo(left, r.y * vr);
    ctx.lineTo(right, r.y * vr);
    ctx.stroke();
  }

  // movimento medido (início → fim)
  if (style.trend) {
    ctx.strokeStyle = style.trendColor;
    ctx.lineWidth = hr;
    ctx.setLineDash([6 * hr, 4 * hr]);
    ctx.beginPath();
    ctx.moveTo(a.x * hr, a.y * vr);
    ctx.lineTo(b.x * hr, b.y * vr);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // etiquetas ao lado das linhas; sem espaço ali, ficam dentro do desenho, logo acima da linha
  if (!rows.length || (!style.showLevel && !style.showPrice) || right < 0 || left > bitmapSize.width) return;
  ctx.font = `600 ${Math.round(11 * vr)}px Manrope, sans-serif`;
  const labels = fibLabels(rows).map((r) => ({
    r,
    text: !style.showPrice ? formatLevel(r.value) : style.showLevel ? `${formatLevel(r.value)} (${r.text})` : r.text,
  }));
  const gap = 8 * hr;
  const widest = Math.max(...labels.map((l) => ctx.measureText(l.text).width));
  const onLeft = style.labelSide === "left";
  const outside = onLeft ? left - gap - widest >= 0 : right + gap + widest <= bitmapSize.width;
  let x;
  if (onLeft) x = outside ? left - gap : Math.max(left, 0) + gap;
  else x = outside ? right + gap : Math.min(right, bitmapSize.width) - gap;
  ctx.textAlign = onLeft === outside ? "right" : "left";
  ctx.textBaseline = outside ? "middle" : "bottom";
  for (const { r, text } of labels) {
    ctx.fillStyle = r.color;
    ctx.fillText(text, x, r.y * vr - (outside ? 0 : 2 * vr));
  }
}
