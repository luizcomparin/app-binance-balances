// Boleta de compra e venda (só no modo Negociável): barra fixa embaixo da tela.
// Acompanha a moeda aberta no gráfico de preço, busca no server os filtros, o preço e os saldos do
// ambiente de negociação (hoje a testnet), arredonda/valida com orderFilters.js, testa ("Validar", ordem de
// teste: nada vai para o livro) e ENVIA a ordem depois de uma confirmação. Plano: docs/backlog/negociacao-spot.md.
// Segurança: um clientOrderId novo a cada confirmação, botões travados durante o envio, nada de reenvio
// automático; com resultado desconhecido, o server consulta a ordem antes de responder (e trava novas ordens
// até ela ser esclarecida). Também lista as ordens abertas da conta de negociação no par e cancela (dois cliques).
import { on, CHART_ASSET_CHANGED, TRADING_ACCOUNT_EVENT, TRADING_MODE_CHANGED, TRADING_STREAM_CHANGED } from "../../core/events.js";
import { viewAccount } from "../../core/viewAccount.js";
import { isTradingEnabled, refreshTradingStatus, tradingStatus, tradingToken } from "../../core/trading.js";
import {
  cancelAllTradingOrders,
  cancelTradingOrder,
  fetchTradingOpenOrders,
  ackUnresolvedOrder,
  fetchTradingTicket,
  postOrder,
  postTestOrder,
} from "../../api/binance.js";
import { formatQty } from "../../core/format.js";
import { attachDecimalField, formatDecimal, parseDecimal } from "../../core/decimalField.js";
import { cancelChartPricePick, getChartAsset, pickChartPrice, setChartOrderPreview, showPlacedOrder } from "../price-chart/PriceChartPanel.js";
import { assetLabel, isYahooAsset } from "../price-chart/yahooAsset.js";
import { balancePercent, fitTotal, floorToStep, parseFilters, roundToStep, sliderQuantity, sliderStep, stepBy, validateOrder } from "./orderFilters.js";
import { estimateFee } from "./orderFees.js";
import { initOrderBook, setOrderBookCollapsed, setOrderBookPair } from "./OrderBook.js";
import {
  bracketBlocked,
  describeOrder,
  describeExecution,
  describeOpenOrder,
  describeOrderResult,
  describeStreamStatus,
  describeUnresolved,
  describeUnresolvedAction,
  cancelAllTarget,
  DEFAULT_ORDERS_SORT,
  fmtUsdt,
  newClientOrderId,
  nextOrdersSort,
  orderPreview,
  sortOpenOrders,
  withoutRedundantOk,
  worsePrice,
  ticketAssetFor,
  tradingUnavailableFor,
  pairNotices,
  pairTradable,
} from "./ticketText.js";

const DEFAULT_ASSET = "BTC";
const ENV_BADGES = { testnet: "TESTNET", real: "CONTA REAL" };

const $ = (id) => document.getElementById(id);

const ticket = {
  asset: null,
  ctx: null, // resposta de /trading/ticket/:asset
  filters: null,
  side: "BUY",
  type: "LIMIT",
  priceChosen: false, // a pessoa escolheu o preço (digitou, setas, mira ou livro); false = preço de mercado preenchido pelo app
  triggerChosen: false, // a pessoa informou disparo, TP ou SL
  lastEdited: "qty", // "qty" | "total": qual dos dois campos manda no outro
  wantedTotal: null, // total pedido (digitado ou pela barra); o campo mostra o real, já no passo da quantidade
  typingTotal: false, // digitando no Total: o campo só é ajustado ao terminar
  reqId: 0,
  result: null, // último validateOrder
  pending: null, // ordem mostrada na confirmação
  sending: false, // ordem (ou teste) em andamento: trava os botões
  orders: [], // ordens abertas da conta de negociação no par
  ordersSort: DEFAULT_ORDERS_SORT, // ordenação da tabela (só da tela; ticket.orders fica como veio do server)
  ordersReq: 0,
  ordersSymbol: null, // par da lista de ordens que está NA TELA (o "Cancelar todas" age só sobre ele)
  ordersState: "idle", // "loading" | "loaded" | "error": a lista vazia só diz "nenhuma ordem" quando carregou
  applyingPct: null, // % do saldo sendo aplicada pela barra/atalhos
  cancelling: false, // cancelamento em andamento: trava os botões de cancelar
};

// vendo a Acumulação: aviso no lugar da boleta e das ordens abertas (trocar de conta recarrega a página)
const unavailable = () => tradingUnavailableFor(tradingStatus().env, viewAccount());

const ARM_MS = 4000; // botão de cancelar fica "armado" (pede o segundo clique) por este tempo
const REFRESH_DEBOUNCE_MS = 400; // eventos da conta em rajada (ordem + saldos) viram UMA releitura
const ACTIVITY_MAX = 5; // linhas de atividade da conta mostradas
let refreshTimer = null;
const activity = []; // [{ kind, text, time }] mais recente primeiro

// Os campos mostram pt-BR ("1.234,5"); por dentro tudo é no formato da Binance ("1234.5"). Toda leitura e escrita de campo
// passa por estas funções (core/decimalField.js). readText: texto exato (o que vai na ordem); readNumber: para contas
const NUMBER_FIELDS = ["ot-price-input", "ot-stop", "ot-qty", "ot-total", "ot-tp", "ot-sl"];
const readText = (id) => parseDecimal($(id)?.value);
const readNumber = (id) => {
  const text = readText(id);
  return text === null ? null : Number(text);
};
const writeField = (id, text) => ($(id).value = formatDecimal(text));

