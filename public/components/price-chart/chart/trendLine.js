// Linha de tendência e raio (ferramentas "trend" e "ray" da barra de desenhos, em drawings.js): configurações e pintura.
// As extensões da linha prolongam a reta além do ponto da esquerda e/ou da direita, até bem além da borda (o canvas
// corta). O raio já sai do 1º ponto e passa pelo 2º até a borda, então só tem cor, espessura e traço.
// snapAngle: o Shift ao traçar a linha ou o raio trava a direção no eixo x, no eixo y ou numa diagonal de 45°.

/** Estilo Padrão (o visual de antes das configurações: azul, 2 px, contínua, sem extensões) */
export const TREND_DEFAULT = {
  color: "#2962ff",
  width: 2,
  lineStyle: "solid",
  extendLeft: false,
  extendRight: false,
};

export const TREND_WIDTHS = [1, 2, 3, 4];
const DASH = { solid: [], dashed: [6, 4], dotted: [2, 3] };

const isHex = (c) => /^#[0-9a-f]{6}$/i.test(c);

/** Estilo completo e válido a partir de um salvo ou importado (o que faltar ou for inválido vem do Padrão) */
export function normalizeTrendStyle(raw) {
  const s = raw && typeof raw === "object" ? raw : {};
  const d = TREND_DEFAULT;
  const bool = (k) => (typeof s[k] === "boolean" ? s[k] : d[k]);
  return {
    color: isHex(s.color) ? s.color : d.color,
    width: TREND_WIDTHS.includes(Number(s.width)) ? Number(s.width) : d.width,
    lineStyle: Object.hasOwn(DASH, s.lineStyle) ? s.lineStyle : d.lineStyle,
    extendLeft: bool("extendLeft"),
    extendRight: bool("extendRight"),
  };
}

/** Estilo Padrão do raio (o visual de antes das configurações: azul, 2 px, contínuo) */
export const RAY_DEFAULT = { color: TREND_DEFAULT.color, width: TREND_DEFAULT.width, lineStyle: TREND_DEFAULT.lineStyle };

/** Estilo completo e válido do raio (mesmas regras da linha, sem as extensões) */
export function normalizeRayStyle(raw) {
  const { color, width, lineStyle } = normalizeTrendStyle(raw);
  return { color, width, lineStyle };
}

/**
 * Segmento em px entre a e b, prolongado pelas extensões (esquerda = além do ponto de menor x).
 * reach: quanto prolongar, em px (basta passar da borda do gráfico). Pontos iguais: sem extensão.
 */
export function trendSegment(a, b, reach, style) {
  const [p, q] = a.x <= b.x ? [a, b] : [b, a];
  const dx = q.x - p.x;
  const dy = q.y - p.y;
  const len = Math.hypot(dx, dy);
  if (!len) return [a, b];
  const k = reach / len;
  return [
    style.extendLeft ? { x: p.x - dx * k, y: p.y - dy * k } : p,
    style.extendRight ? { x: q.x + dx * k, y: q.y + dy * k } : q,
  ];
}

// as 8 direções do Shift (horizontal, vertical e diagonais de 45°), em px de tela
const SNAP_DIRS = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]].map(([x, y]) => {
  const len = Math.hypot(x, y);
  return [x / len, y / len];
});

/**
 * Shift ao traçar a linha: leva b para a direção mais próxima entre as 8 (eixo x, eixo y e diagonais de 45°)
 * a partir de a, projetando o mouse nela. Devolve { x, y, dir }, dir = "h" | "v" | "d". Pontos iguais: b, "h".
 */
export function snapAngle(a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (!dx && !dy) return { x: b.x, y: b.y, dir: "h" };
  const k = ((Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) % 8) + 8) % 8;
  const [ux, uy] = SNAP_DIRS[k];
  const len = Math.max(0, dx * ux + dy * uy);
  return { x: a.x + len * ux, y: a.y + len * uy, dir: k % 4 === 0 ? "h" : k % 4 === 2 ? "v" : "d" };
}

/** Desenha. scope = parâmetro de useBitmapCoordinateSpace; seg = de trendSegment (px de mídia) */
export function paintTrend(scope, [p, q], style) {
  const { context: ctx, horizontalPixelRatio: hr, verticalPixelRatio: vr } = scope;
  ctx.strokeStyle = style.color;
  ctx.lineWidth = style.width * hr;
  ctx.setLineDash(DASH[style.lineStyle].map((n) => n * hr));
  ctx.beginPath();
  ctx.moveTo(p.x * hr, p.y * vr);
  ctx.lineTo(q.x * hr, q.y * vr);
  ctx.stroke();
  ctx.setLineDash([]);
}
