// Ferramentas de desenho no gráfico: linha de tendência, raio, linha horizontal, retângulo, canal paralelo,
// retração de Fibonacci, medição de preço (a mesma régua do Shift + clique, mas durável: fica salva como os outros
// desenhos), posição comprada/vendida (long/short: entrada, alvo e stop, em position.js) e caminho (path.js).
//   - com uma ferramenta escolhida, cada clique marca um ponto (horizontal e posições: 1, canal: 3, demais: 2);
//     terminado o desenho, a ferramenta volta ao cursor (igual ao TradingView);
//   - caminho: quantos pontos quiser; duplo clique, clique no último ponto ou Enter termina;
//   - clicar num desenho seleciona; arrastar move (pelo corpo) ou edita (pelas bolinhas);
//   - o olho da barra exibe/oculta todos (salvo no navegador; escolher uma ferramenta volta a exibir);
//   - a engrenagem da barra (ou duplo clique no desenho) abre as configurações dos desenhos configuráveis
//     (drawingStyles.js); as de cada desenho ficam em d.style, salvas com ele;
//   - linha de tendência, raio e caminho: com Shift segurado depois do 1º ponto, a linha (ou o trecho) fica travada no eixo x, no eixo y ou
//     na diagonal de 45° mais próxima da direção do mouse (snapAngle, em trendLine.js);
//   - Del/Backspace apaga o selecionado; Esc cancela o desenho em andamento ou tira a seleção;
//   - Ctrl+Z desfaz e Ctrl+Y (ou Ctrl+Shift+Z) refaz criar, apagar, mover e editar (histórico por moeda,
//     só na memória: recarregar a página zera o histórico, os desenhos continuam salvos);
//   - Ctrl+C copia o selecionado e Ctrl+V cola onde está o mouse, inclusive em outra moeda (em proporção, %);
//   - os pontos são guardados pelo instante (ms) e preço: valem em qualquer tamanho de vela e
//     continuam no lugar quando o histórico antigo é carregado; salvos no navegador por moeda;
//   - escala logarítmica: as linhas continuam retas na tela (entre os dois pontos), o canal feito nela
//     guarda a distância em log do preço (log: true) para ficar paralelo, e arrastar pelo corpo move
//     em proporção (%), não em preço.
import { INTERVAL_MS } from "../timeframe.js";
import { DRAWING_STYLES, isConfigurable, sameStyle, styleOf } from "./drawingStyles.js";
import { channelShape, paintChannel } from "./channel.js";
import { fibRows, fibSpan, paintFib } from "./fibonacci.js";
import { hlineTextBox, paintHline } from "./horizontalLine.js";
import { paintRect, rectShape } from "./rectangle.js";
import { paintPath, pathSegments } from "./path.js";
import { paintTrend, snapAngle, trendSegment } from "./trendLine.js"; // também pinta o raio
import { measureLines, paintMeasure } from "./measureTool.js";
import { clampPositionPrices, paintPosition, positionLabels, positionOutcome, positionShape, positionStats, validPositionPrices } from "./position.js";
import { quoteOf } from "../chartQuote.js";
import { orderAverages, orderAvgDiffPct, orderAvgEdgeAt, orderAvgEdgeIndex, orderAvgEmptyText, orderAvgLabelPlace, orderAvgText, paintOrderAvg, textWidth } from "./orderAverage.js";
import { createUndoHistory } from "./undoHistory.js";

const COLOR = "#2962ff";
const HANDLE_FILL = "#0b1024";
const HIT = 6; // px: distância do mouse a uma linha para pegar o desenho
const HANDLE_HIT = 8;
const HANDLE_R = 5;
const PASTE_NEAR = 10; // px: cópia a menos disso de um desenho igual ficaria escondida em cima dele...
const PASTE_NUDGE = 20; // ...então é afastada em passos deste tamanho
const STORAGE_KEY = "price-chart-drawings";
const VISIBLE_KEY = "price-chart-drawings-visible"; // olho da barra: "0" = desenhos ocultos

// handles: [ponto do tempo, ponto do preço, deslocado pelo canal?, eixo que a bolinha edita ("t" | "p"; sem = os dois)]
// null no tempo ou no preço = bolinha no meio da aresta (entre os pontos 0 e 1), que só mexe no outro eixo
// posições: pontos [entrada, alvo, stop]; bolinhas na entrada (tempo e preço), no alvo e no stop (só preço) e no fim (só tempo)
const POSITION_HANDLES = [[0, 0], [0, 1, false, "p"], [0, 2, false, "p"], [1, 0, false, "t"]];
export const TOOLS = {
  trend: { label: "Linha de tendência", clicks: 2, stored: 2, handles: [[0, 0], [1, 1]] },
  ray: { label: "Raio", clicks: 2, stored: 2, handles: [[0, 0], [1, 1]] },
  hline: { label: "Linha horizontal", clicks: 1, stored: 1, handles: [[0, 0]] },
  rect: {
    label: "Retângulo",
    clicks: 2,
    stored: 2,
    handles: [[0, 0], [1, 1], [0, 1], [1, 0], [null, 0], [null, 1], [0, null], [1, null]],
  },
  channel: { label: "Canal paralelo", clicks: 3, stored: 2, handles: [[0, 0], [1, 1], [0, 0, true], [1, 1, true]] },
  fib: { label: "Retração de Fibonacci", clicks: 2, stored: 2, handles: [[0, 0], [1, 1]] },
  measure: { label: "Medição de preço", clicks: 2, stored: 2, handles: [[0, 0], [1, 1]] },
  long: { label: "Posição comprada (long)", clicks: 1, stored: 3, handles: POSITION_HANDLES },
  short: { label: "Posição vendida (short)", clicks: 1, stored: 3, handles: POSITION_HANDLES },
  // caminho: número livre de pontos (no mínimo `min`), um por clique, com uma bolinha em cada um (handlesFor)
  path: { label: "Caminho", hint: "duplo clique, Enter ou clique no último ponto termina", clicks: Infinity, min: 2 },
  // preço médio das ordens executadas no período: as bolinhas das pontas só mexem no tempo
  orderavg: { label: "Preço médio das ordens executadas", clicks: 2, stored: 2, handles: [[0, 0, false, "t"], [1, 1, false, "t"]] },
};

const isPosition = (type) => type === "long" || type === "short";

// bolinhas do desenho (no caminho, uma por ponto)
const handlesFor = (d) => (d.type === "path" ? d.points.map((_, i) => [i, i]) : TOOLS[d.type].handles);

// o que cada bolinha edita: { t: ponto do tempo | null, p: ponto do preço | null }
function handleEdits([t, p, , axis]) {
  return { t: axis === "p" ? null : t, p: axis === "t" ? null : p };
}

