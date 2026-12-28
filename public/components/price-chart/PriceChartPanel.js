// Aba "Gráfico de preço": moeda, tamanho da vela, período, modo Linha/Velas, opções e carregamento.
//
// Como no TradingView, são dois controles (regras em timeframe.js):
//   - tamanho da vela (1h · 4h · D · S · M): redesenha mantendo a janela de tempo que está na tela;
//   - período (7d, 30d, ..., Tudo, customizado): mostra essa janela e escolhe a vela recomendada.
// primeiro import, de propósito: grava o template Padrão num navegador sem nada salvo antes de os outros lerem as chaves
import { parsePosition, POSITION_STORAGE_KEY, positionPrices, positionWindow, samePlace } from "./chartPosition.js";
import { chartTimeframeSettled, initChartTemplates, refreshTemplateButton } from "./chartTemplates.js";
import { state } from "../../core/state.js";
import { escapeHtml } from "../../core/dom.js";
import { formatPrice, formatQty } from "../../core/format.js";
import { ACCOUNT_CHANGED, BALANCES_UPDATED, CANDLE_UPDATED, CHART_ASSET_CHANGED, emit, FUTURES_UPDATED, LIQUIDATIONS_UPDATED, COINALYZE_KEY_CHANGED, on, POSITIONS_UPDATED, PRICES_UPDATED, REPLAY_CHANGED, TAB_CHANGED, TRADING_MODE_CHANGED, ALERTS_UPDATED } from "../../core/events.js";
import { isLiveEnabled, setLiveChart } from "../../core/live.js";
import { createClientCache } from "../../core/clientCache.js";
import { mergeLivePoint } from "./liveCandle.js";
import { addLiveLiquidations, liveOnlyLiquidations, rememberLiquidations, withLiveOi } from "./liveFutures.js";
import { isTabActive, showTab } from "../tabs/Tabs.js";
import { mergeLatestPage, YAHOO_REFRESH_MS, yahooRefreshDue } from "./yahooRefresh.js";
import { addPlacedOrder, replaceOpenOrder, getKlines, KLINES_PAGE, executedOrdersOnChart, loadMyOrders, loadOpenOrders, loadPositionHistory, ordersOnChart, invalidateAssetCache, invalidateLatestKlines } from "./chartData.js";
import { createPriceChart } from "./chart/createChart.js";
import { avgAfterBuys, avgAfterSells, initBuySimulator, setSimBlocked, setSimContext, updateSimAvailability } from "./buySimulator.js";
import { keepPopInWindow } from "./popPlacement.js";
import { initAssetPicker } from "./assetPicker.js";
import { initWatchlist } from "./watchlist.js";
import { endSignalsReplay, initSignalsPanel, loadSignals, showSignalsAt } from "./signals/signalsPanel.js";
import { buysOf, dcaComparison } from "./dca.js";
import { chartAssetOf, executedTotalOnChart, pairLabel, quoteOf } from "./chartQuote.js";
import { assetLabel, hasVolume, isYahooAsset, isYahooInterval, loadYahooMeta, nearestYahooInterval, rememberYahooMeta, yahooChange, YAHOO_CHART_INTERVALS } from "./yahooAsset.js";
import { binanceOnlyReason, binanceOnlyText, lockChip } from "./binanceOnly.js";
import { breakevenPrice, holdingSummary, missingAvgStatus } from "./holding.js";
import { initOpenOrdersTable, renderOpenOrdersTable } from "./openOrdersTable.js";
import { getIndicators, getVolumeAverages, initIndicatorControls, setFixedIntervalChoices } from "./indicatorControls.js";
import { effectiveFixedInterval, fixedIntervalNeeds } from "./chart/fixedIntervalMa.js";
import { createFixedIntervalLoader } from "./fixedIntervalData.js";
import { maColor } from "./chart/movingAverage.js";
import {
  getCvdSettings,
  getLiqMapSettings,
  getLiqPaneSettings,
  getMacdSettings,
  getMaProjectionSettings,
  getOrderLineSettings,
  getRsiSettings,
  legacyCvdOn,
  mountLiqMapSettings,
  mountMaProjectionSettings,
  mountOrderLineSettings,
  mountPaneSettings,
  refreshMaProjectionFocus,
} from "./paneSettings.js";
import { formatAxisPrice, formatChartTime, INTRADAY, priceFormatFor, toChartTime } from "./chart/axis.js";
import {
  closeOf,
  cutData,
  cutFutures,
  loadReplayAhead,
  loadReplayCandles,
  parseReplayDate,
  positionAt,
  randomReplayTime,
  REPLAY_AHEAD_MIN,
  REPLAY_DEFAULT_SPEED,
  REPLAY_MIN_CANDLES,
  replayCutoff,
  cutFixedIntervals,
  visibleCount,
} from "./replay.js";
import { initReplayBar } from "./replayBar.js";
import { initAlertsMenu } from "./alerts/alertsMenu.js";
import { chartAlertLines } from "./alerts/alertForm.js";
import { VIEW_ACCOUNT_LABELS, viewAccount } from "../../core/viewAccount.js";
import { isTradingEnabled, tradingStatus } from "../../core/trading.js";
import { openOrderEdit } from "../order-edit/OrderEditModal.js";
import { durationText, FLAT_MAX_BARS, futureTimes, projectMovingAverages } from "./maProjection.js";
import { FNG_CACHE_MS, loadFearGreed as loadFearGreedData } from "./fearGreedData.js";
import { fetchFuturesData, fetchLiquidationMap, fetchLiquidations, fetchMiningCost } from "../../api/binance.js";
import { openSettings } from "../settings/SettingsModal.js";
import { formatUsdShort } from "../../core/format.js";
import { FUTURES_HELP, FUTURES_PANES, PANE_LOADING } from "./chart/futuresPanes.js";
import { BUBBLE_MAX_RADII, BUBBLE_SOURCES, LIQ_STYLES, MAX_RADIUS, liquidationEvents, parseBubblesLimit, TOP_COUNTS } from "./chart/liquidationBubbles.js";
import { initOrderHistory, setHistoryAsset, showHistory, reloadHistory } from "./orderHistoryTable.js";
import { initTradeHistory, setTradesAsset, showTrades, reloadTrades } from "./tradeHistoryTable.js";
import { annualizedPct, CRYPTO_DAYS_PER_YEAR, dailyVolatility, priceBand, touchProbability, TRADING_DAYS_PER_YEAR } from "./volatility.js";
import {
  clampWindow,
  DAY,
  INTERVAL_MS,
  MAX_CANDLES,
  parseFavoriteIntervals,
  rangeDays,
  rangeForSpan,
  rangeWindow,
  recommendedInterval,
  sourcePeriod,
  toggleFavoriteInterval,
} from "./timeframe.js";

const MODE_STORAGE_KEY = "priceChartMode";
const SCALE_STORAGE_KEY = "priceChartScale"; // eixo de preço: "linear" (padrão) | "log"
const INVERT_STORAGE_KEY = "priceChartInvert"; // eixo de preço invertido (quedas para cima): "1" | "0"/ausente (padrão)
// período e tamanho de vela escolhidos ficam salvos; sem nada salvo, começa em D + 1 ano
const RANGE_STORAGE_KEY = "priceChartRange";
const INTERVAL_STORAGE_KEY = "priceChartInterval";
const INTERVAL_FAVS_STORAGE_KEY = "priceChartIntervalFavorites"; // velas favoritas, no topo do menu Intervalo (entra no layout)
const DEFAULT_RANGE = "1y";
const DEFAULT_INTERVAL = "1d";
const VALID_INTERVALS = Object.keys(INTERVAL_MS); // todos os tamanhos de vela (Binance e montados pelo app)
const VALID_RANGE = /^(7d|30d|90d|6m|1y|2y|all|\d{1,4}[dmy])$/;
const AVG_STORAGE_KEY = "priceChartDynamicAvg"; // linhas do médio dinâmico de compra e venda (ligado por padrão)
const OPEN_ORDERS_STORAGE_KEY = "priceChartOpenOrders"; // linhas das compras/vendas abertas (ligado por padrão)
const MY_ORDERS_STORAGE_KEY = "priceChartMyOrders"; // bolinhas das compras/vendas realizadas (ligado por padrão)
const PROJECTED_STORAGE_KEY = "priceChartProjectedAvg"; // médios após compras e vendas abertas (um checkbox só)
const STATS_STORAGE_KEY = "priceChartStats";
const ASSET_STORAGE_KEY = "priceChartAsset"; // última moeda vista
const DEFAULT_ASSET = "BTC"; // sem última moeda vista (se estiver na carteira; senão a de maior valor)
const PANEL_TAB = "price-chart";
const STATS_DAYS_STORAGE_KEY = "priceChartStatsDays";
const DCA_STORAGE_KEY = "priceChartDca";
const LIQ_STORAGE_KEY = "priceChartLiquidation";
const LIQ_CACHE_MS = 2 * 60 * 1000; // mapa de liquidação no cliente
const FUT_CACHE_MS = 2 * 60 * 1000; // dados de futuros no cliente
const FUT_LEGACY_STORAGE_KEY = "priceChartFutures"; // antes um checkbox só ligava os 3 painéis
// painéis de futuros, cada um com seu checkbox: chave do storage, texto e id do checkbox
const FUT_PANES = {
  oi: { storage: "priceChartFuturesOi", label: "Open interest (futuros)", input: "price-chart-fut-oi" },
  ls: { storage: "priceChartFuturesLs", label: "Long/short ratio (futuros)", input: "price-chart-fut-ls" },
  funding: { storage: "priceChartFuturesFunding", label: "Taxa de funding (futuros)", input: "price-chart-fut-funding" },
};
const LIQREAL_STORAGE_KEY = "priceChartRealLiquidations"; // painel de liquidações reais (Coinalyze)
const LIQREAL_CACHE_MS = 5 * 60 * 1000;
const LIQBUBBLES_STORAGE_KEY = "priceChartLiqBubbles"; // bolhas das liquidações reais sobre o gráfico
const LIQBUBBLES_SOURCE_STORAGE_KEY = "priceChartLiqBubblesSource"; // "all" (3 corretoras) | "binance"
const LIQBUBBLES_MIN_STORAGE_KEY = "priceChartLiqBubblesMin"; // limite mínimo das bolhas (US$; 0 = todas)
const LIQBUBBLES_STYLE_STORAGE_KEY = "priceChartLiqBubblesStyle"; // "profile" (padrão) | "bubbles" | "top"
const LIQBUBBLES_TOP_STORAGE_KEY = "priceChartLiqBubblesTop"; // quantos maiores eventos (3 | 5 | 10)
const LIQBUBBLES_RADIUS_STORAGE_KEY = "priceChartLiqBubblesRadius"; // raio máximo das bolhas (px; BUBBLE_MAX_RADII)
const FNG_STORAGE_KEY = "priceChartFearGreed"; // painel do Fear & Greed Index (Alternative.me)
const MAPROJ_STORAGE_KEY = "priceChartMaProjection"; // projetor de médias (configurações em paneSettings.js)
const MINING_STORAGE_KEY = "priceChartMiningCost"; // faixa do custo de mineração do BTC (mempool.space)
const MINING_CACHE_MS = 60 * 60 * 1000; // o hashrate sai uma vez por dia
const MINING_ASSET = "BTC"; // a faixa só existe para o Bitcoin
const LIQ_HOURLY_PAGES = 3; // páginas de 1000 velas de 1h para cobrir o histórico horário da Coinalyze (~83 dias)
const VOLUME_PANE_STORAGE_KEY = "priceChartVolumePane"; // painel de volume (ligado por padrão)
const CVD_PANE_STORAGE_KEY = "priceChartCvdPane"; // painel de CVD/Delta
const RSI_PANE_STORAGE_KEY = "priceChartRsiPane"; // painel do RSI
const MACD_PANE_STORAGE_KEY = "priceChartMacdPane"; // painel do MACD
const ORDERS_TAB_STORAGE_KEY = "priceChartOrdersTab"; // aba abaixo do gráfico: open | history | trades

let chart = null; // controlador do Lightweight Charts (criado uma vez no init)
let picker = null; // seletor de moeda do título
let watchlist = null; // lista de moedas ao lado do gráfico
const startPosition = readStartPosition(); // posição do gráfico antes do F5 (ou do layout aplicado)
const view = {
  asset: null,
  range: startPosition?.range ?? readStoredRange(),
  interval: readStoredInterval(),
  startPosition, // usada só na primeira carga
  shownPosition: null, // posição logo após a carga ou a última gravada (null = carregando)
  requestId: 0,
  points: null,
  loading: false, // velas da moeda/período/vela escolhidos a caminho (as da tela são as anteriores)
  loadingOlder: false,
  reachedStart: false, // já chegou na primeira vela da moeda
  mode: readStoredMode(),
  logScale: readStored(SCALE_STORAGE_KEY) === "log", // eixo de preço logarítmico (persistido)
  invertScale: readStored(INVERT_STORAGE_KEY) === "1", // eixo de preço invertido, quedas para cima (persistido)
  openOrders: null, // { buys, sells } da moeda aberta; null enquanto carrega
  myOrdersLoading: false, // ordens executadas (bolinhas) carregando
  showAvg: readStored(AVG_STORAGE_KEY) !== "0", // liga as duas linhas do médio dinâmico (compra e venda)
  showOpenOrders: readStored(OPEN_ORDERS_STORAGE_KEY) !== "0", // compras e vendas abertas no gráfico
  showMyOrders: readStored(MY_ORDERS_STORAGE_KEY) !== "0", // compras e vendas realizadas no gráfico
  showProjected: readStored(PROJECTED_STORAGE_KEY) === "1", // liga as duas linhas (compras e vendas abertas)
  // faixa estatística: ligada?, horizonte em dias e volatilidade da moeda aberta
  showStats: readStored(STATS_STORAGE_KEY) === "1",
  statsDays: clampStatsDays(Number(readStored(STATS_DAYS_STORAGE_KEY)) || 30),
  vol: null, // { sigmaDaily, days, price } | null (sem dados) | undefined (carregando)
  // comparação com compra mensal fixa: ligada? e resultado da moeda aberta
  showDca: readStored(DCA_STORAGE_KEY) === "1",
  dca: null, // resultado de dcaComparison | { empty } | null (não calculado/erro) | undefined (carregando)
  // mapa de liquidação estimado: ligado? e dados da moeda aberta
  showLiq: readStored(LIQ_STORAGE_KEY) === "1",
  liq: null, // resposta de /liquidation-map | null (não carregado/erro) | undefined (carregando)
  // painéis de futuros: ligados? e dados (por moeda + período)
  // painéis de futuros ligados (sem escolha salva, herda o antigo checkbox "Dados de futuros")
  showFut: Object.fromEntries(
    FUTURES_PANES.map((k) => [k, (readStored(FUT_PANES[k].storage) ?? readStored(FUT_LEGACY_STORAGE_KEY)) === "1"])
  ),
  fut: null, // { key, data } | { key, data: null (erro) } | { key, loading: true }
  // painel de liquidações reais: ligado? e dados (por moeda + tamanho de vela)
  showLiqReal: readStored(LIQREAL_STORAGE_KEY) === "1",
  // bolhas das liquidações reais sobre o gráfico (mesmos dados do painel) e de quais corretoras
  showLiqBubbles: readStored(LIQBUBBLES_STORAGE_KEY) === "1",
  liqBubblesSource: BUBBLE_SOURCES.includes(readStored(LIQBUBBLES_SOURCE_STORAGE_KEY))
    ? readStored(LIQBUBBLES_SOURCE_STORAGE_KEY)
    : "all",
  liqBubblesMin: readBubblesMin(), // limite mínimo das bolhas (US$; 0 = todas), o mesmo para todas as moedas
  liqBubblesPct: readBubblesPct(), // ou em %: só as N% maiores do histórico carregado (0 = desligado)
  liqBubblesStyle: LIQ_STYLES.includes(readStored(LIQBUBBLES_STYLE_STORAGE_KEY)) ? readStored(LIQBUBBLES_STYLE_STORAGE_KEY) : "profile",
  liqBubblesTop: TOP_COUNTS.includes(Number(readStored(LIQBUBBLES_TOP_STORAGE_KEY))) ? Number(readStored(LIQBUBBLES_TOP_STORAGE_KEY)) : 5,
  liqBubblesRadius: BUBBLE_MAX_RADII.includes(Number(readStored(LIQBUBBLES_RADIUS_STORAGE_KEY)))
    ? Number(readStored(LIQBUBBLES_RADIUS_STORAGE_KEY))
    : MAX_RADIUS,
  // liquidações de 1h + velas de 1h da moeda, para posicionar cada hora no preço: { asset, loading } | { asset, data }
  liqHourly: null,
  // painéis de volume e de CVD/Delta (sem escolha salva, o CVD herda o indicador da versão anterior)
  showVolume: readStored(VOLUME_PANE_STORAGE_KEY) !== "0",
  showCvd: (readStored(CVD_PANE_STORAGE_KEY) ?? (legacyCvdOn() ? "1" : "0")) === "1",
  showRsi: readStored(RSI_PANE_STORAGE_KEY) === "1",
  showMacd: readStored(MACD_PANE_STORAGE_KEY) === "1",
  liqReal: null, // { key, data } | { key, data: null (erro) } | { key, loading: true }
  // painel do Fear & Greed Index: ligado? e dados (do mercado: os mesmos para todas as moedas e velas)
  showFng: readStored(FNG_STORAGE_KEY) === "1",
  fng: null, // { data, at } | { data: null (erro), at } | { loading: true, data (os anteriores, numa recarga) }
  // faixa do custo de mineração (só BTC): ligada? e dados (os mesmos para todas as velas)
  showMining: readStored(MINING_STORAGE_KEY) === "1",
  mining: null, // { data, at } | { data: null (erro), at } | { loading: true, data (os anteriores, numa recarga) }
  // projetor de médias: ligado? e a última projeção calculada (cache: mesmas velas, médias e configurações)
  showMaProj: readStored(MAPROJ_STORAGE_KEY) === "1",
  maProj: null, // { key, version, result, chart }
  // muda só quando as velas são carregadas (moeda, vela, Atualizar, histórico antigo), não a cada vela do tempo real
  pointsVersion: 0,
  // ativo do Yahoo: pregão regular de hoje ({ startMs, endMs }, da página mais recente) e quando ela foi buscada
  // (atualização periódica da última vela, yahooRefresh.js)
  yahooSession: null,
  yahooFetchedAt: 0,
  // replay (seção "replay"): null ou { cursor, all, reachedEnd, loadingAhead, playing, restore, paused, position }; `points` é o
  // trecho de `all` já revelado
  replay: null,
};

function clampStatsDays(n) {
  return Math.min(365, Math.max(1, Math.round(n)));
}

