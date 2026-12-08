// Retração de Fibonacci (ferramenta "fib" da barra de desenhos, em drawings.js): níveis e pintura.
// Como no TradingView: o 1º ponto é o início do movimento (nível 1) e o 2º é o fim dele (nível 0).

export const FIB_LEVELS = [
  { level: 0, rgb: "154, 163, 184" },
  { level: 0.236, rgb: "242, 54, 69" },
  { level: 0.382, rgb: "255, 152, 0" },
  { level: 0.5, rgb: "76, 175, 80" },
  { level: 0.618, rgb: "0, 188, 160" },
  { level: 0.786, rgb: "0, 188, 212" },
  { level: 1, rgb: "154, 163, 184" },
];

const LABEL_PRIORITY = [0, 1, 0.618, 0.5, 0.382, 0.786, 0.236];
const LABEL_GAP = 13; // px: níveis mais próximos que isso não cabem com as duas etiquetas

/** Preço de cada nível entre o início e o fim do movimento (proporção do preço, em qualquer escala do gráfico) */
export const fibPrices = (start, end) => FIB_LEVELS.map(({ level }) => end + (start - end) * level);

/** Índices dos níveis que ganham etiqueta, dado o y (px) de cada um: no aperto, ficam os mais importantes */
export function fibLabels(ys) {
  const shown = [];
  for (const level of LABEL_PRIORITY) {
    const i = FIB_LEVELS.findIndex((l) => l.level === level);
    if (shown.every((k) => Math.abs(ys[k] - ys[i]) >= LABEL_GAP)) shown.push(i);
  }
  return shown.sort((a, b) => a - b);
}

/**
 * Desenha os níveis. scope = parâmetro de useBitmapCoordinateSpace; a, b = início e fim do movimento e
 * ys = y de cada nível, em px de mídia; texts = preço formatado de cada nível.
 */
export function paintFib(scope, a, b, ys, texts) {
  const { context: ctx, bitmapSize, horizontalPixelRatio: hr, verticalPixelRatio: vr } = scope;
  const left = Math.min(a.x, b.x) * hr;
  const right = Math.max(a.x, b.x) * hr;

  // faixa entre cada nível e o anterior
  for (let i = 1; i < ys.length; i++) {
    ctx.fillStyle = `rgba(${FIB_LEVELS[i].rgb}, 0.1)`;
    ctx.fillRect(left, Math.min(ys[i - 1], ys[i]) * vr, right - left, Math.abs(ys[i] - ys[i - 1]) * vr);
  }
  ctx.lineWidth = 1.5 * vr;
  ys.forEach((y, i) => {
    ctx.strokeStyle = `rgb(${FIB_LEVELS[i].rgb})`;
    ctx.beginPath();
    ctx.moveTo(left, y * vr);
    ctx.lineTo(right, y * vr);
    ctx.stroke();
  });

  // movimento medido (início → fim)
  ctx.strokeStyle = `rgb(${FIB_LEVELS[0].rgb})`;
  ctx.lineWidth = hr;
  ctx.setLineDash([6 * hr, 4 * hr]);
  ctx.beginPath();
  ctx.moveTo(a.x * hr, a.y * vr);
  ctx.lineTo(b.x * hr, b.y * vr);
  ctx.stroke();
  ctx.setLineDash([]);

  // etiquetas à esquerda das linhas; sem espaço ali, ficam dentro do desenho, logo acima da linha
  if (right < 0 || left > bitmapSize.width) return;
  ctx.font = `600 ${Math.round(11 * vr)}px Manrope, sans-serif`;
  ctx.textAlign = "left";
  const labels = fibLabels(ys).map((i) => ({ i, text: `${String(FIB_LEVELS[i].level).replace(".", ",")} (${texts[i]})` }));
  const gap = 8 * hr;
  const widest = Math.max(...labels.map((l) => ctx.measureText(l.text).width));
  const outside = left - gap - widest >= 0;
  ctx.textBaseline = outside ? "middle" : "bottom";
  for (const { i, text } of labels) {
    const x = outside ? left - gap - ctx.measureText(text).width : Math.max(left, 0) + gap;
    ctx.fillStyle = `rgb(${FIB_LEVELS[i].rgb})`;
    ctx.fillText(text, x, ys[i] * vr - (outside ? 0 : 2 * vr));
  }
}
