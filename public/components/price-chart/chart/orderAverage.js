// Preço médio das ordens executadas (ferramenta "orderavg" da barra de desenhos, em drawings.js): dois cliques marcam
// o período (em qualquer ordem) e o desenho mostra, nas velas inteiras desse período, uma linha no preço médio das
// compras e outra no das vendas (média ponderada pela quantidade), cada uma com a etiqueta do valor.
//
// Pontos salvos (2): as duas pontas do período ({ ms, price }; o preço só posiciona as bolinhas).
// O período vai da abertura da vela mais antiga ao fechamento da mais recente (fim exclusivo).

import { formatPct } from "../../../core/format.js";

/** Estilo Padrão (cores das bolinhas de compra e venda do gráfico) */
export const ORDER_AVG_DEFAULT = {
  showBuys: true,
  buyColor: "#52ffa8",
  showSells: true,
  sellColor: "#ff7272",
  width: 2,
  lineStyle: "solid",
  showPrice: true,
  showDiff: true,
  showCount: true,
  showTotal: true,
  buyLabelPos: "auto",
  sellLabelPos: "auto",
  fontSize: 12,
  fill: true,
  fillColor: "#2962ff",
  fillOpacity: 0.08,
};

export const ORDER_AVG_WIDTHS = [1, 2, 3, 4];
export const ORDER_AVG_FONT_SIZES = [10, 11, 12, 14, 16];
// posição da etiqueta de cada média: automática, acima/abaixo da linha (centralizada no período) ou ao lado do período
export const ORDER_AVG_LABEL_POSITIONS = [
  ["auto", "Automática"],
  ["above", "Acima da linha"],
  ["below", "Abaixo da linha"],
  ["right", "À direita do período"],
  ["left", "À esquerda do período"],
];
const LABEL_POSITIONS = ORDER_AVG_LABEL_POSITIONS.map(([k]) => k);
const DASH = { solid: [], dashed: [6, 4], dotted: [2, 3] };
const PAD = 6; // px entre a etiqueta e a ponta do período
const GAP = 3; // px entre a etiqueta e a linha
const BOX_PAD = 4; // px de folga do fundo da etiqueta em volta do texto
const BOX_FILL = "rgba(11, 16, 36, 0.85)";

/** Aviso de período sem nenhuma média para mostrar, conforme os lados ligados (null = os dois desligados) */
export function orderAvgEmptyText(style) {
  if (style.showBuys && style.showSells) return "Sem ordens executadas no período";
  if (style.showBuys) return "Sem compras executadas no período";
  if (style.showSells) return "Sem vendas executadas no período";
  return null;
}

const isHex = (c) => /^#[0-9a-f]{6}$/i.test(c);
const rgba = (hex, opacity) => `rgba(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(", ")}, ${opacity})`;

/** Estilo completo e válido a partir de um salvo ou importado (o que faltar ou for inválido vem do Padrão) */
export function normalizeOrderAvgStyle(raw) {
  const s = raw && typeof raw === "object" ? raw : {};
  const d = ORDER_AVG_DEFAULT;
  const color = (k) => (isHex(s[k]) ? s[k] : d[k]);
  const bool = (k) => (typeof s[k] === "boolean" ? s[k] : d[k]);
  const opacity = Number(s.fillOpacity);
  return {
    showBuys: bool("showBuys"),
    buyColor: color("buyColor"),
    showSells: bool("showSells"),
    sellColor: color("sellColor"),
    width: ORDER_AVG_WIDTHS.includes(Number(s.width)) ? Number(s.width) : d.width,
    lineStyle: Object.hasOwn(DASH, s.lineStyle) ? s.lineStyle : d.lineStyle,
    showPrice: bool("showPrice"),
    showDiff: bool("showDiff"),
    showCount: bool("showCount"),
    showTotal: bool("showTotal"),
    buyLabelPos: LABEL_POSITIONS.includes(s.buyLabelPos) ? s.buyLabelPos : d.buyLabelPos,
    sellLabelPos: LABEL_POSITIONS.includes(s.sellLabelPos) ? s.sellLabelPos : d.sellLabelPos,
    fontSize: ORDER_AVG_FONT_SIZES.includes(Number(s.fontSize)) ? Number(s.fontSize) : d.fontSize,
    fill: bool("fill"),
    fillColor: color("fillColor"),
    fillOpacity: s.fillOpacity !== null && s.fillOpacity !== "" && Number.isFinite(opacity) ? Math.min(1, Math.max(0, opacity)) : d.fillOpacity,
  };
}