function readStored(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStored(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {}
}

function removeStored(key) {
  try {
    localStorage.removeItem(key);
  } catch {}
}

function readStoredMode() {
  return readStored(MODE_STORAGE_KEY) === "candle" ? "candle" : "line";
}

function readStoredRange() {
  const v = readStored(RANGE_STORAGE_KEY);
  return v && VALID_RANGE.test(v) ? v : DEFAULT_RANGE;
}

function readStoredInterval() {
  const v = readStored(INTERVAL_STORAGE_KEY);
  return VALID_INTERVALS.includes(v) ? v : DEFAULT_INTERVAL;
}

// só vale para a vela salva (a posição é contada em velas)
function readStartPosition() {
  const p = parsePosition(readStored(POSITION_STORAGE_KEY));
  return p && p.interval === readStoredInterval() && VALID_RANGE.test(p.range) ? p : null;
}

// grava a posição do gráfico, se a pessoa o moveu (force: grava de qualquer jeito)
function savePosition(force = false) {
  if (view.loading || view.replay || !view.shownPosition || !isOpen()) return; // a posição no replay não é guardada
  const place = chart.getPosition();
  if (!place || (!force && samePlace(place, view.shownPosition))) return;
  view.shownPosition = place;
  writeStored(POSITION_STORAGE_KEY, JSON.stringify({ asset: view.asset, interval: view.interval, range: view.range, ...place }));
  refreshTemplateButton(); // o disquete do layout passa a poder salvar a nova posição
}

// Grava a posição depois de cada interação (arrastar, rolar, eixos, Ajustar zoom...) e ao sair da página
let stopTrackingPosition = () => {};
function trackPosition(container) {
  let timer = null;
  const later = () => {
    clearTimeout(timer);
    timer = setTimeout(() => savePosition(), 300);
  };
  const save = () => savePosition();
  window.addEventListener("pointerup", later, true);
  for (const type of ["wheel", "dblclick", "touchend"]) container.addEventListener(type, later, { capture: true, passive: true });
  window.addEventListener("pagehide", save);
  // layout aplicado: a página vai recarregar com a posição dele
  stopTrackingPosition = () => {
    clearTimeout(timer);
    window.removeEventListener("pointerup", later, true);
    window.removeEventListener("pagehide", save);
  };
}

// salva período e vela juntos (os dois definem o que a aba mostra ao abrir de novo)
function saveTimeframe() {
  if (view.replay) return; // ao sair do replay, o gráfico volta ao período e à vela de antes
  writeStored(RANGE_STORAGE_KEY, view.range);
  writeStored(INTERVAL_STORAGE_KEY, view.interval);
}

// ---------------------------------------------------------------------------
// ativo do Yahoo Finance aberto: o que é da conta, dos futuros ou só de cripto fica desligado, com o motivo
// (binanceOnly.js). Nenhum pedido de conta, futuros, liquidações ou negociação sai com id "Y:"
// ---------------------------------------------------------------------------

const onYahoo = () => isYahooAsset(view.asset);
// ativo do Yahoo sem volume (índices e câmbio vêm com volume 0): o painel de volume fica desligado
const noVolume = () => onYahoo() && !!view.points?.length && !hasVolume(view.points);

const chipEls = (id) => ({
  label: document.getElementById(`${id}-label`),
  input: document.getElementById(id),
  text: document.getElementById(`${id}-text`),
});

// trava (ativo do Yahoo) ou destrava o checkbox `id`; true = travado (quem chama não mexe em mais nada)
const lockForYahoo = (id, name) => lockChip(chipEls(id), onYahoo(), binanceOnlyText(name), binanceOnlyReason(view.asset));

// Checkboxes sem estado próprio de carregamento: compra mensal fixa, mapa de liquidação, CVD (o Yahoo não informa
// compras e vendas a mercado) e volume (ativo do Yahoo sem volume); a unidade da faixa estatística (dias ou pregões)
function updateStaticAvailability() {
  lockForYahoo("price-chart-dca", "Comparar com compra mensal fixa");
  lockForYahoo("price-chart-liq", "Mapa de liquidação");
  lockChip(chipEls("price-chart-cvd-pane"), onYahoo(), binanceOnlyText("CVD / Delta"), `${binanceOnlyReason(view.asset)} O Yahoo não informa as compras e vendas a mercado de cada vela.`);
  lockChip(chipEls("price-chart-volume-pane"), noVolume(), "Volume: este ativo não tem volume", `${assetLabel(view.asset)} vem do Yahoo Finance sem volume (índices e câmbio não têm volume negociado).`);
  const unit = document.getElementById("price-chart-stats-unit");
  if (unit) unit.textContent = onYahoo() ? "pregões" : "dias";
  setFixedIntervalChoices(fixedIntervalChoices()); // editor das médias: no Yahoo, sem os intervalos que ele não tem
}

// Todos os checkboxes que dependem da moeda aberta (na troca de moeda)
function updateAssetAvailability() {
  updateSimAvailability();
  updateProjectedAvailability(); // também o preço médio e as ordens
  updateStaticAvailability();
  updateFuturesAvailability();
  updateLiquidationsAvailability();
  updateFearGreedAvailability();
  updateMiningAvailability(); // a faixa do custo de mineração só existe no BTC
}

// ---------------------------------------------------------------------------
// preço médio projetado
// ---------------------------------------------------------------------------

function positionOf(asset) {
  const pos = state.positions?.[asset];
  return { avg: pos?.avgBuyPriceUSDT ?? null, qty: pos?.qty ?? null };
}

// Linha do preço de empate do ciclo (pos = posição de agora ou, no replay, a da data): só quando é positiva e difere do médio (sem vendas no ciclo, coincide
// com a linha do médio de compra e não acrescenta nada)
function breakevenLine(pos) {
  const be = breakevenPrice(pos?.avgBuyPriceUSDT ?? null, pos?.qty ?? 0, pos?.realizedPnlCycleUSDT ?? null);
  if (!(be > 0) || Math.abs(be - pos.avgBuyPriceUSDT) <= pos.avgBuyPriceUSDT * 1e-6) return null;
  return be;
}

function projectedAvg() {
  if (!view.showProjected || !view.openOrders) return null;
  return avgAfterBuys(positionOf(view.asset), view.openOrders.buys);
}

function projectedSellAvg() {
  if (!view.showProjected || !view.openOrders) return null;
  const pos = state.positions?.[view.asset];
  return avgAfterSells({ avgSell: pos?.avgSellPriceUSDT ?? null, soldQty: pos?.soldQtyCycle ?? 0 }, view.openOrders.sells);
}

// Checkbox do preço médio dinâmico: spinner enquanto as posições (preço médio) carregam
function updateAvgAvailability() {
  const input = document.getElementById("price-chart-avg");
  const label = document.getElementById("price-chart-avg-label");
  const text = document.getElementById("price-chart-avg-text");
  if (!input || !label) return;
  input.checked = view.showAvg;
  if (lockForYahoo("price-chart-avg", "Preço médio dinâmico")) return;
  const loading = !!state.positionsLoading;
  input.disabled = loading;
  label.classList.toggle("is-loading", loading);
  if (text) text.textContent = loading ? "Calculando preço médio..." : "Preço médio dinâmico";
}

// Checkboxes "Ordens abertas" e "Ordens realizadas": spinner enquanto as ordens carregam
function updateOrdersAvailability() {
  const chips = [
    ["price-chart-open-orders", "showOpenOrders", !view.openOrders, "Ordens abertas", "Carregando ordens abertas..."],
    ["price-chart-my-orders", "showMyOrders", view.myOrdersLoading, "Ordens realizadas", "Carregando ordens realizadas..."],
  ];
  for (const [id, flag, loading, idle, busy] of chips) {
    const input = document.getElementById(id);
    const label = document.getElementById(`${id}-label`);
    const text = document.getElementById(`${id}-text`);
    if (!input || !label) continue;
    input.checked = view[flag];
    if (lockForYahoo(id, idle)) continue;
    input.disabled = loading;
    label.classList.toggle("is-loading", loading);
    if (text) text.textContent = loading ? busy : idle;
  }
}

// Liga a camada "Ordens realizadas" (bolinhas das suas compras e vendas), como se o checkbox fosse marcado;
// usada ao escolher a ferramenta "Preço médio das ordens executadas"
function showMyOrdersLayer() {
  if (view.showMyOrders) return;
  view.showMyOrders = true;
  writeStored(MY_ORDERS_STORAGE_KEY, "1");
  updateOrdersAvailability();
  render();
}

// Ordens executadas da moeda (bolinhas no gráfico): spinner no checkbox enquanto carregam; redesenha ao chegar
function reloadMyOrders(asset) {
  if (isYahooAsset(asset)) return Promise.resolve(); // ativo do Yahoo: sem ordens na conta
  view.myOrdersLoading = true;
  updateOrdersAvailability();
  return loadMyOrders().then(() => {
    view.myOrdersLoading = false;
    updateOrdersAvailability();
    if (view.asset === asset && view.points && isOpen()) render();
  });
}

// Checkbox dos médios projetados (compras e vendas abertas): spinner enquanto carrega posição/ordens,
// desabilitado se nenhuma das duas linhas se aplica. Cada linha aparece no gráfico só quando se aplica.
function updateProjectedAvailability() {
  updateAvgAvailability();
  updateOrdersAvailability();
  const input = document.getElementById("price-chart-projected");
  const label = document.getElementById("price-chart-projected-label");
  const text = document.getElementById("price-chart-projected-text");
  if (!input || !label) return;
  input.checked = view.showProjected;
  if (lockForYahoo("price-chart-projected", "Preço médio após ordens abertas")) return;

  const loading = state.positionsLoading || !view.openOrders;
  const pos = positionOf(view.asset);
  const hasBuys = !!view.openOrders?.buys.length;
  const hasSells = !!view.openOrders?.sells.length;
  const buyOk = !!(pos.avg && pos.qty) && hasBuys;
  const ok = !loading && (buyOk || hasSells);

  input.disabled = !ok;
  label.classList.toggle("is-loading", loading);
  label.classList.toggle("disabled", !loading && !ok);
  label.title = ok || loading
    ? "Linhas do seu preço médio de compra após as compras abertas e do preço médio de venda após as vendas abertas, se forem executadas"
    : !hasBuys
      ? "Nenhuma ordem aberta para esta moeda"
      : "Compras abertas exigem preço médio calculado, e não há vendas abertas para esta moeda";
  if (text) {
    text.textContent = !loading
      ? "Preço médio após ordens abertas"
      : state.positionsLoading
        ? "Calculando preço médio..."
        : "Carregando ordens abertas...";
  }
}

// ---------------------------------------------------------------------------
// render
// ---------------------------------------------------------------------------

// resumo no canto do gráfico: "BTC/USDT · 4h · 30 dias" (o USDT é visto em USDT/BRL)
// (também o texto do botão "Outros" quando a vela escolhida está nele)
const INTERVAL_LABELS = {
  "1s": "1 seg",
  "1m": "1 min",
  "3m": "3 min",
  "5m": "5 min",
  "15m": "15 min",
  "30m": "30 min",
  "1h": "1h",
  "2h": "2h",
  "4h": "4h",
  "6h": "6h",
  "8h": "8h",
  "12h": "12h",
  "1d": "Diário",
  "3d": "3 dias",
  "1w": "Semanal",
  "2w": "2 semanas",
  "3w": "3 semanas",
  "1M": "Mensal",
  "2M": "2 meses",
  "3M": "Trimestral",
  "6M": "Semestral",
  "12M": "Anual",
};
const RANGE_LABELS = { "7d": "7 dias", "30d": "30 dias", "90d": "90 dias", "6m": "6 meses", "1y": "1 ano", "2y": "2 anos", all: "Tudo" };

// período personalizado ("3m") → "3 meses"; null se não for personalizado
function customRangeLabel(range) {
  const custom = /^(\d+)([dmy])$/.exec(range);
  if (!custom) return null;
  const n = Number(custom[1]);
  const unit = { d: ["dia", "dias"], m: ["mês", "meses"], y: ["ano", "anos"] }[custom[2]];
  return `${n} ${unit[n === 1 ? 0 : 1]}`;
}

function chartSummary() {
  if (!view.asset) return "";
  const range = RANGE_LABELS[view.range] || customRangeLabel(view.range);
  return [view.replay && "Replay", pairLabel(view.asset), INTERVAL_LABELS[view.interval] || view.interval, range].filter(Boolean).join(" · ");
}

// a aba do gráfico está na tela? (fora dela, o que mudar é redesenhado ao voltar)
function isOpen() {
  return isTabActive(PANEL_TAB);
}

// ---------------------------------------------------------------------------
// médias móveis com intervalo fixo (ex.: EMA 50 · S): velas do intervalo delas (fixedIntervalData.js)
// ---------------------------------------------------------------------------

// intervalos fixos que o ativo aberto tem: no Yahoo, só as velas dele (3 dias não existe)
const fixedIntervalChoices = () => (onYahoo() ? YAHOO_CHART_INTERVALS : null);

// indicadores do preço com o intervalo fixo que vale no ativo aberto (o salvo não muda)
const chartIndicators = () =>
  getIndicators().map((m) => (m.kind === "ma" ? { ...m, interval: effectiveFixedInterval(m, fixedIntervalChoices()) } : m));

// média que usa velas de outro intervalo (não entra no aquecimento das velas do gráfico)
const isFixedOnChart = (m) => !!m.interval && m.interval !== view.interval;

const fixedIntervalLoader = createFixedIntervalLoader({
  load: async (asset, interval, before, { fresh } = {}) => {
    if (fresh) invalidateLatestKlines(asset, interval); // abriu uma vela maior nova: a página em cache não a tem
    return (await getKlines(asset, interval, before)).points || [];
  },
  pageSize: KLINES_PAGE,
  onLoaded: () => render(),
});

// velas maiores já carregadas, { [intervalo]: velas }; começa a carregar as que faltam
function fixedIntervalsForChart(indicators) {
  return fixedIntervalLoader.sync({ asset: view.asset, points: view.points, needs: fixedIntervalNeeds(indicators, view.interval) });
}

// extra = { window } ao carregar dados novos, { prepended } ao receber histórico antigo
function render(extra = {}) {
  if (!chart || !view.points) return;
  const indicators = chartIndicators();
  const fixedIntervals = fixedIntervalsForChart(indicators);
  chart.update({
    asset: view.asset,
    points: view.points,
    interval: view.interval,
    mode: view.mode,
    logScale: view.logScale,
    invertScale: view.invertScale,
    avg: view.showAvg ? positionOf(view.asset).avg : null,
    avgSell: view.showAvg ? state.positions?.[view.asset]?.avgSellPriceUSDT ?? null : null,
    // preço de empate do ciclo: junto com as linhas do médio dinâmico (mesmo checkbox)
    breakeven: view.showAvg ? breakevenLine(state.positions?.[view.asset]) : null,
    orders: view.showMyOrders ? ordersOnChart(view.points, view.asset, view.interval) : { buys: [], sells: [], totals: [] },
    openOrders: view.showOpenOrders ? view.openOrders : null,
    orderLineSettings: getOrderLineSettings(),
    projectedAvg: projectedAvg(),
    projectedSellAvg: projectedSellAvg(),
    statBand: statBand(),
    fixedAvg: view.showDca ? view.dca?.yourAvg ?? null : null,
    dcaAvg: view.showDca ? view.dca?.dcaAvg ?? null : null,
    indicators,
    // no replay, só as velas maiores que abrem antes do corte
    fixedIntervals: view.replay ? cutFixedIntervals(fixedIntervals, replayCutoff(view.points, view.interval)) : fixedIntervals,
    volume: view.showVolume && !noVolume(),
    volumeAverages: getVolumeAverages(),
    // ativo do Yahoo: sem compras/vendas a mercado (buyVolume), não há CVD
    cvd: view.showCvd && !onYahoo() ? getCvdSettings() : null,
    rsi: view.showRsi ? getRsiSettings() : null,
    macd: view.showMacd ? getMacdSettings() : null,
    summary: chartSummary(),
    liquidation: view.showLiq && view.liq?.available ? view.liq : null,
    liquidationSettings: getLiqMapSettings(),
    liquidationPane: getLiqPaneSettings(),
    liquidationBubbles: liquidationBubblesForChart(),
    futures: futuresForChart(),
    futuresPanes: futPanesOn(),
    liquidations: liquidationsForChart(),
    fearGreed: fearGreedForChart(),
    miningCost: miningCostForChart(),
    maProjection: view.showMaProj ? maProjection()?.chart ?? null : null,
    ...(view.replay ? replayOptions() : null),
    ...extra,
  });
  renderMaProj();
}

// ---------------------------------------------------------------------------
// projetor de médias (maProjection.js): onde as médias estariam se o preço fosse até a média de foco
// ---------------------------------------------------------------------------

// preço com as casas decimais do eixo do gráfico (2 no BTC, mais nas moedas baratas)
const projPrice = (v) => formatAxisPrice(v, priceFormatFor(v).precision);

// médias móveis visíveis do preço (o Bollinger fica de fora, e as de intervalo fixo também: o projetor anda nas
// velas do gráfico, e elas andam nas do intervalo delas)
const visibleMas = () => chartIndicators().filter((m) => m.kind === "ma" && m.visible && !isFixedOnChart(m));

// botão "Indicadores": uma bolinha com a cor de cada indicador (esmaecida se oculto) e a quantidade
function renderIndicatorsButton() {
  const dots = document.getElementById("price-chart-mas-dots");
  const count = document.getElementById("price-chart-mas-count");
  if (!dots || !count) return;
  const list = getIndicators();
  dots.innerHTML = list
    .map((m) => `<i class="pc-mas-dot${m.visible ? "" : " off"}" style="background:${maColor(m)}"></i>`)
    .join("");
  dots.hidden = !list.length;
  count.textContent = list.length ? String(list.length) : "Nenhum";
}

// Projeção das velas atuais (a última é a vela aberta: o fechamento dela é o preço atual), recalculada
// só quando mudam as velas, as médias ou as configurações. { result, chart } | null
function maProjection() {
  if (!view.points?.length) return null;
  const mas = visibleMas();
  const settings = getMaProjectionSettings();
  const key = JSON.stringify([view.interval, settings, mas.map((m) => [m.id, m.type, m.period, m.color, m.opacity])]);
  // O ponto de partida é o preço de quando o gráfico carregou: a vela do tempo real não recalcula a projeção (mudaria a
  // curva e quantas velas futuras o gráfico reserva a cada poucos segundos, e a tela "andaria" sozinha)
  if (view.maProj?.key === key && view.maProj.version === view.pointsVersion) return view.maProj;
  const result = projectMovingAverages(view.points, mas, settings);
  view.maProj = { key, version: view.pointsVersion, result, chart: maProjectionChart(result) };
  return view.maProj;
}

// dados para o gráfico: instantes (agora + velas futuras), caminho do preço, médias, ponto de encontro e curva
function maProjectionChart(r) {
  if (!r?.price) return null;
  const last = view.points.at(-1).time;
  const future = futureTimes(last, view.interval, Math.max(r.bars, r.curve?.at(-1)?.bars ?? 0));
  const times = [last, ...future.slice(0, r.bars)];
  const label = `${r.focus.type} ${r.focus.period}`;
  return {
    times,
    price: r.price,
    averages: r.averages.map((a) => ({ id: a.ma.id, color: a.ma.color, opacity: a.ma.opacity, values: a.values })),
    focusColor: r.focus.color,
    touched: r.touched,
    touchText: r.touched ? `${label} · ${projPrice(r.touchPrice)}` : `${label} não alcançada`,
    curve: r.curve ? [{ time: last, price: r.p0 }, ...r.curve.map((c) => ({ time: future[c.bars - 1], price: c.price }))] : null,
  };
}

function renderMaProj() {
  const box = document.getElementById("price-chart-maproj-box");
  if (!box) return;
  box.hidden = !view.showMaProj || !view.points;
  if (box.hidden) return;

  const r = maProjection()?.result;
  const name = (m) => `<b>${m.type} ${m.period}</b>`;
  const signedPct = (v) => `${v >= 0 ? "+" : "−"}${Math.abs(v * 100).toFixed(1).replace(".", ",")}%`;
  const note =
    '<p class="stats-disclaimer">Não é previsão: mostra onde as médias estariam se o preço fizesse esse caminho. O ponto de partida é o preço da vela aberta quando o gráfico carregou (Atualizar, no topo, recarrega).</p>';
  if (!r) {
    box.innerHTML = "Ligue ao menos uma média móvel (EMA ou SMA) em Indicadores para projetar.";
    return;
  }
  if (r.reason === "warmup") {
    box.innerHTML = `Ainda não há velas suficientes para calcular a ${name(r.focus)} (carregando histórico; se não aparecer, arraste o gráfico para trás).`;
    return;
  }
  if (r.reason === "at-average") {
    box.innerHTML = `O preço já está na ${name(r.focus)} (a menos de 0,5%): não há caminho a projetar.${note}`;
    return;
  }
  if (r.reason === "no-solution") {
    box.innerHTML = `Nenhum caminho com aceleração constante encontra a ${name(r.focus)} nesse prazo. Tente outro prazo.${note}`;
    return;
  }

  const date = (bars) => new Date(futureTimes(view.points.at(-1).time, view.interval, bars).at(-1)).toLocaleDateString("pt-BR");
  const when = `em <b>${durationText(r.bars, view.interval)}</b>, por volta de ${date(r.bars)}`;
  const settings = getMaProjectionSettings();
  const lines = [];
  if (r.mode === "flat") {
    lines.push(
      r.touched
        ? `Com o preço parado em <b>${projPrice(r.p0)}</b>, a ${name(r.focus)} chega até ele (a menos de 0,5%) ${when}.`
        : `Com o preço parado em <b>${projPrice(r.p0)}</b>, a ${name(r.focus)} não chega até ele em ${FLAT_MAX_BARS} velas.`
    );
  } else {
    const early = r.bars < settings.horizon ? ` (cruza antes do prazo de ${settings.horizon} velas)` : "";
    lines.push(
      `Partindo do ritmo atual (<b>${signedPct(r.rate)} por vela</b>, últimas ${settings.lookback} velas) e acelerando ou freando por igual, o preço encontra a ${name(r.focus)} ${when}${early}.`
    );
  }
  if (r.touched) lines.push(`Encontro em <b>${projPrice(r.touchPrice)}</b> (${signedPct(r.touchPrice / r.p0 - 1)} do preço atual).`);
  const others = r.averages.filter((a) => a.ma !== r.focus);
  if (others.length) {
    lines.push(
      `Outras médias no ${r.touched ? "encontro" : "fim"}: ` +
        others.map((a) => `${a.ma.type} ${a.ma.period} <b>${projPrice(a.values.at(-1))}</b> (hoje ${projPrice(a.values[0])})`).join(" · ")
    );
  }
  box.innerHTML = lines.map((l) => `<div>${l}</div>`).join("") + note;
}

// ---------------------------------------------------------------------------
// faixa estatística (volatilidade histórica)
// ---------------------------------------------------------------------------

// linhas ±1σ no gráfico (só com a faixa ligada e a volatilidade calculada)
function statBand() {
  if (!view.showStats || !view.vol) return null;
  // ativo do Yahoo: a faixa é contada em pregões (etiqueta "30 preg.")
  return { ...priceBand(view.vol.price, view.vol.sigmaDaily, view.statsDays, 1), days: view.statsDays, unit: onYahoo() ? " preg." : "d" };
}

// volatilidade vem das velas diárias do último ano, independente do tamanho de vela na tela
async function loadVolatility(asset) {
  view.vol = undefined;
  renderStats();
  try {
    const data = await getKlines(asset, "1d");
    if (view.asset !== asset) return;
    // ativo do Yahoo: uma vela por pregão, ~252 por ano (cripto: 365)
    view.vol = dailyVolatility(data.points || [], isYahooAsset(asset) ? TRADING_DAYS_PER_YEAR : CRYPTO_DAYS_PER_YEAR);
  } catch {
    if (view.asset !== asset) return;
    view.vol = null;
  }
  renderStats();
  render();
}

const pctText = (p) => (p === null ? "--" : p < 0.01 ? "< 1%" : p > 0.99 ? "> 99%" : `${Math.round(p * 100)}%`);

function renderStats() {
  const box = document.getElementById("price-chart-stats-box");
  if (!box) return;
  box.hidden = !view.showStats;
  if (!view.showStats) return;

  const disclaimer =
    '<p class="stats-disclaimer">⚠ Estatística baseada em quanto a moeda oscilou no último ano, supondo que continue igual e sem tendência. <b>Não é previsão</b>: notícias e mudanças de mercado ignoram isso.</p>';
  // ativo do Yahoo: contado em pregões (dias com negociação), não em dias corridos
  const yahoo = onYahoo();
  const dayWord = (k) => (yahoo ? (k === 1 ? "pregão" : "pregões") : k === 1 ? "dia" : "dias");

  if (view.vol === undefined) {
    box.innerHTML = '<span class="mini-spinner"></span> Calculando volatilidade...';
    return;
  }
  if (!view.vol) {
    box.innerHTML = `Sem histórico diário suficiente (mínimo de 30 ${dayWord(30)}) para calcular a faixa.${disclaimer}`;
    return;
  }

  const { price, sigmaDaily } = view.vol;
  const n = view.statsDays;
  const typical = priceBand(price, sigmaDaily, n, 1);
  const wide = priceBand(price, sigmaDaily, n, 1.96);
  const pct = (v) => `${v >= price ? "+" : ""}${(((v - price) / price) * 100).toFixed(1).replace(".", ",")}%`;
  // faixa é aproximada: 5 dígitos significativos bastam (54.546 em vez de 54.545,8121)
  const band = (v) => formatPrice(Number(v.toPrecision(5)));

  const lines = [
    `Volatilidade histórica (${view.vol.days} ${dayWord(view.vol.days)}): <b>${annualizedPct(sigmaDaily, view.vol.daysPerYear).toFixed(0)}% ao ano</b> · ${(sigmaDaily * 100).toFixed(1).replace(".", ",")}% ${yahoo ? "por pregão" : "ao dia"}`,
    `Em <b>${n} ${dayWord(n)}</b>, faixa típica (~68% das vezes): <b>${band(typical.low)} a ${band(typical.high)}</b> <span class="muted">(${pct(typical.low)} / ${pct(typical.high)})</span>`,
    `Faixa ampla (~95% das vezes): ${band(wide.low)} a ${band(wide.high)} <span class="muted">(${pct(wide.low)} / ${pct(wide.high)})</span>`,
  ];

  // chance de o preço tocar o preço médio (e o projetado, se ligado) dentro do horizonte
  const avg = positionOf(view.asset).avg;
  const proj = projectedAvg();
  const touch = (label, target) =>
    `Chance aproximada de tocar ${label} (${formatPrice(target)}) em ${n} ${dayWord(n)}: <b>${pctText(touchProbability(price, target, sigmaDaily, n))}</b>`;
  if (avg) lines.push(touch("seu preço médio", avg));
  if (proj) lines.push(touch("o médio após compras abertas", proj));

  box.innerHTML = lines.map((l) => `<div>${l}</div>`).join("") + disclaimer;
}

// ---------------------------------------------------------------------------
// comparação com compra mensal fixa (DCA)
// ---------------------------------------------------------------------------

// suas compras da moeda + velas diárias que cobrem desde a primeira compra
async function loadDca(asset) {
  if (isYahooAsset(asset)) return renderDca(); // ativo do Yahoo: sem compras na conta
  view.dca = undefined;
  renderDca();
  try {
    // total de cada compra na cotação do gráfico (BRL no USDT/BRL), a mesma das velas diárias
    const buys = buysOf(await loadMyOrders(), asset)
      .map((o) => ({ ...o, totalUSDT: executedTotalOnChart(asset, o, state.usdtBrlPrice) }))
      .filter((o) => o.totalUSDT > 0);
    let daily = [];
    if (buys.length) {
      const start = Math.min(...buys.map((o) => o.time));
      let before = null;
      while (true) {
        const data = await getKlines(asset, "1d", before);
        if (view.asset !== asset) return;
        const page = (data.points || []).filter((p) => !daily.length || p.time < daily[0].time);
        daily = [...page, ...daily];
        if (page.length < KLINES_PAGE || !daily.length || daily[0].time <= start) break;
        before = daily[0].time;
      }
    }
    if (view.asset !== asset) return;
    view.dca = dcaComparison(buys, daily) || { empty: buys.length ? "history" : "buys" };
  } catch {
    if (view.asset !== asset) return;
    view.dca = null;
  }
  renderDca();
  render();
}

function renderDca() {
  const box = document.getElementById("price-chart-dca-box");
  if (!box) return;
  box.hidden = !view.showDca || onYahoo(); // ativo do Yahoo: o checkbox já diz o motivo
  if (box.hidden) return;

  const d = view.dca;
  const date = (ms) => new Date(ms).toLocaleDateString("pt-BR");
  // quantidade comparável: 4 dígitos significativos abaixo de 1, 2 casas acima
  const qty = (v) => v.toLocaleString("pt-BR", v >= 1 ? { maximumFractionDigits: 2 } : { maximumSignificantDigits: 4 });
  const usdt = (v) => `${v.toFixed(2).formatCurrency()} ${quoteOf(view.asset)}`;
  const note =
    '<p class="stats-disclaimer">Considera só as suas compras executadas (vendas ficam de fora), com parcelas mensais iguais entre a primeira e a última compra, pelo fechamento diário de cada data.</p>';

  if (d === undefined) {
    box.innerHTML = '<span class="mini-spinner"></span> Calculando compra mensal fixa...';
    return;
  }
  if (d === null) {
    box.innerHTML = "Não foi possível calcular a comparação com compra mensal fixa.";
    return;
  }
  if (d.empty === "buys") {
    box.innerHTML = "Nenhuma compra desta moeda no seu histórico para comparar.";
    return;
  }
  if (d.empty === "history") {
    box.innerHTML = "Sem histórico de preço diário cobrindo o período das suas compras.";
    return;
  }
  if (d.tooShort) {
    box.innerHTML = `Suas compras estão dentro de menos de 1 mês (${date(d.start)} a ${date(d.end)}): não dá para comparar com compras mensais.${note}`;
    return;
  }

  const better = d.diffPct < 0;
  const pct = Math.abs(d.diffPct).toFixed(1).replace(".", ",");
  const verdict =
    Math.abs(d.diffPct) < 0.05
      ? "Empate: seu preço médio é praticamente igual ao da compra mensal fixa"
      : `<span class="${better ? "dca-better" : "dca-worse"}">Suas compras saíram ${pct}% ${better ? "mais baratas" : "mais caras"} que a compra mensal fixa</span>`;
  box.innerHTML = [
    `Mesmo total (<b>${usdt(d.invested)}</b>) em <b>${d.months} parcelas mensais</b> de ${usdt(d.monthly)}, de ${date(d.start)} a ${date(d.end)}:`,
    `Preço médio fixo (todas as suas compras): <b>${formatPrice(d.yourAvg)}</b> · Médio mensal fixo: <b>${formatPrice(d.dcaAvg)}</b>`,
    `${verdict} → você comprou <b>${qty(d.qty)} ${view.asset}</b> vs. ${qty(d.dcaQty)} ${view.asset} no automático`,
  ].map((l) => `<div>${l}</div>`).join("") + note;
}

// ---------------------------------------------------------------------------
// painéis de futuros: open interest, long/short e funding (abaixo do gráfico)
// ---------------------------------------------------------------------------

const futCache = createClientCache(FUT_CACHE_MS); // "ASSET|período" -> data
// período dos dados de futuros: 1h, 4h ou 1d, o mais próximo da vela sem passar dela (sourcePeriod)
const futKey = () => `${view.asset}|${sourcePeriod(view.interval)}`;

// dados prontos para o gráfico, PANE_LOADING (painéis ficam com spinner) ou null; se faltam para a
// moeda/período atual, começa a carregar
// painéis de futuros ligados, na ordem do gráfico
const futPanesOn = () => FUTURES_PANES.filter((k) => view.showFut[k]);

function futuresForChart() {
  if (!futPanesOn().length || !view.asset || onYahoo()) return null;
  if (view.fut?.key !== futKey()) loadFutures();
  if (view.fut?.loading) return PANE_LOADING;
  return view.fut?.data?.available ? view.fut.data : null;
}

async function loadFutures() {
  if (onYahoo()) return; // ativo do Yahoo: sem futuros (o símbolo sem o prefixo acharia o perpétuo TradFi da Binance)
  const key = futKey();
  const [asset, period] = key.split("|");
  const hit = futCache.get(key);
  if (hit) {
    view.fut = { key, data: hit };
    updateFuturesAvailability();
    return;
  }
  view.fut = { key, loading: true };
  updateFuturesAvailability();
  let data = null;
  try {
    data = await fetchFuturesData(asset, period);
    futCache.set(key, data);
  } catch {}
  if (futKey() !== key) return; // trocou de moeda/vela no meio
  view.fut = { key, data };
  updateFuturesAvailability();
  render();
}

// checkboxes dos painéis de futuros (os ligados): spinner enquanto carrega; aviso quando a moeda não tem
// contrato perpétuo
function updateFuturesAvailability() {
  for (const key of FUTURES_PANES) {
    const { input, label: name } = FUT_PANES[key];
    const label = document.getElementById(`${input}-label`);
    const text = document.getElementById(`${input}-text`);
    if (!label || !text) continue;
    if (lockForYahoo(input, name)) continue;
    const on = view.showFut[key];
    const loading = on && !!view.fut?.loading;
    const unavailable = on && view.fut && !view.fut.loading && !view.fut.data?.available;
    label.classList.toggle("is-loading", loading);
    label.classList.toggle("disabled", unavailable);
    text.textContent = loading
      ? "Carregando dados de futuros..."
      : unavailable
        ? view.fut.data?.reason === "no-perpetual"
          ? `${name}: ${view.asset} sem contrato perpétuo`
          : `${name}: indisponível`
        : name;
  }
}

// ---------------------------------------------------------------------------
// liquidações reais (Binance + Bybit + OKX via Coinalyze; painel abaixo do gráfico)
// ---------------------------------------------------------------------------

const liqRealCache = createClientCache(LIQREAL_CACHE_MS); // "ASSET|vela" -> data
// pedidas em 1h, 4h ou 1d (sourcePeriod); o servidor também aceita S e M, que dão o mesmo diário
const liqRealKey = () => `${view.asset}|${sourcePeriod(view.interval)}`;

// os mesmos dados servem ao painel e às bolhas sobre o gráfico
const liqRealWanted = () => view.showLiqReal || view.showLiqBubbles;

// dados prontos, PANE_LOADING (carregando) ou null; se faltam para a moeda/vela atual, começa a carregar
function liqRealData() {
  if (!liqRealWanted() || !view.asset || onYahoo()) return null;
  if (view.liqReal?.key !== liqRealKey()) loadLiquidations();
  if (view.liqReal?.loading) return PANE_LOADING;
  // sem chave da Coinalyze e com o tempo real ligado: só as liquidações da Binance recebidas ao vivo (as já
  // guardadas da moeda entram no período da vela atual)
  const r = view.liqReal;
  if (r?.data?.reason === "no-key" && !r.data.liveOnly && isLiveEnabled()) {
    const store = (liveLiqEvents[view.asset] ??= rememberLiquidations(undefined, []));
    const periodMs = liqPeriodMs();
    view.liqReal = { ...r, data: liveOnlyLiquidations(view.asset, { since: store.since, events: store.events, periodMs }) };
    updateLiquidationsAvailability();
  }
  return view.liqReal?.data?.available ? view.liqReal.data : null;
}

// painel de liquidações: dados, PANE_LOADING (painel fica com spinner) ou null
function liquidationsForChart() {
  return view.showLiqReal ? liqRealData() : null;
}

// Limite mínimo das bolhas salvo (US$, o mesmo para todas as moedas). Uma versão anterior salvava
// { MOEDA: US$ }: nesse caso vale o limite da última moeda vista.
function readBubblesMin() {
  const raw = readStored(LIQBUBBLES_MIN_STORAGE_KEY);
  if (!raw || raw.endsWith("%")) return 0;
  try {
    let value = JSON.parse(raw);
    if (value && typeof value === "object") value = value[readStored(ASSET_STORAGE_KEY)];
    return Number(value) > 0 ? Number(value) : 0;
  } catch {
    return 0;
  }
}

// Limite salvo em porcentagem ("20%" = só as 20% maiores do histórico carregado); 0 = limite em US$ (ou nenhum)
function readBubblesPct() {
  const raw = readStored(LIQBUBBLES_MIN_STORAGE_KEY);
  if (!raw?.endsWith("%")) return 0;
  const pct = Number(raw.slice(0, -1));
  return pct > 0 && pct <= 100 ? pct : 0;
}

// campo "acima de" com o limite salvo (US$ ou %)
function showBubblesMin() {
  const input = document.getElementById("price-chart-liqbubbles-min");
  if (!input) return;
  if (view.liqBubblesPct > 0) input.value = `${String(view.liqBubblesPct).replace(".", ",")}%`;
  else input.value = view.liqBubblesMin > 0 ? formatUsdShort(view.liqBubblesMin) : "";
}

// liquidações reais sobre o gráfico (velas atuais) ou null: enquanto o dado de 1h carrega (ou se falhar),
// posiciona pela vela do gráfico
function liquidationBubblesForChart() {
  if (!view.showLiqBubbles || !view.points) return null;
  let data = liqRealData();
  if (!data || data === PANE_LOADING) return null;
  if (view.liqHourly?.asset !== view.asset) loadLiqHourly(view.asset);
  let hourly = view.liqHourly?.data || null;
  if (view.replay) {
    const cutoff = replayCutoff(view.points, view.interval);
    data = cutData(data, cutoff);
    hourly = cutData(hourly, cutoff);
    if (!data) return null;
  }
  return {
    events: liquidationEvents(view.points, data.rows, hourly, view.liqBubblesSource),
    style: view.liqBubblesStyle,
    minUsd: view.liqBubblesMin,
    pct: view.liqBubblesPct,
    top: view.liqBubblesTop,
    maxRadius: view.liqBubblesRadius,
    colors: { long: getLiqPaneSettings().longColor, short: getLiqPaneSettings().shortColor }, // as do painel (engrenagem dele)
  };
}

// Liquidações de 1h (mesmo cache do painel em vela de 1h) e as velas de 1h que as cobrem (até
// LIQ_HOURLY_PAGES páginas, das mais recentes para trás)
async function loadLiqHourly(asset) {
  if (isYahooAsset(asset)) return;
  view.liqHourly = { asset, loading: true };
  let data = null;
  try {
    const key = `${asset}|1h`;
    const liq = await liqRealCache.load(key, () => fetchLiquidations(asset, "1h"), { keep: (d) => d.available });
    const rows = liq?.available ? liq.rows : [];
    if (rows.length) {
      let candles = [];
      let before = null;
      for (let page = 0; page < LIQ_HOURLY_PAGES; page++) {
        const pts = (await getKlines(asset, "1h", before)).points || [];
        const older = candles.length ? pts.filter((p) => p.time < candles[0].time) : pts;
        if (!older.length) break;
        candles = [...older, ...candles];
        if (candles[0].time <= rows[0].t || pts.length < KLINES_PAGE) break;
        before = candles[0].time;
      }
      if (candles.length) data = { rows, candles, generatedAt: liq.generatedAt };
    }
  } catch {}
  if (view.liqHourly?.asset !== asset) return; // trocou de moeda no meio
  view.liqHourly = { asset, data };
  if (view.asset === asset) render();
}

async function loadLiquidations() {
  if (onYahoo()) return; // ativo do Yahoo: sem liquidações
  const key = liqRealKey();
  const [asset, interval] = key.split("|");
  const hit = liqRealCache.get(key);
  if (hit) {
    view.liqReal = { key, data: hit };
    updateLiquidationsAvailability();
    return;
  }
  view.liqReal = { key, loading: true };
  updateLiquidationsAvailability();
  let data = null;
  try {
    data = await fetchLiquidations(asset, interval);
    // só guarda o que deu certo (sem chave ou com erro, tenta de novo na próxima vez)
    if (data.available || data.reason === "no-market") liqRealCache.set(key, data);
  } catch {}
  if (liqRealKey() !== key) return; // trocou de moeda/vela no meio
  view.liqReal = { key, data };
  updateLiquidationsAvailability();
  render();
}

// chave da Coinalyze salva ou removida nas Configurações: recarrega o painel, as bolhas e o mapa
// estimado (com chave, o mapa é ajustado pelas liquidações reais)
function reloadLiquidations() {
  liqRealCache.clear();
  view.liqReal = null;
  view.liqHourly = null;
  updateLiquidationsAvailability();
  liqCache.clear();
  view.liq = null;
  if (view.showLiq && view.asset) loadLiquidation(view.asset);
  render();
}

const needsCoinalyzeKey = () => ["no-key", "invalid-key"].includes(view.liqReal?.data?.reason);

// checkboxes (painel e bolhas): spinner enquanto carrega; avisos sem chave, sem contrato ou com erro
function updateLiquidationsAvailability() {
  updateLiqRealChip("price-chart-liqreal", view.showLiqReal, "Liquidações", LIQREAL_TITLE);
  updateLiqRealChip("price-chart-liqbubbles", view.showLiqBubbles, "Liquidações reais no gráfico", LIQBUBBLES_TITLE);
}

function updateLiqRealChip(id, shown, name, title) {
  const label = document.getElementById(`${id}-label`);
  const text = document.getElementById(`${id}-text`);
  if (!label || !text) return;
  if (lockForYahoo(id, name)) return;
  const r = view.liqReal;
  const loading = shown && !!r?.loading;
  const unavailable = shown && r && !r.loading && !r.data?.available;
  label.classList.toggle("is-loading", loading);
  label.classList.toggle("disabled", unavailable);
  const reason = r?.data?.reason;
  text.textContent = loading
    ? "Carregando liquidações..."
    : shown && r?.data?.liveOnly
      ? `${name}: só Binance, ao vivo (sem chave da Coinalyze)`
      : !unavailable
        ? name
      : reason === "no-key"
        ? `${name}: configure a chave da Coinalyze`
        : reason === "invalid-key"
          ? `${name}: chave da Coinalyze recusada`
          : reason === "no-market"
            ? `${name}: ${view.asset} sem contrato perpétuo`
            : `${name} indisponíveis`;
  label.title = unavailable && r.data?.message
    ? r.data.message
    : shown && r?.data?.liveOnly
      ? "Sem a chave da Coinalyze não há histórico: aparecem só as liquidações da Binance que chegarem ao vivo desde que o painel foi ligado (uma amostra: no máximo uma por segundo, a maior). Configure a chave nas Configurações para ver o histórico de Binance + Bybit + OKX"
      : title;
}
const LIQREAL_TITLE =
  "Painel com as liquidações que de fato aconteceram nos futuros perpétuos (Binance + Bybit + OKX, dados da Coinalyze), abaixo do gráfico";
const LIQBUBBLES_TITLE =
  "Liquidações que de fato aconteceram (dados da Coinalyze) desenhadas sobre o gráfico: perfil por preço, bolhas ou maiores eventos (escolha na engrenagem). Longs liquidados em vermelho, shorts em verde. A posição no preço é aproximada: cada hora fica na mínima (longs) ou máxima (shorts) da sua vela de 1h";

// ---------------------------------------------------------------------------
// Fear & Greed Index (Alternative.me; painel abaixo do gráfico). É do mercado, não da moeda: uma carga
// serve a todas as moedas e a todos os tamanhos de vela
// ---------------------------------------------------------------------------

const FNG_NAME = "Fear & Greed Index";
const fngReady = () => !!view.fng?.data?.available;

// dados prontos, PANE_LOADING (painel fica com spinner) ou null; sem dados, ou com eles vencidos, carrega
function fearGreedForChart() {
  if (!view.showFng || onYahoo()) return null; // índice do mercado cripto: não vale para ativo do Yahoo
  const f = view.fng;
  if (!f || (!f.loading && Date.now() - f.at >= FNG_CACHE_MS)) loadFearGreed();
  if (fngReady()) return view.fng.data;
  return view.fng?.loading ? PANE_LOADING : null;
}

// fresh: Atualizar do topo (busca de novo mesmo com o cache compartilhado válido; fearGreedData.js)
async function loadFearGreed({ fresh = false } = {}) {
  if (view.fng?.loading) return;
  // numa recarga, os dados que já estão na tela continuam até os novos chegarem (sem spinner)
  const previous = fngReady() ? view.fng.data : null;
  view.fng = { loading: true, data: previous };
  updateFearGreedAvailability();
  let data = null;
  try {
    data = await loadFearGreedData({ fresh });
  } catch {}
  // a recarga falhou: fica com o que já tinha (tenta de novo quando o cache do cliente vencer)
  if (!data?.available && previous) data = previous;
  view.fng = { data, at: Date.now() };
  updateFearGreedAvailability();
  render();
}

// checkbox do painel: spinner na primeira carga; aviso quando a fonte não respondeu
function updateFearGreedAvailability() {
  const label = document.getElementById("price-chart-fng-label");
  const text = document.getElementById("price-chart-fng-text");
  if (!label || !text) return;
  if (lockChip({ label, input: document.getElementById("price-chart-fng"), text }, onYahoo(), binanceOnlyText(FNG_NAME), `${binanceOnlyReason(view.asset)} O Fear & Greed Index é do mercado cripto.`)) return;
  const f = view.fng;
  const loading = view.showFng && !!f?.loading && !fngReady();
  const unavailable = view.showFng && !!f && !f.loading && !fngReady();
  label.classList.toggle("is-loading", loading);
  label.classList.toggle("disabled", unavailable);
  text.textContent = loading ? "Carregando Fear & Greed..." : unavailable ? `${FNG_NAME}: indisponível` : FNG_NAME;
  label.title = unavailable && f.data?.message ? f.data.message : FNG_TITLE;
}
const FNG_TITLE =
  "Painel do Crypto Fear & Greed Index (fonte: alternative.me): sentimento do mercado de 0 (medo extremo) a 100 (ganância extrema), um valor por dia. É do mercado como um todo, o mesmo para qualquer moeda";

// ---------------------------------------------------------------------------
// custo de mineração do Bitcoin (faixa no gráfico; hashrate da mempool.space). Só existe para o BTC:
// uma carga serve a todos os tamanhos de vela
// ---------------------------------------------------------------------------

const MINING_NAME = "Custo de mineração (BTC)";
const MINING_TITLE =
  "Faixa do custo estimado de energia para minerar 1 BTC (hashrate da mempool.space): borda de baixo com energia a US$ 0,04/kWh e de cima a US$ 0,06/kWh. Só no BTC";
const miningReady = () => !!view.mining?.data?.available;

// dados prontos ou null (desligado, outra moeda, carregando ou erro); sem dados, ou com eles vencidos, carrega
function miningCostForChart() {
  if (!view.showMining || view.asset !== MINING_ASSET) return null;
  const m = view.mining;
  if (!m || (!m.loading && Date.now() - m.at >= MINING_CACHE_MS)) loadMiningCost();
  return miningReady() ? view.mining.data : null;
}

async function loadMiningCost() {
  if (view.mining?.loading) return;
  // numa recarga, a faixa que está na tela continua até os dados novos chegarem
  const previous = miningReady() ? view.mining.data : null;
  view.mining = { loading: true, data: previous };
  updateMiningAvailability();
  let data = null;
  try {
    data = await fetchMiningCost();
  } catch {}
  // a recarga falhou: fica com o que já tinha (tenta de novo quando o cache do cliente vencer)
  if (!data?.available && previous) data = previous;
  view.mining = { data, at: Date.now() };
  updateMiningAvailability();
  render();
}

// checkbox: spinner na primeira carga; aviso fora do BTC e quando a fonte não respondeu
function updateMiningAvailability() {
  const label = document.getElementById("price-chart-mining-label");
  const text = document.getElementById("price-chart-mining-text");
  if (!label || !text) return;
  const m = view.mining;
  const otherAsset = !!view.asset && view.asset !== MINING_ASSET;
  const loading = view.showMining && !otherAsset && !!m?.loading && !miningReady();
  const unavailable = view.showMining && !otherAsset && !!m && !m.loading && !miningReady();
  label.classList.toggle("is-loading", loading);
  label.classList.toggle("disabled", otherAsset || unavailable);
  text.textContent = loading
    ? "Carregando custo de mineração..."
    : otherAsset
      ? "Custo de mineração: só no BTC"
      : unavailable
        ? "Custo de mineração: indisponível"
        : MINING_NAME;
  label.title = unavailable && m.data?.message ? m.data.message : MINING_TITLE;
}

// ---------------------------------------------------------------------------
// mapa de liquidação estimado (futuros: open interest + long/short)
// ---------------------------------------------------------------------------

const liqCache = createClientCache(LIQ_CACHE_MS); // asset -> data

async function loadLiquidation(asset) {
  if (isYahooAsset(asset)) return renderLiq(); // ativo do Yahoo: sem futuros
  const hit = liqCache.get(asset);
  if (hit) {
    view.liq = hit;
  } else {
    view.liq = undefined;
    renderLiq();
    try {
      const data = await fetchLiquidationMap(asset);
      liqCache.set(asset, data);
      if (view.asset !== asset) return;
      view.liq = data;
    } catch {
      if (view.asset !== asset) return;
      view.liq = null;
    }
  }
  renderLiq();
  render();
}

function renderLiq() {
  const box = document.getElementById("price-chart-liq-box");
  if (!box) return;
  box.hidden = !view.showLiq || onYahoo(); // ativo do Yahoo: o checkbox já diz o motivo
  if (box.hidden) return;

  const d = view.liq;
  const disclaimer =
    `<p class="stats-disclaimer">⚠ <b>Estimativa, não dado real.</b> Ninguém publica onde estão as posições alavancadas: o modelo deduz isso pela variação do <span class="help-tip" data-tip="${FUTURES_HELP.oi}">open interest</span> hora a hora, pela razão long/short e supondo alavancagens de 5x a 100x. Use como região provável, não como nível exato.</p>`;
  if (d === undefined) {
    box.innerHTML = '<span class="mini-spinner"></span> Calculando mapa de liquidação (30 dias de futuros)...';
    return;
  }
  if (d === null) {
    box.innerHTML = "Não foi possível carregar o mapa de liquidação (API de futuros da Binance).";
    return;
  }
  if (!d.available) {
    box.innerHTML =
      d.reason === "no-perpetual"
        ? `Mapa indisponível: ${view.asset} não tem contrato perpétuo em USDT na Binance Futures.`
        : "Mapa indisponível: sem histórico de open interest para este contrato.";
    return;
  }

  const pct = (p) => `${p >= d.price ? "+" : ""}${(((p - d.price) / d.price) * 100).toFixed(1).replace(".", ",")}%`;
  // níveis são faixas de 0,25%: 5 dígitos significativos bastam (65.828 em vez de 65.827,6745)
  const lvlPrice = (p) => formatPrice(Number(p.toPrecision(5)));
  const near = (l) => Math.abs(l.price / d.price - 1) <= 0.1;
  const above = d.levels.filter((l) => l.price > d.price && near(l));
  const below = d.levels.filter((l) => l.price < d.price && near(l));
  const sum = (list, k) => list.reduce((a, l) => a + l[k], 0);
  const top = (list, k) => [...list].sort((a, b) => b[k] - a[k])[0];
  const topShort = top(above, "short");
  const topLong = top(below, "long");
  const shortsAbove = sum(above, "short");
  const longsBelow = sum(below, "long");
  const pctTxt = (v) => (v === null || v === undefined ? "--" : `${Math.round(v * 100)}%`);

  const lines = [
    `Contrato <b>${d.symbol}</b>${d.multiplier > 1 ? ` (preços convertidos para 1 ${view.asset})` : ""} · últimos 30 dias · cada faixa é um nível de liquidação estimado (de roxo apagado a amarelo forte = mais dinheiro) e some quando o preço passa por ele. Barras à direita: o que ainda está pendente.`,
  ];
  if (topShort) lines.push(`Maior concentração acima (vendidos/shorts): <b>${lvlPrice(topShort.price)}</b> <span class="muted">(${pct(topShort.price)})</span> · ≈ ${formatUsdShort(topShort.short)} USDT`);
  if (topLong) lines.push(`Maior concentração abaixo (comprados/longs): <b>${lvlPrice(topLong.price)}</b> <span class="muted">(${pct(topLong.price)})</span> · ≈ ${formatUsdShort(topLong.long)} USDT`);
  if (shortsAbove || longsBelow) {
    const side = shortsAbove > longsBelow * 1.2 ? "acima" : longsBelow > shortsAbove * 1.2 ? "abaixo" : null;
    lines.push(
      `Até ±10% do preço: ≈ ${formatUsdShort(shortsAbove)} em shorts acima · ≈ ${formatUsdShort(longsBelow)} em longs abaixo${side ? ` → mais liquidez <b>${side}</b> (o preço costuma ser atraído para onde há mais liquidações)` : ""}`
    );
  }
  const tip = (text, help) => `<span class="help-tip" data-tip="${help}">${text}</span>`;
  lines.push(
    `${tip("Contas compradas", FUTURES_HELP.ls)}: ${pctTxt(d.ratios.globalLongAccount)} · ${tip("Top traders (posição) comprados", FUTURES_HELP.ls)}: ${pctTxt(d.ratios.topLongPosition)}`
  );
  const cal = calibrationText(d.calibration);
  if (cal) lines.push(cal);
  const lev = leverageText(d.leverage);
  if (lev) lines.push(lev);
  box.innerHTML = lines.map((l) => `<div>${l}</div>`).join("") + disclaimer;
}

// Engrenagem dentro de um checkbox das Camadas: mostra/esconde a caixa de opções logo abaixo dele
function bindLayerGear(gearId, boxId) {
  const gear = document.getElementById(gearId);
  const box = document.getElementById(boxId);
  if (!gear || !box) return;
  gear.addEventListener("click", (e) => {
    e.preventDefault(); // o botão fica dentro do <label>: não marcar/desmarcar o checkbox
    box.hidden = !box.hidden;
    gear.setAttribute("aria-expanded", String(!box.hidden));
  });
}

// Linha da caixa do mapa sobre o ajuste com liquidações reais (calibration de /liquidation-map)
function calibrationText(c) {
  if (!c) return "";
  if (!c.available) {
    const why = {
      "no-key": "configure a chave da Coinalyze (engrenagem no topo) para ajustar o mapa pelas liquidações reais da Binance",
      "invalid-key": "a Coinalyze recusou a chave",
      "no-market": `${view.asset} sem contrato perpétuo na Binance pela Coinalyze`,
      "few-hours": "poucas horas de liquidações reais para comparar",
      "no-data": "sem liquidações reais no período",
    }[c.reason] || "liquidações reais indisponíveis";
    return `<span class="muted">Sem ajuste por liquidações reais: ${why}.</span>`;
  }
  const factor = (f) => (f === null ? "sem ajuste" : `×${f.toFixed(2).replace(".", ",")}`);
  const r = c.correlation;
  const strength = r === null ? "" : Math.abs(r) < 0.3 ? " (fraca)" : Math.abs(r) < 0.6 ? " (moderada)" : " (forte)";
  const corr = r === null ? "--" : r.toFixed(2).replace(".", ",");
  return (
    `Ajustado com as liquidações reais da ${c.exchange} (Coinalyze, ${Math.round(c.hours / 24)} dias comparados): ` +
    `o modelo previu ≈ ${formatUsdShort(c.model.long)} em longs e ≈ ${formatUsdShort(c.model.short)} em shorts liquidados; ` +
    `aconteceram ≈ ${formatUsdShort(c.real.long)} e ≈ ${formatUsdShort(c.real.short)}. ` +
    `Níveis de longs ${factor(c.factor.long)} · de shorts ${factor(c.factor.short)} · ` +
    `<span class="help-tip" data-tip="Quanto o liquidado pelo modelo (já com o ajuste) acompanha o liquidado de verdade, hora a hora (−1 a 1). Perto de 1: o mapa costuma acertar onde e quando as cascatas acontecem.">correlação hora a hora</span>: ${corr}${strength}`
  );
}

// Linha da caixa do mapa sobre a divisão por alavancagem (leverage de /liquidation-map); sem liquidações
// reais (sem chave) não há ajuste e a linha do ajuste já explica o que falta
function leverageText(l) {
  if (!l || l.reason === "no-data") return "";
  const split = (tiers) => tiers.map((t) => `${t.leverage}x ${Math.round(t.weight * 100)}%`).join(" · ");
  const corr = (v) => (v === null || v === undefined ? "--" : v.toFixed(2).replace(".", ","));
  const days = l.validation ? Math.round(l.validation.hours / 24) : 0;
  const help = `<span class="help-tip" data-tip="O modelo testa 1001 divisões entre 5x, 10x, 25x, 50x e 100x (de 10 em 10%) e escolhe a que mais acompanha as liquidações reais. A escolha é feita nos primeiros 2/3 do período e conferida no último 1/3, que não entrou na escolha: só troca a divisão padrão se acertar mais ali.">Alavancagem</span>`;
  if (l.fitted) {
    return (
      `${help} ajustada pelas liquidações reais: <b>${split(l.tiers)}</b> <span class="muted">(padrão: ${split(l.defaultTiers)})</span> · ` +
      `acerto nos últimos ${days} dias, fora do ajuste: ${corr(l.validation.default)} → <b>${corr(l.validation.fitted)}</b>`
    );
  }
  if (l.reason === "few-hours") return `${help}: divisão padrão (${split(l.tiers)}); poucas horas de liquidações reais para ajustar.`;
  return (
    `${help}: divisão padrão (${split(l.tiers)}). Nenhuma outra acertou mais nos últimos ${days} dias, fora do ajuste ` +
    `<span class="muted">(padrão ${corr(l.validation?.default)} × melhor ajustada ${corr(l.validation?.fitted)})</span>.`
  );
}

// Arrastou até o começo dos dados: busca a página anterior de velas e coloca no início
async function loadOlder() {
  if (view.loadingOlder || view.reachedStart || !view.points?.length) return;
  view.loadingOlder = true;
  const { requestId, asset, interval } = view;
  const wrap = document.getElementById("price-chart-canvas-wrap");
  wrap?.classList.add("is-loading-older");
  try {
    const first = view.points[0].time;
    const data = await getKlines(asset, interval, first);
    if (requestId !== view.requestId) return; // trocou de moeda/período/vela no meio
    const older = (data.points || []).filter((p) => p.time < first);
    if (older.length < KLINES_PAGE) view.reachedStart = true;
    if (!older.length) return;
    view.points = [...older, ...view.points];
    if (view.replay) view.replay.all = [...older, ...view.replay.all];
    view.pointsVersion++;
    render({ prepended: older.length });
    renderReplayBar();
  } catch {
    // falhou: tenta de novo no próximo arrasto
  } finally {
    if (requestId === view.requestId) {
      view.loadingOlder = false;
      wrap?.classList.remove("is-loading-older");
    }
  }
}

// ---------------------------------------------------------------------------
// médias móveis: velas de "aquecimento" antes da janela visível
// ---------------------------------------------------------------------------

// maior período entre as médias visíveis, do preço e do volume (0 = nenhuma; as de intervalo fixo usam as velas do
// intervalo delas, carregadas à parte). O RSI pede 4× o período:
// a suavização de Wilder demora para esquecer o começo, e assim o valor fica igual ao do TradingView.
// O MACD pede 3× a média lenta + o sinal (as EMAs também demoram para esquecer o começo)
function maxMaPeriod() {
  const volumeAvgs = view.showVolume ? getVolumeAverages() : [];
  const rsiWarmup = view.showRsi ? getRsiSettings().period * 4 : 0;
  const macdWarmup = view.showMacd ? getMacdSettings().slow * 3 + getMacdSettings().signal : 0;
  return Math.max(rsiWarmup, macdWarmup, ...[...chartIndicators().filter((m) => !isFixedOnChart(m)), ...volumeAvgs].filter((m) => m.visible).map((m) => m.period));
}

// Média nova/maior: se não há velas suficientes antes do que está na tela, busca a página anterior
function ensureWarmup() {
  const period = maxMaPeriod();
  if (!period || view.reachedStart || !view.points?.length) return;
  const win = chart?.getVisibleWindow();
  if (!win) return;
  const before = view.points.filter((p) => p.time < win.fromMs).length;
  if (before < period) loadOlder();
}

function setMode(mode) {
  view.mode = mode;
  writeStored(MODE_STORAGE_KEY, mode);
  highlightMode();
  render(); // mesmos dados nos dois modos: só redesenha
}

function setScale(scale) {
  view.logScale = scale === "log";
  writeStored(SCALE_STORAGE_KEY, view.logScale ? "log" : "linear");
  highlightScale();
  render(); // mesmos dados: só troca a escala do eixo
}

function highlightScale() {
  document.querySelectorAll("#price-chart-scale button").forEach((btn) => {
    btn.classList.toggle("active", (btn.dataset.scale === "log") === view.logScale);
  });
}

function toggleInvert() {
  view.invertScale = !view.invertScale;
  writeStored(INVERT_STORAGE_KEY, view.invertScale ? "1" : "0");
  highlightInvert();
  render(); // mesmos dados: só inverte o eixo
}

function highlightInvert() {
  const btn = document.getElementById("price-chart-invert");
  if (!btn) return;
  btn.classList.toggle("active", view.invertScale);
  btn.setAttribute("aria-pressed", String(view.invertScale));
}

function selectInterval(interval) {
  if (interval === view.interval) return;
  view.interval = interval;
  saveTimeframe();
  loadChart({ keepWindow: true });
}

function selectRange(range) {
  view.range = range;
  view.interval = recommendedInterval(rangeDays(range));
  saveTimeframe();
  highlightRange();
  loadChart();
}

// Rolou/deu zoom no gráfico: o período selecionado acompanha o trecho visível. A vela não muda e nada é
// gravado até salvar o layout (senão cada rolagem marcaria o layout como modificado).
function syncRangeToView() {
  if (view.loading) return;
  const visible = chart?.getVisibleBars();
  if (!visible) return;
  const days = (visible.bars * INTERVAL_MS[view.interval]) / DAY;
  const range = rangeForSpan(days, view.range, visible.whole && view.reachedStart);
  if (range === view.range) return;
  view.range = range;
  highlightRange();
  chart.setSummary(chartSummary());
  refreshTemplateButton(); // o disquete do layout passa a poder salvar o novo período
}

function highlightMode() {
  document.querySelectorAll("#price-chart-mode button").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.mode === view.mode);
  });
}