export function initOrderTicket() {
  const root = $("order-ticket");
  if (!root) return;

  on(TRADING_MODE_CHANGED, onStatus);
  on(TRADING_STREAM_CHANGED, renderStream);
  on(TRADING_ACCOUNT_EVENT, onAccountEvent);
  on(CHART_ASSET_CHANGED, (chartAsset) => {
    cancelChartPricePick(); // o clique seria no preço de outra moeda
    const asset = ticketAssetFor(chartAsset);
    renderPreview(); // o gráfico pode ter saído do par da boleta, ou voltado a ele
    if (!asset) {
      // ex.: gráfico USDT/BRL: não existe <MOEDA>/USDT para negociar; a boleta fica no par que estava, e avisa. Ativo do
      // Yahoo ("Y:MSTR"): fora da Binance, não negociável (nenhum pedido de negociação sai com esse id)
      const pair = ticket.asset || DEFAULT_ASSET;
      const text = isYahooAsset(chartAsset)
        ? `Ativo fora da Binance: ${assetLabel(chartAsset)} (Yahoo Finance) não é negociável. A boleta continua em ${pair}/USDT.`
        : `O gráfico está em ${chartAsset === "USDT" ? "USDT/BRL" : chartAsset}: a boleta continua em ${pair}/USDT.`;
      if (isTradingEnabled()) showMessages([{ kind: "info", text }]);
      return;
    }
    if (asset === ticket.asset) return;
    ticket.asset = asset;
    if (!isTradingEnabled()) return;
    // tudo do par anterior sai NA HORA: a boleta (nada de Comprar/Vender com o cabeçalho já no par novo e a ordem
    // ainda no antigo) e a lista (nada de "Cancelar todas" sobre um par que não se vê); a lista do par novo é
    // buscada independente da boleta (que pode falhar)
    clearTicketContext();
    clearOrdersList();
    loadTicket({ resetPrice: true });
    loadOpenOrders();
  });

  // antes dos outros listeners dos campos: eles já leem o valor reagrupado
  for (const id of NUMBER_FIELDS) {
    attachDecimalField($(id), (text) =>
      showMessages([{ kind: "error", text: `O texto inserido ("${text.trim().slice(0, 30)}") não é um número claro: digite o valor, com vírgula decimal.` }])
    );
  }
  root.querySelectorAll(".ot-side").forEach((btn) => btn.addEventListener("click", () => setSide(btn.dataset.side)));
  root.querySelectorAll(".ot-type").forEach((btn) => btn.addEventListener("click", () => setType(btn.dataset.type)));
  root.querySelectorAll("[data-step-for]").forEach((btn) =>
    btn.addEventListener("click", () => stepField(btn.dataset.stepFor, Number(btn.dataset.dir)))
  );
  $("ot-slider").addEventListener("input", (e) => applySlider(Number(e.target.value)));
  $("ot-price-input").addEventListener("input", () => {
    ticket.priceChosen = true;
    syncLinked();
  });
  root.querySelectorAll("[data-pick-for]").forEach((btn) => btn.addEventListener("click", () => togglePricePick(btn)));
  for (const id of ["ot-stop", "ot-tp", "ot-sl"]) {
    $(id).addEventListener("input", () => {
      ticket.triggerChosen = true;
      recompute();
    });
  }
  $("ot-tpsl").addEventListener("change", recompute);
  $("ot-qty").addEventListener("input", () => {
    ticket.lastEdited = "qty";
    syncLinked();
  });
  $("ot-total").addEventListener("input", () => {
    ticket.lastEdited = "total";
    ticket.wantedTotal = readNumber("ot-total");
    ticket.typingTotal = true;
    syncLinked();
  });
  // terminou de digitar (saiu do campo ou Enter): o Total passa a mostrar o valor real da ordem
  $("ot-total").addEventListener("change", () => {
    ticket.typingTotal = false;
    syncLinked();
  });
  root.querySelectorAll("[data-pct]").forEach((btn) => btn.addEventListener("click", () => applyPctShortcut(Number(btn.dataset.pct))));
  $("ot-collapse").addEventListener("click", toggleCollapsed);
  $("ot-validate").addEventListener("click", sendTestOrder);
  $("ot-form").addEventListener("submit", (e) => {
    e.preventDefault();
    openConfirm();
  });
  $("ot-confirm-yes").addEventListener("click", sendOrder);
  $("ot-confirm-no").addEventListener("click", closeConfirm);
  $("ot-orders-refresh").addEventListener("click", () => {
    loadTicket();
    loadOpenOrders();
  });
  $("ot-cancel-all").addEventListener("click", (e) => armThen(e.currentTarget, cancelAll));
  $("ot-unresolved-ack").addEventListener("click", (e) => armThen(e.currentTarget, acknowledgeUnresolved));
  $("ot-orders-columns").addEventListener("click", (e) => {
    const key = e.target.closest("th[data-sort]")?.dataset.sort;
    if (!key) return;
    ticket.ordersSort = nextOrdersSort(ticket.ordersSort, key);
    renderOrders();
  });
  $("ot-orders-body").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-order-id]");
    if (btn) armThen(btn, () => cancelOne(btn.dataset.symbol, btn.dataset.orderId));
  });

  initOrderBook({ pick: fillBookPrice });
  renderTypeFields();
  onStatus(tradingStatus());
  renderStream(tradingStatus().userStream);
}

// ---- Tempo real da conta de negociação (user data stream via server) ----
// Os eventos só disparam releituras (lista e saldos vêm das consultas REST, já validadas); ordens do par aberto
// também viram uma linha de atividade (ex.: uma ordem limite executada enquanto a página estava aberta).

function onAccountEvent(ev) {
  if (!isTradingEnabled()) return;
  if (ev.kind === "execution" && ev.symbol === (ticket.ctx?.symbol || `${ticket.asset || DEFAULT_ASSET}USDT`)) {
    addActivity(describeExecution(ev, ticket.ctx?.baseAsset || ticket.asset || ""));
  } else if (ev.kind === "invalid") {
    addActivity({ kind: "warning", text: "Evento da conta com formato inesperado: dados recarregados da Binance." });
  }
  scheduleRefresh();
}

// A releitura espera: (a) a confirmação de ordem aberta ser fechada (recarregar fecharia a confirmação que a pessoa
// está lendo); (b) um botão de cancelar "armado" desarmar (redesenhar a lista o desarmaria entre os dois cliques).
// A conferência que vale é a do server (revalida a ordem; "Cancelar todas" confere a lista vista).
let refreshAfterConfirm = false;
let refreshAfterAction = false;

// fim de uma ação (validar, enviar, cancelar): faz a releitura que os eventos pediram durante ela
function actionFinished() {
  if (!refreshAfterAction) return;
  refreshAfterAction = false;
  scheduleRefresh();
}
function scheduleRefresh() {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => {
    refreshTimer = null;
    if (!isTradingEnabled()) return;
    if (ticket.sending || ticket.cancelling) {
      refreshAfterAction = true; // recarrega quando a ação em andamento terminar (actionFinished)
      return;
    }
    if (ticket.pending) {
      refreshAfterConfirm = true;
      return;
    }
    if (document.querySelector("#order-ticket .is-armed")) {
      scheduleRefresh();
      return;
    }
    loadOpenOrders();
    loadTicket({ silent: true });
  }, REFRESH_DEBOUNCE_MS);
}

function addActivity(item) {
  activity.unshift({ ...item, time: Date.now() });
  activity.length = Math.min(activity.length, ACTIVITY_MAX);
  $("ot-activity-title").hidden = false; // só aparece quando há o que listar
  $("ot-activity")?.replaceChildren(
    ...activity.map(({ kind, text, time }) => li(kind, `${new Date(time).toLocaleTimeString("pt-BR")} · ${text}`))
  );
}