/**
 * Preço médio das compras e das vendas com horário em [fromMs, toMs).
 * orders = [{ time, side: "BUY" | "SELL", qty, price (na cotação do gráfico) }].
 * Devolve { buy, sell }, cada um { avg, count, qty, total } ou null (sem ordens daquele lado).
 */
export function orderAverages(orders, fromMs, toMs) {
  const acc = { BUY: { count: 0, qty: 0, total: 0 }, SELL: { count: 0, qty: 0, total: 0 } };
  for (const o of orders || []) {
    const side = acc[o?.side];
    if (!side || !(o.time >= fromMs && o.time < toMs) || !(o.qty > 0) || !(o.price > 0)) continue;
    side.count++;
    side.qty += o.qty;
    side.total += o.qty * o.price;
  }
  const result = (a) => (a.count ? { avg: a.total / a.qty, count: a.count, qty: a.qty, total: a.total } : null);
  return { buy: result(acc.BUY), sell: result(acc.SELL) };
}

/** Diferença da média das vendas sobre a das compras, em % (positiva = vendeu mais caro); null sem um dos lados */
export const orderAvgDiffPct = (buy, sell) => (buy && sell ? (sell.avg / buy.avg - 1) * 100 : null);

// valor total legível, com 2 casas: "356,12"
export const formatTotal = (v) => v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * Texto da etiqueta de um lado: "Média compras: 61.234,5 · 4 ordens · 356,12 USDT" (valor total das ordens).
 * Nas vendas, com diffPct (orderAvgDiffPct), termina com a diferença: "Média vendas: 62.000 · … · +1,25%".
 * format(preço) = formato do eixo; quote = moeda de cotação do gráfico (USDT; BRL no USDT/BRL; vazio = sem a moeda)
 */
export function orderAvgText(side, stat, style, format, quote = "", diffPct = null) {
  const parts = [`Média ${side === "BUY" ? "compras" : "vendas"}: ${format(stat.avg)}`];
  if (style.showCount) parts.push(`${stat.count} ${stat.count === 1 ? "ordem" : "ordens"}`);
  if (style.showTotal) parts.push(`${formatTotal(stat.total)}${quote ? ` ${quote}` : ""}`);
  if (side === "SELL" && style.showDiff && diffPct !== null) parts.push(`${formatPct(diffPct)}`);
  return parts.join(" · ");
}

/**
 * Ponta do período (linha vertical em x1 ou x2, x1 <= x2) a até `tol` px de x: "start", "end" ou null.
 * Com as duas ao alcance (período estreito), a mais próxima.
 */
export function orderAvgEdgeAt(x, x1, x2, tol) {
  const [d1, d2] = [Math.abs(x - x1), Math.abs(x - x2)];
  if (Math.min(d1, d2) > tol) return null;
  return d1 < d2 ? "start" : "end";
}

/**
 * Vela da ponta arrastada pela borda, com o mouse na posição lógica `logical` e a outra ponta na vela `other`.
 * A borda fica meia vela para fora da vela da ponta: descontar isso evita que o período pule uma vela ao pegá-la.
 * Pode passar para o outro lado da outra ponta (o período inverte).
 */
export const orderAvgEdgeIndex = (logical, other) =>
  logical >= other ? Math.max(other, Math.round(logical - 0.5)) : Math.min(other, Math.round(logical + 0.5));

/** Largura estimada do texto (sem canvas à mão): 0,6 × o tamanho da fonte por caractere */
export const textWidth = (text, fontSize) => text.length * fontSize * 0.6;

/**
 * Onde fica a etiqueta de uma linha que vai de x1 a x2 (x1 <= x2) na altura y, em px de mídia.
 * pos = posição escolhida (ORDER_AVG_LABEL_POSITIONS):
 *   "auto": cabe dentro do período = centralizada, acima da linha (above) ou abaixo; não cabe = ao lado, à direita da
 *   ponta do fim ou, sem espaço ali, à esquerda do início; sem espaço nos dois lados, centralizada mesmo assim;
 *   "above"/"below": centralizada no período, acima/abaixo da linha, mesmo sem caber (o canvas corta);
 *   "right"/"left": ao lado do período, depois da ponta do fim / antes da do início, na altura da linha.
 * Devolve { x, y, align, baseline, box } (box = polígono do fundo).
 */