function highlightInterval() {
  document.querySelectorAll("#price-chart-interval-pop button[data-interval]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.interval === view.interval);
  });
  // o botão do Intervalo mostra a vela escolhida
  const label = document.getElementById("price-chart-interval-label");
  if (label) label.textContent = INTERVAL_LABELS[view.interval] || view.interval;
  updateIntervalAvailability();
}

// Ativo do Yahoo: o menu de velas só mostra as que o Yahoo dá prontas (yahooAsset.js); as outras somem, também nos
// favoritos (e o grupo Favoritos some se nenhuma das favoritas existir para o ativo)
function updateIntervalAvailability() {
  const pop = document.getElementById("price-chart-interval-pop");
  if (!pop) return;
  const yahoo = isYahooAsset(view.asset);
  pop.querySelectorAll("button[data-interval]").forEach((btn) => {
    const row = btn.closest(".pc-interval-row");
    if (row) row.hidden = yahoo && !isYahooInterval(btn.dataset.interval);
  });
  const favs = document.getElementById("price-chart-interval-favs");
  const list = document.getElementById("price-chart-interval-favs-list");
  if (favs && list) favs.hidden = !list.querySelector(".pc-interval-row:not([hidden])");
}

// Ativo do Yahoo com uma vela que ele não tem (ex.: 2h salva, ou a recomendada de um período): troca para a mais
// próxima que ele tem, antes de pedir as velas (a rota devolveria 400)
function fitIntervalToAsset() {
  if (!isYahooAsset(view.asset) || isYahooInterval(view.interval)) return;
  view.interval = nearestYahooInterval(view.interval);
  saveTimeframe();
}