function renderStream(s) {
  const el = $("ot-stream");
  if (!el) return;
  const d = describeStreamStatus(s);
  el.textContent = d.text;
  el.title = d.title;
  el.className = `ot-stream is-${d.kind}`;
  el.hidden = d.kind === "ok"; // só ocupa espaço quando há problema
}

function onStatus(status) {
  const root = $("order-ticket");
  const enabled = Boolean(status.enabled);
  const wasHidden = root.hidden;
  root.hidden = !enabled;
  root.classList.toggle("is-unavailable", unavailable());
  $("ot-unavailable").hidden = !unavailable();
  if (!enabled) {
    cancelChartPricePick();
    closeConfirm();
    ticket.ctx = null;
    ticket.reqId++; // descarta respostas em andamento
    setOrderBookPair(null); // fecha a conexão do livro
    clearOrdersList(); // nada de lista velha (nem botão de cancelar) se o modo voltar
    renderUnresolved(null);
    renderPreview();
    return;
  }
  if (wasHidden) {
    ticket.asset = ticketAssetFor(getChartAsset()) || ticket.asset || DEFAULT_ASSET;
    // a lista é buscada independente da boleta (que pode falhar): as ordens abertas sempre aparecem para cancelar
    loadTicket({ resetPrice: true });
    loadOpenOrders();
  }
}

async function loadTicket({ resetPrice = false, silent = false } = {}) {
  const id = ++ticket.reqId;
  const asset = ticket.asset || DEFAULT_ASSET;
  if (!silent) {
    showMessages([{ kind: "info", text: "Carregando o par no ambiente de negociação..." }]);
    showResult([]);
  }
  try {
    const ctx = await fetchTradingTicket(asset, tradingToken());
    if (id !== ticket.reqId) return;
    ticket.ctx = ctx;
    ticket.filters = parseFilters(ctx.filters);
    renderHead();
    // recarga em segundo plano com a confirmação aberta: não recalcula (fecharia a confirmação que a pessoa está
    // lendo); recalcula quando ela fechar
    if (silent && ticket.pending) {
      refreshAfterConfirm = true;
      return;
    }
    if (resetPrice) ticket.triggerChosen = false;
    if (resetPrice || !readNumber("ot-price-input")) setPriceToMarket();
    showMessages([]);
    syncLinked();
  } catch (err) {
    if (id !== ticket.reqId) return;
    ticket.ctx = null;
    ticket.result = null;
    renderHead();
    renderPreview();
    closeConfirm();
    $("ot-validate").disabled = true;
    $("ot-send").disabled = true;
    showMessages([{ kind: "error", text: err.message }]);
    if (err.status === 403) refreshTradingStatus(); // server reiniciou (voltou a Negociação off) ou sessão nova
  }
}

// Descarta a boleta do par atual (troca de par): sem contexto, sem validação, sem confirmação, botões desabilitados
function clearTicketContext() {
  ticket.reqId++; // respostas do par anterior são ignoradas
  ticket.ctx = null;
  ticket.filters = null;
  ticket.result = null;
  // os disparos são preços do par anterior
  $("ot-stop").value = "";
  $("ot-tpsl").checked = false;
  $("ot-tp").value = "";
  $("ot-sl").value = "";
  renderBracket();
  closeConfirm();
  renderHead();
  renderSendButton(); // rótulo já com o par novo (desabilitado até a boleta dele carregar)
  renderButtons();
  renderPreview();
  showMessages([]);
}

// avisos do par: lista própria, que a validação dos campos não apaga
function renderPairNotices() {
  $("ot-pair-notices")?.replaceChildren(...pairNotices(ticket.ctx).map(({ kind, text }) => li(kind, text)));
}

function renderHead() {
  const ctx = ticket.ctx;
  const min = ctx && ticket.filters?.minNotional;
  $("ot-total").placeholder = min ? `Mínimo ${formatQty(min)}` : "0,00";
  setOrderBookPair(
    ctx && { asset: ctx.baseAsset, symbol: ctx.symbol, price: ctx.price, tickSize: ticket.filters.tickSize, stepSize: ticket.filters.stepSize }
  );
  if (!ctx) {
    $("ot-qty-unit").textContent = ticket.asset || "";
    renderAvailable();
    renderBracket();
    renderFee();
    renderPairNotices();
    return;
  }
  $("ot-qty-unit").textContent = ctx.baseAsset;
  renderPairNotices();
}

function setPriceToMarket() {
  if (!ticket.ctx || !ticket.filters) return;
  writeField("ot-price-input", floorToStep(ticket.ctx.price, ticket.filters.tickSize));
  ticket.priceChosen = false;
}

// linhas no gráfico onde a ordem será criada (preço, disparo, TP e SL). Só com a boleta à vista, o gráfico no mesmo par e a ordem começada
// (algum preço escolhido ou quantidade preenchida): o preço de mercado que o app preenche sozinho não vira linha
function renderPreview() {
  const { ctx, filters } = ticket;
  const root = $("order-ticket");
  const quantity = filters ? Number(floorToStep(readText("ot-qty") ?? 0, qtyStep())) : 0;
  const show =
    ctx && filters && !unavailable() && !root.hidden && !root.classList.contains("is-collapsed") &&
    ticketAssetFor(getChartAsset()) === ctx.baseAsset && (ticket.priceChosen || ticket.triggerChosen || quantity > 0);
  if (!show) return setChartOrderPreview([]);
  const onTick = (id) => Number(floorToStep(readText(id) ?? 0, filters.tickSize)); // como será enviado
  const bracket = $("ot-tpsl").checked;
  setChartOrderPreview(
    orderPreview({
      side: ticket.side,
      type: ticket.type,
      price: calcPrice(),
      stopPrice: onTick("ot-stop"),
      takeProfit: bracket ? onTick("ot-tp") : null,
      stopLoss: bracket ? onTick("ot-sl") : null,
      quantity,
    })
  );
}

function setSide(side) {
  ticket.side = side === "SELL" ? "SELL" : "BUY";
  document.querySelectorAll("#order-ticket .ot-side").forEach((btn) => {
    const active = btn.dataset.side === ticket.side;
    btn.classList.toggle("is-active", active);
    btn.setAttribute("aria-checked", String(active));
  });
  recompute();
}

function setType(type) {
  ticket.type = type;
  document.querySelectorAll("#order-ticket .ot-type").forEach((btn) => {
    const active = btn.dataset.type === type;
    btn.classList.toggle("is-active", active);
    btn.setAttribute("aria-checked", String(active));
  });
  renderTypeFields();
  syncLinked(); // o preço de referência e o passo mudam com o tipo
}

