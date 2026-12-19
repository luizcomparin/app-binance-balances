// O que vai por cima das velas: preço médio, ordens abertas (linhas no eixo),
// suas ordens executadas (marcadores no preço exato) e o resumo das ordens fora da tela.
import { formatPrice, formatQty } from "../../../core/format.js";
import { toChartTime } from "./axis.js";

const LWC = window.LightweightCharts;

export const COLORS = {
  up: "#52ffa8",
  down: "#ff7272",
  line: "#4dd4ff",
  avg: "rgba(247, 147, 26, 0.95)",
  avgSell: "rgba(130, 160, 255, 0.95)",
  band: "rgba(155, 176, 214, 0.75)",
  projected: "rgba(196, 140, 255, 0.95)",
  projectedSell: "rgba(220, 228, 245, 0.95)",
  dca: "rgba(255, 214, 102, 0.95)",
  fixedAvg: "rgba(255, 128, 191, 0.95)",
  breakeven: "rgba(64, 224, 208, 0.95)",
  openBuy: "rgba(82, 255, 168, 0.6)",
  openSell: "rgba(255, 114, 114, 0.6)",
};

// Explicação dos preços médios (hover na etiqueta da linha e na legenda)
export const AVG_HELP = {
  avg: {
    title: "Preço médio dinâmico de compra",
    text: "Preço médio da posição que você tem hoje (o mesmo do P&L). Cada venda tira moedas pelo preço médio, sem mudá-lo; as compras seguintes entram só sobre o que sobrou, então pesam mais. Se a posição chega a zero, o cálculo recomeça.",
  },
  avgSell: {
    title: "Preço médio dinâmico de venda",
    text: "Preço médio das vendas da posição que você tem hoje (total recebido, já sem as taxas ÷ quantidade vendida). Cada venda pesa pela quantidade vendida; as compras não mudam esse valor. Se a posição chega a zero, o cálculo recomeça.",
  },
  fixedAvg: {
    title: "Preço médio fixo",
    text: "Média de todas as suas compras desta moeda (total gasto ÷ total comprado), ignorando as vendas. É ele que é comparado com a compra mensal fixa.",
  },
  breakeven: {
    title: "Preço de empate do ciclo",
    text: "Preço em que o resultado do ciclo atual (desde a compra que reabriu a posição zerada) fica em zero, já contando o que as vendas do ciclo trouxeram: (custo no preço médio dinâmico − realizado no ciclo) ÷ quantidade. Vendas com lucro deixam ele abaixo do preço médio; com prejuízo, acima.",
  },
};

// Etiqueta da linha de ordem aberta: "V 0,00033 · 49,30 USDT" (total na moeda de cotação do par).
// movedPrice = preço em que a linha está sendo arrastada (o total acompanha)
function openOrderTitle(prefix, it, movedPrice) {
  const quote = it.order.quoteAsset || "USDT";
  const total = movedPrice ? it.qty * movedPrice : Number(it.order.totalQuote) || it.qty * (Number(it.order.price) || Number(it.order.stopPrice) || 0);
  const totalText = ["USDT", "FDUSD", "USDC", "BRL"].includes(quote) ? total.toFixed(2).formatCurrency() : formatPrice(total);
  return `${prefix} ${formatQty(it.qty)} · ${totalText} ${quote}`;
}

/**
 * Recria as linhas de preço da série (remove as anteriores) e devolve as novas.
 * active = linha de ordem selecionada ou arrastada ({ id, price | null }, ver orderLines.js): mais forte e no preço do arraste
 * opts = { avg, avgSell, breakeven, projectedAvg, projectedSellAvg, fixedAvg, dcaAvg, openOrders, statBand }   hidden = { avg, avgSell, breakeven, openBuys, openSells }
 */
export function drawPriceLines(series, previousLines, { avg, avgSell, breakeven, projectedAvg, projectedSellAvg, fixedAvg, dcaAvg, openOrders, statBand }, hidden, active = null) {
  for (const line of previousLines) series.removePriceLine(line);
  const lines = [];
  const add = (o) => lines.push(series.createPriceLine({ axisLabelVisible: true, ...o }));

  // faixa estatística típica (±1σ) em N dias
  if (statBand) {
    const style = { color: COLORS.band, lineWidth: 1, lineStyle: LWC.LineStyle.SparseDotted };
    add({ ...style, price: statBand.high, title: `Faixa ${statBand.days}d (alta)` });
    add({ ...style, price: statBand.low, title: `Faixa ${statBand.days}d (baixa)` });
  }

  if (avg && !hidden.avg) add({ price: avg, color: COLORS.avg, lineWidth: 2, lineStyle: LWC.LineStyle.Dashed, title: AVG_HELP.avg.title });
  if (avgSell && !hidden.avgSell) add({ price: avgSell, color: COLORS.avgSell, lineWidth: 2, lineStyle: LWC.LineStyle.Dashed, title: AVG_HELP.avgSell.title });
  if (breakeven && !hidden.breakeven) add({ price: breakeven, color: COLORS.breakeven, lineWidth: 2, lineStyle: LWC.LineStyle.Dashed, title: AVG_HELP.breakeven.title });
  if (projectedAvg) {
    add({
      price: projectedAvg,
      color: COLORS.projected,
      lineWidth: 2,
      lineStyle: LWC.LineStyle.LargeDashed,
      title: "Médio após compras",
    });
  }
  if (projectedSellAvg) {
    add({
      price: projectedSellAvg,
      color: COLORS.projectedSell,
      lineWidth: 2,
      lineStyle: LWC.LineStyle.LargeDashed,
      title: "Médio após vendas",
    });
  }
  // comparação com compra mensal fixa: média de todas as compras e o médio se fossem parcelas mensais
  if (fixedAvg) add({ price: fixedAvg, color: COLORS.fixedAvg, lineWidth: 2, lineStyle: LWC.LineStyle.Dashed, title: AVG_HELP.fixedAvg.title });
  if (dcaAvg) add({ price: dcaAvg, color: COLORS.dca, lineWidth: 2, lineStyle: LWC.LineStyle.Dashed, title: "Médio mensal fixo" });
  const addOrder = (it, prefix, color, strongColor) => {
    const on = active?.id === String(it.order.orderId);
    const movedPrice = on ? active.price : null;
    add({
      price: movedPrice ?? it.priceUSDT,
      color: on ? strongColor : color,
      lineWidth: on ? 2 : 1,
      lineStyle: on ? LWC.LineStyle.Solid : LWC.LineStyle.Dotted,
      title: openOrderTitle(prefix, it, movedPrice),
    });
  };
  if (openOrders && !hidden.openBuys) for (const it of openOrders.buys) addOrder(it, "C", COLORS.openBuy, COLORS.up);
  if (openOrders && !hidden.openSells) for (const it of openOrders.sells) addOrder(it, "V", COLORS.openSell, COLORS.down);
  return lines;
}