const STAR =
  '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3l-5.6 2.9 1.1-6.2L3 9.6l6.2-.9z"/></svg>';

// põe a estrela de favoritar ao lado de cada vela do menu (o HTML só tem os botões das velas)
function addIntervalStars(pop) {
  pop.querySelectorAll("button[data-interval]").forEach((btn) => {
    const row = document.createElement("div");
    row.className = "pc-interval-row";
    btn.replaceWith(row);
    const star = document.createElement("button");
    star.type = "button";
    star.className = "pc-interval-star";
    star.dataset.favorite = btn.dataset.interval;
    star.innerHTML = STAR;
    row.append(btn, star);
  });
}

// grupo "Favoritos": cópia das linhas marcadas, que também continuam no próprio grupo
function renderFavoriteIntervals() {
  const pop = document.getElementById("price-chart-interval-pop");
  const list = document.getElementById("price-chart-interval-favs-list");
  if (!pop || !list) return;
  const favorites = parseFavoriteIntervals(readStored(INTERVAL_FAVS_STORAGE_KEY));
  list.replaceChildren();
  pop.querySelectorAll("button[data-favorite]").forEach((star) => {
    const on = favorites.includes(star.dataset.favorite);
    const name = star.previousElementSibling.textContent;
    star.setAttribute("aria-pressed", String(on));
    star.setAttribute("aria-label", `Favoritar ${name}`);
    star.title = on ? "Tirar dos favoritos" : "Favoritar: mostrar no topo da lista";
    if (on) list.append(star.parentElement.cloneNode(true));
  });
  document.getElementById("price-chart-interval-favs").hidden = !favorites.length;
  updateIntervalAvailability();
}