let pickInput = null; // campo que espera o clique no gráfico

// o campo da mira saiu da tela (tipo da ordem ou TP/SL mudou): o clique preencheria algo que não se vê
function cancelHiddenPick() {
  if (pickInput?.closest("[hidden]")) cancelChartPricePick();
}

// mira dos campos de preço (preço, disparo, TP e SL): o próximo clique no gráfico preenche o campo (nada é enviado).
// Clicar de novo desiste; clicar na mira de outro campo passa a escolha para ele
function togglePricePick(btn) {
  const input = $(btn.dataset.pickFor);
  if (btn.classList.contains("is-active")) return cancelChartPricePick();
  if (!ticket.ctx || !ticket.filters) return; // par ainda carregando ou com erro (já avisado na boleta)
  const mark = (on) => {
    btn.classList.toggle("is-active", on);
    btn.setAttribute("aria-pressed", String(on));
  };
  // gráfico em outro par (USDT/BRL): o preço clicado não seria o da boleta
  if (getChartAsset() && ticketAssetFor(getChartAsset()) !== ticket.asset) {
    showMessages([{ kind: "error", text: `Para escolher o preço no gráfico, abra nele ${ticket.asset}/USDT.` }]);
    return;
  }
  const started = pickChartPrice((price) => {
    mark(false);
    pickInput = null;
    if (price === null || !ticket.filters) return;
    writeField(input.id, roundToStep(price, ticket.filters.tickSize));
    input.dispatchEvent(new Event("input")); // mesmo caminho da digitação
  });
  mark(started);
  if (started) pickInput = input;
  if (!started) showMessages([{ kind: "error", text: "O gráfico ainda não carregou: tente de novo em instantes." }]);
}

// preço clicado no livro de ordens: preenche o campo Preço (nada é enviado)
function fillBookPrice(symbol, price) {
  if (unavailable() || !ticket.filters || ticket.ctx?.symbol !== symbol) return;
  if (ticket.type === "MARKET") {
    showMessages([{ kind: "error", text: "Ordem a mercado não tem preço: escolha outro tipo (ex.: Limite) para usar o preço do livro." }]);
    return;
  }
  cancelChartPricePick(); // a mira esperava um clique no gráfico: a pessoa escolheu o preço aqui
  const input = $("ot-price-input");
  writeField(input.id, roundToStep(price, ticket.filters.tickSize));
  input.dispatchEvent(new Event("input")); // mesmo caminho da digitação
}

// setas ▴/▾ do campo: um passo do par (tickSize no preço e no disparo, passo da quantidade na quantidade)
function stepField(id, dir) {
  if (!ticket.ctx || !ticket.filters) return;
  const input = $(id);
  const isQty = id === "ot-qty";
  if (input.value.trim() && readText(id) === null) return; // texto inválido: não adivinha
  // campo vazio: parte do preço da compra (TP/SL) ou do preço atual
  const start = id === "ot-tp" || id === "ot-sl" ? calcPrice() || ticket.ctx.price : ticket.ctx.price;
  const current = readText(id) ?? (isQty ? 0 : start);
  writeField(id, stepBy(current, isQty ? qtyStep() : ticket.filters.tickSize, dir));
  input.dispatchEvent(new Event("input")); // mesmo caminho da digitação
}

function renderTypeFields() {
  const { type } = ticket;
  $("ot-price-field").hidden = type === "MARKET";
  $("ot-market-field").hidden = type !== "MARKET";
  $("ot-stop-field").hidden = type !== "STOP_LOSS_LIMIT";
  cancelHiddenPick();
}

// preço de referência para converter quantidade ⇄ total: o preço digitado (ordens com preço) ou o último preço
// (o preço digitado já arredondado ao passo do par, como será enviado)
function calcPrice() {
  if (ticket.type === "MARKET") return ticket.ctx?.price || 0;
  const p = readText("ot-price-input");
  return p && ticket.filters ? Number(floorToStep(p, ticket.filters.tickSize)) : Number(p) || 0;
}

// passo da quantidade como a validação e o server usam: ordem a mercado = MARKET_LOT_SIZE
const qtyStep = () => (ticket.type === "MARKET" ? ticket.filters.marketStepSize : ticket.filters.stepSize);

// quantidade e total andam juntos: quem foi editado por último manda no outro. Mandando o total, a quantidade é
// arredondada para baixo ao passo do par e o campo passa a mostrar o total real dela (o pedido fica em wantedTotal,
// para uma mudança de preço partir dele e não ir perdendo um passo a cada vez). A mercado o total vai exato: não muda.
function syncLinked() {
  const price = calcPrice();
  if (ticket.filters && price > 0) {
    if (ticket.lastEdited === "qty") {
      const qty = Number(floorToStep(readText("ot-qty") ?? 0, qtyStep()));
      writeField("ot-total", qty ? (qty * price).toFixed(2) : "");
    } else {
      const shown = readNumber("ot-total");
      if (!shown || ticket.type === "MARKET") ticket.wantedTotal = shown;
      const fit = fitTotal(ticket.wantedTotal, price, qtyStep());
      writeField("ot-qty", fit.quantity);
      if (ticket.type !== "MARKET" && !ticket.typingTotal && fit.total) writeField("ot-total", fit.total);
    }
  }
  recompute();
}

// passo da barra de %: as quantidades possíveis no par; a compra a mercado vai pelo total, sem passo de quantidade
function currentSliderStep() {
  const { ctx, filters } = ticket;
  const buy = ticket.side === "BUY";
  if (!ctx || !filters || (buy && ticket.type === "MARKET")) return 1;
  const free = ctx.balances[buy ? ctx.quoteAsset : ctx.baseAsset]?.free || 0;
  const price = calcPrice();
  return buy && !(price > 0) ? 1 : sliderStep(free, buy ? price : 1, qtyStep());
}

