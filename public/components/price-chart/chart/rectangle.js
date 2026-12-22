// Retângulo (ferramenta "rect" da barra de desenhos, em drawings.js): configurações e pintura.
// Os 2 pontos são cantos opostos; as extensões levam o retângulo até a borda esquerda/direita do gráfico.
// O texto opcional fica dentro do retângulo (na parte visível dele), alinhado na horizontal e na vertical.
import { fibSpan } from "./fibonacci.js";
import { HLINE_FONT_SIZES, HLINE_TEXT_MAX, cleanText } from "./horizontalLine.js";

const BLUE = "#2962ff";

/** Estilo Padrão (o visual de antes das configurações: borda azul de 2 px e fundo azul a 15%) */
export const RECT_DEFAULT = {
  border: true,
  color: BLUE,
  width: 2,
  lineStyle: "solid",
  fill: true,
  fillColor: BLUE,
  fillOpacity: 0.15,
  midline: false,
  midlineColor: BLUE,
  extendLeft: false,
  extendRight: false,
  text: "",
  textColor: "#ffffff",
  fontSize: 12,
  textAlign: "center",
  textVAlign: "middle",
};

export const RECT_WIDTHS = [1, 2, 3, 4];
export const RECT_FONT_SIZES = HLINE_FONT_SIZES;
export const RECT_TEXT_MAX = HLINE_TEXT_MAX;
const ALIGNS = ["left", "center", "right"];
const VALIGNS = ["top", "middle", "bottom"];
const PAD = 6; // px entre o texto e a borda do retângulo
const DASH = { solid: [], dashed: [6, 4], dotted: [2, 3] };

const isHex = (c) => /^#[0-9a-f]{6}$/i.test(c);

/** Estilo completo e válido a partir de um salvo ou importado (o que faltar ou for inválido vem do Padrão) */
export function normalizeRectStyle(raw) {
  const s = raw && typeof raw === "object" ? raw : {};
  const d = RECT_DEFAULT;
  const bool = (k) => (typeof s[k] === "boolean" ? s[k] : d[k]);
  const color = (k) => (isHex(s[k]) ? s[k] : d[k]);
  const opacity = Number(s.fillOpacity ?? d.fillOpacity);
  const pick = (k, list) => (list.includes(s[k]) ? s[k] : d[k]);
  return {
    border: bool("border"),
    color: color("color"),
    width: RECT_WIDTHS.includes(Number(s.width)) ? Number(s.width) : d.width,
    lineStyle: Object.hasOwn(DASH, s.lineStyle) ? s.lineStyle : d.lineStyle,
    fill: bool("fill"),
    fillColor: color("fillColor"),
    fillOpacity: Number.isFinite(opacity) ? Math.min(1, Math.max(0.05, opacity)) : d.fillOpacity,
    midline: bool("midline"),
    midlineColor: color("midlineColor"),
    extendLeft: bool("extendLeft"),
    extendRight: bool("extendRight"),
    text: Object.hasOwn(s, "text") ? cleanText(s.text) : d.text,
    textColor: color("textColor"),
    fontSize: RECT_FONT_SIZES.includes(Number(s.fontSize)) ? Number(s.fontSize) : d.fontSize,
    textAlign: pick("textAlign", ALIGNS),
    textVAlign: pick("textVAlign", VALIGNS),
  };
}

/**
 * Onde fica o texto, em px de mídia: { x, y, align, baseline } para o fillText (null sem texto).
 * shape = de rectShape; o texto fica na parte do retângulo que aparece no gráfico (0 a paneWidth).
 */
export function rectTextPlace(shape, paneWidth, style) {
  if (!style.text.trim()) return null;
  const left = Math.max(shape.span[0], 0);
  const right = Math.min(shape.span[1], paneWidth);
  const x = { left: left + PAD, center: (left + right) / 2, right: right - PAD }[style.textAlign];
  const y = { top: shape.top + PAD, middle: (shape.top + shape.bottom) / 2, bottom: shape.bottom - PAD }[style.textVAlign];
  return { x, y, align: style.textAlign, baseline: style.textVAlign };
}

/**
 * Forma em px: a, b = cantos opostos. Devolve { span, top, bottom, segs, poly }: as arestas de cima e de
 * baixo vão de span[0] a span[1]; a aresta de um lado estendido não é desenhada (some na borda).
 */
export function rectShape(a, b, paneWidth, style) {
  const span = fibSpan(a, b, paneWidth, style);
  const [left, right] = span;
  const top = Math.min(a.y, b.y);
  const bottom = Math.max(a.y, b.y);
  const segs = [
    [{ x: left, y: top }, { x: right, y: top }],
    [{ x: left, y: bottom }, { x: right, y: bottom }],
  ];
  if (!style.extendLeft) segs.push([{ x: left, y: top }, { x: left, y: bottom }]);
  if (!style.extendRight) segs.push([{ x: right, y: top }, { x: right, y: bottom }]);
  const poly = [{ x: left, y: top }, { x: right, y: top }, { x: right, y: bottom }, { x: left, y: bottom }];
  return { span, top, bottom, segs, poly };
}

const rgba = (hex, opacity) => `rgba(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(", ")}, ${opacity})`;

/** Desenha. scope = parâmetro de useBitmapCoordinateSpace; shape = de rectShape (px de mídia) */
export function paintRect(scope, shape, style, paneWidth) {
  const { context: ctx, horizontalPixelRatio: hr, verticalPixelRatio: vr } = scope;
  const [left, right] = shape.span.map((x) => x * hr);
  const [top, bottom] = [shape.top * vr, shape.bottom * vr];
  if (style.fill) {
    ctx.fillStyle = rgba(style.fillColor, style.fillOpacity);
    ctx.fillRect(left, top, right - left, bottom - top);
  }
  if (style.midline) {
    const mid = (top + bottom) / 2;
    ctx.strokeStyle = style.midlineColor;
    ctx.lineWidth = hr;
    ctx.setLineDash([6 * hr, 4 * hr]);
    ctx.beginPath();
    ctx.moveTo(left, mid);
    ctx.lineTo(right, mid);
    ctx.stroke();
  }
  if (style.border) {
    ctx.strokeStyle = style.color;
    ctx.lineWidth = style.width * hr;
    ctx.setLineDash(DASH[style.lineStyle].map((n) => n * hr));
    ctx.beginPath();
    for (const [p, q] of shape.segs) {
      ctx.moveTo(p.x * hr, p.y * vr);
      ctx.lineTo(q.x * hr, q.y * vr);
    }
    ctx.stroke();
  }
  ctx.setLineDash([]);

  const place = rectTextPlace(shape, paneWidth, style);
  if (!place) return;
  ctx.font = `600 ${Math.round(style.fontSize * vr)}px Manrope, sans-serif`;
  ctx.fillStyle = style.textColor;
  ctx.textAlign = place.align;
  ctx.textBaseline = place.baseline;
  ctx.fillText(style.text, place.x * hr, place.y * vr);
}