function toggleFavorite(interval) {
  const favorites = toggleFavoriteInterval(parseFavoriteIntervals(readStored(INTERVAL_FAVS_STORAGE_KEY)), interval);
  // sem favoritos, a chave some: igual a nunca ter favoritado (senão o layout ficaria "modificado")
  if (favorites.length) writeStored(INTERVAL_FAVS_STORAGE_KEY, JSON.stringify(favorites));
  else removeStored(INTERVAL_FAVS_STORAGE_KEY);
  renderFavoriteIntervals();
}

function highlightRange() {
  document.querySelectorAll("#price-chart-ranges button[data-range]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.range === view.range);
  });
  const isCustom = !document.querySelector(`#price-chart-ranges button[data-range="${view.range}"]`);
  document.getElementById("price-chart-custom-btn")?.classList.toggle("active", isCustom);
  // período customizado salvo (ex.: "3m"): mostra o valor no formulário e no botão ("3 meses")
  const custom = isCustom && /^(\d+)([dmy])$/.exec(view.range);
  const label = document.getElementById("price-chart-custom-label");
  if (custom) {
    document.getElementById("price-chart-custom-value").value = custom[1];
    document.getElementById("price-chart-custom-unit").value = custom[2];
    if (label) label.textContent = customRangeLabel(view.range);
  } else if (label) {
    label.textContent = "Personalizado";
  }
  // tela estreita: o botão mostra o período escolhido, seja qual for
  const preset = document.querySelector("#price-chart-range-list button.active");
  document.getElementById("price-chart-range-label").textContent = preset?.textContent ?? customRangeLabel(view.range);
}

// ---------------------------------------------------------------------------
// init / abrir / fechar
// ---------------------------------------------------------------------------

export function initPriceChartPanel() {
  // posições (preço médio) chegam depois dos saldos: se a aba estiver na tela, redesenha
  on(POSITIONS_UPDATED, () => {
    if (!isOpen()) return;
    updateSimAvailability();
    updateProjectedAvailability();
    if (!view.points || state.positionsLoading) return;
    render();
    renderInfo();
    renderStats(); // chance de tocar o preço médio depende do preço médio
  });

  // a barra de controles fica fixa logo abaixo do topo, cuja altura varia (os números quebram de linha)
  const top = document.querySelector(".pc-top");
  new ResizeObserver(() => top.parentElement.style.setProperty("--pc-top-height", `${top.offsetHeight}px`)).observe(top);
  // e a dica da mira de preço gruda abaixo da barra, que também quebra de linha
  const toolbar = document.querySelector(".price-chart-toolbar");
  new ResizeObserver(() => toolbar.parentElement.style.setProperty("--pc-toolbar-height", `${toolbar.offsetHeight}px`)).observe(toolbar);

  initBuySimulator();
  initIndicatorControls(document.getElementById("price-chart-mas"), {
    onChange() {
      renderIndicatorsButton();
      refreshMaProjectionFocus(visibleMas());
      render();
      ensureWarmup();
    },
  });
  renderIndicatorsButton();
  initOpenOrdersTable(document.getElementById("pco-open"), { onRetry: () => view.asset && reloadOpenOrders(view.asset) });
  initOrdersTabs();
  initSignalsPanel();

  // título "XRP / USDT ▾": troca de moeda direto na aba
  picker = initAssetPicker({ getCurrent: () => view.asset, onSelect: openPriceChart });
  // lista de moedas à direita do gráfico (atualiza com os saldos)
  watchlist = initWatchlist({
    getCurrent: () => view.asset,
    onSelect: openPriceChart,
    // a moeda aberta mostra na lista o mesmo preço da última vela do gráfico
    // (no replay a última vela é do passado: vale a cotação da lista)
    getLivePrice: (asset) => (asset === view.asset && !view.replay ? (view.points?.at(-1)?.close ?? null) : null),
  });
  on(BALANCES_UPDATED, () => {
    watchlist.refresh();
    watchlist.reloadQuotes(); // moedas da lista fora da carteira
    if (view.points && isOpen()) renderInfo(); // saldo da moeda
    // aba aberta esperando os saldos para escolher a moeda inicial
    if (!view.asset && isTabActive(PANEL_TAB)) openInitialAsset(true);
  });
  // tempo real: preços novos na lista; vela em andamento no gráfico
  on(PRICES_UPDATED, () => watchlist.refresh());
  on(CANDLE_UPDATED, onLiveCandle);
  on(ACCOUNT_CHANGED, onAccountChanged);
  on(FUTURES_UPDATED, onLiveFutures);
  on(LIQUIDATIONS_UPDATED, onLiveLiquidations);
  // ativo do Yahoo (sem stream): a página mais recente de velas é recarregada a cada 60 s com o pregão aberto
  setInterval(refreshYahooLatest, YAHOO_REFRESH_MS);
  document.addEventListener("visibilitychange", refreshYahooLatest);

  const container = document.getElementById("priceChartContainer");
  const wrap = document.getElementById("price-chart-canvas-wrap");
  if (container && wrap && window.LightweightCharts) {
    chart = createPriceChart(
      { container, wrap, legend: document.getElementById("price-chart-legend") },
      {
        onUserRange: syncRangeToView,
        onNeedOlder: async () => {
          await loadOlder();
          syncRangeToView(); // com mais velas, o trecho visível pode ter crescido
        },
        // engrenagem nos títulos dos painéis de volume, CVD, RSI, MACD e liquidações
        mountPaneSettings: (key, el) =>
          mountPaneSettings(key, el, () => {
            render();
            ensureWarmup();
          }),
        // "Preço médio das ordens": as ordens executadas da moeda, e escolher a ferramenta liga as bolinhas delas
        getMyOrders: () => {
          const orders = executedOrdersOnChart(view.asset);
          if (!view.replay) return orders;
          const cutoff = replayCutoff(view.points, view.interval);
          return orders.filter((o) => o.time < cutoff);
        },
        onDrawingTool: (tool) => {
          if (tool === "orderavg") showMyOrdersLayer();
        },
        // linhas dos alertas de preço: arrastar muda o preço, clicar abre a edição
        onAlertMove: (id, price) => alertsMenu?.move(id, price),
        onAlertOpen: (id) => alertsMenu?.openEdit(id),
        // linha de ordem aberta (modo Negociável): soltar em outro preço ou clique duplo abre a janela de alteração
        onOrderEdit: editOrder,
      }
    );
  }

  initReplay();
  initAlerts();
  on(TRADING_MODE_CHANGED, syncOrdersEditable);
  on(REPLAY_CHANGED, syncOrdersEditable);

  // painéis de volume, CVD/Delta, RSI e MACD (configurações pela engrenagem no título de cada um)
  for (const [id, flag, storage] of [
    ["price-chart-volume-pane", "showVolume", VOLUME_PANE_STORAGE_KEY],
    ["price-chart-cvd-pane", "showCvd", CVD_PANE_STORAGE_KEY],
    ["price-chart-rsi-pane", "showRsi", RSI_PANE_STORAGE_KEY],
    ["price-chart-macd-pane", "showMacd", MACD_PANE_STORAGE_KEY],
  ]) {
    const input = document.getElementById(id);
    if (!input) continue;
    input.checked = view[flag];
    if (readStored(storage) === null) writeStored(storage, view[flag] ? "1" : "0"); // fixa o padrão herdado
    input.addEventListener("change", () => {
      view[flag] = input.checked;
      writeStored(storage, input.checked ? "1" : "0");
      render();
      ensureWarmup();
    });
  }

  const projectedInput = document.getElementById("price-chart-projected");
  projectedInput?.addEventListener("change", () => {
    view.showProjected = projectedInput.checked;
    writeStored(PROJECTED_STORAGE_KEY, view.showProjected ? "1" : "0");
    render();
    renderStats();
  });

  const statsInput = document.getElementById("price-chart-stats");
  const statsDaysInput = document.getElementById("price-chart-stats-days");
  if (statsInput) statsInput.checked = view.showStats;
  if (statsDaysInput) statsDaysInput.value = view.statsDays;
  statsInput?.addEventListener("change", () => {
    view.showStats = statsInput.checked;
    writeStored(STATS_STORAGE_KEY, view.showStats ? "1" : "0");
    if (view.showStats && view.vol === null && view.asset) loadVolatility(view.asset);
    renderStats();
    render();
  });
  statsDaysInput?.addEventListener("change", () => {
    view.statsDays = clampStatsDays(Number(statsDaysInput.value) || 30);
    statsDaysInput.value = view.statsDays;
    writeStored(STATS_DAYS_STORAGE_KEY, String(view.statsDays));
    renderStats();
    render();
  });

  // painéis de futuros: open interest, long/short e funding, cada um independente
  for (const key of FUTURES_PANES) {
    const futInput = document.getElementById(FUT_PANES[key].input);
    if (!futInput) continue;
    futInput.checked = view.showFut[key];
    futInput.addEventListener("change", () => {
      view.showFut[key] = futInput.checked;
      writeStored(FUT_PANES[key].storage, futInput.checked ? "1" : "0");
      updateFuturesAvailability();
      render();
    });
  }

  // liquidações reais: sem chave da Coinalyze, ligar abre as Configurações
  on(COINALYZE_KEY_CHANGED, reloadLiquidations);
  const liqRealInput = document.getElementById("price-chart-liqreal");
  if (liqRealInput) liqRealInput.checked = view.showLiqReal;
  liqRealInput?.addEventListener("change", () => {
    view.showLiqReal = liqRealInput.checked;
    writeStored(LIQREAL_STORAGE_KEY, view.showLiqReal ? "1" : "0");
    if (view.showLiqReal && needsCoinalyzeKey()) {
      openSettings("coinalyze");
      view.liqReal = null; // tenta de novo (a chave pode ter sido salva enquanto isso)
    }
    updateLiquidationsAvailability();
    render();
  });

  // Fear & Greed Index: se a última carga falhou, ligar de novo tenta outra vez
  const fngInput = document.getElementById("price-chart-fng");
  if (fngInput) fngInput.checked = view.showFng;
  fngInput?.addEventListener("change", () => {
    view.showFng = fngInput.checked;
    writeStored(FNG_STORAGE_KEY, view.showFng ? "1" : "0");
    if (view.showFng && view.fng && !view.fng.loading && !fngReady()) view.fng = null;
    updateFearGreedAvailability();
    render();
  });

  // custo de mineração: se a última carga falhou, ligar de novo tenta outra vez
  const miningInput = document.getElementById("price-chart-mining");
  if (miningInput) miningInput.checked = view.showMining;
  miningInput?.addEventListener("change", () => {
    view.showMining = miningInput.checked;
    writeStored(MINING_STORAGE_KEY, view.showMining ? "1" : "0");
    if (view.showMining && view.mining && !view.mining.loading && !miningReady()) view.mining = null;
    updateMiningAvailability();
    render();
  });

  // bolhas das liquidações reais: mesmos dados (e mesma chave da Coinalyze) do painel
  const bubblesInput = document.getElementById("price-chart-liqbubbles");
  const bubblesSource = document.getElementById("price-chart-liqbubbles-source");
  if (bubblesInput) bubblesInput.checked = view.showLiqBubbles;
  if (bubblesSource) bubblesSource.value = view.liqBubblesSource;
  bubblesInput?.addEventListener("change", () => {
    view.showLiqBubbles = bubblesInput.checked;
    writeStored(LIQBUBBLES_STORAGE_KEY, view.showLiqBubbles ? "1" : "0");
    if (view.showLiqBubbles && needsCoinalyzeKey()) {
      openSettings("coinalyze");
      view.liqReal = null; // tenta de novo (a chave pode ter sido salva enquanto isso)
    }
    updateLiquidationsAvailability();
    render();
  });
  bubblesSource?.addEventListener("change", () => {
    view.liqBubblesSource = BUBBLE_SOURCES.includes(bubblesSource.value) ? bubblesSource.value : "all";
    writeStored(LIQBUBBLES_SOURCE_STORAGE_KEY, view.liqBubblesSource);
    render();
  });
  // estilo (perfil, bolhas, maiores eventos), quantos maiores eventos e raio das bolhas; os campos que não valem para o
  // estilo escolhido ficam desabilitados
  const bubblesStyle = document.getElementById("price-chart-liqbubbles-style");
  const bubblesTop = document.getElementById("price-chart-liqbubbles-top");
  const bubblesRadius = document.getElementById("price-chart-liqbubbles-radius");
  const syncStyleFields = () => {
    const minInput = document.getElementById("price-chart-liqbubbles-min");
    if (minInput) minInput.disabled = view.liqBubblesStyle === "profile";
    if (bubblesTop) bubblesTop.disabled = view.liqBubblesStyle !== "top";
    if (bubblesRadius) bubblesRadius.disabled = view.liqBubblesStyle !== "bubbles";
  };
  if (bubblesStyle) bubblesStyle.value = view.liqBubblesStyle;
  if (bubblesTop) bubblesTop.value = String(view.liqBubblesTop);
  if (bubblesRadius) bubblesRadius.value = String(view.liqBubblesRadius);
  syncStyleFields();
  bubblesStyle?.addEventListener("change", () => {
    view.liqBubblesStyle = LIQ_STYLES.includes(bubblesStyle.value) ? bubblesStyle.value : "profile";
    writeStored(LIQBUBBLES_STYLE_STORAGE_KEY, view.liqBubblesStyle);
    syncStyleFields();
    render();
  });
  bubblesTop?.addEventListener("change", () => {
    view.liqBubblesTop = TOP_COUNTS.includes(Number(bubblesTop.value)) ? Number(bubblesTop.value) : 5;
    writeStored(LIQBUBBLES_TOP_STORAGE_KEY, String(view.liqBubblesTop));
    render();
  });
  // raio máximo das bolhas (o da maior; as outras seguem a proporção)
  bubblesRadius?.addEventListener("change", () => {
    view.liqBubblesRadius = BUBBLE_MAX_RADII.includes(Number(bubblesRadius.value)) ? Number(bubblesRadius.value) : MAX_RADIUS;
    writeStored(LIQBUBBLES_RADIUS_STORAGE_KEY, String(view.liqBubblesRadius));
    render();
  });
  // limite mínimo (todas as moedas): aceita "5M", "500K", "1,5M"... ou "20%" (as 20% maiores do histórico);
  // inválido volta ao valor anterior
  const bubblesMin = document.getElementById("price-chart-liqbubbles-min");
  showBubblesMin();
  bubblesMin?.addEventListener("change", () => {
    const limit = parseBubblesLimit(bubblesMin.value);
    if (limit !== null) {
      view.liqBubblesMin = limit.usd;
      view.liqBubblesPct = limit.pct;
      writeStored(LIQBUBBLES_MIN_STORAGE_KEY, limit.pct > 0 ? `${limit.pct}%` : String(limit.usd));
      render();
    }
    showBubblesMin();
  });

  // engrenagens do mapa de liquidação e das bolhas: abrem/fecham as opções logo abaixo do checkbox
  const liqSettings = document.getElementById("price-chart-liq-settings");
  if (liqSettings) mountLiqMapSettings(liqSettings, () => render());
  bindLayerGear("price-chart-liq-gear", "price-chart-liq-settings");
  bindLayerGear("price-chart-liqbubbles-gear", "price-chart-liqbubbles-settings");

  // projetor de médias: ligar/mudar as opções mostra também as velas futuras (se a tela está no fim)
  const showMaProjection = () => render({ window: chart?.getVisibleWindow() ?? undefined });
  const maProjSettings = document.getElementById("price-chart-maproj-settings");
  if (maProjSettings) mountMaProjectionSettings(maProjSettings, visibleMas(), showMaProjection);
  bindLayerGear("price-chart-maproj-gear", "price-chart-maproj-settings");
  const maProjInput = document.getElementById("price-chart-maproj");
  if (maProjInput) maProjInput.checked = view.showMaProj;
  maProjInput?.addEventListener("change", () => {
    view.showMaProj = maProjInput.checked;
    writeStored(MAPROJ_STORAGE_KEY, view.showMaProj ? "1" : "0");
    showMaProjection();
  });

  const liqInput = document.getElementById("price-chart-liq");
  if (liqInput) liqInput.checked = view.showLiq;
  liqInput?.addEventListener("change", () => {
    view.showLiq = liqInput.checked;
    writeStored(LIQ_STORAGE_KEY, view.showLiq ? "1" : "0");
    if (view.showLiq && view.liq === null && view.asset) loadLiquidation(view.asset);
    renderLiq();
    render();
  });

  const avgInput = document.getElementById("price-chart-avg");
  if (avgInput) avgInput.checked = view.showAvg;
  avgInput?.addEventListener("change", () => {
    view.showAvg = avgInput.checked;
    writeStored(AVG_STORAGE_KEY, view.showAvg ? "1" : "0");
    render();
  });

  // ordens abertas / realizadas no gráfico (cada checkbox liga compras e vendas juntas)
  for (const [id, flag, key] of [
    ["price-chart-open-orders", "showOpenOrders", OPEN_ORDERS_STORAGE_KEY],
    ["price-chart-my-orders", "showMyOrders", MY_ORDERS_STORAGE_KEY],
  ]) {
    const input = document.getElementById(id);
    if (!input) continue;
    input.checked = view[flag];
    input.addEventListener("change", () => {
      view[flag] = input.checked;
      writeStored(key, view[flag] ? "1" : "0");
      render();
    });
  }

  // engrenagem de "Ordens abertas": aparência das linhas de compra e de venda
  const orderLineBox = document.getElementById("price-chart-open-orders-settings");
  if (orderLineBox) mountOrderLineSettings(orderLineBox, () => render());
  bindLayerGear("price-chart-open-orders-gear", "price-chart-open-orders-settings");

  const dcaInput = document.getElementById("price-chart-dca");
  if (dcaInput) dcaInput.checked = view.showDca;
  dcaInput?.addEventListener("change", () => {
    view.showDca = dcaInput.checked;
    writeStored(DCA_STORAGE_KEY, view.showDca ? "1" : "0");
    if (view.showDca && view.dca === null && view.asset) loadDca(view.asset);
    renderDca();
    render();
  });

  document.querySelectorAll("#price-chart-ranges button[data-range]").forEach((btn) => {
    btn.addEventListener("click", () => {
      setCustomOpen(false); // na tela estreita, os períodos ficam no menu
      selectRange(btn.dataset.range);
    });
  });

  // botão do Intervalo: menu com todos os tamanhos de vela; escolher fecha, clique fora ou Esc também
  const intervalBtn = document.getElementById("price-chart-interval-btn");
  const intervalPop = document.getElementById("price-chart-interval-pop");
  const placeInterval = intervalPop && keepPopInWindow(intervalPop);
  function setIntervalOpen(open) {
    if (!intervalPop || !intervalBtn) return;
    intervalPop.hidden = !open;
    placeInterval();
    intervalBtn.setAttribute("aria-expanded", String(open));
  }
  intervalBtn?.addEventListener("click", () => setIntervalOpen(intervalPop.hidden));
  if (intervalPop) addIntervalStars(intervalPop);
  renderFavoriteIntervals();
  intervalPop?.addEventListener("click", (e) => {
    const btn = e.target.closest("button");
    if (btn?.dataset.favorite) return toggleFavorite(btn.dataset.favorite); // a estrela não fecha o menu
    if (!btn?.dataset.interval) return;
    setIntervalOpen(false);
    selectInterval(btn.dataset.interval);
  });
  const intervalWrap = document.getElementById("price-chart-interval-wrap");
  document.addEventListener("click", (e) => {
    // composedPath: a estrela clicada em "Favoritos" já saiu da página quando o clique chega aqui
    if (!e.composedPath().includes(intervalWrap)) setIntervalOpen(false);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") setIntervalOpen(false);
  });
  highlightInterval();

  document.querySelectorAll("#price-chart-mode button").forEach((btn) => {
    btn.addEventListener("click", () => setMode(btn.dataset.mode));
  });
  highlightMode();

  document.querySelectorAll("#price-chart-scale button").forEach((btn) => {
    btn.addEventListener("click", () => setScale(btn.dataset.scale));
  });
  highlightScale();

  document.getElementById("price-chart-invert")?.addEventListener("click", toggleInvert);
  highlightInvert();

  document.getElementById("price-chart-custom")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const n = parseInt(document.getElementById("price-chart-custom-value").value, 10);
    const unit = document.getElementById("price-chart-custom-unit").value;
    if (!Number.isInteger(n) || n < 1 || n > 9999) return;
    setCustomOpen(false);
    selectRange(`${n}${unit}`);
  });

  // "Personalizado" (na tela estreita, o menu com todos os períodos): clique fora ou Esc fecha
  const customBtn = document.getElementById("price-chart-custom-btn");
  const customForm = document.getElementById("price-chart-custom");
  const placeCustom = customForm && keepPopInWindow(customForm);
  function setCustomOpen(open) {
    if (!customForm || !customBtn) return;
    customForm.hidden = !open;
    placeCustom();
    customBtn.setAttribute("aria-expanded", String(open));
    const hasList = document.getElementById("price-chart-range-list").offsetParent; // só na tela estreita
    if (open && !hasList) document.getElementById("price-chart-custom-value")?.focus();
  }
  customBtn?.addEventListener("click", () => setCustomOpen(customForm.hidden));
  document.addEventListener("click", (e) => {
    if (!e.target.closest("#price-chart-custom-wrap")) setCustomOpen(false);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") setCustomOpen(false);
  });

  // botão de engrenagem: abre/fecha a lista de camadas (marcar uma camada não fecha a lista)
  const layersBtn = document.getElementById("price-chart-layers-btn");
  const layersPop = document.getElementById("price-chart-layers");
  const placeLayers = layersPop && keepPopInWindow(layersPop);
  function setLayersOpen(open) {
    if (!layersBtn || !layersPop) return;
    layersPop.hidden = !open;
    layersBtn.setAttribute("aria-expanded", String(open));
    placeLayers();
  }
  layersBtn?.addEventListener("click", () => setLayersOpen(layersPop.hidden));
  document.addEventListener("click", (e) => {
    if (!e.target.closest("#price-chart-layers-wrap")) setLayersOpen(false);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") setLayersOpen(false);
  });

  // botão "Indicadores": abre/fecha a lista dos indicadores (editar, ocultar, remover e arrastar não fecham).
  // Usa composedPath: ocultar/remover redesenham a lista e o alvo do clique já saiu da página.
  const masBtn = document.getElementById("price-chart-mas-btn");
  const masPop = document.getElementById("price-chart-mas-pop");
  const masWrap = document.getElementById("price-chart-mas-wrap");
  const placeMas = masPop && keepPopInWindow(masPop);
  function setMasOpen(open) {
    if (!masBtn || !masPop) return;
    masPop.hidden = !open;
    masBtn.setAttribute("aria-expanded", String(open));
    placeMas();
  }
  masBtn?.addEventListener("click", () => setMasOpen(masPop.hidden));
  document.addEventListener("click", (e) => {
    if (masWrap && !e.composedPath().includes(masWrap)) setMasOpen(false);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") setMasOpen(false);
  });

  // "Ajustar zoom" (topo da aba): enquadra todo o período carregado
  document.getElementById("price-chart-fit")?.addEventListener("click", () => chart?.fit());

  // Esc fecha a lista de moedas (se aberta)
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && picker?.isOpen()) picker.close();
  });

  // Ao entrar na aba: sem moeda ainda → última vista (ou BTC); com moeda → atualiza o que mudou fora dela
  on(TAB_CHANGED, (tab) => {
    if (tab !== PANEL_TAB) {
      picker?.close();
      cancelChartPricePick();
      pauseReplay();
      return;
    }
    if (!view.asset) {
      openInitialAsset();
      return;
    }
    updateSimAvailability();
    updateProjectedAvailability();
    renderStats();
    if (view.points) {
      render();
      renderInfo();
    }
    refreshYahooLatest(); // ativo do Yahoo com o pregão aberto: a última vela pode ter andado fora da aba
  });

  // templates do gráfico: no fim, depois que os módulos leram e fixaram as próprias chaves
  if (chart) trackPosition(container);
  initChartTemplates({
    // período mudado pela rolagem: só é gravado ao salvar um layout
    hasUnsavedRange: () => !view.replay && view.range !== readStoredRange(),
    beforeSave() {
      saveTimeframe();
      savePosition();
    },
    beforeApply: () => stopTrackingPosition(),
  });
}