export function orderAvgLabelPlace(x1, x2, y, w, paneWidth, above, fontSize, lineWidth = 2, pos = "auto") {
  let x;
  let align;
  const center = [(x1 + x2) / 2, "center"];
  const right = [x2 + PAD, "left"];
  const left = [x1 - PAD, "right"];
  if (pos === "above" || pos === "below") [x, align] = center;
  else if (pos === "right") [x, align] = right;
  else if (pos === "left") [x, align] = left;
  else if (x2 - x1 >= w + 2 * PAD) [x, align] = center;
  else if (x2 + PAD + w <= paneWidth) [x, align] = right;
  else if (x1 - PAD - w >= 0) [x, align] = left;
  else [x, align] = center;
  if (pos === "above" || pos === "below") above = pos === "above";
  // ao lado do período a etiqueta fica centrada na altura da linha (não há linha embaixo dela)
  const beside = align !== "center";
  const off = lineWidth / 2 + GAP + BOX_PAD;
  const ty = beside ? y : above ? y - off : y + off;
  const baseline = beside ? "middle" : above ? "bottom" : "top";
  const boxLeft = { left: x, center: x - w / 2, right: x - w }[align];
  const top = { middle: ty - fontSize / 2, bottom: ty - fontSize, top: ty }[baseline];
  const [l, r, t, b] = [boxLeft - BOX_PAD, boxLeft + w + BOX_PAD, top - BOX_PAD, top + fontSize + BOX_PAD];
  return { x, y: ty, align, baseline, box: [{ x: l, y: t }, { x: r, y: t }, { x: r, y: b }, { x: l, y: b }] };
}

/**
 * Desenha. scope = parâmetro de useBitmapCoordinateSpace; g (px de mídia) =
 * { x1, x2, height, lines: [{ y, color }], labels: [{ text, color, place }] }
 */
export function paintOrderAvg(scope, g, style) {
  const { context: ctx, horizontalPixelRatio: hr, verticalPixelRatio: vr } = scope;
  const [x1, x2] = [g.x1 * hr, g.x2 * hr];

  // período: fundo e as duas pontas (tracejadas)
  if (style.fill) {
    ctx.fillStyle = rgba(style.fillColor, style.fillOpacity);
    ctx.fillRect(x1, 0, x2 - x1, g.height * vr);
  }
  ctx.strokeStyle = rgba(style.fillColor, 0.6);
  ctx.lineWidth = Math.max(1, hr);
  ctx.setLineDash([4 * hr, 4 * hr]);
  ctx.beginPath();
  for (const x of [x1, x2]) {
    ctx.moveTo(Math.round(x) + 0.5, 0);
    ctx.lineTo(Math.round(x) + 0.5, g.height * vr);
  }
  ctx.stroke();

  // linhas dos preços médios, só dentro do período
  ctx.lineWidth = style.width * vr;
  ctx.setLineDash(DASH[style.lineStyle].map((n) => n * hr));
  for (const line of g.lines) {
    ctx.strokeStyle = line.color;
    ctx.beginPath();
    ctx.moveTo(x1, line.y * vr);
    ctx.lineTo(x2, line.y * vr);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // etiquetas com fundo escuro, para ler sobre as velas
  ctx.font = `600 ${Math.round(style.fontSize * vr)}px Manrope, sans-serif`;
  for (const { text, color, place } of g.labels) {
    // fundo pela largura medida do texto (a estimada só decide o lugar e a área do clique)
    const [a, , c] = place.box;
    const w = ctx.measureText(text).width;
    const left = { left: place.x * hr, center: place.x * hr - w / 2, right: place.x * hr - w }[place.align];
    ctx.fillStyle = BOX_FILL;
    ctx.fillRect(left - BOX_PAD * hr, a.y * vr, w + 2 * BOX_PAD * hr, (c.y - a.y) * vr);
    ctx.fillStyle = color;
    ctx.textAlign = place.align;
    ctx.textBaseline = place.baseline;
    ctx.fillText(text, place.x * hr, place.y * vr);
  }
}
