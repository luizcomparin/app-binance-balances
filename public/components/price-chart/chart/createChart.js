// Gráfico de preço com TradingView Lightweight Charts: linha ou velas, zoom/arrasto, janela de tempo
// e histórico sob demanda. Sobreposições, legenda e tooltip ficam nos módulos vizinhos.
import { isSimEnabled, simBox } from "../buySimulator.js";
import {
  candleCloseMs,
  formatAxisPrice,
  formatChartTime,
  formatCountdown,
  fromChartTime,
  futureBarCount,
  INTRADAY,
  priceFormatFor,
  toChartTime,
} from "./axis.js";
import { futureTimes } from "../maProjection.js";
import {
  AVG_HELP,
  buildMarkers,
  COLORS,
  drawOrderPreview,
  drawPriceLines,
  markerSizeScale,
  offscreenSummary,
  visibleMyOrders,
} from "./overlays.js";
import { createLegend, readHiddenItems, saveHiddenItems } from "./legend.js";
import { maColor, maLabel, maLabelColor, movingAverage } from "./movingAverage.js";
import { fixedIntervalMovingAverage } from "./fixedIntervalMa.js";
import { BandFill, bollinger } from "./bollinger.js";
import { alignMiningCost, MINING_COLOR, MINING_FILL } from "./miningCost.js";
import { LiquidationOverlay } from "./liquidationOverlay.js";
import { LiquidationBubbles } from "./liquidationBubbles.js";
import { createFuturesPanes } from "./futuresPanes.js";
import { createMeasureTool } from "./measureTool.js";
import { createDrawings } from "./drawings.js";
import { createPricePick } from "./pricePick.js";
import { createAlertLines } from "./alertLines.js";
import { createOrderLines } from "./orderLines.js";
import { editBlocked } from "../../order-edit/orderEdit.js";
import { createDrawingToolbar } from "./drawingToolbar.js";
import { createDrawingSettings } from "../drawingSettings.js";
import { defaultStyle } from "../drawingStyleLibrary.js";
import { candleTooltipHtml, createTooltip, lineHelpTooltipHtml, ordersTooltipHtml, simTooltipHtml } from "./tooltip.js";
import { quoteOf } from "../chartQuote.js";
import { isYahooAsset } from "../yahooAsset.js";
import { breakevenFitsAxis } from "../holding.js";

const LWC = window.LightweightCharts;
// margens padrão do eixo de preço no Lightweight Charts (scaleMargins), usadas nos painéis de baixo
const DEFAULT_MARGINS = { top: 0.2, bottom: 0.1 };
const RIGHT_OFFSET = 4; // folga (velas) à direita da última vela

/**
 * Cria o gráfico uma única vez; depois é só chamar update(opts) a cada mudança.
 * els = { container, wrap, legend }   handlers = { onNeedOlder, mountPaneSettings(key, el),
 *   onDrawingTool(tool | null) (ferramenta de desenho escolhida), getMyOrders() (ordens executadas da moeda para o
 *   preço médio das ordens: [{ time, side, qty, price }]),
 *   onOrderEdit(orderId, preço | null) (linha de ordem aberta solta em outro preço, ou clique duplo nela) }
 *
 * update(opts): opts = { asset, points, interval, mode, logScale (eixo de preço logarítmico), avg, orders: { buys, sells, totals },
 *                        openOrders: { buys, sells } | null, orderLineSettings: aparência das linhas delas (chart/openOrderStyle.js), projectedAvg, fixedAvg, dcaAvg, window, prepended,
 *                        indicators: [{ id, kind: "ma"|"bb", period, type?, mult?, interval?, smooth?, color, opacity, visible }],
 *                        fixedIntervals: { [intervalo]: velas } das médias com intervalo fixo (chart/fixedIntervalMa.js;
 *                        sem as velas do intervalo dela, a média fica vazia até elas chegarem),
 *                        volume: painel de volume ligado, volumeAverages: médias do volume ([{ id, kind: "vma", ... }]),
 *                        cvd: configurações do painel de CVD/Delta ({ type, color, opacity }) | null (desligado),
 *                        rsi: configurações do painel do RSI (chart/rsi.js) | null,
 *                        macd: configurações do painel do MACD (chart/macd.js) | null,
 *                        liquidation: resposta de /liquidation-map | null,
 *                        liquidationSettings: opções do mapa (chart/liquidationOverlay.js → LIQ_MAP_DEFAULT),
 *                        liquidationBubbles: { events, style, minUsd, pct, top, colors } das liquidações reais (chart/liquidationBubbles.js) | null,
 *                        liquidationPane: configurações do painel de liquidações (LIQ_PANE_DEFAULT; cores, lados, corretoras, limite),
 *                        futures: resposta de /futures-data | null (painéis de OI, long/short e funding),
 *                        futuresPanes: painéis de futuros ligados (["oi", "ls", "funding"] ou parte),
 *                        liquidations: resposta de /liquidations | null (painel de liquidações reais),
 *                        fearGreed: resposta de /fear-greed | PANE_LOADING | null (painel do Fear & Greed Index),
 *                        miningCost: resposta de /mining-cost | null (faixa do custo de mineração do BTC),
 *                        maProjection: { times, price, averages: [{ id, color, opacity, values }], focusColor, touched,
 *                                        touchText, curve: [{ time, price }] | null } | null (projetor de médias; times[0] = vela atual) }
 *   window: { fromMs, toMs } → mostra essa janela de tempo (novo período/moeda/vela); null → tudo
 *   prepended: n → n velas antigas foram adicionadas no início (mantém a posição da tela)
 */