// Abre o gráfico de `asset` na aba "Gráfico de preço" (vindo da tabela de saldos ou do seletor)
// Moeda sem última vista: BTC se estiver na carteira; senão a de maior valor em carteira.
// null = saldos ainda não chegaram (a escolha espera por eles).
function defaultAsset() {
  const assets = state.currentAssets.filter((a) => a.asset !== "USDT");
  if (!assets.length) return null;
  if (assets.some((a) => a.asset === DEFAULT_ASSET)) return DEFAULT_ASSET;
  return assets.reduce((top, a) => (a.totalUSDT > top.totalUSDT ? a : top)).asset;
}

// abre a última moeda vista ou a padrão; balancesLoaded: carteira já carregada (vazia → BTC)
function openInitialAsset(balancesLoaded = false) {
  const asset = readStored(ASSET_STORAGE_KEY) || defaultAsset() || (balancesLoaded ? DEFAULT_ASSET : null);
  if (asset) openPriceChart(asset, { initial: true });
}

// moeda aberta no gráfico (null antes da primeira) — usada pela boleta de negociação
export const getChartAsset = () => view.asset || null;

/**
 * Escolhe um preço com um clique no gráfico (boleta de negociação e alertas): abre a aba, sem rolar a página, e chama
 * onEnd(preço na cotação do gráfico | null se cancelado). false = gráfico sem velas carregadas (nada começa).
 */
export function pickChartPrice(onEnd) {
  showTab(PANEL_TAB);
  if (view.replay) return false; // preço do passado nunca vai para uma ordem
  if (!view.points || !chart?.pickPrice(onEnd)) return false;
  return true;
}

/** Desiste da escolha em andamento (se houver) */
export const cancelChartPricePick = () => chart?.cancelPickPrice();

/** Linhas de prévia da ordem da boleta: [{ kind, price (na cotação do gráfico), title }] ([] = tira) */
export function setChartOrderPreview(preview) {
  orderPreview = preview;
  if (!view.replay) chart?.setOrderPreview(preview);
}
let orderPreview = []; // a última pedida: volta ao gráfico quando o replay termina