// ---------------------------------------------------------------------------
// geometria (px)
// ---------------------------------------------------------------------------

function distToSegment(p, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2)) : 0;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function insidePolygon(p, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

// preço do meio do desenho (na escala log, o meio da tela é a média geométrica)
export function midPrice(points, log) {
  const prices = points.map((p) => p.price);
  const lo = Math.min(...prices);
  const hi = Math.max(...prices);
  return log ? Math.sqrt(lo * hi) : (lo + hi) / 2;
}

/**
 * Cópia do desenho com o preço do meio em `price`.
 * log: escala atual do gráfico; ratio: desloca em proporção (%), e não em preço
 */
export function copyAtPrice(d, price, { log = false, ratio = false } = {}) {
  const copy = structuredClone(d);
  const mid = midPrice(d.points, log);
  for (const p of copy.points) p.price = ratio ? p.price * (price / mid) : p.price + (price - mid);
  if (ratio && copy.type === "channel" && !copy.log) copy.dp *= price / mid; // dp em preço acompanha a proporção
  return copy;
}

/** Desenho salvo com o tipo, o número de pontos e os valores esperados? */
export function validDrawing(d) {
  const tool = d && TOOLS[d.type];
  if (!tool || !Array.isArray(d.points)) return false;
  if (tool.min ? d.points.length < tool.min : d.points.length !== tool.stored) return false;
  if (!d.points.every((p) => Number.isFinite(p?.ms) && Number.isFinite(p?.price))) return false;
  if (isPosition(d.type)) return d.points[1].ms > d.points[0].ms && validPositionPrices(...d.points.map((p) => p.price), d.type);
  return d.type !== "channel" || Number.isFinite(d.dp);
}

// desenhos salvos de uma moeda: descarta os inválidos e completa as configurações
function loadItems(saved) {
  if (!Array.isArray(saved)) return [];
  return saved
    .filter(validDrawing)
    .map((d) => (d.style && isConfigurable(d.type) ? { ...d, style: DRAWING_STYLES[d.type].normalize(d.style) } : d));
}

function loadAll() {
  try {
    const all = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
    return all && typeof all === "object" ? all : {};
  } catch {
    return {};
  }
}

/**
 * chart: instância do Lightweight Charts; container: elemento do gráfico
 * getSeries/getPoints/getInterval: estado atual (a etiqueta no eixo usa o formato de preço da série)
 * isBusy(): régua de medição em andamento (ela tem prioridade nos cliques)
 * onToolChange(tool|null): ferramenta ativa mudou (para a barra de ferramentas)
 * onVisibleChange(visible): desenhos exibidos/ocultos mudou (para o olho da barra)
 * onHistoryChange({ canUndo, canRedo }): dá ou não para desfazer/refazer (para os botões ↶ ↷ da barra)
 * getDefaultStyle(tipo): configurações de um desenho novo (undefined = Padrão)
 * onSelectionChange({ id, configurable }): desenho selecionado mudou (para a engrenagem e a lixeira da barra)
 * onOpenSettings(): duplo clique num desenho configurável
 * getOrders(): suas ordens executadas da moeda exibida, [{ time, side, qty, price (na cotação do gráfico) }]
 *   (preço médio das ordens)
 */
export function createDrawings(chart, handlers) {
  const { container, getSeries, getPoints, getInterval, isBusy, isLog, getOrders } = handlers;
  const { onToolChange, onVisibleChange, onHistoryChange, getDefaultStyle, onSelectionChange, onOpenSettings } = handlers;
  let asset = null;
  // { id, type, points: [{ ms, price }], dp? (canal: distância da linha paralela), log? (canal: dp em log do preço),
  //   style? (configurações, nos tipos de drawingStyles.js; sem ele = Padrão) }
  let items = [];
  let selected = null;
  let hovered = null;
  let notified = null; // último desenho selecionado avisado por onSelectionChange
  let tool = null;
  let toolStyle; // configurações do próximo desenho da ferramenta ativa (undefined = Padrão)
  let draft = null; // desenho em andamento: { type, points, cursor }
  let drag = null;
  let mouse = null; // última posição do mouse no gráfico (px), para colar ali; null = fora dele
  let clipboard = null; // desenho copiado: { asset, drawing } (só na memória; vale ao trocar de moeda)
  let requestUpdate = null;
  let visible = true;
  const histories = new Map(); // moeda -> histórico de desfazer/refazer (createUndoHistory)
  try {
    visible = localStorage.getItem(VISIBLE_KEY) !== "0";
  } catch {
    // sem armazenamento: exibidos
  }

  // Etiqueta de preço no eixo de cada linha horizontal: uma linha de preço nativa e invisível (só a etiqueta).
  // Não usa priceAxisViews do primitive: o Lightweight Charts não encaixa essas etiquetas no arranjo que afasta
  // as etiquetas sobrepostas, e com elas presentes as demais (ordens abertas, preços médios) iam parar
  // empilhadas no topo do eixo, longe das suas linhas.
  const axisLabels = new Map(); // id do desenho -> { line, price }
  let labelSeries = null; // série que tem as linhas de preço (trocar Linha/Velas cria outra série)

  function syncAxisLabels() {
    const series = getSeries();
    if (series !== labelSeries) {
      axisLabels.clear(); // a série anterior foi removida junto com as linhas de preço dela
      labelSeries = series;
    }
    if (!series) return;
    // etiqueta de cada linha horizontal com "Etiqueta de preço no eixo" ligada, na cor da linha; e de cada média
    // (compras e vendas) do preço médio das ordens
    const wanted = new Map(
      visible
        ? items
            .filter((d) => d.type === "hline" && styleOf(d).showPrice)
            .map((d) => [d.id, { price: d.points[0].price, color: styleOf(d).color }])
        : []
    );
    if (visible && ready()) {
      for (const d of items) {
        if (d.type !== "orderavg" || !styleOf(d).showPrice) continue;
        for (const line of orderAvgLines(d)) wanted.set(`${d.id}:${line.side}`, { price: line.avg, color: line.color });
      }
    }
    for (const [id, label] of axisLabels) {
      if (wanted.has(id)) continue;
      series.removePriceLine(label.line);
      axisLabels.delete(id);
    }
    for (const [id, { price, color }] of wanted) {
      const label = axisLabels.get(id);
      if (!label) {
        const line = series.createPriceLine({
          price,
          color,
          lineVisible: false, // a linha é desenhada pelo primitive (selecionável e arrastável)
          axisLabelVisible: true,
          axisLabelColor: color,
          axisLabelTextColor: "#fff",
          title: "",
        });
        axisLabels.set(id, { line, price, color });
      } else if (label.price !== price || label.color !== color) {
        label.line.applyOptions({ price, color, axisLabelColor: color }); // arrastando a linha ou mudando a cor
        label.price = price;
        label.color = color;
      }
    }
  }

  // acerta as etiquetas no eixo no próximo quadro (fora da pintura do primitive); só muda o que mudou, sem laço
  let axisSyncPending = false;
  function scheduleAxisSync() {
    if (axisSyncPending) return;
    axisSyncPending = true;
    requestAnimationFrame(() => {
      axisSyncPending = false;
      syncAxisLabels();
    });
  }

  function notifySelection() {
    if (selected === notified) return;
    notified = selected;
    const d = items.find((it) => it.id === selected);
    onSelectionChange?.({ id: selected, configurable: !!d && isConfigurable(d.type) });
  }

  const redraw = () => {
    notifySelection();
    syncAxisLabels();
    requestUpdate?.();
  };
  const ready = () => !!getSeries() && getPoints()?.length > 0;
  const ts = () => chart.timeScale();
  const step = () => INTERVAL_MS[getInterval()] || 24 * 3600 * 1000;

  // ---- instante ↔ índice (fracionário) da vela; antes/depois dos dados, extrapola pela duração da vela
  function msToIdx(ms) {
    const pts = getPoints();
    const n = pts.length;
    if (ms <= pts[0].time) return (ms - pts[0].time) / step();
    if (ms >= pts[n - 1].time) return n - 1 + (ms - pts[n - 1].time) / step();
    let lo = 0;
    let hi = n - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (pts[mid].time <= ms) lo = mid;
      else hi = mid - 1;
    }
    return lo + (ms - pts[lo].time) / (pts[lo + 1].time - pts[lo].time);
  }

  function idxToMs(idx) {
    const pts = getPoints();
    const n = pts.length;
    if (idx <= 0) return pts[0].time + idx * step();
    if (idx >= n - 1) return pts[n - 1].time + (idx - (n - 1)) * step();
    const f = Math.floor(idx);
    return pts[f].time + (idx - f) * (pts[f + 1].time - pts[f].time);
  }

  // logicalToCoordinate só aceita índices inteiros: interpola entre velas vizinhas
  function idxToX(idx) {
    const f = Math.floor(idx);
    const x0 = ts().logicalToCoordinate(f);
    if (x0 === null || idx === f) return x0;
    const x1 = ts().logicalToCoordinate(f + 1);
    return x1 === null ? x0 : x0 + (idx - f) * (x1 - x0);
  }

  // inverso de idxToX, com a fração (coordinateToLogical só devolve velas inteiras)
  function xToIdx(x) {
    const i = ts().coordinateToLogical(x);
    const x0 = idxToX(i);
    return i + (x - x0) / (idxToX(i + 1) - x0);
  }

  function toXY(ms, price) {
    const x = idxToX(msToIdx(ms));
    const y = getSeries().priceToCoordinate(price);
    return x === null || y === null ? null : { x, y };
  }

  const logScale = () => !!isLog?.();

  // ---- preço médio das ordens: velas inteiras entre as pontas (em qualquer ordem), na vela atual
  function orderAvgPeriod(d) {
    const [i1, i2] = d.points.map((p) => Math.round(msToIdx(p.ms)));
    const lo = Math.min(i1, i2);
    const hi = Math.max(i1, i2);
    return { lo, hi, fromMs: idxToMs(lo), toMs: idxToMs(hi + 1) }; // da abertura da 1ª ao fechamento da última
  }

  // médias ligadas no estilo e com ordens no período: [{ side, avg, count, qty, color }] (compras primeiro)
  function orderAvgLines(d) {
    const style = styleOf(d);
    const { fromMs, toMs } = orderAvgPeriod(d);
    const { buy, sell } = orderAverages(getOrders?.() || [], fromMs, toMs);
    const lines = [];
    if (buy && style.showBuys) lines.push({ side: "BUY", ...buy, color: style.buyColor });
    if (sell && style.showSells) lines.push({ side: "SELL", ...sell, color: style.sellColor });
    return lines;
  }

  // preço da reta p0→p1 no instante ms (base do canal paralelo); na escala log a reta da tela é reta no log do preço
  function priceOnLine(p0, p1, ms, log) {
    const i0 = msToIdx(p0.ms);
    const i1 = msToIdx(p1.ms);
    if (i1 === i0) return p0.price;
    const t = (msToIdx(ms) - i0) / (i1 - i0);
    if (log) return Math.exp(Math.log(p0.price) + (Math.log(p1.price) - Math.log(p0.price)) * t);
    return p0.price + (p1.price - p0.price) * t;
  }

  // canal: preço deslocado até a linha paralela, e a distância de `price` à reta base (na escala atual)
  const shifted = (price, d) => (d.log ? price * Math.exp(d.dp) : price + d.dp);
  function channelOffset(p0, p1, at) {
    const log = logScale();
    const base = priceOnLine(p0, p1, at.ms, log);
    return log ? { dp: Math.log(at.price / base), log: true } : { dp: at.price - base };
  }
  function setOffset(d, off) {
    d.dp = off.dp;
    if (off.log) d.log = true;
    else delete d.log;
  }

  // ---- forma de cada desenho em px: segmentos (linhas), polígono (preenchimento), linha do meio (canal)
  function geom(d) {
    const pane = chart.paneSize(0);
    if (!pane) return null;
    const pts = d.points.map((p) => toXY(p.ms, p.price));
    const [a, b] = pts;
    if (!a || (d.points.length > 1 && !b)) return null;
    switch (d.type) {
      case "trend": {
        const style = styleOf(d);
        return { segs: [trendSegment(a, b, 2 * (pane.width + pane.height), style)], style };
      }
      case "ray": {
        // prolonga a partir do 2º ponto até bem além da borda (o canvas corta)
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const k = (2 * (pane.width + pane.height)) / (Math.hypot(dx, dy) || 1);
        return { segs: [[a, { x: a.x + dx * k, y: a.y + dy * k }]], style: styleOf(d) };
      }
      case "path":
        return pts.every(Boolean) ? { segs: pathSegments(pts), pts, style: styleOf(d) } : null;
      case "hline": {
        // o texto também pega a linha (poly), para dar para selecioná-la clicando nele
        const style = styleOf(d);
        const poly = hlineTextBox(a.y, pane.width, style);
        return { segs: [[{ x: 0, y: a.y }, { x: pane.width, y: a.y }]], y: a.y, width: pane.width, style, ...(poly && { poly }) };
      }
      case "rect": {
        const style = styleOf(d);
        return { ...rectShape(a, b, pane.width, style), style, width: pane.width };
      }
      case "long":
      case "short": {
        const yStop = getSeries().priceToCoordinate(d.points[2].price);
        if (yStop === null) return null;
        return { ...positionShape(a.x, b.x, a.y, b.y, yStop), style: styleOf(d) };
      }
      case "measure": {
        const poly = [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }];
        return { segs: poly.map((p, i) => [p, poly[(i + 1) % 4]]), poly };
      }
      case "fib": {
        // sem polígono: pega só pelas linhas, para a área (grande) não atrapalhar arrastar o gráfico
        const style = styleOf(d);
        const span = fibSpan(a, b, pane.width, style);
        const rows = fibRows(d.points[0].price, d.points[1].price, style)
          .map((r) => ({ ...r, y: getSeries().priceToCoordinate(r.price) }))
          .filter((r) => r.y !== null);
        const segs = rows.map(({ y }) => [{ x: span[0], y }, { x: span[1], y }]);
        if (style.trend) segs.push([a, b]);
        return { segs, a, b, span, rows, style };
      }
      case "orderavg": {
        // período das bordas da 1ª vela às da última; linhas das médias só dentro dele; pega pelas linhas e pelas
        // etiquetas (move) e pelas pontas (redimensiona, ver hitTest) (a área do período não captura o mouse, para não atrapalhar arrastar o gráfico)
        const style = styleOf(d);
        const { lo, hi } = orderAvgPeriod(d);
        const x1 = idxToX(lo - 0.5);
        const x2 = idxToX(hi + 0.5);
        if (x1 === null || x2 === null) return null;
        const format = getSeries().priceFormatter();
        const lines = orderAvgLines(d)
          .map((l) => ({ ...l, y: getSeries().priceToCoordinate(l.avg) }))
          .filter((l) => l.y !== null);
        const topY = Math.min(...lines.map((l) => l.y));
        // só com as duas médias na tela
        const diffPct = orderAvgDiffPct(...["BUY", "SELL"].map((side) => lines.find((l) => l.side === side)));
        const labels = lines.map((l) => {
          const text = orderAvgText(l.side, l, style, (v) => format.format(v), asset ? quoteOf(asset) : "", diffPct);
          // a média de cima tem a etiqueta acima da linha, a de baixo abaixo (não se cobrem)
          const above = lines.length < 2 || l.y === topY;
          return { text, color: l.color, place: orderAvgLabelPlace(x1, x2, l.y, textWidth(text, style.fontSize), pane.width, above, style.fontSize, style.width, l.side === "BUY" ? style.buyLabelPos : style.sellLabelPos) };
        });
        const empty = lines.length ? null : orderAvgEmptyText(style);
        if (empty) {
          const y = Math.min(pane.height - style.fontSize, Math.max(style.fontSize, a.y));
          labels.push({ text: empty, color: "#9bb0d6", place: orderAvgLabelPlace(x1, x2, y, textWidth(empty, style.fontSize), pane.width, true, style.fontSize, 0) });
        }
        const segs = [
          ...lines.map((l) => [{ x: x1, y: l.y }, { x: x2, y: l.y }]),
          ...[x1, x2].map((x) => [{ x, y: 0 }, { x, y: pane.height }]),
        ];
        return { segs, polys: labels.map((l) => l.place.box), x1, x2, height: pane.height, lines, labels, style };
      }
      case "channel": {
        const a2 = toXY(d.points[0].ms, shifted(d.points[0].price, d));
        const b2 = toXY(d.points[1].ms, shifted(d.points[1].price, d));
        if (!a2 || !b2) return null;
        const style = styleOf(d);
        return { ...channelShape(a, b, a2, b2, 2 * (pane.width + pane.height), style), style };
      }
    }
    return null;
  }

  const handlesOf = (d) =>
    handlesFor(d).map(([t, p, isShifted]) => {
      if (t === null || p === null) {
        // meio de aresta: média em pixels dos dois pontos no eixo livre
        const [a, b] = d.points.slice(0, 2).map((q) => toXY(q.ms, q.price));
        if (!a || !b) return null;
        return { x: t === null ? (a.x + b.x) / 2 : (t ? b : a).x, y: p === null ? (a.y + b.y) / 2 : (p ? b : a).y };
      }
      return toXY(d.points[t].ms, isShifted ? shifted(d.points[p].price, d) : d.points[p].price);
    });

  // desenho em andamento, com o mouse como próximo ponto
  function draftDrawing() {
    if (!draft?.points.length || !draft.cursor) return null;
    const pts = [...draft.points, draft.cursor];
    if (draft.type !== "channel") return { type: draft.type, points: pts, style: toolStyle };
    if (pts.length === 2) return { type: "channel", points: pts, dp: 0, style: toolStyle };
    return { type: "channel", points: pts.slice(0, 2), ...channelOffset(pts[0], pts[1], draft.cursor), style: toolStyle };
  }

  // o que está sob o mouse: bolinha de edição (handle >= 0) ou o desenho em si (handle -1);
  // edge = pegou a borda do período do preço médio das ordens, que edita o mesmo ponto da bolinha daquela ponta
  function hitTest(pt) {
    if (!visible) return null; // ocultos: não dá para pegar nem selecionar
    const top = [...items].reverse(); // o mais recente fica por cima
    const sel = items.find((d) => d.id === selected);
    for (const d of sel ? [sel, ...top] : top) {
      const k = handlesOf(d).findIndex((h) => h && Math.hypot(h.x - pt.x, h.y - pt.y) <= HANDLE_HIT);
      if (k >= 0) return { d, handle: k };
    }
    for (const d of top) {
      const g = geom(d);
      if (!g) continue;
      const edge = d.type === "orderavg" ? orderAvgEdgeAt(pt.x, g.x1, g.x2, HIT) : null;
      if (edge) {
        const [i0, i1] = d.points.map((p) => Math.round(msToIdx(p.ms)));
        const first = i0 <= i1 ? 0 : 1; // ponto da ponta esquerda (os cliques podem ter sido de trás para frente)
        return { d, handle: edge === "start" ? first : 1 - first, edge: true };
      }
      const inPoly = (g.poly && insidePolygon(pt, g.poly)) || g.polys?.some((poly) => insidePolygon(pt, poly));
      if (g.segs.some(([a, b]) => distToSegment(pt, a, b) <= HIT) || inPoly) {
        return { d, handle: -1 };
      }
    }
    return null;
  }

  // ---------------------------------------------------------------------------
  // desenho no canvas
  // ---------------------------------------------------------------------------

  function draw(target) {
    if (!ready()) return;
    const preview = draftDrawing();
    const shown = visible ? items : [];
    const list = preview ? [...shown, preview] : shown;
    target.useBitmapCoordinateSpace((scope) => {
      const { context: ctx, horizontalPixelRatio: hr, verticalPixelRatio: vr } = scope;
      const P = (p) => [p.x * hr, p.y * vr];
      for (const d of list) {
        const g = geom(d);
        if (!g) continue;
        if (d.type === "measure") {
          // medição: área, setas e etiqueta iguais às da régua do Shift (recalculadas na vela atual)
          const [a, b] = g.poly.filter((_, i) => i % 2 === 0); // cantos do início e do fim
          const [i1, i2] = d.points.map((p) => Math.round(msToIdx(p.ms)));
          paintMeasure(scope, a.x, a.y, b.x, b.y, measureLines(getPoints(), i1, i2, d.points[0].price, d.points[1].price, getInterval()), styleOf(d));
        } else if (d.type === "fib") {
          const format = getSeries().priceFormatter();
          const rows = g.rows.map((r) => ({ ...r, text: format.format(r.price) }));
          paintFib(scope, g.a, g.b, g.span, rows, g.style);
          ctx.strokeStyle = COLOR; // bolinhas
        } else if (d.type === "trend" || d.type === "ray") {
          paintTrend(scope, g.segs[0], g.style);
          ctx.strokeStyle = COLOR; // bolinhas
        } else if (d.type === "path") {
          paintPath(scope, g.pts, g.style);
          ctx.strokeStyle = COLOR; // bolinhas
        } else if (d.type === "rect") {
          paintRect(scope, g, g.style, g.width);
          ctx.strokeStyle = COLOR; // bolinhas
        } else if (d.type === "channel") {
          paintChannel(scope, g, g.style);
          ctx.strokeStyle = COLOR; // bolinhas
        } else if (d.type === "hline") {
          paintHline(scope, g.y, g.width, g.style);
          ctx.strokeStyle = COLOR; // bolinhas
        } else if (isPosition(d.type)) {
          const [entry, target, stop] = d.points.map((p) => p.price);
          const stats = positionStats(entry, target, stop, g.style);
          const outcome = positionOutcome(getPoints(), { startMs: d.points[0].ms, endMs: d.points[1].ms, entry, target, stop }, d.type);
          const format = getSeries().priceFormatter();
          const labels = positionLabels(stats, outcome, entry, d.type, (v) => format.format(v));
          const active = d === preview || d.id === selected || d.id === hovered;
          paintPosition(scope, g, g.style, labels, g.style.labels === "always" || active);
          ctx.strokeStyle = COLOR; // bolinhas
        } else if (d.type === "orderavg") {
          paintOrderAvg(scope, g, g.style);
          ctx.strokeStyle = COLOR; // bolinhas
          // a média depende das ordens e da vela atual (mudam sem passar por redraw): acerta as etiquetas no eixo
          if (d !== preview) scheduleAxisSync();
        }
        if (d === preview || d.id === selected || d.id === hovered) {
          ctx.lineWidth = 1.5 * hr;
          ctx.fillStyle = HANDLE_FILL;
          for (const h of handlesOf(d)) {
            if (!h) continue;
            ctx.beginPath();
            ctx.arc(...P(h), HANDLE_R * hr, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          }
        }
      }
    });
  }

  // embaixo de todas as séries: as velas (e as médias) ficam na frente dos desenhos
  const view = { zOrder: () => "bottom", renderer: () => ({ draw }) };
  const primitive = {
    attached(p) {
      requestUpdate = p.requestUpdate;
      syncAxisLabels(); // anexado a uma série nova (troca Linha/Velas): recria as etiquetas nela
    },
    detached() {
      requestUpdate = null;
    },
    updateAllViews() {},
    paneViews: () => [view],
    // (etiquetas no eixo das linhas horizontais: syncAxisLabels, com linhas de preço nativas)
  };

  // ---------------------------------------------------------------------------
  // estado salvo
  // ---------------------------------------------------------------------------

  function save() {
    if (!asset) return;
    try {
      const all = loadAll();
      if (items.length) all[asset] = items;
      else delete all[asset];
      localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
    } catch {
      // sem armazenamento (modo privado etc.): os desenhos valem só até recarregar
    }
  }

  // olho da barra: exibe/oculta todos os desenhos (ocultar tira a seleção, para o Del não apagar o que não se vê)
  function setVisible(next) {
    visible = !!next;
    try {
      localStorage.setItem(VISIBLE_KEY, visible ? "1" : "0");
    } catch {
      // sem armazenamento: vale só até recarregar
    }
    if (!visible) {
      selected = hovered = null;
      container.classList.remove("is-draw-hover");
    }
    onVisibleChange?.(visible);
    redraw();
  }

  function setTool(next) {
    tool = next && TOOLS[next] ? next : null;
    toolStyle = tool && isConfigurable(tool) ? getDefaultStyle?.(tool) : undefined;
    if (tool && !visible) setVisible(true); // vai desenhar: mostra os desenhos
    draft = null;
    container.classList.toggle("is-placing", !!tool);
    onToolChange?.(tool);
    redraw();
  }

  // ---------------------------------------------------------------------------
  // desfazer / refazer (cópias inteiras de items, por moeda)
  // ---------------------------------------------------------------------------

  const snapshot = () => structuredClone(items);
  function history() {
    if (!asset) return null;
    if (!histories.has(asset)) histories.set(asset, createUndoHistory());
    return histories.get(asset);
  }
  function notifyHistory() {
    const h = history();
    onHistoryChange?.({ canUndo: !!h?.canUndo(), canRedo: !!h?.canRedo() });
  }
  // before = cópia de items de antes da mudança
  function record(before) {
    history()?.push(before);
    notifyHistory();
  }

  // troca os desenhos pelos do histórico (exibe se estavam ocultos, para a mudança ficar visível)
  function restore(next) {
    items = next;
    if (selected && !items.some((d) => d.id === selected)) selected = null;
    hovered = null;
    container.classList.remove("is-draw-hover");
    save();
    notifyHistory();
    if (!visible) setVisible(true);
    else redraw();
  }

  // desenho pela metade: Ctrl+Z só cancela ele; durante um arraste, nada
  function undo() {
    if (drag) return;
    if (drafting()) return setTool(null);
    const prev = history()?.undo(snapshot());
    if (prev) restore(prev);
  }
  function redo() {
    if (drag || drafting()) return;
    const next = history()?.redo(snapshot());
    if (next) restore(next);
  }

  function remove(id) {
    record(snapshot());
    items = items.filter((d) => d.id !== id);
    if (selected === id) selected = null;
    if (hovered === id) hovered = null;
    save();
    redraw();
  }

  const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

  // seleciona o desenho e desfaz a seleção de texto da página, para o Ctrl+C ser dele
  function select(id) {
    selected = id;
    window.getSelection()?.removeAllRanges();
  }

  // ---------------------------------------------------------------------------
  // configurações do desenho selecionado
  // ---------------------------------------------------------------------------

  /**
   * Começa a editar as configurações do selecionado (null se não for configurável). set() só mostra;
   * commit() salva e vira um passo do desfazer; cancel() volta ao que era.
   */
  function editStyle() {
    const d = items.find((it) => it.id === selected);
    if (!d || !isConfigurable(d.type) || drag || !ready()) return null;
    const before = snapshot();
    const original = d.style;
    const revert = () => {
      if (original) d.style = original;
      else delete d.style;
    };
    return {
      id: d.id,
      type: d.type,
      label: TOOLS[d.type].label,
      x: midXY(d)?.x ?? 0,
      style: styleOf(d),
      set(style) {
        d.style = style;
        redraw();
      },
      commit() {
        // nada mudou: não vira passo do desfazer
        if (sameStyle(styleOf(d), original ?? DRAWING_STYLES[d.type].defaults)) return revert();
        record(before);
        save();
      },
      cancel() {
        revert();
        redraw();
      },
    };
  }

  // ---------------------------------------------------------------------------
  // copiar / colar
  // ---------------------------------------------------------------------------

  function copy() {
    const d = items.find((it) => it.id === selected);
    if (!d) return false;
    clipboard = { asset, drawing: structuredClone(d) };
    return true;
  }

  // meio do desenho: índice da vela (fracionário) e posição em px
  const midIdx = (d) => d.points.reduce((sum, p) => sum + msToIdx(p.ms), 0) / d.points.length;
  function midXY(d) {
    const x = idxToX(midIdx(d));
    const y = getSeries().priceToCoordinate(midPrice(d.points, logScale()));
    return x === null || y === null ? null : { x, y };
  }

  // cola com o meio do desenho no mouse; com o mouse fora do gráfico, junto do original (mesma moeda e
  // original à vista) ou no meio do gráfico
  function paste() {
    const pane = chart.paneSize(0);
    if (!clipboard || drag || !asset || !ready() || !pane) return;
    const { drawing } = clipboard;
    const sameAsset = clipboard.asset === asset;
    const log = logScale();
    const origin = sameAsset ? midXY(drawing) : null;
    const at = { ...[mouse, origin].find((p) => p && inPane(p)) ?? { x: pane.width / 2, y: pane.height / 2 } };

    // não deixa a cópia escondida em cima de um desenho igual (ex.: Ctrl+V repetido): afasta para o lado com espaço
    const others = items.filter((d) => d.type === drawing.type).map(midXY).filter(Boolean);
    const covers = (o) => Math.abs(o.y - at.y) < PASTE_NEAR && (drawing.type === "hline" || Math.abs(o.x - at.x) < PASTE_NEAR);
    const dx = at.x > pane.width / 2 ? -PASTE_NUDGE : PASTE_NUDGE;
    const dy = at.y > pane.height / 2 ? -PASTE_NUDGE : PASTE_NUDGE;
    while (others.some(covers)) {
      at.x += dx;
      at.y += dy;
    }

    const logical = ts().coordinateToLogical(at.x);
    const price = getSeries().coordinateToPrice(at.y);
    if (logical === null || price === null) return;
    // outra moeda: em proporção, porque a diferença em preço não faz sentido nela
    const d = copyAtPrice(drawing, price, { log, ratio: log || !sameAsset });
    const di = Math.round(logical - midIdx(drawing));
    for (const p of d.points) p.ms = idxToMs(msToIdx(p.ms) + di);
    d.id = newId();
    if (!validDrawing(d)) return;

    if (tool) setTool(null);
    record(snapshot());
    items.push(d);
    select(d.id);
    save();
    if (!visible) setVisible(true);
    else redraw();
  }

  // ---------------------------------------------------------------------------
  // mouse e teclado
  // ---------------------------------------------------------------------------

  function anchorFrom(param) {
    if (!ready() || !param.point || param.paneIndex || param.logical === undefined) return null;
    const price = getSeries().coordinateToPrice(param.point.y);
    return price === null ? null : { ms: idxToMs(Math.round(param.logical)), price };
  }

  // Shift segurado traçando a linha de tendência, o raio ou um trecho do caminho: o próximo ponto vai para a direção travada mais próxima (eixo x,
  // eixo y ou diagonal de 45° na tela). Horizontal mantém o preço do ponto anterior; vertical, a vela dele; na diagonal
  // a vela é arredondada e o preço recalculado para o ângulo continuar exato
  const snappable = () =>
    draft?.type === "path" ? draft.points.length > 0 : (draft?.type === "trend" || draft?.type === "ray") && draft.points.length === 1;
  const snapping = (param) => snappable() && (param.sourceEvent?.shiftKey ?? shiftHeld);
  function snapTrend(anchor, param) {
    const first = draft.points.at(-1);
    const a = toXY(first.ms, first.price);
    if (!a || !param.point) return anchor;
    const s = snapAngle(a, param.point);
    if (s.dir === "h") return { ms: anchor.ms, price: first.price };
    const priceAt = (y) => getSeries().coordinateToPrice(y);
    if (s.dir === "v") {
      const price = priceAt(s.y);
      return price === null ? anchor : { ms: first.ms, price };
    }
    const logical = ts().coordinateToLogical(s.x);
    const x = logical === null ? null : ts().logicalToCoordinate(Math.round(logical));
    if (x === null) return anchor;
    const price = priceAt(a.y + Math.sign(s.y - a.y) * Math.abs(x - a.x));
    return price === null ? anchor : { ms: idxToMs(Math.round(logical)), price };
  }

  function finishDraft() {
    const pts = draft.points;
    const d = { id: newId(), type: draft.type };
    if (d.type === "channel") {
      d.points = pts.slice(0, 2);
      setOffset(d, channelOffset(pts[0], pts[1], pts[2]));
    } else if (isPosition(d.type)) {
      d.points = newPosition(pts[0], d.type);
      if (!d.points) return setTool(null);
    } else {
      d.points = pts;
    }
    if (toolStyle) d.style = toolStyle;
    record(snapshot());
    items.push(d);
    select(d.id);
    save();
    setTool(null);
  }

  // posição nova a partir da entrada: alvo e stop a 1/10 da altura do gráfico e largura de 1/6 da largura (no mínimo
  // 40 px e 10 velas), como o TradingView; sem coordenada (ou preço que daria zero), 5% acima e abaixo
  function newPosition(entry, side) {
    const pane = chart.paneSize(0);
    const at = toXY(entry.ms, entry.price);
    if (!pane || !at) return null;
    const dy = Math.max(40, pane.height / 10);
    const priceAt = (y) => getSeries().coordinateToPrice(y);
    let [up, down] = [priceAt(at.y - dy), priceAt(at.y + dy)];
    if (!(up > entry.price)) up = entry.price * 1.05;
    if (!(down > 0 && down < entry.price)) down = entry.price * 0.95;
    const logical = ts().coordinateToLogical(at.x + Math.max(40, pane.width / 6));
    const startIdx = msToIdx(entry.ms);
    const endIdx = Math.max(startIdx + 10, logical === null ? startIdx + 10 : Math.round(logical));
    const [target, stop] = side === "long" ? [up, down] : [down, up];
    return [{ ...entry }, { ms: idxToMs(endIdx), price: target }, { ms: entry.ms, price: stop }];
  }

  // cliques: marcar pontos (com ferramenta) ou tirar a seleção (clique fora dos desenhos)
  chart.subscribeClick((param) => {
    const snap = snapping(param);
    // Shift + clique é da régua de medição (menos traçando a linha de tendência ou o raio, em que o Shift trava o ângulo)
    if ((param.sourceEvent?.shiftKey && !snap) || isBusy?.()) return;
    if (tool === "path") return; // os cliques do caminho vêm do clique do navegador (abaixo)
    if (tool) {
      let anchor = anchorFrom(param);
      if (!anchor) return;
      if (snap) anchor = snapTrend(anchor, param);
      draft ??= { type: tool, points: [], cursor: null };
      draft.points.push(anchor);
      draft.cursor = anchor;
      if (draft.points.length === TOOLS[tool].clicks) finishDraft();
      else redraw();
      return;
    }
    if (param.point && !param.paneIndex && ready() && hitTest(param.point)) return;
    if (selected) {
      selected = null;
      redraw();
    }
  });

  // Caminho: marca os pontos pelo clique do navegador, porque o Lightweight Charts descarta o 2º de dois cliques em
  // menos de 500 ms (mesmo em lugares diferentes) e traçar rápido perderia pontos. O aperto do botão guarda se o
  // clique vale: só o botão esquerdo, no painel de preço, sem a régua em andamento; mexer o mouse é arrastar o gráfico.
  let pathPress = null;
  let pathEndedAt = null; // timeStamp do clique que terminou o caminho: o dblclick dele não abre as configurações
  container.addEventListener(
    "pointerdown",
    (e) => {
      const pt = local(e);
      pathPress = tool === "path" && e.button === 0 && !isBusy?.() && inPane(pt) ? pt : null;
    },
    { capture: true }
  );
  container.addEventListener("click", (e) => {
    const press = pathPress;
    pathPress = null;
    if (!press || tool !== "path" || !ready()) return;
    const point = local(e);
    if (Math.hypot(point.x - press.x, point.y - press.y) > HIT) return;
    const param = { point, logical: ts().coordinateToLogical(point.x) ?? undefined, sourceEvent: e };
    const snap = snapping(param);
    if (e.shiftKey && !snap) return; // Shift + clique antes do 1º ponto é da régua
    const last = draft?.points.at(-1);
    const lastXY = last && toXY(last.ms, last.price);
    // de novo no mesmo lugar (duplo clique) ou em cima do último ponto: termina
    if (last && (e.detail > 1 || (lastXY && Math.hypot(lastXY.x - point.x, lastXY.y - point.y) <= HANDLE_HIT))) {
      if (finishPath()) pathEndedAt = e.timeStamp;
      return;
    }
    let anchor = anchorFrom(param);
    if (!anchor) return;
    if (snap) anchor = snapTrend(anchor, param);
    draft ??= { type: tool, points: [], cursor: null };
    draft.points.push(anchor);
    draft.cursor = anchor;
    redraw();
  });

  // termina o caminho em andamento, se já tem pontos suficientes
  function finishPath() {
    if (draft?.type !== "path" || draft.points.length < TOOLS.path.min) return false;
    finishDraft();
    return true;
  }

  const local = (e) => {
    const r = container.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const inPane = (pt) => {
    const pane = chart.paneSize(0);
    return !!pane && pt.x >= 0 && pt.y >= 0 && pt.x <= pane.width && pt.y <= pane.height;
  };

  // apertar em cima de um desenho: seleciona e começa a arrastar (o gráfico não recebe o clique,
  // senão arrastaria junto)
  container.addEventListener(
    "pointerdown",
    (e) => {
      if (e.button !== 0 || tool || e.shiftKey || isBusy?.() || !ready()) return;
      const pt = local(e);
      if (!inPane(pt)) return;
      const hit = hitTest(pt);
      if (!hit) return;
      // sem preventDefault aqui: ele suprimiria os mousemove até soltar, e a cruz do gráfico (que só ouve eventos de
      // mouse) ficaria parada durante o arraste; quem impede o gráfico de arrastar junto é o mousedown abaixo
      e.stopPropagation();
      select(hit.d.id);
      drag = {
        d: hit.d,
        handle: hit.handle,
        edge: !!hit.edge,
        startIdx: ts().coordinateToLogical(pt.x),
        startPrice: getSeries().coordinateToPrice(pt.y),
        orig: hit.d.points.map((p) => ({ ...p })),
        before: snapshot(), // para o desfazer, se o arraste mudar algo
        moved: false,
      };
      redraw();
    },
    { capture: true }
  );
  container.addEventListener(
    "mousedown",
    (e) => {
      if (!drag) return;
      e.preventDefault();
      e.stopPropagation();
    },
    { capture: true }
  );

  container.addEventListener("dblclick", (e) => {
    const endedPath = pathEndedAt !== null && e.timeStamp - pathEndedAt < 100;
    pathEndedAt = null;
    if (endedPath) return;
    if (tool || e.shiftKey || isBusy?.() || !ready()) return;
    const pt = local(e);
    const hit = inPane(pt) ? hitTest(pt) : null;
    if (hit && hit.d.id === selected && isConfigurable(hit.d.type)) onOpenSettings?.();
  });

  window.addEventListener("pointermove", (e) => {
    if (!drag || !ready()) return;
    const pt = local(e);
    const logical = ts().coordinateToLogical(pt.x);
    const price = getSeries().coordinateToPrice(pt.y);
    if (logical === null || price === null) return;
    const d = drag.d;
    drag.moved = true;
    if (drag.edge) {
      const other = Math.round(msToIdx(d.points[1 - drag.handle].ms));
      d.points[drag.handle].ms = idxToMs(orderAvgEdgeIndex(xToIdx(pt.x), other));
    } else if (drag.handle >= 0) {
      const handle = handlesFor(d)[drag.handle];
      const { t, p } = handleEdits(handle);
      if (handle[2]) {
        setOffset(d, channelOffset(d.points[0], d.points[1], { ms: d.points[handle[0]].ms, price }));
      } else {
        if (t !== null) d.points[t].ms = idxToMs(Math.round(logical));
        if (p !== null) d.points[p].price = price;
      }
      if (isPosition(d.type)) fixPosition(d, p);
    } else if (drag.startIdx !== null && drag.startPrice !== null) {
      // corpo: desloca todos os pontos em velas inteiras e no preço (na escala log, em proporção)
      const di = Math.round(logical - drag.startIdx);
      const move = logScale() ? (v) => v * (price / drag.startPrice) : (v) => v + (price - drag.startPrice);
      d.points = drag.orig.map((p) => ({ ms: idxToMs(msToIdx(p.ms) + di), price: move(p.price) }));
    }
    redraw();
  });

  // posição depois de editar uma bolinha: preços na ordem do lado (edited = ponto cujo preço mudou), o stop no
  // mesmo instante da entrada e o fim pelo menos 1 vela depois do início
  function fixPosition(d, edited) {
    const prices = clampPositionPrices({ entry: d.points[0].price, target: d.points[1].price, stop: d.points[2].price }, d.type, edited);
    d.points[0].price = prices.entry;
    d.points[1].price = prices.target;
    d.points[2].price = prices.stop;
    d.points[2].ms = d.points[0].ms;
    if (msToIdx(d.points[1].ms) < msToIdx(d.points[0].ms) + 1) d.points[1].ms = idxToMs(msToIdx(d.points[0].ms) + 1);
  }

  window.addEventListener("pointerup", () => {
    if (!drag) return;
    if (drag.moved) {
      record(drag.before);
      save();
    }
    drag = null;
  });

  // mouse em cima de um desenho: mostra as bolinhas e o cursor de mão
  container.addEventListener("pointermove", (e) => {
    mouse = local(e);
    if (drag || tool || !ready()) return;
    const pt = local(e);
    const hit = inPane(pt) ? hitTest(pt) : null;
    const id = hit?.d.id ?? null;
    container.classList.toggle("is-draw-hover", id !== null);
    // bolinha do meio de uma aresta ou borda do período: seta de redimensionar no eixo que ela mexe
    const { t, p } = hit && hit.handle >= 0 ? handleEdits(handlesFor(hit.d)[hit.handle]) : {};
    container.classList.toggle("is-draw-resize-ns", !!hit && hit.handle >= 0 && t === null);
    container.classList.toggle("is-draw-resize-ew", !!hit && hit.handle >= 0 && p === null);
    if (id !== hovered) {
      hovered = id;
      redraw();
    }
  });
  container.addEventListener("pointerleave", () => {
    mouse = null;
    container.classList.remove("is-draw-hover", "is-draw-resize-ns", "is-draw-resize-ew");
    if (hovered !== null && !drag) {
      hovered = null;
      redraw();
    }
  });

  // Shift apertado ou solto sem mexer o mouse: a prévia da linha de tendência (do raio ou do trecho do caminho) trava/destrava na hora
  let shiftHeld = false;
  let lastMove = null; // última posição da mira com uma ferramenta ativa
  const shiftChanged = (held) => {
    if (shiftHeld === held) return;
    shiftHeld = held;
    if (snappable() && lastMove) {
      const anchor = anchorFrom(lastMove);
      if (anchor) {
        draft.cursor = held ? snapTrend(anchor, lastMove) : anchor;
        redraw();
      }
    }
  };
  window.addEventListener("keydown", (e) => e.key === "Shift" && shiftChanged(true));
  window.addEventListener("keyup", (e) => e.key === "Shift" && shiftChanged(false));
  window.addEventListener("blur", () => shiftChanged(false));

  // desenho em andamento (já marcou o primeiro ponto)? botão direito, Esc ou Delete cancelam
  const drafting = () => !!(tool && draft?.points.length);
  container.addEventListener("contextmenu", (e) => {
    if (!drafting()) return;
    e.preventDefault();
    setTool(null);
  });

  document.addEventListener("keydown", (e) => {
    if (e.target.closest?.("input, textarea, select, [contenteditable]")) return;
    const key = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && !e.altKey && (key === "z" || key === "y")) {
      if (!container.getClientRects().length) return; // aba do gráfico de preço fechada: não mexe no que não se vê
      e.preventDefault();
      if (key === "y" || e.shiftKey) redo();
      else undo();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && (key === "c" || key === "v")) {
      if (!container.getClientRects().length) return; // aba do gráfico de preço fechada
      if (key === "c") {
        // texto selecionado na página: o Ctrl+C continua sendo do navegador
        if (!window.getSelection()?.toString() && copy()) e.preventDefault();
      } else if (clipboard) {
        e.preventDefault();
        if (!e.repeat) paste(); // tecla segurada cola uma vez só
      }
      return;
    }
    if (e.key === "Enter" && tool === "path" && drafting()) {
      e.preventDefault(); // o foco pode estar no botão da barra: o Enter o clicaria de novo
      finishPath();
    } else if ((e.key === "Delete" || e.key === "Backspace") && drafting()) {
      e.preventDefault();
      setTool(null);
    } else if (e.key === "Escape") {
      if (tool) setTool(null);
      else if (selected) {
        selected = null;
        redraw();
      }
    } else if ((e.key === "Delete" || e.key === "Backspace") && selected && !drag) {
      e.preventDefault();
      remove(selected);
    }
  });

  return {
    primitive,
    setTool,
    /** ferramenta escolhida ou desenho selecionado (o Esc os solta) */
    isActive: () => !!(tool || selected),
    /** ferramenta de desenho escolhida (o próximo clique é dela) */
    hasTool: () => !!tool,
    setVisible,
    isVisible: () => visible,
    /** linha de tendência, raio ou caminho em andamento: o Shift + clique dele trava o ângulo (a régua de medição não começa) */
    isSnapping: snappable,
    undo,
    redo,
    editStyle,
    /** exclui o desenho selecionado (um passo do desfazer); sem seleção, nada */
    removeSelected() {
      if (selected && !drag) remove(selected);
    },

    /** mira mexeu: com uma ferramenta ativa, o próximo ponto segue o mouse. true = esconder a tooltip */
    move(param) {
      if (!tool) return false;
      lastMove = param.point ? { point: param.point, logical: param.logical, paneIndex: param.paneIndex } : null;
      const anchor = anchorFrom(param);
      if (draft && anchor) {
        draft.cursor = snapping(param) ? snapTrend(anchor, param) : anchor;
        redraw();
      }
      return true;
    },

    /** moeda exibida: carrega os desenhos salvos dela (null = nenhuma) */
    setAsset(next) {
      if (next === asset) return;
      asset = next || null;
      const saved = asset ? loadAll()[asset] : null;
      items = loadItems(saved);
      selected = hovered = drag = null;
      notifyHistory(); // o histórico é o da moeda nova
      if (tool) setTool(null);
      else redraw();
    },
  };
}