// saldo disponível do lado escolhido, o máximo que ele compra/vende e a posição da barra de %
function renderAvailable() {
  const { ctx, filters } = ticket;
  const buy = ticket.side === "BUY";
  const slider = $("ot-slider");
  const ready = Boolean(ctx && filters);
  slider.disabled = !ready;
  $("ot-max-label").textContent = buy ? "Compra máx." : "Venda máx.";
  let percent = 0;
  if (ready) {
    const free = ctx.balances[buy ? ctx.quoteAsset : ctx.baseAsset]?.free || 0;
    const price = calcPrice();
    $("ot-avail").textContent = buy ? `${fmtUsdt(free)} ${ctx.quoteAsset}` : `${formatQty(free)} ${ctx.baseAsset}`;
    $("ot-max").textContent = !(price > 0)
      ? "--"
      : buy
        ? `${formatQty(Number(floorToStep(free / price, qtyStep())))} ${ctx.baseAsset}`
        : `${fmtUsdt(free * price)} ${ctx.quoteAsset}`;
    // o que a ordem usa de verdade: na compra com preço, quantidade × preço (a mercado, o total vai exato)
    const used = !buy ? readNumber("ot-qty") : ticket.type === "MARKET" ? readNumber("ot-total") : readNumber("ot-qty") * price;
    percent = balancePercent(used, free);
  } else {
    $("ot-avail").textContent = "--";
    $("ot-max").textContent = "--";
  }
  const step = currentSliderStep();
  slider.step = String(step); // antes do valor: o navegador encaixa o valor no passo
  // durante o arraste a barra fica onde a pessoa pôs
  if (ticket.applyingPct == null) slider.value = String(step === 1 ? Math.round(percent) : percent);
  renderSlider(Number(slider.value), Math.round(percent));
}

// desenho da barra: parte preenchida, losangos já passados e o balão com a % real (`shown`) que a ordem usa
function renderSlider(value, shown) {
  const box = $("ot-slider-box");
  box.style.setProperty("--pct", value);
  $("ot-slider-tip").textContent = `${shown}%`;
  box.querySelectorAll("[data-mark]").forEach((m) => m.classList.toggle("is-passed", Number(m.dataset.mark) <= value));
  // o atalho embaixo do marcador sai da frente, senão não daria para arrastá-lo
  box.querySelectorAll("[data-pct]").forEach((b) => (b.hidden = Math.abs(Number(b.dataset.pct) * 100 - value) <= 3));
}

function applyPct(pct) {
  if (!ticket.ctx || !ticket.filters) return;
  ticket.applyingPct = pct;
  $("ot-slider").value = String(pct * 100);
  fillFromBalance(pct);
  ticket.applyingPct = null;
}

// barra arrastada (ou setas do teclado): com passo do par, a posição já é um nº inteiro de passos de quantidade
function applySlider(percent) {
  const step = currentSliderStep();
  if (step === 1 || !(percent > 0)) return applyPct(percent / 100);
  const quantity = sliderQuantity(percent, step, qtyStep());
  ticket.applyingPct = percent / 100;
  ticket.typingTotal = false;
  writeField("ot-qty", quantity);
  if (ticket.side === "BUY") {
    // manda o total, como nos atalhos: mudando o preço, a ordem continua usando o mesmo valor em USDT
    ticket.wantedTotal = Number(quantity) * calcPrice();
    writeField("ot-total", ticket.wantedTotal.toFixed(2));
    ticket.lastEdited = "total";
  } else ticket.lastEdited = "qty";
  syncLinked();
  ticket.applyingPct = null;
}

// atalhos de 25/50/75/100%: aplica e já leva o marcador à % real
function applyPctShortcut(pct) {
  applyPct(pct);
  renderAvailable();
}

function fillFromBalance(pct) {
  const ctx = ticket.ctx;
  if (!(pct > 0)) {
    $("ot-qty").value = "";
    $("ot-total").value = "";
    recompute();
    return;
  }
  const price = calcPrice();
  if (ticket.side === "BUY") {
    const free = ctx.balances[ctx.quoteAsset]?.free || 0;
    writeField("ot-total", (Math.floor(free * pct * 100) / 100).toFixed(2));
    ticket.wantedTotal = readNumber("ot-total");
    ticket.typingTotal = false;
    ticket.lastEdited = "total";
  } else {
    const free = ctx.balances[ctx.baseAsset]?.free || 0;
    writeField("ot-qty", floorToStep(free * pct, qtyStep()));
    ticket.lastEdited = "qty";
  }
  if (price > 0) syncLinked();
  else recompute();
}

function currentInput() {
  const { type } = ticket;
  // compra a mercado: SEMPRE pelo Total em USDT (o server recusa por quantidade); venda a mercado: pelo último editado
  const byTotal = type === "MARKET" && (ticket.side === "BUY" || ticket.lastEdited === "total");
  return {
    side: ticket.side,
    type,
    price: readText("ot-price-input"),
    stopPrice: readText("ot-stop"),
    quantity: byTotal ? null : readText("ot-qty"),
    quoteQty: byTotal ? readText("ot-total") : null,
    bracket: $("ot-tpsl").checked ? { takeProfit: readTrigger("ot-tp"), stopLoss: readTrigger("ot-sl") } : null,
  };
}

// disparo do TP/SL: vazio = não pedido (null); texto ilegível = NaN, que a validação recusa (nunca vira "sem stop")
const readTrigger = (id) => ($(id).value.trim() ? readText(id) ?? NaN : null);

// caixa TP/SL: desmarca e trava quando não vale (venda, mercado, stop-limite, par sem suporte), dizendo o motivo
function renderBracket() {
  const box = $("ot-tpsl");
  // sem os dados do par (erro ou carregando) só trava: não desmarca o que a pessoa escolheu
  const blocked = ticket.ctx ? bracketBlocked({ side: ticket.side, type: ticket.type }, ticket.ctx.bracketSupport) : null;
  if (blocked) box.checked = false;
  box.disabled = !ticket.ctx || Boolean(blocked);
  $("ot-tpsl-hint").textContent = blocked ? `(${blocked})` : "";
  $("ot-tpsl-fields").hidden = !box.checked;
  cancelHiddenPick();
}

// taxa pelas taxas da conta no par; sem valor digitado, mostra só a porcentagem
function renderFee(input = null, notional = 0) {
  const { ctx } = ticket;
  const el = $("ot-fee");
  const row = $("ot-fee-row");
  row.title = "";
  el.textContent = "--";
  if (!ctx || !input) return;
  try {
    const fee = estimateFee(input, ctx, notional);
    if (!fee) throw new Error(ctx.commissionError || "o server não mandou as taxas; reinicie-o (pode estar numa versão antiga)");
    const pct = `${(fee.rate * 100).toLocaleString("pt-BR", { maximumFractionDigits: 4 })}% ${fee.role}`;
    el.textContent = fee.value > 0 ? `≈ ${fee.value.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 4 })} USDT (${pct})` : pct;
    row.title = `Só desta ordem, descontada em ${fee.paidIn}. Maker: a ordem espera no livro; taker: executa na hora.${input.bracket ? " A venda do TP/SL paga a taxa dela (taker) quando executar." : ""}`;
  } catch (err) {
    el.textContent = "indisponível";
    row.title = `Não foi possível estimar a taxa: ${err.message}`;
  }
}