const PREVIEW_COLORS = { BUY: COLORS.up, SELL: COLORS.down, TP: COLORS.up, SL: COLORS.down, STOP: COLORS.dca };

/** Uma linha da prévia da ordem da boleta ({ kind, price, title }, ver orderPreview): tracejada, na cor do tipo. Devolve a linha. */
export function drawOrderPreview(series, { kind, price, title }) {
  return series.createPriceLine({
    price,
    color: PREVIEW_COLORS[kind],
    lineWidth: 1,
    lineStyle: LWC.LineStyle.LargeDashed, // Dashed com 1 px parece pontilhado
    axisLabelVisible: true,
    title,
  });
}

// Suas ordens executadas visíveis (respeita o liga/desliga da legenda)
export function visibleMyOrders(orders, hidden) {
  return [...(hidden.myBuys ? [] : orders.buys), ...(hidden.mySells ? [] : orders.sells)];
}

// Limites do tamanho das bolinhas (1 = ordem de valor igual à mediana da moeda)
const MARKER_MIN_SIZE = 0.6;
const MARKER_MAX_SIZE = 2.4;

/**
 * Escala de tamanho proporcional ao valor da ordem: a área da bolinha acompanha totalUSDT ÷ mediana, então
 * ordens de valor parecido ficam com tamanho parecido. totals = valores em USDT de todas as ordens
 * executadas da moeda (não só as do período carregado), para o tamanho não mudar com o período.
 * Retorna (m) => size (1 quando a ordem não tem valor em USDT).
 */
export function markerSizeScale(totals = []) {
  const sorted = totals.filter((t) => t > 0).sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  return (m) => {
    const total = m.order.totalUSDT;
    if (!(total > 0) || !(median > 0)) return 1;
    return Math.min(MARKER_MAX_SIZE, Math.max(MARKER_MIN_SIZE, Math.sqrt(total / median)));
  };
}

// Marcadores (bolinhas) das suas ordens, no preço exato de execução; tamanho = valor da ordem
export function buildMarkers(myOrders, points, interval, sizeOf) {
  const markers = [];
  for (const m of myOrders) {
    const p = points[m.idx];
    if (!p) continue;
    markers.push({
      time: toChartTime(p.time, interval),
      position: "atPriceMiddle",
      price: m.y,
      color: m.order.side === "BUY" ? COLORS.up : COLORS.down,
      shape: "circle",
      size: sizeOf(m),
    });
  }
  return markers.sort((a, b) => a.time - b.time);
}

/**
 * Textos do resumo das ordens abertas fora da faixa de preço visível, por posição na tela.
 * priceAtTop / priceAtBottom = preço na borda de cima / de baixo do painel (null = desconhecido).
 * Normal: { top: "↑ 3 vendas acima", bottom: "↓ 1 compra abaixo" }. Com o eixo invertido (preço da borda
 * de cima menor que o da de baixo), as ordens mais baratas ficam para cima e as mais caras para baixo:
 * { top: "↑ 1 compra abaixo", bottom: "↓ 3 vendas acima" } (a seta é a direção na tela, a palavra é o preço).
 * Strings vazias se nada fora.
 */
export function offscreenSummary(openOrders, hidden, priceAtTop, priceAtBottom) {
  const inverted = priceAtTop !== null && priceAtBottom !== null && priceAtTop < priceAtBottom;
  const hi = inverted ? priceAtBottom : priceAtTop;
  const lo = inverted ? priceAtTop : priceAtBottom;
  const above = { BUY: 0, SELL: 0 };
  const below = { BUY: 0, SELL: 0 };
  const count = (list, side) => {
    for (const it of list) {
      if (hi !== null && it.priceUSDT > hi) above[side]++;
      else if (lo !== null && it.priceUSDT < lo) below[side]++;
    }
  };
  if (!hidden.openBuys) count(openOrders.buys, "BUY");
  if (!hidden.openSells) count(openOrders.sells, "SELL");

  const text = (c, dir, where) =>
    [
      c.SELL ? `${c.SELL} venda${c.SELL > 1 ? "s" : ""}` : null,
      c.BUY ? `${c.BUY} compra${c.BUY > 1 ? "s" : ""}` : null,
    ]
      .filter(Boolean)
      .map((t) => `${dir} ${t}`)
      .join(" · ") + (c.SELL || c.BUY ? ` ${where}` : "");

  return inverted
    ? { top: text(below, "↑", "abaixo"), bottom: text(above, "↓", "acima") }
    : { top: text(above, "↑", "acima"), bottom: text(below, "↓", "abaixo") };
}
