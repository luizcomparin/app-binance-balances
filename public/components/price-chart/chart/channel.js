// Canal paralelo (ferramenta "channel" da barra de desenhos, em drawings.js): configurações e pintura.
// Duas linhas (a base, pelos 2 pontos, e a paralela, deslocada por dp), o fundo entre elas e a linha do meio.
// As extensões prolongam as três linhas e o fundo além do lado esquerdo e/ou direito, até sair do gráfico.
import { trendSegment } from "./trendLine.js";

const BLUE = "#2962ff";

/** Estilo Padrão (o visual de antes das configurações: azul, 2 px, fundo a 15% e linha do meio tracejada) */
export const CHANNEL_DEFAULT = {
  lines: true,
  color: BLUE,
  width: 2,
  lineStyle: "solid",
  fill: true,
  fillColor: BLUE,
  fillOpacity: 0.15,
  midline: true,
  midlineColor: BLUE,
  extendLeft: false,
  extendRight: false,
};

export const CHANNEL_WIDTHS = [1, 2, 3, 4];
const DASH = { solid: [], dashed: [6, 4], dotted: [2, 3] };

const isHex = (c) => /^#[0-9a-f]{6}$/i.test(c);

/** Estilo completo e válido a partir de um salvo ou importado (o que faltar ou for inválido vem do Padrão) */
export function normalizeChannelStyle(raw) {
  const s = raw && typeof raw === "object" ? raw : {};
  const d = CHANNEL_DEFAULT;
  const bool = (k) => (typeof s[k] === "boolean" ? s[k] : d[k]);
  const color = (k) => (isHex(s[k]) ? s[k] : d[k]);
  const opacity = Number(s.fillOpacity ?? d.fillOpacity);
  return {
    lines: bool("lines"),
    color: color("color"),
    width: CHANNEL_WIDTHS.includes(Number(s.width)) ? Number(s.width) : d.width,
    lineStyle: Object.hasOwn(DASH, s.lineStyle) ? s.lineStyle : d.lineStyle,
    fill: bool("fill"),
    fillColor: color("fillColor"),
    fillOpacity: Number.isFinite(opacity) ? Math.min(1, Math.max(0.05, opacity)) : d.fillOpacity,
    midline: bool("midline"),
    midlineColor: color("midlineColor"),
    extendLeft: bool("extendLeft"),
    extendRight: bool("extendRight"),
  };
}

/**
 * Forma em px: a, b = pontos da base; a2, b2 = os mesmos instantes na paralela. reach: quanto prolongar com as
 * extensões (basta passar da borda). Devolve { segs: [base, paralela], poly, mid }, cada linha da esquerda p/ a direita.
 */
export function channelShape(a, b, a2, b2, reach, style) {
  const base = trendSegment(a, b, reach, style);
  const par = trendSegment(a2, b2, reach, style);
  const mid = base.map((p, i) => ({ x: (p.x + par[i].x) / 2, y: (p.y + par[i].y) / 2 }));
  return { segs: [base, par], poly: [base[0], base[1], par[1], par[0]], mid };
}

const rgba = (hex, opacity) => `rgba(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(", ")}, ${opacity})`;

/** Desenha. scope = parâmetro de useBitmapCoordinateSpace; shape = de channelShape (px de mídia) */
export function paintChannel(scope, shape, style) {
  const { context: ctx, horizontalPixelRatio: hr, verticalPixelRatio: vr } = scope;
  const P = (p) => [p.x * hr, p.y * vr];
  if (style.fill) {
    ctx.fillStyle = rgba(style.fillColor, style.fillOpacity);
    ctx.beginPath();
    shape.poly.forEach((p, i) => (i ? ctx.lineTo(...P(p)) : ctx.moveTo(...P(p))));
    ctx.closePath();
    ctx.fill();
  }
  if (style.midline) {
    ctx.strokeStyle = style.midlineColor;
    ctx.lineWidth = hr;
    ctx.setLineDash([6 * hr, 4 * hr]);
    ctx.beginPath();
    ctx.moveTo(...P(shape.mid[0]));
    ctx.lineTo(...P(shape.mid[1]));
    ctx.stroke();
  }
  if (style.lines) {
    ctx.strokeStyle = style.color;
    ctx.lineWidth = style.width * hr;
    ctx.setLineDash(DASH[style.lineStyle].map((n) => n * hr));
    ctx.beginPath();
    for (const [p, q] of shape.segs) {
      ctx.moveTo(...P(p));
      ctx.lineTo(...P(q));
    }
    ctx.stroke();
  }
  ctx.setLineDash([]);
}