// recalcula a validação; qualquer mudança nos campos fecha a confirmação (ela vale para a ordem que mostrava)
function recompute() {
  closeConfirm();
  const ctx = ticket.ctx;
  renderSendButton();
  renderAvailable();
  renderBracket();
  renderPreview();
  if (!ctx || !ticket.filters) {
    renderFee();
    ticket.result = null;
    renderButtons();
    return;
  }
  const input = currentInput();
  const touched = Number(input.quantity) || Number(input.quoteQty);
  const r = validateTicket(input);
  ticket.result = r;
  renderFee(input, r.notional);
  renderButtons();
  showMessages(touched ? r.errors.map((text) => ({ kind: "error", text })) : []);
}

// valida os campos com os dados do par que a boleta tem agora
function validateTicket(input) {
  const { ctx } = ticket;
  const r = validateOrder(input, ticket.filters, {
    refPrice: ctx.price,
    bestBid: ctx.bestBid,
    bestAsk: ctx.bestAsk,
    baseFree: ctx.balances[ctx.baseAsset]?.free ?? 0,
    quoteFree: ctx.balances[ctx.quoteAsset]?.free ?? 0,
    maxNotional: ctx.maxOrderUsdt,
  });
  // os dois juntos exigem também OCO no par
  if (input.bracket?.takeProfit != null && input.bracket?.stopLoss != null && !ctx.bracketSupport?.both) {
    r.errors.push("Este par não aceita TP e SL juntos: use só um deles.");
    r.order = null;
  }
  return r;
}

// botões Validar/Enviar: só com ordem válida e nada em andamento (evita clique duplo)
function renderButtons() {
  // par sem permissão ou fora de negociação: bloqueado já na boleta (o server também recusa)
  const ok = Boolean(ticket.result?.order) && !ticket.sending && pairTradable(ticket.ctx);
  $("ot-validate").disabled = !ok;
  $("ot-send").disabled = !ok;
  $("ot-confirm-yes").disabled = ticket.sending;
}

function renderSendButton() {
  const base = ticket.ctx?.baseAsset || ticket.asset || "";
  const buy = ticket.side === "BUY";
  for (const id of ["ot-send", "ot-confirm-yes"]) {
    const btn = $(id);
    btn.classList.toggle("buy", buy);
    btn.classList.toggle("sell", !buy);
  }
  $("ot-send").textContent = `${buy ? "Comprar" : "Vender"} ${base}`.trim();
}

async function sendTestOrder() {
  const r = ticket.result;
  if (!r?.order || !ticket.ctx || ticket.sending) return;
  ticket.sending = true;
  renderButtons();
  showResult([{ kind: "info", text: "Enviando a ordem de teste à Binance..." }]);
  try {
    const res = await postTestOrder({ symbol: ticket.ctx.symbol, ...r.order }, tradingToken());
    const c = res.commission?.standardCommissionForOrder;
    const feePct = (x) => `${(Number(x) * 100).toLocaleString("pt-BR", { maximumFractionDigits: 4 })}%`;
    const fee = c ? ` Taxa padrão: maker ${feePct(c.maker)}, taker ${feePct(c.taker)}.` : "";
    showResult([
      { kind: "ok", text: `A Binance aceitou a ordem de teste (nada foi enviado ao livro).${fee}` },
      ...(res.entryOnly ? [{ kind: "warning", text: "A Binance não tem teste para TP/SL: ela só testou a compra; o TP/SL foi conferido pelo app." }] : []),
    ]);
  } catch (err) {
    showResult([{ kind: "error", text: err.message }]);
    if (err.status === 403) refreshTradingStatus();
  } finally {
    ticket.sending = false;
    renderButtons();
    actionFinished();
  }
}

// ---- Envio de verdade: confirmação → POST /trading/order ----

function openConfirm() {
  const r = ticket.result;
  if (!r?.order || !ticket.ctx || ticket.sending || unavailable()) return;
  $("ot-confirm-yes").textContent = ticket.side === "BUY" ? "Confirmar compra" : "Confirmar venda";
  ticket.pending = { symbol: ticket.ctx.symbol, ...r.order }; // a ordem exatamente como está no resumo (#ot-summary e #ot-summary-en)
  const details = { notional: r.notional, base: ticket.ctx.baseAsset, quoteFree: ticket.ctx.balances[ticket.ctx.quoteAsset]?.free || 0 };
  $("ot-summary").textContent = describeOrder(r.order, details);
  $("ot-summary-en").textContent = describeOrder(r.order, details, "en-US");
  renderConfirmWarnings();
  ticket.confirmOpenedAt = Date.now();
  $("ot-confirm").hidden = false;
  refreshConfirmPrice(ticket.pending);
  // foco em "Voltar": um Enter repetido/segurado (o mesmo que abriu a confirmação) nunca confirma a ordem
  $("ot-confirm-no").focus();
}

// Avisos da confirmação com o preço que a boleta tem agora; failed = o preço atual não pôde ser relido
function renderConfirmWarnings(failed = false) {
  const r = validateTicket(currentInput()); // os campos são os da ordem mostrada: mudá-los fecha a confirmação
  $("ot-confirm-warnings").replaceChildren(...r.warnings.map((text) => li("warning", text)));
  const alerts = [...r.errors, worsePrice(ticket.pending, ticket.ctx), failed && "Não foi possível atualizar o preço atual: a comparação pode estar velha."];
  $("ot-confirm-price").replaceChildren(...alerts.filter(Boolean).map((text) => li("error", text)));
}

// O preço da boleta é o de quando ela carregou: com a confirmação aberta, relê o preço e as ofertas na abertura e a cada
// CONFIRM_PRICE_MS. Só os avisos mudam, nunca a ordem mostrada
const CONFIRM_PRICE_MS = 5000;
async function refreshConfirmPrice(pending) {
  const current = () => ticket.pending === pending && !ticket.sending && isTradingEnabled();
  while (current()) {
    let failed = false;
    try {
      const { symbol, price, bestBid, bestAsk } = await fetchTradingTicket(pending.symbol.slice(0, -"USDT".length), tradingToken());
      if (!current() || !ticket.ctx) return;
      if (symbol !== pending.symbol || !(price > 0)) throw new Error("resposta de outro par ou sem preço");
      Object.assign(ticket.ctx, { price, bestBid, bestAsk });
    } catch {
      failed = true;
    }
    if (!current() || !ticket.ctx) return;
    renderConfirmWarnings(failed);
    await new Promise((resolve) => setTimeout(resolve, CONFIRM_PRICE_MS));
  }
}

