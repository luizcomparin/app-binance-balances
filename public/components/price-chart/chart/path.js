// Caminho (ferramenta "path" da barra de desenhos, em drawings.js): linha por quantos pontos se quiser, com seta no fim
// (e, se ligada, no início). Aqui ficam as configurações, a geometria da seta e a pintura.
import { TREND_DEFAULT, normalizeTrendStyle } from "./trendLine.js";

/** Estilo Padrão: azul, 2 px, contínuo, com a seta só no fim */
export const PATH_DEFAULT = {
  color: TREND_DEFAULT.color,
  width: TREND_DEFAULT.width,
  lineStyle: TREND_DEFAULT.lineStyle,
  arrowStart: false,
  arrowEnd: true,
};

/** Estilo completo e válido a partir de um salvo ou importado (linha com as mesmas regras da linha de tendência) */
export function normalizePathStyle(raw) {
  const { color, width, lineStyle } = normalizeTrendStyle(raw);
  const bool = (k) => (typeof raw?.[k] === "boolean" ? raw[k] : PATH_DEFAULT[k]);
  return { color, width, lineStyle, arrowStart: bool("arrowStart"), arrowEnd: bool("arrowEnd") };
}

const DASH = { solid: [], dashed: [6, 4], dotted: [2, 3] };
const ARROW_ANGLE = Math.PI / 6; // abertura de cada aba da seta em relação à linha
const arrowSize = (width) => 10 + 3 * width; // px

/** Trechos entre os pontos seguidos: [[a, b], [b, c], …] */
export const pathSegments = (points) => points.slice(1).map((p, i) => [points[i], p]);

/**
 * Seta na ponta final de `points` (px): [aba, ponta, aba]. A direção vem do último ponto diferente da ponta (pontos
 * repetidos no fim não contam); todos iguais = null.
 */
export function pathArrow(points, width) {
  const tip = points.at(-1);
  const from = points.findLast((p) => p.x !== tip.x || p.y !== tip.y);
  if (!from) return null;
  const back = Math.atan2(from.y - tip.y, from.x - tip.x);
  const size = arrowSize(width);
  const wing = (angle) => ({ x: tip.x + size * Math.cos(back + angle), y: tip.y + size * Math.sin(back + angle) });
  return [wing(-ARROW_ANGLE), { ...tip }, wing(ARROW_ANGLE)];
}

/** Desenha. scope = parâmetro de useBitmapCoordinateSpace; points em px de mídia */
export function paintPath(scope, points, style) {
  const { context: ctx, horizontalPixelRatio: hr, verticalPixelRatio: vr } = scope;
  const line = (pts) => {
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(p.x * hr, p.y * vr) : ctx.moveTo(p.x * hr, p.y * vr)));
    ctx.stroke();
  };
  ctx.save();
  ctx.strokeStyle = style.color;
  ctx.lineWidth = style.width * hr;
  ctx.lineJoin = "round";
  ctx.setLineDash(DASH[style.lineStyle].map((n) => n * hr));
  line(points);
  ctx.setLineDash([]); // as setas são sempre contínuas
  const arrows = [style.arrowEnd && pathArrow(points, style.width), style.arrowStart && pathArrow([...points].reverse(), style.width)];
  for (const arrow of arrows) if (arrow) line(arrow);
  ctx.restore();
}