export function createPriceChart(els, handlers = {}) {
  const { container, wrap } = els;

  const s = {
    series: null,
    mode: null,
    logScale: false, // eixo de preço logarítmico (só o painel 0; ver syncPriceScales)
    invertScale: false, // eixo invertido (quedas para cima): painel 0 + CVD, RSI e MACD (ver syncPriceScales)
    markersApi: null,
    priceLines: [],
    orderPreview: [], // prévia da ordem da boleta: [{ kind, price, title }]
    orderPreviewLines: [],
    points: null,
    interval: null,
    timeIndex: new Map(),
    precision: 4, // casas decimais do eixo (definidas pela grandeza do preço)
    timeVisible: null, // eixo de tempo mostrando horas (velas intradiárias)
    opts: null,
    hidden: readHiddenItems(), // itens escondidos pela legenda (salvos no navegador)
    priceFormat: null, // formato do eixo (as médias móveis usam o mesmo)
    inds: new Map(), // indicadores: id -> { series: [...], fill?, points, key, times, values }
    mining: null, // faixa do custo de mineração: { series: [baixa, alta], fill, points, data }
    proj: null, // projetor de médias: { data, series: [...], path (série do caminho do preço), markers }
    projBars: 0, // velas futuras do projetor (para a tela mostrar até o encontro)
    futureLast: null, // último tempo vazio das datas futuras do eixo (ms; setFuture)
  };

  const chart = LWC.createChart(container, {
    autoSize: true,
    layout: {
      background: { type: LWC.ColorType.Solid, color: "transparent" },
      textColor: "#9bb0d6",
      fontFamily: "Manrope, sans-serif",
      fontSize: 11,
      attributionLogo: true,
      // painéis de futuros abaixo do preço
      panes: { separatorColor: "rgba(255, 255, 255, 0.08)", separatorHoverColor: "rgba(77, 212, 255, 0.25)", enableResize: true },
    },
    grid: {
      vertLines: { color: "rgba(255, 255, 255, 0.04)" },
      horzLines: { color: "rgba(255, 255, 255, 0.05)" },
    },
    // mira livre (não gruda no fechamento): o simulador precisa do preço exato sob o mouse
    crosshair: { mode: LWC.CrosshairMode.Normal },
    rightPriceScale: { borderColor: "rgba(255, 255, 255, 0.08)" },
    timeScale: { borderColor: "rgba(255, 255, 255, 0.08)", rightOffset: RIGHT_OFFSET },
    localization: {
      locale: "pt-BR",
      timeFormatter: (t) => formatChartTime(t, INTRADAY.has(s.interval), s.interval === "1s"),
    },
  });

  // Eixo de tempo logo abaixo do painel de preço (acima do volume e dos outros painéis), não no fim da lista.
  // A biblioteca monta tudo numa tabela (uma linha por painel/divisória e a do eixo por último) e não tem
  // opção para isso: a linha do eixo é movida no DOM. Como ela insere cada painel novo *antes* da linha do
  // eixo, o observador devolve para o fim (na ordem) o que aparecer entre o painel de preço e o eixo.
  const table = container.querySelector("table");
  const timeAxisRow = table?.lastElementChild;
  if (timeAxisRow && timeAxisRow !== table.firstElementChild) {
    const placeTimeAxis = () => {
      if (timeAxisRow.parentNode !== table) return;
      const between = [];
      for (let el = table.firstElementChild?.nextElementSibling; el && el !== timeAxisRow; el = el.nextElementSibling) between.push(el);
      if (between.length) table.append(...between);
    };
    placeTimeAxis();
    new MutationObserver(placeTimeAxis).observe(table, { childList: true });
  }

  const tooltip = createTooltip(wrap, container);

  // Datas futuras no eixo de tempo: a biblioteca só escreve datas onde há ponto, então esta série (sem desenho, no
  // painel de preço) guarda só tempos vazios depois da última vela (setFuture). Ela faz o fim da escala de tempo
  // ficar lá na frente: enquadrar usa fitCandles (não fitContent) e as velas novas mantêm a tela (rangeToKeep, tick).
  const futureSeries = chart.addSeries(LWC.LineSeries, { lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false });

  // mapa de liquidação estimado (anexado à série principal; reanexado quando ela é recriada)
  const liquidation = new LiquidationOverlay(timeToX);
  // liquidações reais (Coinalyze) sobre o gráfico: perfil, bolhas ou maiores eventos; anexadas à série principal como o mapa
  const bubbles = new LiquidationBubbles();

  // painéis de volume, open interest, long/short e funding (mesmo eixo de tempo)
  const futures = createFuturesPanes(chart, wrap, { mountSettings: handlers.mountPaneSettings });

  // linhas dos alertas de preço, arrastáveis; criadas antes dos desenhos: em cima de uma delas, o arraste é dela
  const lineDeps = {
    container,
    getSeries: () => s.series,
    inPane: (pt) => {
      const pane = chart.paneSize(0);
      return !!pane && pt.x >= 0 && pt.y >= 0 && pt.x <= pane.width && pt.y <= pane.height;
    },
    isBusy: () => pricePick.active() || drawings.hasTool() || measure.busy(),
    round: (price) => Number(price.toFixed(Math.max(0, s.precision))),
  };
  const alertLines = createAlertLines({
    ...lineDeps,
    onMove: (id, price) => handlers.onAlertMove?.(id, price),
    onOpen: (id) => handlers.onAlertOpen?.(id),
  });

  // linhas das ordens abertas, manipuláveis no modo Negociável; depois dos alertas (que têm a vez) e antes dos desenhos
  const orderLines = createOrderLines({
    ...lineDeps,
    getOrders: () => {
      const oo = s.priceLines.length ? s.opts?.openOrders : null; // sem linhas na tela (trocando de moeda): nada a pegar
      if (!oo) return [];
      return [...(s.hidden.openBuys ? [] : oo.buys), ...(s.hidden.openSells ? [] : oo.sells)].map((it) => ({
        id: String(it.order.orderId),
        price: it.priceUSDT,
        movable: !editBlocked(it.order),
      }));
    },
    redraw: () => s.series && s.opts && s.priceLines.length && drawLines(),
    onEdit: (id, price) => handlers.onOrderEdit?.(id, price),
  });

  // ferramentas de desenho (linha de tendência, raio, horizontal, retângulo, canal, Fibonacci, caminho, medição) e a barra delas;
  // criadas antes da régua: nos cliques, a régua em andamento tem prioridade
  const toolbar = createDrawingToolbar(wrap, (tool) => drawings.setTool(tool), () => drawings.setVisible(!drawings.isVisible()), {
    onUndo: () => drawings.undo(),
    onRedo: () => drawings.redo(),
    onSettings: () => (drawingSettings.isOpen() ? drawingSettings.commit() : drawingSettings.open(drawings.editStyle())),
    onDelete: () => drawings.removeSelected(),
  });
  const drawingSettings = createDrawingSettings(wrap);
  const drawings = createDrawings(chart, {
    container,
    getSeries: () => s.series,
    getPoints: () => s.points,
    getInterval: () => s.interval,
    isBusy: () => measure.busy() || pricePick.active(),
    isLog: () => !!s.logScale,
    onToolChange: (tool) => {
      toolbar.setActive(tool);
      if (tool) pricePick.cancel(); // vai desenhar: o clique passa a ser do desenho
      handlers.onDrawingTool?.(tool);
    },
    getOrders: () => handlers.getMyOrders?.() || [],
    onVisibleChange: (visible) => toolbar.setVisible(visible),
    onHistoryChange: (h) => toolbar.setHistory(h),
    getDefaultStyle: defaultStyle,
    onSelectionChange: ({ id, configurable }) => {
      toolbar.setConfigurable(configurable);
      toolbar.setDeletable(!!id);
      drawingSettings.selectionChanged(id);
    },
    onOpenSettings: () => drawingSettings.open(drawings.editStyle()),
  });
  toolbar.setVisible(drawings.isVisible());

  // régua de medição (Shift + clique); anexada à série principal, como o mapa de liquidação
  const measure = createMeasureTool(chart, {
    getSeries: () => s.series,
    getPoints: () => s.points,
    getInterval: () => s.interval,
    isBlocked: () => drawings.isSnapping() || pricePick.active(),
  });

  // escolha de preço pela boleta; criada por último: nos cliques, desenhos e régua ainda a veem ativa e não agem
  const pricePick = createPricePick(chart, { container, wrap, getSeries: () => s.series, getPoints: () => s.points });

  // resumo das ordens abertas fora da faixa de preço visível
  const offTop = document.createElement("div");
  offTop.className = "lwc-offscreen top";
  const offBottom = document.createElement("div");
  offBottom.className = "lwc-offscreen bottom";
  // canto superior esquerdo: "↑ 7 vendas acima" + resumo do que está na tela (par · vela · período)
  const summary = document.createElement("div");
  summary.className = "lwc-offscreen summary";
  summary.hidden = true;
  const topBar = document.createElement("div");
  topBar.className = "lwc-topbar";
  topBar.append(offTop, summary);
  // legenda (linhas de preço médio, ordens...) na mesma barra, logo depois do resumo
  if (els.legend) topBar.append(els.legend);
  wrap.append(topBar, offBottom);

  // Tempo até a vela atual fechar, no eixo de preço logo abaixo da etiqueta do último preço (como no
  // TradingView). É um elemento HTML e não uma priceAxisView do primitive: essas não entram no arranjo que
  // afasta as etiquetas sobrepostas (ver drawings.js). Reposicionado a cada quadro (o eixo pode ser
  // arrastado sem evento da biblioteca); o DOM só é tocado quando algo muda.
  const countdown = document.createElement("div");
  countdown.className = "lwc-countdown";
  countdown.hidden = true;
  wrap.append(countdown);
  let countdownKey = "";
  // y do mouse no painel do preço (null fora dele): a etiqueta de preço do ponteiro fica por cima do contador
  let crosshairY = null;
  function updateCountdown() {
    requestAnimationFrame(updateCountdown);
    const last = s.points?.at(-1);
    const height = last && s.series ? chart.paneSize(0)?.height : 0;
    const y = height ? s.series.priceToCoordinate(last.close) : null;
    // no replay a última vela já fechou; num ativo do Yahoo a vela segue o pregão, não o relógio UTC: sem contador
    const closeMs = last && !s.opts?.replay && !isYahooAsset(s.opts?.asset) ? candleCloseMs(Date.now(), s.interval) : null;
    // etiqueta do ponteiro (~20 px, centrada no mouse) sobre o contador (y+10 a y+24): esconde o contador,
    // que é HTML e ficaria por cima do canvas da biblioteca
    const underCrosshair = crosshairY !== null && y !== null && crosshairY > y && crosshairY < y + 34;
    const show = y !== null && y >= 0 && y <= height && closeMs !== null && !underCrosshair;
    const width = show ? chart.priceScale("right").width() : 0;
    const up = s.mode !== "candle" || !last ? null : last.close >= last.open;
    const color = up === null ? COLORS.line : up ? COLORS.up : COLORS.down;
    const text = show ? formatCountdown(closeMs - Date.now()) : "";
    const key = show ? `${Math.round(y)}|${width}|${color}|${text}` : "";
    if (key === countdownKey) return;
    countdownKey = key;
    countdown.hidden = !show || !width;
    if (countdown.hidden) return;
    countdown.textContent = text;
    countdown.style.top = `${Math.round(y) + 10}px`;
    countdown.style.width = `${width}px`;
    countdown.style.background = color;
  }
  requestAnimationFrame(updateCountdown);

  const renderLegend = createLegend(els.legend, {
    onToggle(key) {
      if (!s.opts) return;
      s.hidden[key] = !s.hidden[key];
      saveHiddenItems(s.hidden);
      drawOverlays();
      updateOffscreen();
    },
    onFit: fit,
  });

  // enquadra todo o período carregado e volta a escala de preço para automática
  function fit() {
    lastFrom = null;
    fitCandles();
    chart.priceScale("right").applyOptions({ autoScale: true });
  }

  // todo o período carregado na tela (e as velas futuras do projetor, se ligado), com a folga de sempre à direita;
  // fitContent enquadraria também os tempos vazios das datas futuras
  function fitCandles() {
    const n = s.points?.length;
    if (n) chart.timeScale().setVisibleLogicalRange({ from: 0, to: n - 1 + s.projBars + RIGHT_OFFSET });
  }

  // tempos vazios das datas futuras depois da última vela ([] sem velas); s.futureLast = o último deles (ms)
  function setFuture() {
    const last = s.points?.at(-1)?.time;
    if (last === undefined) {
      s.futureLast = null;
      futureSeries.setData([]);
      return;
    }
    const times = futureTimes(last, s.interval, futureBarCount(s.points.length));
    s.futureLast = times.at(-1);
    futureSeries.setData(times.map((t) => ({ time: toChartTime(t, s.interval) })));
  }

  // ---------------------------------------------------------------------------
  // séries e dados
  // ---------------------------------------------------------------------------

  // preço da linha (avg, avgSell ou breakeven), ou null se ela foi escondida pela legenda
  const visibleLine = (key) => (s.hidden[key] ? null : s.opts?.[key]);

  // o eixo inclui o preço médio de compra (e o projetado), mas não o médio de venda, as ordens abertas nem as linhas
  // escondidas. O médio de venda costuma ficar bem acima do preço (vendas antigas) e, como chega com o P&L, depois
  // das velas, mudava a área padrão do eixo alguns segundos depois de abrir o gráfico (a linha continua desenhada,
  // e o valor dela fica na legenda mesmo fora da tela). O preço de empate só entra se não estiver absurdamente
  // longe do médio (ver breakevenFitsAxis)
  const autoscaleInfoProvider = (original) => {
    const res = original();
    if (!res?.priceRange) return res;
    const breakeven = breakevenFitsAxis(s.opts?.breakeven, s.opts?.avg) ? visibleLine("breakeven") : null;
    for (const v of [visibleLine("avg"), breakeven, s.opts?.projectedAvg, s.opts?.projectedSellAvg, s.opts?.fixedAvg, s.opts?.dcaAvg]) {
      if (v === null || v === undefined) continue;
      res.priceRange.minValue = Math.min(res.priceRange.minValue, v);
      res.priceRange.maxValue = Math.max(res.priceRange.maxValue, v);
    }
    return res;
  };

  function ensureSeries(mode) {
    if (s.series && s.mode === mode) return false;
    // a série antiga só sai depois que a nova existe: se o painel de preço ficasse vazio, a biblioteca
    // o removeria e os painéis de futuros subiriam de posição
    const old = s.series;
    removeIndicators(); // recriados depois, na nova série (a ordem de desenho é acertada por bringPriceToFront)
    removeMaProjection(); // idem

    s.series =
      mode === "candle"
        ? chart.addSeries(LWC.CandlestickSeries, {
            upColor: COLORS.up,
            downColor: COLORS.down,
            wickUpColor: COLORS.up,
            wickDownColor: COLORS.down,
            borderVisible: false,
            autoscaleInfoProvider,
          })
        : chart.addSeries(LWC.AreaSeries, {
            lineColor: COLORS.line,
            topColor: "rgba(77, 212, 255, 0.25)",
            bottomColor: "rgba(77, 212, 255, 0.02)",
            lineWidth: 2,
            autoscaleInfoProvider,
          });
    if (old) {
      old.detachPrimitive(liquidation);
      old.detachPrimitive(bubbles);
      old.detachPrimitive(measure.primitive);
      old.detachPrimitive(drawings.primitive);
      chart.removeSeries(old);
    }
    s.markersApi = LWC.createSeriesMarkers(s.series, []);
    s.series.attachPrimitive(liquidation);
    s.series.attachPrimitive(bubbles);
    s.series.attachPrimitive(measure.primitive);
    s.series.attachPrimitive(drawings.primitive);
    s.priceLines = [];
    s.orderPreviewLines = []; // foi embora com a série antiga
    alertLines.reattach();
    s.mode = mode;
    return true;
  }

  // Eixos de preço de todos os painéis: log/linear só no painel 0 (os de baixo sempre lineares), eixo
  // invertido no painel 0 e nos painéis que seguem a direção do preço (CVD, RSI e MACD; ver
  // futures.invertsWithPrice) e margens dos painéis de baixo (as do RSI no painel dele, o padrão da
  // biblioteca nos outros).
  // No Lightweight Charts 5.0.8, priceScale("right", i).applyOptions também grava as opções como padrão
  // do gráfico, e todo painel criado depois nasce com elas. Por isso, a cada update, confere o modo e as
  // margens de cada painel e corrige o que vazou; ao aplicar Normal num painel de baixo, o padrão também
  // volta para linear.
  function syncPriceScales() {
    const { Logarithmic, Normal } = LWC.PriceScaleMode;
    const main = chart.priceScale("right", 0);
    const want = s.logScale ? Logarithmic : Normal;
    const changed = main.options().mode !== want;
    // escala manual: a biblioteca não converte a faixa ao trocar linear/log (o preço sairia da tela)
    const manual = changed ? getPriceWindow() : null;
    if (changed) main.applyOptions({ mode: want }); // aqui o padrão do gráfico também vira `want`
    if (manual) {
      if (Math.min(manual.top, manual.bottom) > 0) setPriceWindow(manual);
      else main.setAutoScale(true); // faixa com preço negativo não existe em log
    }
    if (main.options().invertScale !== s.invertScale) main.applyOptions({ invertScale: s.invertScale });
    const panes = chart.panes().length;
    for (let i = 1; i < panes; i++) {
      // a inversão também vaza para o padrão: cada painel de baixo recebe a sua explicitamente
      const invert = s.invertScale && futures.invertsWithPrice(i);
      if (chart.priceScale("right", i).options().invertScale !== invert) chart.priceScale("right", i).applyOptions({ invertScale: invert });
      // painel nascido em log (padrão contaminado) ou padrão acabou de virar log: Normal no painel e no padrão
      if (chart.priceScale("right", i).options().mode !== Normal || (changed && s.logScale && i === 1)) {
        chart.priceScale("right", i).applyOptions({ mode: Normal });
      }
      const margins = futures.scaleMarginsOf(i) || DEFAULT_MARGINS;
      const cur = chart.priceScale("right", i).options().scaleMargins;
      if (cur.top !== margins.top || cur.bottom !== margins.bottom) chart.priceScale("right", i).applyOptions({ scaleMargins: margins });
    }
  }

  // Instante (ms) → x no eixo de tempo, interpolando dentro da vela (o mapa de liquidação é por hora,
  // mas o gráfico pode estar em velas diárias). Antes da primeira vela → null.
  function timeToX(ms) {
    const pts = s.points;
    if (!pts?.length || ms < pts[0].time) return null;
    let lo = 0;
    let hi = pts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (pts[mid].time <= ms) lo = mid;
      else hi = mid - 1;
    }
    const step = lo + 1 < pts.length ? pts[lo + 1].time - pts[lo].time : lo > 0 ? pts[lo].time - pts[lo - 1].time : 1;
    const frac = Math.min(1, Math.max(0, (ms - pts[lo].time) / step));
    // logicalToCoordinate só aceita índices inteiros (com fração devolve null): interpola entre velas
    const ts = chart.timeScale();
    const x = ts.logicalToCoordinate(lo);
    if (x === null) return null;
    const next = ts.logicalToCoordinate(lo + 1);
    const prev = lo > 0 ? ts.logicalToCoordinate(lo - 1) : null;
    const spacing = next !== null ? next - x : prev !== null ? x - prev : 0;
    return x + (frac - 0.5) * spacing;
  }

  // Mostra a janela [fromMs, toMs] (toMs null = até a última vela); fromMs <= início dos dados = tudo
  // --- faixa de preço manual (painel de preço) ---

  // preços no topo e na base do painel; null = escala automática
  function getPriceWindow() {
    if (!s.points?.length || chart.priceScale("right", 0).options().autoScale) return null;
    const top = s.series.coordinateToPrice(0);
    const bottom = s.series.coordinateToPrice(chart.paneSize(0).height);
    return Number.isFinite(top) && Number.isFinite(bottom) && top !== bottom ? { top, bottom } : null;
  }

  // Põe os preços dados no topo e na base do painel. A biblioteca só aceita a faixa em valores internos (em
  // log, uma fórmula que muda com os preços), então mede em pixels o efeito de duas faixas de teste:
  // y(preço) = base − ((interno(preço) − from) / tamanho) × alt, com base e alt fixos.
  function setPriceWindow({ top, bottom }) {
    const scale = chart.priceScale("right", 0);
    const y = (price) => s.series.priceToCoordinate(price);
    const height = chart.paneSize(0).height;
    const top1 = y(top);
    const bottom1 = y(bottom);
    const range = scale.getVisibleRange();
    if (!range || !height || top1 === null || bottom1 === null) return;
    const { from, to } = range;
    const size = to - from;
    scale.setVisibleRange({ from, to: to + size });
    const base = 2 * y(top) - top1;
    scale.setVisibleRange({ from: from + size, to: to + size });
    const alt = y(top) - top1;
    const raw = (y1) => from + ((base - y1) / alt) * size;
    const newSize = ((raw(top1) - raw(bottom1)) * alt) / height;
    const newFrom = raw(top1) - (base / alt) * newSize;
    if (Number.isFinite(newFrom) && newSize > 0) scale.setVisibleRange({ from: newFrom, to: newFrom + newSize });
    else scale.setAutoScale(true);
    // setVisibleRange desliga a escala automática também no padrão do gráfico (mesmo vazamento descrito em
    // syncPriceScales): devolve, senão os painéis criados depois nasceriam com a escala parada
    chart.options().rightPriceScale.autoScale = true;
  }

  // A altura do painel de preço leva alguns quadros para assentar depois da carga, e a margem em pixels da
  // biblioteca muda a faixa junto: reaplica a cada mudança de altura, até ~0,5 s ou a pessoa mexer no gráfico
  function holdPriceWindow(prices, points) {
    let height = null;
    let frames = 30;
    const step = () => {
      if (s.points !== points || lastInteraction > -Infinity) return;
      if (height !== null && chart.priceScale("right", 0).options().autoScale) return; // Ajustar zoom
      const now = chart.paneSize(0).height;
      if (now !== height) setPriceWindow(prices);
      height = now;
      if (--frames) requestAnimationFrame(step);
    };
    step();
  }

  function setSummary(text) {
    summary.textContent = text || "";
    summary.hidden = !text;
  }

  function showWindow(win) {
    const first = s.points?.[0]?.time;
    const last = s.points?.at(-1)?.time;
    if (first === undefined) return;
    lastFrom = null; // enquadrar não é arrastar
    lastInteraction = -Infinity; // nem conta como rolagem da pessoa (onUserRange)
    const toEnd = !win?.toMs || win.toMs >= last;
    const points = s.points;
    // a biblioteca pode reajustar o espaçamento das velas no quadro seguinte (ex.: ao trocar
    // o tamanho da vela) e desfazer a janela; reaplica uma vez se os dados ainda forem os mesmos
    const applyTwice = (apply) => {
      apply();
      requestAnimationFrame(() => {
        if (s.points !== points) return;
        lastFrom = null;
        apply();
      });
    };
    // projetor de médias ligado e janela encostada na última vela: a tela vai até o fim das velas futuras
    // dele, por índice lógico (as velas futuras têm índice mesmo antes de a série do projetor ter dados)
    if (toEnd && s.projBars) {
      const from = win ? Math.max(win.fromMs, first) : first;
      const fromIdx = Math.max(0, points.findIndex((p) => p.time >= from));
      const end = points.length - 1 + s.projBars;
      // folga de ~160 px depois do encontro: o rótulo do marcador (centrado no ponto) não é cortado nem fica
      // embaixo das etiquetas das linhas de preço médio/ordens, no canto direito
      const width = chart.paneSize(0)?.width || 800;
      const pad = Math.max(2, Math.ceil((160 * (end - fromIdx)) / Math.max(200, width - 160)));
      const range = { from: fromIdx, to: end + pad };
      applyTwice(() => chart.timeScale().setVisibleLogicalRange(range));
      return;
    }
    if (!win || win.fromMs <= first) {
      if (toEnd) {
        applyTwice(fitCandles);
        return;
      }
    }
    const from = Math.max(win.fromMs, first);
    const to = win.toMs ? Math.min(win.toMs, last) : last;
    const range = { from: toChartTime(from, s.interval), to: toChartTime(to, s.interval) };
    applyTwice(() => chart.timeScale().setVisibleRange(range));
  }

  // A biblioteca mede a posição da tela a partir do último ponto de todas as séries, inclusive os tempos vazios das
  // datas futuras e as velas futuras do projetor de médias: refazer qualquer um deles andaria a tela. Trecho visível
  // (índices) para o update devolver no fim. Entrou ou saiu vela no fim (replay) com a última vela na tela: o trecho
  // anda junto, para a tela acompanhar o fim do gráfico. `prepended` = velas antigas que entraram no começo
  function rangeToKeep(points, prepended) {
    if (!s.points?.length || !points?.length) return null;
    const range = chart.timeScale().getVisibleLogicalRange();
    if (!range) return null;
    const sameLast = points.at(-1).time === s.points.at(-1).time;
    if (sameLast || range.to < s.points.length - 1) return range;
    const moved = points.length - s.points.length - prepended;
    return { from: range.from + moved, to: range.to + moved };
  }

  function restoreRange({ from, to }, prepended) {
    const now = chart.timeScale().getVisibleLogicalRange();
    if (!now || Math.abs(now.to - to - prepended) < 0.01) return; // não saiu do lugar
    lastFrom = null; // não é um arrasto
    chart.timeScale().setVisibleLogicalRange({ from: from + prepended, to: to + prepended });
  }

  function setSeriesData(prepended, win) {
    const range = prepended ? chart.timeScale().getVisibleLogicalRange() : null;
    s.timeIndex = new Map();
    const candle = s.mode === "candle";
    const data = s.points.map((p, i) => {
      const time = toChartTime(p.time, s.interval);
      s.timeIndex.set(time, i);
      return candle ? { time, open: p.open, high: p.high, low: p.low, close: p.close } : { time, value: p.close };
    });
    // formato por série (e não global): os painéis de futuros têm formatos próprios (B/M, %, funding)
    const base = priceFormatFor(s.points.at(-1)?.close);
    const priceFormat = { type: "custom", minMove: base.minMove, precision: base.precision, formatter: (p) => formatAxisPrice(p, base.precision) };
    s.precision = base.precision;
    s.priceFormat = priceFormat;
    s.series.applyOptions({ priceFormat });
    // a escala usa o formato da série mais ao fundo, que é a das datas futuras: sem isto o eixo inteiro sai com 2 casas
    futureSeries.applyOptions({ priceFormat });
    s.series.setData(data);
    setFuture();

    if (range) {
      lastFrom = null; // o deslocamento abaixo não é um arrasto
      chart.timeScale().setVisibleLogicalRange({ from: range.from + prepended, to: range.to + prepended });
    } else if (win !== undefined) {
      showWindow(win);
    }
  }

  // ---------------------------------------------------------------------------
  // indicadores: média móvel = 1 linha; Bollinger = 3 linhas (superior, média, inferior) + preenchimento
  // ---------------------------------------------------------------------------

  const lineOptions = { lineWidth: 2, priceLineVisible: false, crosshairMarkerVisible: false };

  function removeIndicator(ind) {
    if (ind.fill) ind.series[0].detachPrimitive(ind.fill);
    for (const series of ind.series) chart.removeSeries(series);
  }

  function removeIndicators() {
    for (const ind of s.inds.values()) removeIndicator(ind);
    s.inds.clear();
  }

  function createIndicator(m) {
    if (m.kind === "bb") {
      const ind = {
        series: [
          chart.addSeries(LWC.LineSeries, { ...lineOptions, lineWidth: 1, lineStyle: LWC.LineStyle.Dashed }), // média
          chart.addSeries(LWC.LineSeries, { ...lineOptions, lineWidth: 1 }), // superior
          chart.addSeries(LWC.LineSeries, { ...lineOptions, lineWidth: 1 }), // inferior
        ],
        fill: new BandFill(),
      };
      ind.series[0].attachPrimitive(ind.fill);
      return ind;
    }
    return { series: [chart.addSeries(LWC.LineSeries, lineOptions)] };
  }

  // linha com ponto vazio onde ainda não há valor (aquecimento), para manter o alinhamento com as velas
  function lineData(times, values) {
    return times.map((time, i) => (values[i] === null ? { time } : { time, value: values[i] }));
  }

  // média com intervalo fixo diferente da vela do gráfico (ex.: EMA 50 · S no 1h): calculada nas velas dele
  const isFixedMa = (m) => m.kind === "ma" && !!m.interval && m.interval !== s.interval;

  // valores de uma média móvel do preço alinhados a `points`
  function maValues(m, points) {
    if (!isFixedMa(m)) return movingAverage(points, m.period, m.type);
    const htf = s.opts?.fixedIntervals?.[m.interval];
    if (!htf) return new Array(points.length).fill(null); // velas do intervalo fixo a caminho
    return fixedIntervalMovingAverage(points, htf, { period: m.period, type: m.type, smooth: m.smooth !== false, interval: s.interval, htfInterval: m.interval });
  }

  function drawIndicators() {
    const visible = (s.opts.indicators || []).filter((m) => m.visible);
    const ids = new Set(visible.map((m) => m.id));
    for (const [id, ind] of s.inds) {
      if (ids.has(id)) continue;
      removeIndicator(ind);
      s.inds.delete(id);
    }
    const priceFormat = s.priceFormat ? { priceFormat: s.priceFormat } : {};
    for (const m of visible) {
      let ind = s.inds.get(m.id);
      if (!ind) {
        ind = createIndicator(m);
        s.inds.set(m.id, ind);
      }
      const color = maColor(m);
      if (m.kind === "bb") {
        const [basis, upper, lower] = ind.series;
        basis.applyOptions({ color, title: `BB ${m.period} ${String(m.mult).replace(".", ",")}`, ...priceFormat });
        upper.applyOptions({ color, ...priceFormat });
        lower.applyOptions({ color, ...priceFormat });
      } else {
        ind.series[0].applyOptions({ color, priceLineColor: maLabelColor(m), title: maLabel(m), ...priceFormat });
      }

      // recalcula só quando mudam as velas ou os parâmetros; a cor do preenchimento muda sempre
      const key =
        m.kind === "bb"
          ? `bb|${m.period}|${m.mult}|${s.interval}`
          : `${m.type}|${m.period}|${s.interval}${isFixedMa(m) ? `|${m.interval}|${m.smooth !== false}` : ""}`;
      // média fixa: recalcula também quando chegam velas do intervalo dela
      const htf = isFixedMa(m) ? s.opts?.fixedIntervals?.[m.interval] ?? null : null;
      const fillColor = maColor({ color: m.color, opacity: m.opacity * 0.12 });
      if (ind.points === s.points && ind.key === key && ind.htf === htf) {
        if (ind.fill && ind.fillColor !== fillColor) {
          ind.fillColor = fillColor;
          ind.fill.setData(ind.times, ind.values.upper, ind.values.lower, fillColor);
        }
        continue;
      }
      ind.points = s.points;
      ind.key = key;
      ind.htf = htf;
      ind.times = s.points.map((p) => toChartTime(p.time, s.interval));
      if (m.kind === "bb") {
        ind.values = bollinger(s.points, m.period, m.mult);
        ind.series[0].setData(lineData(ind.times, ind.values.basis));
        ind.series[1].setData(lineData(ind.times, ind.values.upper));
        ind.series[2].setData(lineData(ind.times, ind.values.lower));
        ind.fillColor = fillColor;
        ind.fill.setData(ind.times, ind.values.upper, ind.values.lower, fillColor);
      } else {
        ind.values = maValues(m, s.points);
        ind.series[0].setData(lineData(ind.times, ind.values));
      }
    }
  }

  // ---------------------------------------------------------------------------
  // custo de mineração do BTC: duas linhas (energia barata e cara) + preenchimento entre elas
  // ---------------------------------------------------------------------------

  function removeMiningCost() {
    if (!s.mining) return;
    s.mining.series[0].detachPrimitive(s.mining.fill);
    for (const series of s.mining.series) chart.removeSeries(series);
    s.mining = null;
  }

  function drawMiningCost() {
    const data = s.opts.miningCost;
    if (!data?.rows?.length) return removeMiningCost();
    if (!s.mining) {
      // fora da escala automática: a faixa pode estar longe do preço (ex.: 7 dias) e achataria as velas
      const opts = { ...lineOptions, lineWidth: 1, color: MINING_COLOR, autoscaleInfoProvider: () => null };
      s.mining = { series: [chart.addSeries(LWC.LineSeries, opts), chart.addSeries(LWC.LineSeries, opts)], fill: new BandFill() };
      s.mining.series[0].attachPrimitive(s.mining.fill);
    }
    const m = s.mining;
    if (s.priceFormat) for (const series of m.series) series.applyOptions({ priceFormat: s.priceFormat });
    if (m.points === s.points && m.data === data) return;
    m.points = s.points;
    m.data = data;
    const times = s.points.map((p) => toChartTime(p.time, s.interval));
    const { low, high } = alignMiningCost(s.points, data.rows);
    m.series[0].setData(lineData(times, low));
    m.series[1].setData(lineData(times, high));
    m.fill.setData(times, high, low, MINING_FILL);
  }

  // ---------------------------------------------------------------------------
  // projetor de médias: continuação tracejada das médias, caminho do preço (pontilhado), ponto de
  // encontro (marcador) e a curva de encontro; tudo nas velas futuras
  // ---------------------------------------------------------------------------

  function removeMaProjection() {
    if (!s.proj) return;
    s.proj.markers?.detach?.();
    for (const series of s.proj.series) chart.removeSeries(series);
    s.proj = null;
  }

  function drawMaProjection() {
    const data = s.opts.maProjection || null;
    // mesmos dados e mesma vela: mantém as séries (recriá-las a cada vela do tempo real reajustaria a escala de tempo,
    // porque elas se estendem para depois da última vela)
    if (s.proj?.data === data && s.proj.interval === s.interval) {
      if (s.priceFormat) for (const series of s.proj.series) series.applyOptions({ priceFormat: s.priceFormat });
      return;
    }
    removeMaProjection();
    if (!data) return;
    const base = { ...lineOptions, lastValueVisible: false, ...(s.priceFormat ? { priceFormat: s.priceFormat } : {}) };
    const times = data.times.map((t) => toChartTime(t, s.interval));
    const line = (values, opts) => {
      const series = chart.addSeries(LWC.LineSeries, { ...base, ...opts });
      series.setData(values.map((value, i) => ({ time: times[i], value })));
      return series;
    };
    const series = data.averages.map((a) =>
      line(a.values, { color: maColor({ color: a.color, opacity: a.opacity * 0.7 }), lineStyle: LWC.LineStyle.Dashed })
    );
    if (data.curve) {
      const curve = chart.addSeries(LWC.LineSeries, { ...base, lineWidth: 1, color: "rgba(229, 236, 255, 0.45)", lineStyle: LWC.LineStyle.SparseDotted });
      curve.setData(data.curve.map((c) => ({ time: toChartTime(c.time, s.interval), value: c.price })));
      series.push(curve);
    }
    const path = line(data.price, {
      color: "rgba(229, 236, 255, 0.8)",
      lineStyle: LWC.LineStyle.Dotted,
      // sem a folga em pixels que a biblioteca reserva para o marcador do encontro: ela mudaria a escala de preço de
      // todo o gráfico ao ligar ou ocultar a projeção
      autoscaleInfoProvider: (original) => {
        const res = original();
        return res && { priceRange: res.priceRange };
      },
    });
    series.push(path);
    s.proj = { data, interval: s.interval, series, path, markers: LWC.createSeriesMarkers(path, []) };
    setProjectionMarker();
  }

  // ponto de encontro no fim do caminho (entregue de novo no fim do update, como as bolinhas: ver drawMarkers)
  function setProjectionMarker() {
    if (!s.proj) return;
    const { data } = s.proj;
    s.proj.markers.setMarkers([
      {
        time: toChartTime(data.times.at(-1), s.interval),
        position: "inBar",
        shape: "circle",
        color: data.touched ? maColor({ color: data.focusColor, opacity: 1 }) : "rgba(229, 236, 255, 0.8)",
        text: data.touchText,
        size: 1,
      },
    ]);
  }

  // Velas/linha do preço na frente das outras séries do painel 0 (médias, Bollinger, projetor, custo de
  // mineração), que são criadas depois e por isso ficariam por cima. As linhas de preço (preço médio,
  // ordens) e as bolinhas das ordens são da série principal e vêm junto.
  function bringPriceToFront() {
    const last = chart.panes()[0].getSeries().length - 1;
    if (s.series.seriesOrder() !== last) s.series.setSeriesOrder(last);
  }

  // linhas de preço, marcadores e legenda (tudo que depende de opts/hidden)
  function drawOverlays() {
    drawLines();
    drawPreviewLines();
    drawMarkers();
    renderLegend(s.opts, s.hidden);
  }

  function drawLines() {
    s.priceLines = drawPriceLines(s.series, s.priceLines, s.opts, s.hidden, orderLines.active(), (order) => orderLines.isEnabled() && !editBlocked(order));
  }

  // prévia da ordem da boleta (só com velas na tela)
  function drawPreviewLines() {
    for (const line of s.orderPreviewLines) s.series.removePriceLine(line);
    s.orderPreviewLines = s.points?.length ? s.orderPreview.map((p) => drawOrderPreview(s.series, p)) : [];
  }

  // Bolinhas das ordens executadas. A biblioteca guarda a posição (índice no eixo de tempo) de cada
  // marcador ao recebê-lo e só refaz a conta quando mudam os dados da série principal. Como o eixo de
  // tempo junta os instantes de TODAS as séries, os marcadores têm de ser entregues depois que as outras
  // séries (indicadores e painéis) receberam os dados: ao trocar o tamanho de vela, elas ainda têm os
  // instantes da vela anterior, e as bolinhas ficariam deslocadas.
  function drawMarkers() {
    s.sizeOf = markerSizeScale(s.opts.orders.totals);
    s.markersApi.setMarkers(buildMarkers(visibleMyOrders(s.opts.orders, s.hidden), s.points, s.interval, s.sizeOf));
  }

  // ---------------------------------------------------------------------------
  // ordens abertas fora da área visível
  // ---------------------------------------------------------------------------

  function updateOffscreen() {
    const oo = s.opts?.openOrders;
    const height = s.series ? chart.paneSize(0)?.height : 0;
    if (!oo || !height) {
      offTop.hidden = offBottom.hidden = true;
      return;
    }
    const { top, bottom } = offscreenSummary(
      oo,
      s.hidden,
      s.series.coordinateToPrice(0),
      s.series.coordinateToPrice(height)
    );
    offTop.textContent = top;
    offBottom.textContent = bottom;
    // embaixo do painel de preço (com os painéis de futuros, o fim do gráfico fica mais abaixo)
    offBottom.style.top = `${height - 24}px`;
    offBottom.style.bottom = "auto";
    offTop.hidden = !top;
    offBottom.hidden = !bottom;
  }

  let offscreenFrame = 0;
  const scheduleOffscreen = () => {
    cancelAnimationFrame(offscreenFrame);
    offscreenFrame = requestAnimationFrame(updateOffscreen);
  };

  // ---------------------------------------------------------------------------
  // histórico sob demanda
  // ---------------------------------------------------------------------------

  // Perto do começo dos dados, indo para trás *e* com o usuário mexendo no gráfico: pede mais histórico.
  // (enquadrar/ajustar também leva a visão ao início dos dados, mas isso não é arrastar)
  let lastFrom = null;
  let lastInteraction = -Infinity;
  for (const type of ["pointerdown", "pointermove", "mousedown", "mousemove", "wheel", "touchmove"]) {
    container.addEventListener(
      type,
      (e) => {
        const isMove = type === "pointermove" || type === "mousemove";
        if (!isMove || e.buttons) lastInteraction = performance.now();
      },
      { capture: true, passive: true }
    );
  }
  chart.timeScale().subscribeVisibleLogicalRangeChange((range) => {
    scheduleOffscreen();
    if (!range) return;
    const goingBack = lastFrom !== null && range.from < lastFrom - 0.01;
    lastFrom = range.from;
    const userMoving = performance.now() - lastInteraction < 1000;
    if (userMoving) handlers.onUserRange?.();
    if (goingBack && userMoving && range.from < 10) handlers.onNeedOlder?.();
  });

  // ---------------------------------------------------------------------------
  // tooltip e simulador
  // ---------------------------------------------------------------------------

  // Etiqueta de preço médio (dinâmico de compra/venda, empate do ciclo ou fixo) sob o mouse? (desenhada no canto direito da área)
  function lineLabelAt(point) {
    const width = chart.paneSize(0)?.width;
    if (!width) return null;
    for (const key of ["avg", "avgSell", "breakeven", "fixedAvg"]) {
      const price = visibleLine(key);
      if (!price) continue;
      const y = s.series.priceToCoordinate(price);
      const labelWidth = AVG_HELP[key].title.length * 7 + 16; // ≈ largura do texto da etiqueta
      if (y !== null && Math.abs(y - point.y) <= 9 && point.x >= width - labelWidth) return AVG_HELP[key];
    }
    return null;
  }

  chart.subscribeCrosshairMove((param) => {
    scheduleOffscreen();
    crosshairY = param.point && !param.paneIndex ? param.point.y : null;
    futures.crosshair(param.point && param.logical !== undefined ? Math.round(param.logical) : null);
    // medindo ou desenhando: o ponto seguinte segue o mouse (sem tooltip da vela)
    if (measure.move(param) || drawings.move(param) || pricePick.active()) return tooltip.hide();
    if (!s.series || !s.points || !param.point || param.time === undefined) return tooltip.hide();
    if (param.paneIndex) return tooltip.hide(); // mouse nos painéis de futuros: só os títulos mostram os valores

    // simulador de compra ligado: a caixa dele vai embaixo do conteúdo padrão (vela, ordens ou explicação da linha)
    let sim = null;
    if (isSimEnabled()) {
      const price = s.series.coordinateToPrice(param.point.y);
      if (price !== null) sim = simBox(price);
    }
    const show = (html, cls = "") => {
      if (!sim) return html === null ? tooltip.hide() : tooltip.show(param.point, html, cls);
      const simHtml = simTooltipHtml(sim);
      tooltip.show(param.point, html === null ? simHtml : `${html}<div class="tt-sep"></div>${simHtml}`, `${cls} sim ${sim.status}`);
    };

    // mouse na etiqueta (lado direito) de uma linha de preço médio → explicação dela
    const help = lineLabelAt(param.point);
    if (help) return show(lineHelpTooltipHtml(help), "help");

    const idx = s.timeIndex.get(param.time);
    if (idx === undefined) return show(null);
    const currentPrice = s.points.at(-1)?.close ?? null;
    const atCandle = visibleMyOrders(s.opts.orders, s.hidden).filter((m) => m.idx === idx);

    // mouse em cima de um marcador → detalhes da(s) ordem(ns); bolinhas maiores têm área maior
    const hovered = atCandle.filter((m) => {
      const y = s.series.priceToCoordinate(m.y);
      return y !== null && Math.abs(y - param.point.y) <= 4 + 4 * (s.sizeOf?.(m) ?? 1);
    });
    if (hovered.length) return show(ordersTooltipHtml(hovered, currentPrice));

    // senão → a vela sob o mouse
    const title = formatChartTime(param.time, INTRADAY.has(s.interval), s.interval === "1s");
    show(candleTooltipHtml(title, s.points[idx], s.mode === "candle", atCandle, quoteOf(s.opts.asset)));
  });

  // ---------------------------------------------------------------------------
  // API
  // ---------------------------------------------------------------------------

  return {
    fit,

    /** próximo clique no painel de preço devolve o preço: onEnd(preço | null se cancelado). false = sem velas ainda */
    pickPrice(onEnd) {
      drawings.setTool(null);
      measure.clear();
      return pricePick.start(onEnd);
    },
    cancelPickPrice: () => pricePick.cancel(),

    /** próximo clique no gráfico devolve a vela (início do replay): onEnd(abertura em ms | null se cancelado) */
    pickCandle(onEnd) {
      drawings.setTool(null);
      measure.clear();
      return pricePick.start(onEnd, "candle");
    },

    /** há algo no gráfico que o Esc cancela: escolha, ferramenta, desenho selecionado ou régua */
    isBusy: () => pricePick.active() || drawings.isActive() || measure.active() || drawingSettings.isOpen(),

    /** linhas dos alertas de preço da moeda: [{ id, price, title }] ([] = tira) */
    setAlertLines: (lines) => alertLines.set(lines),
    /** espessura e traço das linhas dos alertas: { width, style } */
    setAlertLineStyle: (style) => alertLines.setStyle(style),

    /** linhas das ordens abertas manipuláveis (modo Negociável): selecionar, arrastar e clique duplo */
    setOrdersEditable: (on) => orderLines.setEnabled(on),
    /** a linha arrastada volta ao preço da ordem */
    releaseOrderLine: () => orderLines.release(),

    /** preço sob o mouse no painel de preço, ou null (atalho de criar alerta) */
    cursorPrice() {
      const price = crosshairY === null ? null : s.series?.coordinateToPrice(crosshairY);
      return price > 0 ? Number(price.toFixed(Math.max(0, s.precision))) : null;
    },

    /** linhas de prévia da ordem da boleta: [{ kind, price, title }] ([] = tira) */
    setOrderPreview(preview) {
      s.orderPreview = preview;
      drawPreviewLines();
    },

    update(opts) {
      const kept = opts.window === undefined ? rangeToKeep(opts.points, opts.prepended || 0) : null;
      s.opts = opts;
      // antes de enquadrar a janela (revealProjection): quantas velas futuras o projetor desenha
      const proj = opts.maProjection;
      s.projBars = proj ? Math.max(proj.times.length, proj.curve?.length ?? 0) - 1 : 0;
      const recreated = ensureSeries(opts.mode);
      const dataChanged = recreated || opts.points !== s.points;
      s.points = opts.points;
      if (s.interval && opts.interval !== s.interval) measure.clear(); // outra vela: a medida não vale mais
      s.interval = opts.interval;
      drawings.setAsset(opts.asset);
      s.logScale = !!opts.logScale; // aplicado no fim (syncPriceScales), depois de criados os painéis
      s.invertScale = !!opts.invertScale; // idem
      // só mexe nas opções do eixo de tempo quando mudam (mudar provoca reajuste de layout)
      // (na vela de 1s, também os segundos)
      const timeVisible = INTRADAY.has(opts.interval) && (opts.interval === "1s" ? "s" : true);
      if (timeVisible !== s.timeVisible) {
        s.timeVisible = timeVisible;
        chart.applyOptions({ timeScale: { timeVisible: !!timeVisible, secondsVisible: timeVisible === "s" } });
      }

      if (dataChanged) setSeriesData(opts.prepended || 0, opts.window);
      else if (opts.window !== undefined) showWindow(opts.window);

      drawOverlays();
      drawIndicators();
      drawMaProjection();
      drawMiningCost();
      if (kept) restoreRange(kept, opts.prepended || 0);
      bringPriceToFront();
      setSummary(opts.summary);
      liquidation.setData(opts.liquidation || null, opts.liquidationSettings);
      bubbles.setData(opts.liquidationBubbles || null);
      // primeiro a altura final do gráfico, depois os painéis (as alturas deles partem dela)
      // (volume, CVD, RSI e MACD, quando ligados + os de futuros ligados, quando há dados + 1 de liquidações reais + 1 do Fear & Greed;
      // RSI, Fear & Greed e MACD contam 1,5, 1,5 e 1,3: a altura padrão deles é maior, PANE_DEFAULT_HEIGHTS)
      const futPanes = opts.futures ? opts.futuresPanes || [] : [];
      const volume = opts.volume !== false;
      const cvd = opts.cvd || null;
      const rsi = opts.rsi || null;
      const macd = opts.macd || null;
      wrap.style.setProperty(
        "--sub-panes",
        s.points?.length ? (volume ? 1 : 0) + (cvd ? 1 : 0) + (rsi ? 1.5 : 0) + (macd ? 1.3 : 0) + futPanes.length + (opts.liquidations ? 1 : 0) + (opts.fearGreed ? 1.5 : 0) : 0
      );
      futures.setLiquidationSettings(opts.liquidationPane || null); // antes do update: as Corretoras mudam a soma por vela
      futures.update(s.points, s.interval, opts.futures || null, opts.liquidations || null, futPanes, volume);
      futures.setVolumeAverages(volume ? (opts.volumeAverages || []).filter((m) => m.visible) : []);
      futures.setVolumeQuote(isYahooAsset(opts.asset) ? quoteOf(opts.asset) : null); // volume na moeda do ativo do Yahoo
      futures.setCvd(cvd);
      futures.setRsi(rsi);
      futures.setMacd(macd);
      futures.setFearGreed(opts.fearGreed || null);
      drawMarkers(); // de novo, agora com o eixo de tempo final (ver drawMarkers)
      setProjectionMarker();
      syncPriceScales();
      scheduleOffscreen();
    },

    /**
     * Caminho rápido do tempo real: `points` = as velas atuais com a última trocada ou uma nova no fim. Atualiza
     * só a última vela da série principal e o último valor das médias móveis e do Bollinger (series.update), sem
     * refazer o resto (painéis, sobreposições), que fica para o próximo update(). Devolve false se não deu
     * (sem gráfico, ou as velas mudaram de outro jeito): aí é preciso um update() completo.
     */
    tick(points) {
      if (!s.series || !s.opts || !s.points?.length || !points?.length) return false;
      const appended = points.length === s.points.length + 1;
      if (!appended && points.length !== s.points.length) return false;
      const p = points.at(-1);
      const time = toChartTime(p.time, s.interval);
      s.points = points;
      s.opts = { ...s.opts, points };
      s.timeIndex?.set(time, points.length - 1);
      // vela nova: a tela fica onde está, ou anda uma vela se a última estava na tela (ver rangeToKeep)
      const range = appended ? chart.timeScale().getVisibleLogicalRange() : null;
      s.series.update(s.mode === "candle" ? { time, open: p.open, high: p.high, low: p.low, close: p.close } : { time, value: p.close });
      if (appended && s.futureLast !== null && s.futureLast !== undefined) {
        // as datas futuras andam uma vela (a primeira delas virou a vela nova)
        s.futureLast = futureTimes(s.futureLast, s.interval, 1)[0];
        futureSeries.update({ time: toChartTime(s.futureLast, s.interval) });
      }
      if (range) restoreRange(range.to >= points.length - 2 ? { from: range.from + 1, to: range.to + 1 } : range, 0);

      const value = (v) => (v === null || v === undefined ? { time } : { time, value: v });
      for (const m of (s.opts.indicators || []).filter((x) => x.visible)) {
        const ind = s.inds.get(m.id);
        if (!ind) continue;
        ind.points = points;
        ind.times = appended ? [...ind.times, time] : ind.times;
        if (m.kind === "bb") {
          ind.values = bollinger(points, m.period, m.mult);
          ind.series[0].update(value(ind.values.basis.at(-1)));
          ind.series[1].update(value(ind.values.upper.at(-1)));
          ind.series[2].update(value(ind.values.lower.at(-1)));
          ind.fill.setData(ind.times, ind.values.upper, ind.values.lower, ind.fillColor);
        } else if (isFixedMa(m) && m.smooth === false) {
          // escada: a vela maior aberta inteira muda de degrau com o preço ao vivo
          ind.values = maValues(m, points);
          ind.series[0].setData(lineData(ind.times, ind.values));
        } else {
          ind.values = maValues(m, points);
          ind.series[0].update(value(ind.values.at(-1)));
        }
      }
      return true;
    },

    // janela de tempo visível agora: { fromMs, toMs } (toMs null = encostado na última vela)
    getVisibleWindow() {
      const r = chart.timeScale().getVisibleRange();
      if (!r || !s.points?.length) return null;
      const fromMs = fromChartTime(r.from, s.interval);
      const toMs = fromChartTime(r.to, s.interval);
      return { fromMs, toMs: toMs >= s.points.at(-1).time ? null : toMs };
    },

    // trecho de velas na tela, sem os vazios antes da primeira e depois da última: { bars, whole }
    // (whole = todas as velas carregadas estão visíveis)
    getVisibleBars() {
      const r = chart.timeScale().getVisibleLogicalRange();
      if (!r || !s.points?.length) return null;
      const last = s.points.length - 1;
      const bars = Math.min(r.to, last) - Math.max(r.from, 0);
      return bars > 0 ? { bars, whole: r.from <= 1 && r.to >= last - 1 } : null;
    },

    setSummary,

    // posição do gráfico agora (ver chartPosition.js), sem moeda/vela/período; null sem dados ou com a aba oculta
    getPosition() {
      const r = chart.timeScale().getVisibleLogicalRange();
      if (!r || !s.points?.length || !container.clientWidth) return null;
      const last = s.points.length - 1;
      let endMs = null;
      if (r.to < last - 1 && r.to >= 0) { // encostada na borda ainda conta como na tela
        const i = Math.floor(r.to);
        endMs = Math.round(s.points[i].time + (r.to - i) * (s.points[i + 1].time - s.points[i].time));
      }
      const price = getPriceWindow();
      return { bars: r.to - r.from, right: r.to - last, endMs, price: price && { ...price, last: s.points[last].close } };
    },

    // Volta o gráfico para uma posição (depois do update com as velas). prices = { top, bottom } | null (automática)
    setPosition({ bars, right, endMs }, prices) {
      const points = s.points;
      const last = points.length - 1;
      let to = last + right;
      if (endMs !== null) {
        const next = points.findIndex((p) => p.time > endMs);
        if (next === 0) return; // não há velas carregadas até lá: fica a janela do update
        const i = next < 0 ? last : next - 1;
        to = next < 0 ? last : i + (endMs - points[i].time) / (points[next].time - points[i].time);
      }
      const apply = () => {
        lastFrom = null;
        lastInteraction = -Infinity;
        chart.timeScale().setVisibleLogicalRange({ from: to - bars, to });
      };
      apply();
      // de novo no quadro seguinte, pelo mesmo motivo de showWindow (e depois do dele)
      requestAnimationFrame(() => {
        if (s.points !== points) return;
        apply();
        if (prices) holdPriceWindow(prices, points);
      });
    },

    // limpa ao trocar de moeda (sem destruir o gráfico)
    clear() {
      pricePick.cancel();
      orderLines.reset();
      chart.priceScale("right", 0).setAutoScale(true); // a faixa de preço manual é da moeda anterior
      if (s.series) {
        for (const line of s.priceLines) s.series.removePriceLine(line);
        s.priceLines = [];
        for (const line of s.orderPreviewLines) s.series.removePriceLine(line);
        s.orderPreviewLines = []; // redesenhadas no próximo update, se a prévia continuar valendo
        s.markersApi?.setMarkers([]);
        s.series.setData([]);
      }
      futureSeries.setData([]);
      s.futureLast = null;
      removeIndicators();
      removeMaProjection();
      removeMiningCost();
      liquidation.setData(null);
      bubbles.setData(null);
      measure.clear();
      drawings.setAsset(null);
      futures.remove();
      wrap.style.setProperty("--sub-panes", 0);
      s.points = null;
      s.opts = null;
      if (els.legend) els.legend.innerHTML = "";
      offTop.hidden = offBottom.hidden = true;
      summary.hidden = true;
      tooltip.hide();
    },
  };
}