function closeConfirm() {
  const box = $("ot-confirm");
  if (box) box.hidden = true;
  ticket.pending = null;
  if (refreshAfterConfirm) {
    refreshAfterConfirm = false;
    scheduleRefresh(); // eventos chegaram enquanto a confirmação estava aberta
  }
}

// cliques em "Confirmar" logo depois de a confirmação abrir são ignorados (clique duplo / Enter repetido)
const CONFIRM_GUARD_MS = 500;

async function sendOrder() {
  const order = ticket.pending;
  if (!order || ticket.sending || unavailable()) return;
  if (Date.now() - (ticket.confirmOpenedAt || 0) < CONFIRM_GUARD_MS) return;
  ticket.sending = true;
  renderButtons();
  let clientOrderId = null;
  try {
    clientOrderId = newClientOrderId(); // novo a cada confirmação
    showResult([{ kind: "info", text: "Enviando a ordem à Binance..." }]);
    const res = await postOrder({ ...order, clientOrderId }, tradingToken());
    closeConfirm();
    const messages = describeOrderResult(res, order.symbol.slice(0, -"USDT".length)); // o par da ORDEM, não o da boleta agora
    showResult(withoutRedundantOk(messages, tradingStatus().userStream));
    if (messages[0].kind === "error") return; // resposta estranha: não limpa nada, a pessoa confere
    // a ordem foi feita: limpa quantidade/total (evita reenviar a mesma sem querer) e atualiza saldos
    $("ot-qty").value = "";
    $("ot-total").value = "";
    ticket.priceChosen = false;
    ticket.triggerChosen = false;
    renderPreview(); // a ordem já existe: a prévia sai
    // e a linha da ordem entra no lugar dela, se o gráfico mostra a conta negociada (testnet ou Acumulação: não)
    if (res.env === "real" && viewAccount() === "trade") showPlacedOrder(res.order);
    renderAvailable(); // barra de % volta a zero
    renderFee(currentInput());
    ticket.sending = false;
    await loadTicket({ silent: true });
  } catch (err) {
    closeConfirm();
    const items = [{ kind: "error", text: err.message }];
    if (err.kind === "unknown" && clientOrderId) {
      items.push({ kind: "warning", text: `Identificador da ordem: ${clientOrderId}. Não envie de novo antes de conferir as ordens abertas.` });
    }
    showResult(items);
    if (err.status === 403) refreshTradingStatus();
    refreshAfterAction = true; // saldos/boleta podem ter mudado (ex.: resultado desconhecido): relê ao terminar
  } finally {
    ticket.sending = false;
    renderButtons();
    loadOpenOrders(); // a lista (e o aviso de ordem travada) sempre reflete o que aconteceu
    actionFinished();
  }
}

// ---- Ordens abertas da conta de negociação no par e cancelamento ----

// Tira a lista da tela (troca de par, modo desligado): descarta respostas em andamento
function clearOrdersList() {
  ticket.ordersReq++;
  ticket.orders = [];
  ticket.ordersSymbol = null;
  ticket.ordersState = "loading";
  renderOrders();
  showOrdersResult([]);
}

async function loadOpenOrders() {
  if (!isTradingEnabled() || unavailable()) return;
  const id = ++ticket.ordersReq;
  const asset = ticket.asset || DEFAULT_ASSET;
  try {
    const r = await fetchTradingOpenOrders(asset, tradingToken());
    if (id !== ticket.ordersReq) return;
    if (!Array.isArray(r?.orders) || r.symbol !== `${asset}USDT`) throw new Error("Resposta do server sem a lista de ordens do par pedido.");
    ticket.orders = r.orders;
    ticket.ordersSymbol = r.symbol;
    ticket.ordersState = "loaded";
    renderOrders();
    renderUnresolved(r.unresolved);
  } catch (err) {
    if (id !== ticket.ordersReq) return;
    ticket.orders = [];
    ticket.ordersSymbol = null;
    ticket.ordersState = "error";
    renderOrders();
    showOrdersResult([{ kind: "error", text: `Não foi possível carregar as ordens abertas: ${err.message}` }]);
    if (err.status === 403) refreshTradingStatus();
  }
}

// Ícone de cada coluna ordenável: ▼ decrescente, ▲ crescente, ⇅ inativa
function renderOrdersSort() {
  const { key, dir } = ticket.ordersSort;
  document.querySelectorAll("#ot-orders-columns th[data-sort]").forEach((th) => {
    const active = th.dataset.sort === key;
    th.classList.toggle("is-sorted", active);
    th.setAttribute("aria-sort", !active ? "none" : dir === "asc" ? "ascending" : "descending");
    th.querySelector(".ot-sort-icon").textContent = !active ? "⇅" : dir === "asc" ? "▲" : "▼";
  });
}

function renderOrders() {
  const asset = ticket.ordersSymbol ? ticket.ordersSymbol.slice(0, -"USDT".length) : ticket.asset || DEFAULT_ASSET;
  const env = ENV_BADGES[tradingStatus().env] || tradingStatus().env || "";
  const n = ticket.orders.length;
  const loading = ticket.ordersState === "loading";
  $("ot-orders-title").textContent = `Ordens abertas · ${asset}/USDT · ${env}${n ? ` (${n})` : ""}${loading ? " (carregando…)" : ""}`;
  $("ot-cancel-all").hidden = n === 0;
  disarm($("ot-cancel-all"));
  const body = $("ot-orders-body");
  $("ot-orders-columns").hidden = n === 0;
  renderOrdersSort();
  if (!n) {
    const tr = document.createElement("tr");
    const td = document.createElement("td");
    td.colSpan = 8;
    td.className = "ot-orders-empty";
    td.textContent =
      ticket.ordersState === "loaded"
        ? "Nenhuma ordem aberta neste par."
        : ticket.ordersState === "error"
          ? "Lista indisponível (veja o erro abaixo). Use ↻."
          : "Carregando as ordens abertas…";
    tr.append(td);
    body.replaceChildren(tr);
    return;
  }
  body.replaceChildren(
    ...sortOpenOrders(ticket.orders, ticket.ordersSort).map((o) => {
      const d = describeOpenOrder(o, asset);
      const tr = document.createElement("tr");
      const cells = [
        [d.side, `ot-side-${d.sideClass}`],
        [d.type],
        [[d.price, d.stop].filter(Boolean).join(" · ")],
        [d.qty],
        [d.total],
        [d.origin, "ot-muted"],
        [d.updated, "ot-muted"],
      ];
      for (const [text, cls] of cells) {
        const td = document.createElement("td");
        td.textContent = text;
        if (cls) td.className = cls;
        tr.append(td);
      }
      const td = document.createElement("td");
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "ghost ot-cancel";
      btn.dataset.orderId = o.orderId;
      btn.dataset.symbol = o.symbol;
      btn.textContent = "Cancelar";
      if (o.inList) {
        btn.dataset.inList = "1";
        btn.title = "Esta ordem faz parte de um conjunto (compra com TP/SL, ou OCO): cancelar uma cancela todas.";
      }
      btn.disabled = ticket.cancelling;
      td.append(btn);
      tr.append(td);
      return tr;
    })
  );
}