// initial: a moeda que a aba abre sozinha (a salva): a lista de moedas fica na aba salva, em vez de seguir a moeda
export function openPriceChart(asset, { initial = false } = {}) {
  asset = chartAssetOf(asset); // BRL abre no USDT/BRL
  view.asset = asset;
  writeStored(ASSET_STORAGE_KEY, asset);
  emit(CHART_ASSET_CHANGED, asset); // a boleta de negociação acompanha a moeda do gráfico
  showTab(PANEL_TAB); // com view.asset já definido, a aba não abre a moeda padrão por cima
  view.points = null;
  view.openOrders = null;
  view.vol = null;
  if (view.showStats) loadVolatility(asset);
  else renderStats();
  view.dca = null;
  if (view.showDca) loadDca(asset);
  else renderDca();
  view.liq = null;
  if (view.showLiq) loadLiquidation(asset);
  else renderLiq();

  document.getElementById("price-chart-title").innerText = pairLabel(asset, " / ");
  if (!initial) watchlist?.showTabOf(asset); // a lista mostra a aba do ativo (Binance Spot ou Yahoo)
  watchlist?.refresh(); // destaca a moeda aberta
  setSimContext({ asset, lastPrice: null });
  chart?.clear(); // não mostrar (esmaecido) o gráfico da moeda anterior
  const info = document.getElementById("price-chart-info");
  if (info) info.innerHTML = "";
  updateAssetAvailability(); // ativo do Yahoo: camadas de conta e de cripto desligadas, com o motivo
  renderOrdersTable();
  setHistoryAsset(asset, ordersTab === "history");
  setTradesAsset(asset, ordersTab === "trades");
  highlightRange();
  renderAlertLines();
  loadChart();
  // sinais: velas diárias e semanais próprias, em paralelo ao gráfico (no replay, loadReplay mostra os da data)
  if (!view.replay) loadSignals(asset);

  // ordens chegam em paralelo ao gráfico; se vierem depois, redesenha com os pontos/linhas
  reloadMyOrders(asset);
  reloadOpenOrders(asset);
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// alertas: janela "Alertas (x)" (alerts/alertsMenu.js) e as linhas deles no gráfico (chart/alertLines.js)
// ---------------------------------------------------------------------------

let alertsMenu = null;
let alertsState = null; // último estado de GET /alerts

function initAlerts() {
  alertsMenu = initAlertsMenu({
    getAsset: getChartAsset,
    // preço de agora: o do replay é do passado e o alerta vigia o atual
    getPrice: () => (view.replay ? null : (view.points?.at(-1)?.close ?? null)),
    getInterval: () => view.interval,
    pickPrice: (onEnd) => pickChartPrice(onEnd),
    onLineStyle: (style) => chart?.setAlertLineStyle(style),
  });
  on(ALERTS_UPDATED, (state) => {
    alertsState = state;
    renderAlertLines();
  });
  on(REPLAY_CHANGED, renderAlertLines);
  // Alt+A: alerta no preço sob o mouse (ou no de agora), como no TradingView
  window.addEventListener("keydown", (e) => {
    if (!e.altKey || e.ctrlKey || e.metaKey || e.code !== "KeyA" || !isOpen() || view.replay || !view.points) return;
    if (e.target.closest?.("input, textarea, select, [contenteditable]") || document.querySelector("dialog[open]") || [...document.querySelectorAll(".modal")].some((m) => m.getClientRects().length)) return;
    e.preventDefault();
    alertsMenu.openNew(chart?.cursorPrice() ?? view.points.at(-1).close);
  });
}

// no replay, nenhuma: o gráfico é do passado e o alerta, do preço de agora
function renderAlertLines() {
  if (!chart) return;
  const lines = alertsState && view.asset && !view.replay ? chartAlertLines(alertsState.alerts, view.asset, viewAccount(), VIEW_ACCOUNT_LABELS) : [];
  chart.setAlertLines(lines);
}

// replay: o gráfico volta a uma data e as velas seguintes entram uma a uma (regras em replay.js, botões em replayBar.js)
// ---------------------------------------------------------------------------

// Na reprodução, cada vela entra pelo caminho rápido (chart.tick); painéis e sobreposições, no máximo a cada REPLAY_RENDER_MS
const REPLAY_RENDER_MS = 400;
let replayBar = null;
let replaySpeed = REPLAY_DEFAULT_SPEED;
let replayBusy = false; // pausando ou religando o Ao vivo e a negociação
let replayStartId = 0; // pedido de data mais recente: um novo, ou o Sair, descarta o anterior
let replayTimer = null;
let replayRenderTimer = null;
let lastReplayRender = 0;
// pausa e retoma o "Ao vivo" e a negociação: vem do Topbar, dono dessa regra (setReplayGuard)
let replayGuard = { suspend: async () => null, resume: async () => {} };

/** guard = { suspend(): Promise<estado anterior>, resume(estado) }; suspend que lança impede o replay de começar */
export function setReplayGuard(guard) {
  replayGuard = guard;
}

function initReplay() {
  if (!chart) {
    document.getElementById("price-chart-replay-wrap").hidden = true; // sem a biblioteca do gráfico
    return;
  }
  replayBar = initReplayBar({
    onPick() {
      pauseReplay();
      replayBar.message("");
      chart.pickCandle((time) => time !== null && startReplay(closeOf({ time }, view.interval)));
    },
    onDate(text) {
      const cursor = parseReplayDate(text);
      if (cursor === null) return replayBar.message("Data inválida.");
      startReplay(cursor);
    },
    onRandom: startRandomReplay,
    onStep(direction) {
      pauseReplay();
      stepReplay(direction);
    },
    onTogglePlay: () => (view.replay?.playing ? pauseReplay() : playReplay()),
    onSpeed(speed) {
      replaySpeed = speed;
      if (view.replay?.playing) playReplay();
    },
    onExit: () => exitReplay(),
    isActive: () => !!view.replay && isOpen(),
    isChartBusy: () => chart.isBusy(),
  });
}

// Posição da moeda depois de cada trade (o preço médio da época): { asset, steps, errors } | { asset, loading } |
// { asset, error } em view.replay.position
async function loadReplayPosition() {
  const r = view.replay;
  const asset = view.asset;
  if (isYahooAsset(asset)) {
    r.position = { asset, steps: [] }; // ativo do Yahoo: sem posição na conta (o topo mostra só o preço)
    return;
  }
  const mine = (r.position = { asset, loading: true });
  let next;
  try {
    const { steps, errors } = await loadPositionHistory(asset);
    next = { asset, steps, errors };
  } catch (e) {
    next = { asset, error: e.message };
  }
  if (view.replay !== r || r.position !== mine) return; // saiu ou trocou de moeda
  r.position = next;
  if (view.points && !view.loading && isOpen()) {
    render();
    renderInfo();
  }
}

const replayPosition = () => positionAt(view.replay.position?.steps, replayCutoff(view.points, view.interval));

// O que muda em chart.update no replay: some o que usa a posição ou o preço de hoje, o preço médio passa a ser o da
// época, e as séries param no corte
function replayOptions() {
  const cutoff = replayCutoff(view.points, view.interval);
  const pos = view.showAvg ? replayPosition() : null;
  const until = (data, cut) => (data === PANE_LOADING ? data : cut(data, cutoff));
  return {
    replay: true,
    avg: pos?.avgBuyPriceUSDT ?? null,
    avgSell: pos?.avgSellPriceUSDT ?? null,
    breakeven: pos && breakevenLine(pos),
    openOrders: null,
    projectedAvg: null,
    projectedSellAvg: null,
    statBand: null,
    fixedAvg: null,
    dcaAvg: null,
    liquidation: null,
    orders: view.showMyOrders ? ordersOnChart(view.points, view.asset, view.interval, cutoff) : { buys: [], sells: [], totals: [] },
    futures: until(futuresForChart(), cutFutures),
    liquidations: until(liquidationsForChart(), cutData),
    fearGreed: until(fearGreedForChart(), cutData),
    miningCost: until(miningCostForChart(), cutData),
  };
}

const replayPage = (asset, interval) => async (before) => (await getKlines(asset, interval, before)).points || [];

// Velas em volta do cursor, para a moeda e a vela atuais. win.fromMs = começo do que vai aparecer
function fetchReplay(cursor, win) {
  return loadReplayCandles({
    fetchPage: replayPage(view.asset, view.interval),
    interval: view.interval,
    cursor,
    fromMs: win.fromMs,
    warmup: maxMaPeriod(),
    maxBefore: MAX_CANDLES,
  });
}

// janela do período escolhido terminando no cursor (toMs null = encostada na última vela)
function replayWindow(cursor) {
  const days = rangeDays(view.range);
  return { ...clampWindow({ fromMs: days === Infinity ? 0 : cursor - days * DAY, toMs: cursor }, view.interval), toMs: null };
}

async function startRandomReplay() {
  if (replayBusy || !view.asset) return;
  pauseReplay();
  replayBar.message("");
  const asset = view.asset;
  const startId = ++replayStartId;
  try {
    // as velas mensais cabem todas numa página: a primeira diz quando a moeda foi listada
    const firstMs = (await getKlines(asset, "1M")).points?.[0]?.time;
    if (view.asset !== asset || startId !== replayStartId) return;
    const cursor = firstMs && randomReplayTime({ firstMs, now: Date.now(), interval: view.interval });
    if (!cursor) throw new Error(`${pairLabel(asset)} ainda não tem histórico suficiente.`);
    await startReplay(cursor);
  } catch (e) {
    replayBar.message(`Não foi possível sortear uma data: ${e.message}`);
  }
}

// Começa o replay em `cursor` ou, com ele já ligado, pula para essa data
async function startReplay(cursor) {
  if (replayBusy || !view.asset || !chart) return;
  pauseReplay();
  replayBar.message("");
  if (cursor > Date.now()) return replayBar.message("Escolha uma data no passado (a vela precisa já ter fechado).");
  const startId = ++replayStartId;
  const { asset, interval } = view;
  try {
    // confere antes de mudar qualquer coisa (as páginas ficam no cache para a carga logo abaixo)
    replayBar.message("Buscando as velas dessa data...");
    const { points, reachedEnd } = await fetchReplay(cursor, replayWindow(cursor));
    if (startId !== replayStartId) return;
    if (view.asset !== asset || view.interval !== interval) return startReplay(cursor); // trocou no meio: confere de novo
    replayBar.message("");
    const n = visibleCount(points, cursor, interval);
    if (n < REPLAY_MIN_CANDLES) throw new Error(`${pairLabel(asset)} ainda não tinha histórico nessa data.`);
    if (n === points.length && reachedEnd) throw new Error("não há velas fechadas depois dessa data.");

    if (!view.replay) {
      replayBusy = true;
      replayBar.setBusy(true);
      savePosition();
      const place = view.loading ? null : chart.getPosition();
      const restore = { interval, range: view.range, position: place && { asset, interval, range: view.range, ...place } };
      const paused = await replayGuard.suspend();
      view.replay = { cursor, all: [], reachedEnd: false, loadingAhead: false, playing: false, restore, paused, position: null };
      setSimBlocked(true);
      chart.setOrderPreview([]);
      emit(REPLAY_CHANGED, true);
      replayBusy = false;
      replayBar.setBusy(false);
    }
    view.replay.cursor = cursor;
    view.points = null;
    chart.clear(); // escala de preço automática: a faixa de outra época deixaria as velas fora da tela
    await loadReplay();
    watchlist?.refresh();
  } catch (e) {
    if (startId !== replayStartId) return;
    replayBusy = false;
    replayBar.setBusy(false);
    replayBar.message(`Não foi possível começar o replay: ${e.message}`);
  }
}

// Carrega o replay na moeda, vela e período atuais, na mesma data (o loadChart do replay)
async function loadReplay({ keepWindow = false } = {}) {
  pauseReplay();
  const r = view.replay;
  const requestId = ++view.requestId;
  view.loading = true;
  view.loadingOlder = false;
  view.reachedStart = false;
  const wrap = document.getElementById("price-chart-canvas-wrap");
  const error = document.getElementById("price-chart-error");
  wrap?.classList.add("is-loading");
  wrap?.classList.remove("is-loading-older");
  if (error) error.hidden = true;
  highlightInterval();
  renderReplayBar();
  if (r.position?.asset !== view.asset || r.position.error) loadReplayPosition();

  const shown = keepWindow ? chart.getVisibleWindow() : null;
  let win = replayWindow(r.cursor);
  if (shown) {
    win = { ...clampWindow({ ...shown, toMs: shown.toMs ?? r.cursor }, view.interval), toMs: shown.toMs };
    if (win.fromMs > shown.fromMs) {
      view.range = rangeForSpan(((shown.toMs ?? r.cursor) - win.fromMs) / DAY, view.range);
      highlightRange();
    }
  }
  try {
    const { points: all, reachedStart, reachedEnd } = await fetchReplay(r.cursor, win);
    if (requestId !== view.requestId) return; // trocou de moeda/período/vela, ou saiu do replay
    const n = visibleCount(all, r.cursor, view.interval);
    if (n < REPLAY_MIN_CANDLES) {
      exitReplay(`${pairLabel(view.asset)} não tem velas suficientes (${INTERVAL_LABELS[view.interval]}) até a data do replay: ele foi encerrado.`);
      return;
    }
    Object.assign(r, { all, reachedEnd, loadingAhead: false });
    view.points = all.slice(0, n);
    view.pointsVersion++;
    view.reachedStart = reachedStart;
    updateStaticAvailability(); // ativo do Yahoo sem volume: painel de volume desligado
    render({ window: win.fromMs <= 0 ? null : win });
    if (win.toMs === null) {
      // folga à direita: é onde as próximas velas entram
      const bars = Math.max(10, view.points.filter((p) => p.time >= win.fromMs).length);
      chart.setPosition({ bars: bars * 1.12, right: bars * 0.12, endMs: null }, null);
    }
    renderInfo();
    showSignalsAt(view.asset, replayCutoff(view.points, view.interval));
  } catch (e) {
    if (requestId !== view.requestId) return;
    view.points = null;
    chart.clear();
    if (error) {
      error.hidden = false;
      error.textContent = `Não foi possível carregar o replay: ${e.message}`;
    }
  } finally {
    if (requestId === view.requestId) {
      view.loading = false;
      wrap?.classList.remove("is-loading");
      renderReplayBar();
    }
  }
}

// Anda uma vela para a frente ou para trás
function stepReplay(direction) {
  const r = view.replay;
  if (!r || view.loading || !view.points) return;
  const n = view.points.length + direction;
  if (direction > 0 && r.all.length - n < REPLAY_AHEAD_MIN) loadMoreReplay();
  if (n > r.all.length) {
    if (r.reachedEnd) pauseReplay();
    return; // as próximas estão a caminho: o play tenta de novo na batida seguinte
  }
  if (n < REPLAY_MIN_CANDLES) return;
  view.points = r.all.slice(0, n);
  r.cursor = closeOf(view.points.at(-1), view.interval);
  if (isOpen()) {
    if (r.playing && chart.tick(view.points)) scheduleReplayRender();
    else renderReplay();
  }
  if (n === r.all.length && r.reachedEnd) pauseReplay();
  renderReplayBar();
}

function renderReplay() {
  clearTimeout(replayRenderTimer);
  replayRenderTimer = null;
  if (!view.replay || !view.points || view.loading || !isOpen()) return;
  view.pointsVersion++; // o projetor de médias parte da vela nova
  render();
  renderInfo();
  showSignalsAt(view.asset, replayCutoff(view.points, view.interval));
  lastReplayRender = Date.now(); // depois de desenhar: com muitos painéis, o intervalo é de folga, não de trabalho
}

function scheduleReplayRender() {
  if (replayRenderTimer) return;
  replayRenderTimer = setTimeout(renderReplay, Math.max(0, lastReplayRender + REPLAY_RENDER_MS - Date.now()));
}

// Página seguinte de velas, antes de as carregadas acabarem
async function loadMoreReplay() {
  const r = view.replay;
  if (r.loadingAhead || r.reachedEnd) return;
  r.loadingAhead = true;
  const { requestId, asset, interval } = view;
  try {
    const { points, reachedEnd } = await loadReplayAhead({ fetchPage: replayPage(asset, interval), interval, last: r.all.at(-1) });
    if (requestId !== view.requestId) return;
    r.all = [...r.all, ...points];
    r.reachedEnd = reachedEnd;
    replayBar.message("");
  } catch (e) {
    if (requestId !== view.requestId) return;
    // com velas ainda guardadas, a próxima vela tenta de novo em silêncio; sem elas, para e avisa
    if (view.points?.length >= r.all.length) {
      pauseReplay();
      replayBar.message(`Não foi possível buscar as próximas velas: ${e.message}`);
    }
  } finally {
    if (requestId === view.requestId) {
      r.loadingAhead = false;
      renderReplayBar();
    }
  }
}

function playReplay() {
  const r = view.replay;
  if (!r || view.loading || !view.points || replayAtEnd()) return;
  clearInterval(replayTimer);
  r.playing = true;
  replayTimer = setInterval(() => stepReplay(1), 1000 / replaySpeed);
  renderReplayBar();
}

function pauseReplay() {
  clearInterval(replayTimer);
  replayTimer = null;
  if (!view.replay?.playing) return;
  view.replay.playing = false;
  renderReplay(); // o que a reprodução deixou para depois (painéis)
  renderReplayBar();
}

const replayAtEnd = () => !!view.replay?.reachedEnd && view.points?.length >= view.replay.all.length;

function renderReplayBar() {
  const r = view.replay;
  const last = view.points?.at(-1);
  replayBar?.update(
    r && {
      date: last ? formatChartTime(toChartTime(last.time, view.interval), INTRADAY.has(view.interval)) : "Carregando...",
      playing: r.playing,
      ready: !view.loading && !!last,
      atStart: view.points?.length <= REPLAY_MIN_CANDLES,
      atEnd: replayAtEnd(),
    }
  );
}

// Volta ao gráfico de agora, na vela, no período e na posição de antes, e religa o que o replay pausou.
// message: o app encerrou o replay sozinho, por este motivo
async function exitReplay(message = "") {
  const r = view.replay;
  if (!r || replayBusy) return;
  replayStartId++; // uma data ainda sendo buscada não recomeça o replay
  pauseReplay();
  clearTimeout(replayRenderTimer);
  replayRenderTimer = null;
  chart.cancelPickPrice();
  view.replay = null;
  view.interval = r.restore.interval;
  view.range = r.restore.range;
  view.points = null;
  chart.clear();
  setSimBlocked(false);
  chart.setOrderPreview(orderPreview);
  highlightRange();
  renderReplayBar();
  replayBar.message(message);
  emit(REPLAY_CHANGED, false);
  endSignalsReplay();
  loadSignals(view.asset); // a moeda pode ter mudado no replay
  loadChart({ position: r.restore.position });
  replayBusy = true;
  replayBar.setBusy(true);
  try {
    await replayGuard.resume(r.paused);
  } catch (e) {
    alert(`O replay terminou, mas não foi possível religar a Negociação, que continua desligada: ${e.message}`);
  } finally {
    replayBusy = false;
    replayBar.setBusy(false);
  }
}

// ---------------------------------------------------------------------------
// tempo real: vela em andamento (core/live.js → CANDLE_UPDATED)
// ---------------------------------------------------------------------------

// a vela e as médias andam a cada vela recebida (caminho rápido, chart.tick); o resto do gráfico (painéis,
// sobreposições, "Preço atual") é refeito no máximo a cada LIVE_FULL_RENDER_MS e quando nasce uma vela nova
const LIVE_FULL_RENDER_MS = 5000;
let liveRenderTimer = null;
let lastLiveRender = 0;
let liveResyncing = false;
let lastResyncAt = 0;
// recarga por buraco de velas no máximo a cada 30 s: se o server ainda responder do cache dele (até 60 s) a página
// sem as velas que faltam, cada vela do stream (a cada ~2 s) pediria outra recarga
const RESYNC_MIN_GAP_MS = 30 * 1000;

function onLiveCandle({ asset, interval, point }) {
  if (view.replay || asset !== view.asset || interval !== view.interval || view.loading || !view.points?.length) return;
  const merged = mergeLivePoint(view.points, point, INTERVAL_MS[interval]);
  if (merged === "gap") {
    if (isOpen()) resyncLatest(); // com a aba escondida, a próxima vela depois de voltar pede a recarga
    return;
  }
  if (!merged) return;
  const appended = merged.length > view.points.length;
  view.points = merged;
  if (!isOpen()) return; // aba escondida: o TAB_CHANGED redesenha tudo ao voltar
  if (!chart?.tick(merged) || appended) {
    fullLiveRender();
    return;
  }
  scheduleLiveRender();
}

// redesenho completo no máximo a cada LIVE_FULL_RENDER_MS (o primeiro pedido marca a hora; os seguintes esperam)
function scheduleLiveRender() {
  if (liveRenderTimer) return;
  liveRenderTimer = setTimeout(fullLiveRender, Math.max(0, lastLiveRender + LIVE_FULL_RENDER_MS - Date.now()));
}

// contrato perpétuo ao vivo: funding previsto e open interest atual nos dados dos painéis de futuros
function onLiveFutures({ asset, mark, nextFunding, oi }) {
  const data = view.fut?.data;
  if (asset !== view.asset || view.fut?.loading || !data?.available) return;
  const next = { ...data, mark, nextFunding: nextFunding || data.nextFunding, oi: withLiveOi(data.oi, oi) };
  view.fut = { ...view.fut, data: next };
  futCache.update(view.fut.key, next); // voltar a esta moeda/período dentro do cache já mostra o valor ao vivo
  if (futPanesOn().length && isOpen()) scheduleLiveRender();
}

// liquidações da Binance ao vivo somadas às da Coinalyze (painel, bolhas e o dado horário das bolhas)
// período das liquidações da Coinalyze para a vela do gráfico (ver liqRealKey e services/liquidations.js)
const liqPeriodMs = () => INTERVAL_MS[sourcePeriod(view.interval)];
// liquidações ao vivo guardadas por moeda, só das moedas que já mostraram o painel "só ao vivo" (sem chave da
// Coinalyze): trocar de vela ou voltar à moeda remonta o painel com elas
const liveLiqEvents = {}; // ASSET -> { since, events }

function onLiveLiquidations({ asset, events }) {
  if (asset !== view.asset) return;
  if (liveLiqEvents[asset]) rememberLiquidations(liveLiqEvents[asset], events);
  const r = view.liqReal;
  if (r && !r.loading && r.data?.available && r.key === liqRealKey()) {
    const period = liqPeriodMs();
    const rows = addLiveLiquidations(r.data.rows, events, period, r.data.generatedAt);
    if (rows !== r.data.rows) {
      view.liqReal = { ...r, data: { ...r.data, rows } };
      liqRealCache.update(r.key, view.liqReal.data);
    }
  }
  const h = view.liqHourly;
  if (h?.asset === asset && h.data?.rows) {
    const rows = addLiveLiquidations(h.data.rows, events, INTERVAL_MS["1h"], h.data.generatedAt ?? Infinity);
    if (rows !== h.data.rows) view.liqHourly = { ...h, data: { ...h.data, rows } };
  }
  if (liqRealWanted() && isOpen()) scheduleLiveRender();
}

function fullLiveRender() {
  clearTimeout(liveRenderTimer);
  liveRenderTimer = null;
  lastLiveRender = Date.now();
  if (!view.points || !isOpen() || view.loading) return;
  render();
  renderInfo();
  setSimContext({ asset: view.asset, lastPrice: view.points.at(-1)?.close ?? null });
}

// polling da conta viu mudança (core/live.js → ACCOUNT_CHANGED): busca de novo, da moeda aberta, as ordens
// abertas (linhas no gráfico e aba) e, se o saldo mudou, as executadas (marcadores) e as abas de histórico
function onAccountChanged({ balances, orders }) {
  const asset = view.asset;
  if (!asset || isYahooAsset(asset)) return; // ativo do Yahoo: nada da conta no gráfico
  invalidateAssetCache(asset);
  if (orders || balances) reloadOpenOrders(asset);
  if (!balances) return;
  reloadMyOrders(asset);
  reloadHistory(ordersTab === "history");
  reloadTrades(ordersTab === "trades");
}

// faltaram velas entre as carregadas e a do stream (computador suspenso, aba escondida por muito tempo):
// recarrega a página mais recente mantendo o trecho na tela
function resyncLatest() {
  if (liveResyncing || Date.now() - lastResyncAt < RESYNC_MIN_GAP_MS) return;
  liveResyncing = true;
  lastResyncAt = Date.now();
  invalidateLatestKlines(view.asset, view.interval);
  const place = chart?.getPosition();
  loadChart(place ? { position: { asset: view.asset, interval: view.interval, ...place } } : { keepWindow: true }).finally(() => {
    liveResyncing = false;
  });
}

// ---------------------------------------------------------------------------
// ativo do Yahoo: atualização periódica da última vela (o Yahoo não tem stream; regras em yahooRefresh.js)
// ---------------------------------------------------------------------------

let yahooRefreshing = false;

function rememberYahooSession(data) {
  view.yahooSession = data.session ?? null;
  view.yahooFetchedAt = Date.now();
}

// Com o "Ao vivo" ligado, a aba do gráfico na tela, fora do replay e na hora (pregão aberto: a cada 60 s; encerrado:
// a vela final e, no horário do pregão dos dias seguintes, a conferência do pregão novo), recarrega só a página mais
// recente de velas e a encaixa nas carregadas, mantendo o trecho na tela.
function refreshYahooLatest() {
  if (yahooRefreshing || !onYahoo() || !isLiveEnabled() || !isOpen() || document.visibilityState !== "visible") return;
  if (view.replay || view.loading || !view.points?.length) return;
  if (!yahooRefreshDue(view.yahooSession, Date.now(), view.yahooFetchedAt)) return;
  yahooRefreshing = true;
  const { requestId, asset, interval } = view;
  invalidateLatestKlines(asset, interval);
  getKlines(asset, interval)
    .then((data) => {
      if (requestId !== view.requestId || view.replay || view.loading) return; // trocou de moeda/vela ou entrou no replay
      rememberYahooAsset(asset, data);
      rememberYahooSession(data);
      const merged = mergeLatestPage(view.points, data.points);
      if (merged === null) return resyncLatest(); // a página não emenda nas carregadas (computador suspenso)
      if (merged === view.points) return;
      view.points = merged;
      view.pointsVersion++;
      watchlist?.refresh(); // preço do ativo na lista = último preço do gráfico
      fullLiveRender();
    })
    .catch((err) => {
      view.yahooFetchedAt = Date.now(); // tenta de novo no próximo minuto, sem insistir antes
      console.warn(`[gráfico do Yahoo] a última vela não atualizou: ${err.message}`);
    })
    .finally(() => (yahooRefreshing = false));
}

// Botão Atualizar do topo: busca de novo, da moeda aberta, as ordens abertas, as executadas (pontos no
// gráfico), as abas de histórico, as camadas ligadas e, com a aba visível, as velas (mantendo o trecho
// que está na tela).
export function refreshPriceChart() {
  const asset = view.asset;
  if (!asset) return Promise.resolve();
  invalidateAssetCache(asset);
  const tasks = [
    reloadOpenOrders(asset),
    reloadMyOrders(asset),
    reloadHistory(ordersTab === "history"),
    reloadTrades(ordersTab === "trades"),
    view.replay ? loadReplayPosition() : loadSignals(asset, { fresh: true }),
    ...refreshLayers(asset),
  ];
  // no replay as velas não mudam: o Atualizar busca só as ordens e as camadas
  if (isOpen() && !view.replay) {
    savePosition();
    const place = view.loading ? null : chart?.getPosition();
    tasks.push(loadChart(place ? { position: { asset, interval: view.interval, ...place } } : { keepWindow: true }));
  }
  return Promise.allSettled(tasks);
}

// Camadas do gráfico no Atualizar: descarta o cache do cliente da moeda; as ligadas carregam de novo,
// as desligadas ficam vazias e carregam frescas quando forem ligadas. (O server ainda pode responder
// do cache curto dele.)
function refreshLayers(asset) {
  const dropAsset = (cache) => cache.deleteWhere((key) => key.startsWith(`${asset}|`));
  liqCache.delete(asset);
  fixedIntervalLoader.reset();
  dropAsset(futCache);
  dropAsset(liqRealCache);
  view.liqHourly = null;

  const tasks = [];
  // faixa estatística (velas diárias) e compra mensal fixa (suas compras executadas + velas diárias)
  if (view.showStats) tasks.push(loadVolatility(asset));
  else view.vol = null;
  if (view.showDca) tasks.push(loadDca(asset));
  else view.dca = null;
  // mapa de liquidação estimado
  if (view.showLiq) tasks.push(loadLiquidation(asset));
  else view.liq = null;
  // painéis de futuros e de liquidações reais (as funções de carga usam a moeda/vela atuais)
  if (futPanesOn().length) tasks.push(loadFutures());
  else view.fut = null;
  if (liqRealWanted()) tasks.push(loadLiquidations());
  else view.liqReal = null;
  // Fear & Greed (do mercado, não da moeda): ligado, recarrega mantendo o que está na tela
  if (view.showFng && !isYahooAsset(asset)) tasks.push(loadFearGreed({ fresh: true }));
  else view.fng = null;
  // custo de mineração (só BTC): ligado e no BTC, recarrega mantendo a faixa na tela
  if (view.showMining && asset === MINING_ASSET) tasks.push(loadMiningCost());
  else if (!view.showMining) view.mining = null;
  return tasks;
}

// carrega as ordens abertas da moeda (na troca de moeda, no "Tentar de novo" da tabela e no Atualizar do topo)
function reloadOpenOrders(asset) {
  if (isYahooAsset(asset)) return Promise.resolve(); // ativo do Yahoo: sem ordens (a aba diz o motivo)
  if (view.openOrders?.all === null) {
    view.openOrders = null; // tentando de novo depois de um erro: volta a mostrar "carregando"
    renderOrdersTable();
  }
  return loadOpenOrders(asset).then((openOrders) => {
    if (view.asset === asset) showOpenOrders(openOrders);
  });
}

function showOpenOrders(openOrders) {
  view.openOrders = openOrders;
  updateProjectedAvailability();
  renderOrdersTable();
  renderStats(); // o médio projetado depende das ordens abertas
  if (view.points && isOpen()) {
    render();
    renderInfo(); // saldo: valor em ordens de compra
  }
}

// A boleta criou uma ordem na conta exibida (order = resposta da Binance): a linha aparece na hora, no lugar da prévia
export function showPlacedOrder(order) {
  try {
    const openOrders = view.asset && addPlacedOrder(view.asset, view.openOrders, order);
    if (openOrders) showOpenOrders(openOrders);
  } catch (err) {
    // a ordem JÁ foi criada: falha ao desenhar não pode virar erro de envio na boleta (a releitura da conta redesenha)
    console.error("[gráfico] falha ao mostrar a ordem recém-criada:", err);
  }
}

// As linhas são das ordens da conta EXIBIDA: só são manipuláveis quando ela é a conta negociada (Trade, na conta real)
function syncOrdersEditable() {
  chart?.setOrdersEditable(isTradingEnabled() && tradingStatus().env === "real" && viewAccount() === "trade" && !view.replay);
}

function editOrder(orderId, price) {
  const asset = view.asset;
  const order = view.openOrders?.all?.find((o) => String(o.orderId) === orderId);
  if (!order) return chart.releaseOrderLine();
  openOrderEdit({
    order,
    price,
    onReplaced(oldId, placed) {
      if (view.asset !== asset) return;
      try {
        const openOrders = replaceOpenOrder(asset, view.openOrders, oldId, placed);
        if (openOrders) showOpenOrders(openOrders);
      } catch (err) {
        // a alteração JÁ foi feita: falha ao desenhar não vira erro de envio (a releitura da conta redesenha)
        console.error("[gráfico] falha ao mostrar a ordem alterada:", err);
      }
    },
    onClose: () => chart.releaseOrderLine(),
  });
}

// tabela de ordens abertas abaixo do gráfico (undefined = carregando)
function renderOrdersTable() {
  if (onYahoo()) {
    const el = document.getElementById("pco-open");
    const count = document.getElementById("pco-open-count");
    if (el) el.innerHTML = `<p class="pco-empty">${binanceOnlyReason(view.asset)}</p>`;
    if (count) count.textContent = "";
    return;
  }
  const orders = view.openOrders ? view.openOrders.all : undefined;
  renderOpenOrdersTable(
    document.getElementById("pco-open"),
    orders,
    view.asset,
    document.getElementById("pco-open-count"),
    view.openOrders?.error,
    view.openOrders?.stale ? view.openOrders.staleAt : null
  );
}

// ---------------------------------------------------------------------------
// abas abaixo do gráfico: Ordens abertas | Histórico de ordens
// ---------------------------------------------------------------------------

let ordersTab = ["history", "trades"].includes(readStored(ORDERS_TAB_STORAGE_KEY)) ? readStored(ORDERS_TAB_STORAGE_KEY) : "open";

function showOrdersTab(tab) {
  ordersTab = tab;
  writeStored(ORDERS_TAB_STORAGE_KEY, tab);
  document.querySelectorAll("#price-chart-orders .pco-tab").forEach((b) => {
    const active = b.dataset.pcoTab === tab;
    b.classList.toggle("active", active);
    b.setAttribute("aria-selected", String(active));
  });
  document.querySelectorAll("#price-chart-orders .pco-pane").forEach((p) => {
    p.hidden = p.dataset.pcoPane !== tab;
  });
  // carregam só quando a aba é aberta
  if (tab === "history") showHistory();
  if (tab === "trades") showTrades();
}

function initOrdersTabs() {
  initOrderHistory({
    list: document.getElementById("pco-history"),
    presets: document.querySelectorAll("[data-pco-pane=\"history\"] [data-period]"),
    from: document.getElementById("pco-from"),
    to: document.getElementById("pco-to"),
    search: document.getElementById("pco-search"),
    reset: document.getElementById("pco-reset"),
  });
  initTradeHistory({
    list: document.getElementById("pco-trades"),
    presets: document.querySelectorAll("[data-pco-pane=\"trades\"] [data-period]"),
    from: document.getElementById("pct-from"),
    to: document.getElementById("pct-to"),
    search: document.getElementById("pct-search"),
    reset: document.getElementById("pct-reset"),
  });
  document.querySelectorAll("#price-chart-orders .pco-tab").forEach((b) => {
    b.addEventListener("click", () => showOrdersTab(b.dataset.pcoTab));
  });
  showOrdersTab(ordersTab);
}

// Dicas dos rótulos do topo (hover)
const INFO_HELP = {
  avg: [
    "Quanto você pagou, em média, pelas moedas que tem hoje (o mesmo usado no P&L).",
    "• Cada compra entra na média pelo preço pago.",
    "• Cada venda tira moedas pelo preço médio, sem mudar a média.",
    "• Por isso compras feitas depois de vendas pesam mais. Se o saldo zera, a média recomeça.",
  ].join("\n"),
  avgNone: [
    "Nenhuma compra encontrada para a posição atual desta moeda na conta exibida.",
    "O preço médio aparece aqui depois que você comprar.",
    "Depósitos, transferências e Convert não contam como compra.",
  ].join("\n"),
  avgError: "Não foi possível ler todo o histórico de trades. Use o Atualizar para tentar de novo.",
  avgSell: [
    "Quanto você recebeu, em média, por moeda nas vendas da posição que tem hoje.",
    "• Cada venda entra na média pelo preço recebido (já sem as taxas).",
    "• As compras não mudam a média.",
    "• Se o saldo zera, a média recomeça.",
  ].join("\n"),
  diff: [
    "1º valor: quanto o preço atual está acima ou abaixo do seu preço médio dinâmico de compra.",
    "• Positivo (verde): as moedas que você tem valem mais do que custaram.",
    "• Negativo (vermelho): valem menos.",
    "",
    "2º valor: quanto o preço precisa andar para voltar ao preço médio.",
    "• No prejuízo, a alta necessária para empatar (ex.: -20% exige +25%).",
    "• No lucro, a queda que zeraria o lucro (ex.: +25% some com -20%).",
  ].join("\n"),
};

const infoPrice = (v) => (v >= 1 ? v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : formatPrice(v));

// distância do preço ao médio e quanto ele precisa andar para voltar ao médio (no prejuízo: alta; no lucro: queda)
function vsAvgPill(price, avg) {
  const diff = ((price - avg) / avg) * 100;
  const back = (avg / price - 1) * 100;
  const pct = (v) => `<span class="${v >= 0 ? "pnl-pos" : "pnl-neg"}">${v >= 0 ? "+" : ""}${v.toFixed(2).formatCurrency()}%</span>`;
  return `<span class="pc-pill ${diff >= 0 ? "pos" : "neg"}">${pct(diff)}<span class="pc-pill-sep">/</span>${pct(back)}</span>`;
}

// Topo no replay: preço da última vela visível e o preço médio que você tinha na data (saldo e P&L são os de hoje: não entram)
function replayInfoHtml(lastPrice) {
  const quote = quoteOf(view.asset);
  const stat = (label, value) => `<div class="pc-stat"><span class="pc-label">${label}</span><span class="pc-stat-value">${value}</span></div>`;
  const tip = (label, help) => `<span class="help-tip" data-tip="${help}">${label}</span>`;
  const money = (v) => `<span>${infoPrice(v)} <small>${quote}</small></span>`;
  const blocks = [stat("Preço no replay", money(lastPrice))];
  const history = view.replay.position;
  const pending = (html) => blocks.push(stat("Preço médio na data", `<span class="pc-stat-pending">${html}</span>`));
  if (quote !== "USDT" || !history) return blocks.join(""); // no USDT/BRL não há preço médio
  if (history.loading) pending('<span class="mini-spinner"></span> calculando...');
  else if (history.error) pending(tip("não foi possível calcular", "As suas compras e vendas desta moeda não carregaram. O botão Atualizar, no topo, tenta de novo."));
  else if (history.steps.length) {
    const pos = replayPosition();
    const warn = history.errors?.length ? ` ${tip("⚠", "Parte dos pares desta moeda não carregou: o valor pode estar incompleto.")}` : "";
    const help = "Preço médio dinâmico que você tinha nesta data, calculado só com as compras e vendas feitas até ela. Depois da barra, o médio das vendas do ciclo.";
    if (!pos?.avgBuyPriceUSDT) pending(`sem posição${warn}`);
    else {
      const sell = pos.avgSellPriceUSDT ? ` <span class="pc-stat-sep">/</span> ${money(pos.avgSellPriceUSDT)}` : "";
      blocks.push(stat(tip("Preço médio na data", help), `${money(pos.avgBuyPriceUSDT)}${sell}${warn}`));
      blocks.push(stat(tip("Vs. preço médio", INFO_HELP.diff), vsAvgPill(lastPrice, pos.avgBuyPriceUSDT)));
    }
  }
  return blocks.join("");
}

// Topo num ativo do Yahoo: só o preço, a variação (no dia, na semana ou no mês, conforme a vela) e a fonte; posição, saldo
// e P&L são da conta da Binance e não existem aqui
function yahooInfoHtml(lastPrice) {
  const quote = quoteOf(view.asset);
  const stat = (label, value) => `<div class="pc-stat"><span class="pc-label">${label}</span><span class="pc-stat-value">${value}</span></div>`;
  const blocks = [stat("Preço atual", `${infoPrice(lastPrice)} <small>${quote}</small>`)];
  const change = yahooChange(view.points, view.interval);
  if (change) {
    const pct = `${change.pct >= 0 ? "+" : ""}${change.pct.toFixed(2).formatCurrency()}%`;
    blocks.push(stat(`Variação ${change.label}`, `<span class="${change.pct >= 0 ? "pnl-pos" : "pnl-neg"}">${pct}</span>`));
  }
  const meta = loadYahooMeta()[view.asset];
  const help = [meta?.name, meta?.type && `Tipo: ${meta.type}`, `Cotado em ${quote}.`, "Dados do Yahoo Finance: sem conta, ordens nem futuros da Binance.", "Algumas bolsas (como a B3) podem vir com atraso de ~15 min."].filter(Boolean).join("\n");
  blocks.push(stat("Fonte", `<small class="help-tip" data-tip="${escapeHtml(help)}">Yahoo Finance</small>`));
  return blocks.join("");
}

function renderInfo() {
  const info = document.getElementById("price-chart-info");
  if (!info || !view.points?.length) return;

  const lastPrice = view.points.at(-1).close;
  if (view.replay) {
    info.innerHTML = replayInfoHtml(lastPrice);
    return;
  }
  if (onYahoo()) {
    info.innerHTML = yahooInfoHtml(lastPrice);
    return;
  }
  const avg = state.positions?.[view.asset]?.avgBuyPriceUSDT ?? null;
  // valores de 1 ou mais com 2 casas (78.086,17); abaixo de 1, dígitos significativos
  const big = infoPrice;
  const stat = (label, value) => `<div class="pc-stat"><span class="pc-label">${label}</span><span class="pc-stat-value">${value}</span></div>`;
  const tip = (label, help) => `<span class="help-tip" data-tip="${help}">${label}</span>`;
  const avgSell = state.positions?.[view.asset]?.avgSellPriceUSDT ?? null;
  const quote = quoteOf(view.asset);
  const money = (v) => `${big(v)} <small>${quote}</small>`;
  // compra e venda num bloco só; sem vendas na posição atual, só a compra
  const avgStat = (buyValue) =>
    avgSell === null
      ? stat(tip("Preço médio dinâmico de compra", INFO_HELP.avg), buyValue)
      : stat(
          tip("Preço médio dinâmico de compra/venda", `Compra:\n${INFO_HELP.avg}\n\nVenda:\n${INFO_HELP.avgSell}`),
          `${buyValue} <span class="pc-stat-sep">/</span> <span>${money(avgSell)}</span>`
        );
  const blocks = [];
  // saldo da moeda a preço atual (logo depois do par); o detalhe (livre, em vendas, em compras) fica no tooltip
  const holding = holdingSummary(
    state.currentAssets.find((r) => r.asset === view.asset),
    lastPrice,
    quote,
    view.openOrders?.buys ?? null,
    quote === "USDT" ? avg : null,
    state.positions?.[view.asset]?.realizedPnlCycleUSDT ?? null
  );
  if (holding) {
    const usdt = (v) => `${v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USDT`;
    const signed = (v) => `${v >= 0 ? "+" : "−"}${usdt(Math.abs(v))}`;
    // custo no preço médio dinâmico e P&L não realizado (as vendas já tiraram quantidade pelo médio)
    const coverage = state.positions?.[view.asset]?.coverage;
    const pnlLines =
      holding.costUSDT === null
        ? []
        : [
            `No preço médio dinâmico (${big(avg)}): ${usdt(holding.costUSDT)}`,
            `P&L não realizado: ${signed(holding.pnlUSDT)} (${holding.pnlPct >= 0 ? "+" : "−"}${Math.abs(holding.pnlPct).toFixed(2).formatCurrency()}%)`,
            // ciclo atual: desde a compra que reabriu a posição zerada
            ...(holding.realizedCycleUSDT === null
              ? []
              : [
                  `Realizado no ciclo: ${signed(holding.realizedCycleUSDT)}`,
                  // investido − recebido no ciclo: cai a cada venda acima do médio, não depende do preço
                  holding.toRecoverUSDT > 0
                    ? `Dinheiro a recuperar no ciclo: ${usdt(holding.toRecoverUSDT)}`
                    : `Dinheiro a recuperar no ciclo: nada (as vendas já devolveram ${usdt(-holding.toRecoverUSDT)} a mais do que você colocou)`,
                  `Resultado do ciclo: ${signed(holding.totalPnlUSDT)} (realizado + não realizado)`,
                  holding.breakevenUSDT > 0
                    ? `Preço de empate do ciclo: ${big(holding.breakevenUSDT)} USDT (com as vendas já feitas)`
                    : "Preço de empate do ciclo: ≤ 0 (o realizado já cobre o custo)",
                ]),
            ...(coverage != null && coverage < 0.95
              ? [`⚠ Só ${Math.round(coverage * 100)}% da quantidade é explicada pelos trades: o custo do resto é estimado pelo médio.`]
              : []),
            "",
          ];
    const help = [
      `Saldo de ${view.asset} pelo preço atual do gráfico.`,
      "",
      ...pnlLines,
      `Livre: ${usdt(holding.freeUSDT)} (${formatQty(holding.freeQty)} ${view.asset})`,
      `Em ordens de venda: ${usdt(holding.sellsUSDT)} (${formatQty(holding.sellsQty)} ${view.asset})`,
      view.openOrders
        ? `Em ordens de compra: ${usdt(holding.buysUSDT)} reservados (não somados ao saldo)`
        : "Em ordens de compra: carregando...",
    ].join("\n");
    blocks.push(
      stat(tip("Saldo", help), `<span data-tip="${help}">${big(holding.totalUSDT)}</span> <small>USDT</small>`)
    );
  }
  blocks.push(stat("Preço atual", `${big(lastPrice)} <small>${quote}</small>`));
  if (avg !== null) {
    blocks.push(avgStat(`<span>${money(avg)}</span>`));
    blocks.push(stat(tip("Vs. preço médio", INFO_HELP.diff), vsAvgPill(lastPrice, avg)));
  } else if (quote === "USDT") {
    // (no USDT/BRL não há preço médio: o próprio USDT não tem P&L)
    const text = {
      loading: '<span class="mini-spinner"></span> calculando...',
      error: tip("não foi possível calcular", INFO_HELP.avgError),
      none: tip("sem compras na posição atual", INFO_HELP.avgNone),
    }[missingAvgStatus(state)];
    blocks.push(avgStat(`<span class="pc-stat-pending">${text}</span>`));
  }
  info.innerHTML = blocks.join("");
}

// ---------------------------------------------------------------------------
// carregamento
// ---------------------------------------------------------------------------

// Resposta das velas de um ativo do Yahoo: guarda a moeda, o nome e o tipo no registro (yahooAsset.js); se a moeda
// mudou (ex.: PETR4.SA aberta pela primeira vez, que o registro ainda achava em USD), o título acompanha
function rememberYahooAsset(asset, data) {
  if (!rememberYahooMeta(asset, { currency: data.quote, name: data.name, type: data.instrumentType })) return;
  if (asset === view.asset) document.getElementById("price-chart-title").innerText = pairLabel(asset, " / ");
}

/**
 * Carrega as velas de view.interval que cobrem a janela pedida e a enquadra.
 * keepWindow: true → mantém a janela visível agora (troca de tamanho de vela).
 * position → volta para essa posição do gráfico (Atualizar; na primeira carga, a de antes do F5).
 */
async function loadChart({ keepWindow = false, position = null } = {}) {
  fitIntervalToAsset();
  // médias do projetor: as de intervalo fixo dependem da vela e do ativo (ver visibleMas)
  refreshMaProjectionFocus(visibleMas());
  if (view.replay) return loadReplay({ keepWindow });
  // o tempo real passa a mandar a vela deste par + vela; ativo do Yahoo não tem stream (null = nenhum gráfico)
  setLiveChart(isYahooAsset(view.asset) ? null : view.asset, view.interval);
  const firstLoad = !view.requestId;
  if (firstLoad) position = view.startPosition;
  view.shownPosition = null;
  const requestId = ++view.requestId;
  view.loading = true;
  view.loadingOlder = false;
  view.reachedStart = false;
  const wrap = document.getElementById("price-chart-canvas-wrap");
  const error = document.getElementById("price-chart-error");
  wrap?.classList.add("is-loading");
  wrap?.classList.remove("is-loading-older");
  if (error) error.hidden = true;
  // painéis de futuros ligados: busca junto com as velas (e o spinner dos checkboxes aparece já), em vez
  // de esperar as velas chegarem para o render pedir
  if (view.asset && futPanesOn().length && view.fut?.key !== futKey()) loadFutures();

  // a vela escolhida é sempre respeitada: se a janela for grande demais pra ela, encurta a janela
  const wanted = (position && positionWindow(position)) || (keepWindow && chart?.getVisibleWindow()) || rangeWindow(view.range);
  const win = clampWindow(wanted, view.interval);
  if (keepWindow && win.fromMs > wanted.fromMs) {
    // trocou para uma vela fina demais: o período passa a ser o da janela encurtada
    view.range = rangeForSpan(((win.toMs ?? Date.now()) - win.fromMs) / DAY, view.range);
    saveTimeframe();
    highlightRange();
  }
  const interval = view.interval;
  highlightInterval();
  chartTimeframeSettled(); // templates: depois de aplicar um, os módulos já gravaram os próprios padrões

  try {
    // página mais recente e, se a janela começar antes dela, as anteriores (até MAX_CANDLES)
    let points = [];
    let before = null;
    let reachedStart = false;
    while (true) {
      const data = await getKlines(view.asset, interval, before);
      if (requestId !== view.requestId) return; // usuário trocou de moeda/período/vela no meio
      if (!before && data.source === "yahoo") {
        rememberYahooAsset(view.asset, data);
        rememberYahooSession(data);
      }
      const page = (data.points || []).filter((p) => !points.length || p.time < points[0].time);
      points = [...page, ...points];
      if (page.length < KLINES_PAGE) {
        reachedStart = true; // veio menos que uma página: é o começo do histórico da moeda
        break;
      }
      // além da janela, busca as velas que as médias móveis precisam para já começar preenchidas
      const warmup = maxMaPeriod();
      // (voltando a uma posição no passado, até 4× o limite, para alcançá-la)
      const limit = position?.endMs ? 4 * MAX_CANDLES : MAX_CANDLES;
      if (points[0].time <= win.fromMs - warmup * INTERVAL_MS[interval] || points.length >= limit + warmup) break;
      before = points[0].time;
    }

    view.points = points;
    view.pointsVersion++;
    view.reachedStart = reachedStart;
    setSimContext({ asset: view.asset, lastPrice: points.at(-1)?.close ?? null });
    watchlist?.refresh(); // preço da moeda na lista = último preço do gráfico
    updateSimAvailability();
    updateStaticAvailability(); // ativo do Yahoo sem volume: painel de volume desligado
    render({ window: win.fromMs <= 0 ? null : win });
    const last = points.at(-1)?.close;
    const prices = position && positionPrices(position, view.asset, last);
    if (position && points.length) chart?.setPosition(position, prices);
    renderInfo();
    // com o gráfico já assentado (2 quadros), guarda a posição para saber depois se a pessoa o moveu;
    // trocar de moeda/período/vela já grava a nova
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        if (requestId !== view.requestId) return;
        const place = chart?.getPosition() ?? null;
        // (a faixa de preço restaurada ainda pode estar assentando: vale a pedida)
        view.shownPosition = place && prices ? { ...place, price: { ...prices, last } } : place;
        if (!firstLoad && !position) savePosition(true);
      })
    );
  } catch (e) {
    if (requestId !== view.requestId) return;
    view.points = null;
    chart?.clear();
    if (error) {
      error.hidden = false;
      error.textContent = `Não foi possível carregar o gráfico: ${e.message}`;
    }
  } finally {
    if (requestId === view.requestId) {
      view.loading = false;
      wrap?.classList.remove("is-loading");
    }
  }
}