function renderUnresolved(u) {
  const el = $("ot-unresolved");
  el.hidden = !u;
  ticket.unresolvedId = u?.clientOrderId ?? null;
  $("ot-unresolved-text").textContent = u ? `${describeUnresolved(u)} ${describeUnresolvedAction(u)}` : "";
  disarm($("ot-unresolved-ack"));
}

// "Já conferi" (dois cliques): libera novas ordens para a ordem travada que está no aviso
async function acknowledgeUnresolved() {
  const id = ticket.unresolvedId;
  if (!id) return;
  try {
    await ackUnresolvedOrder(id, tradingToken());
    renderUnresolved(null);
    showOrdersResult([{ kind: "ok", text: `Ordem ${id} conferida: novas ordens liberadas.` }]);
  } catch (err) {
    showOrdersResult([{ kind: "error", text: err.message }]);
    if (err.status === 403) refreshTradingStatus();
  } finally {
    loadOpenOrders();
  }
}

// Dois cliques: o primeiro "arma" o botão (texto de confirmação), o segundo executa; desarma sozinho depois de ARM_MS
function armThen(btn, action) {
  if (ticket.cancelling || btn.disabled) return;
  if (btn.dataset.armed === "1") {
    disarm(btn);
    action();
    return;
  }
  btn.dataset.armed = "1";
  btn.dataset.label = btn.textContent;
  btn.textContent = btn.id === "ot-cancel-all" ? `Confirmar: cancelar ${ticket.orders.length}?` : btn.dataset.inList ? "Cancelar o conjunto?" : "Confirmar?";
  btn.classList.add("is-armed");
  btn._disarmTimer = setTimeout(() => disarm(btn), ARM_MS);
}

function disarm(btn) {
  if (!btn || btn.dataset.armed !== "1") return;
  clearTimeout(btn._disarmTimer);
  btn.dataset.armed = "";
  btn.textContent = btn.dataset.label || btn.textContent;
  btn.classList.remove("is-armed");
}

function setCancelling(on) {
  ticket.cancelling = on;
  document.querySelectorAll("#order-ticket .ot-cancel, #ot-cancel-all").forEach((b) => (b.disabled = on));
  if (!on) actionFinished();
}

async function cancelOne(symbol, orderId) {
  if (ticket.cancelling) return;
  setCancelling(true);
  showOrdersResult([{ kind: "info", text: `Cancelando a ordem ${orderId}...` }]);
  try {
    const r = await cancelTradingOrder({ symbol, orderId }, tradingToken());
    if (r?.ok !== true || String(r?.order?.orderId) !== String(orderId)) throw new Error("Resposta do server não confere com a ordem pedida: confira a lista.");
    const messages = [
      { kind: "ok", text: `Ordem ${orderId} cancelada.` },
      ...(r.reconciled ? [{ kind: "warning", text: "A Binance não respondeu de primeira; o cancelamento foi confirmado na consulta seguinte." }] : []),
    ];
    showOrdersResult(withoutRedundantOk(messages, tradingStatus().userStream));
  } catch (err) {
    showOrdersResult([{ kind: "error", text: err.message }]);
    if (err.status === 403) refreshTradingStatus();
  } finally {
    setCancelling(false);
    await loadOpenOrders();
    loadTicket({ silent: true }); // saldo bloqueado volta a ficar disponível
  }
}

async function cancelAll() {
  if (ticket.cancelling) return;
  let asset;
  let expectedOrderIds;
  try {
    asset = cancelAllTarget({ symbol: ticket.ordersSymbol, orders: ticket.orders }); // o par da lista NA TELA
    // o server confere que as abertas são exatamente estas (lista mudou = recusa sem cancelar)
    expectedOrderIds = ticket.orders.map((o) => String(o.orderId));
  } catch (err) {
    showOrdersResult([{ kind: "error", text: err.message }]);
    return;
  }
  setCancelling(true);
  showOrdersResult([{ kind: "info", text: `Cancelando todas as ordens abertas de ${asset}/USDT...` }]);
  try {
    const r = await cancelAllTradingOrders(asset, expectedOrderIds, tradingToken());
    if (r?.ok !== true) throw new Error("Resposta do server sem confirmação: confira a lista.");
    const messages = [
      { kind: "ok", text: r.canceled == null ? "Todas as ordens do par foram canceladas (confirmado na consulta)." : `${r.canceled} ordem(ns) cancelada(s).` },
    ];
    showOrdersResult(withoutRedundantOk(messages, tradingStatus().userStream));
  } catch (err) {
    showOrdersResult([{ kind: "error", text: err.message }]);
    if (err.status === 403) refreshTradingStatus();
  } finally {
    setCancelling(false);
    await loadOpenOrders();
    loadTicket({ silent: true });
  }
}

function showOrdersResult(items) {
  $("ot-orders-result")?.replaceChildren(...items.map(({ kind, text }) => li(kind, text)));
}

function toggleCollapsed() {
  const root = $("order-ticket");
  const collapsed = root.classList.toggle("is-collapsed");
  if (collapsed) cancelChartPricePick();
  setOrderBookCollapsed(collapsed);
  renderPreview();
  const btn = $("ot-collapse");
  btn.textContent = collapsed ? "▴" : "▾";
  btn.title = collapsed ? "Abrir a boleta" : "Recolher a boleta";
  btn.setAttribute("aria-expanded", String(!collapsed));
}

// mensagens com textContent (o texto pode vir da Binance)
function li(kind, text) {
  const el = document.createElement("li");
  el.className = `is-${kind}`;
  el.textContent = text;
  return el;
}

// validação dos campos (refeita a cada digitação)
function showMessages(items) {
  // com o aviso da conta no lugar da boleta, ele também mostra o erro ao carregar o par (o livro depende disso)
  $(unavailable() ? "ot-unavailable-messages" : "ot-messages")?.replaceChildren(...items.map(({ kind, text }) => li(kind, text)));
}

// resultado do último teste/envio (fica até a próxima ação)
function showResult(items) {
  $("ot-result")?.replaceChildren(...items.map(({ kind, text }) => li(kind, text)));
}
