// Boleta de compra e venda (só no modo Negociável): barra fixa embaixo da tela.
// Acompanha a moeda aberta no gráfico de preço, busca no server os filtros, o preço e os saldos do
// ambiente de negociação (hoje a testnet), arredonda/valida com orderFilters.js, testa ("Validar", ordem de
// teste: nada vai para o livro) e ENVIA a ordem depois de uma confirmação. Plano: docs/backlog/negociacao-spot.md.
// Segurança: um clientOrderId novo a cada confirmação, botões travados durante o envio, nada de reenvio
// automático; com resultado desconhecido, o server consulta a ordem antes de responder.
import { on, CHART_ASSET_CHANGED, TRADING_MODE_CHANGED } from "../../core/events.js";
import { isTradingEnabled, refreshTradingStatus, tradingStatus, tradingToken } from "../../core/trading.js";
import { fetchTradingTicket, postOrder, postTestOrder } from "../../api/binance.js";
import { formatPrice, formatQty } from "../../core/format.js";
import { getChartAsset } from "../price-chart/PriceChartPanel.js";
import { floorToStep, parseFilters, validateOrder } from "./orderFilters.js";

const DEFAULT_ASSET = "BTC";
const ENV_BADGES = { testnet: "TESTNET", real: "CONTA REAL" };

const $ = (id) => document.getElementById(id);

// valor em USDT com 2 casas (pt-BR)
const fmtUsdt = (v) => Number(v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const ticket = {
  asset: null,
  ctx: null, // resposta de /trading/ticket/:asset
  filters: null,
  side: "BUY",
  lastEdited: "qty", // "qty" | "total": qual dos dois campos manda no outro
  reqId: 0,
  result: null, // último validateOrder
  pending: null, // ordem mostrada na confirmação
  sending: false, // ordem (ou teste) em andamento: trava os botões
};

const STATUS_LABELS = {
  NEW: "aberta no livro",
  PARTIALLY_FILLED: "parcialmente executada",
  FILLED: "executada",
  CANCELED: "cancelada",
  PENDING_CANCEL: "cancelando",
  REJECTED: "rejeitada",
  EXPIRED: "expirou sem executar",
  EXPIRED_IN_MATCH: "expirou (prevenção de autonegociação)",
};

// identificador da ordem: "app-" + 16 caracteres aleatórios (o server só aceita esse formato)
function newClientOrderId() {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return `app-${btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}`;
}

// aceita vírgula decimal ("0,5") e ignora espaços
const readNumber = (id) => {
  const v = String($(id)?.value ?? "").trim().replace(/\s/g, "").replace(",", ".");
  const n = Number(v);
  return v !== "" && Number.isFinite(n) ? n : null;
};

export function initOrderTicket() {
  const root = $("order-ticket");
  if (!root) return;

  on(TRADING_MODE_CHANGED, onStatus);
  on(CHART_ASSET_CHANGED, (asset) => {
    if (asset === ticket.asset) return;
    ticket.asset = asset;
    if (isTradingEnabled()) loadTicket({ resetPrice: true });
  });

  root.querySelectorAll(".ot-side").forEach((btn) => btn.addEventListener("click", () => setSide(btn.dataset.side)));
  $("ot-type").addEventListener("change", () => {
    renderTypeFields();
    recompute();
  });
  $("ot-price-input").addEventListener("input", () => syncLinked());
  $("ot-stop").addEventListener("input", recompute);
  $("ot-qty").addEventListener("input", () => {
    ticket.lastEdited = "qty";
    syncLinked();
  });
  $("ot-total").addEventListener("input", () => {
    ticket.lastEdited = "total";
    syncLinked();
  });
  root.querySelectorAll("[data-pct]").forEach((btn) => btn.addEventListener("click", () => applyPct(Number(btn.dataset.pct))));
  $("ot-refresh").addEventListener("click", () => loadTicket());
  $("ot-collapse").addEventListener("click", toggleCollapsed);
  $("ot-validate").addEventListener("click", sendTestOrder);
  $("ot-form").addEventListener("submit", (e) => {
    e.preventDefault();
    openConfirm();
  });
  $("ot-confirm-yes").addEventListener("click", sendOrder);
  $("ot-confirm-no").addEventListener("click", closeConfirm);

  renderTypeFields();
  onStatus(tradingStatus());
}

function onStatus(status) {
  const root = $("order-ticket");
  const enabled = Boolean(status.enabled);
  const wasHidden = root.hidden;
  root.hidden = !enabled;
  $("ot-env").textContent = ENV_BADGES[status.env] || String(status.env || "").toUpperCase();
  if (!enabled) {
    closeConfirm();
    ticket.ctx = null;
    ticket.reqId++; // descarta respostas em andamento
    return;
  }
  if (wasHidden) {
    ticket.asset = getChartAsset() || ticket.asset || DEFAULT_ASSET;
    loadTicket({ resetPrice: true });
  }
}

async function loadTicket({ resetPrice = false, silent = false } = {}) {
  const id = ++ticket.reqId;
  const asset = ticket.asset || DEFAULT_ASSET;
  $("ot-symbol").textContent = `${asset} / USDT`;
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
    if (resetPrice || !readNumber("ot-price-input")) setPriceToMarket();
    showMessages([]);
    syncLinked();
  } catch (err) {
    if (id !== ticket.reqId) return;
    ticket.ctx = null;
    ticket.result = null;
    renderHead();
    closeConfirm();
    $("ot-validate").disabled = true;
    $("ot-send").disabled = true;
    $("ot-summary").textContent = "";
    showMessages([{ kind: "error", text: err.message }]);
    if (err.status === 403) refreshTradingStatus(); // server reiniciou (voltou a Somente leitura) ou sessão nova
  }
}

function renderHead() {
  const ctx = ticket.ctx;
  $("ot-price").textContent = ctx ? `${formatPrice(ctx.price)} USDT` : "--";
  if (!ctx) {
    $("ot-balances").textContent = "";
    $("ot-book").textContent = "";
    return;
  }
  $("ot-book").textContent = ctx.bestBid && ctx.bestAsk ? `livro ${formatPrice(ctx.bestBid)} / ${formatPrice(ctx.bestAsk)}` : "";
  const base = ctx.balances[ctx.baseAsset] || { free: 0 };
  const quote = ctx.balances[ctx.quoteAsset] || { free: 0 };
  $("ot-symbol").textContent = `${ctx.baseAsset} / ${ctx.quoteAsset}`;
  $("ot-balances").textContent = `Disponível: ${formatQty(base.free)} ${ctx.baseAsset} · ${fmtUsdt(quote.free)} ${ctx.quoteAsset}`;
  $("ot-qty-label").textContent = `Quantidade (${ctx.baseAsset})`;
  if (ctx.status !== "TRADING") showMessages([{ kind: "warning", text: `O par está com status ${ctx.status} no ambiente de negociação.` }]);
}

function setPriceToMarket() {
  if (!ticket.ctx || !ticket.filters) return;
  $("ot-price-input").value = floorToStep(ticket.ctx.price, ticket.filters.tickSize);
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

function renderTypeFields() {
  const type = $("ot-type").value;
  $("ot-price-field").hidden = type === "MARKET";
  $("ot-stop-field").hidden = type !== "STOP_LOSS_LIMIT";
}

// preço de referência para converter quantidade ⇄ total: o preço digitado (ordens com preço) ou o último preço
// (o preço digitado já arredondado ao passo do par, como será enviado)
function calcPrice() {
  if ($("ot-type").value === "MARKET") return ticket.ctx?.price || 0;
  const p = readNumber("ot-price-input");
  return p && ticket.filters ? Number(floorToStep(p, ticket.filters.tickSize)) : p || 0;
}

// quantidade e total andam juntos: quem foi editado por último manda no outro
function syncLinked() {
  const price = calcPrice();
  if (ticket.filters && price > 0) {
    if (ticket.lastEdited === "qty") {
      const qty = Number(floorToStep(readNumber("ot-qty") || 0, ticket.filters.stepSize));
      $("ot-total").value = qty ? (qty * price).toFixed(2) : "";
    } else {
      const total = readNumber("ot-total");
      $("ot-qty").value = total ? floorToStep(total / price, ticket.filters.stepSize) : "";
    }
  }
  recompute();
}

function applyPct(pct) {
  const ctx = ticket.ctx;
  if (!ctx || !ticket.filters) return;
  const price = calcPrice();
  if (ticket.side === "BUY") {
    const free = ctx.balances[ctx.quoteAsset]?.free || 0;
    $("ot-total").value = (Math.floor(free * pct * 100) / 100).toFixed(2);
    ticket.lastEdited = "total";
  } else {
    const free = ctx.balances[ctx.baseAsset]?.free || 0;
    $("ot-qty").value = floorToStep(free * pct, ticket.filters.stepSize);
    ticket.lastEdited = "qty";
  }
  if (price > 0) syncLinked();
  else recompute();
}

function currentInput() {
  const type = $("ot-type").value;
  const byTotal = type === "MARKET" && ticket.lastEdited === "total";
  return {
    side: ticket.side,
    type,
    price: readNumber("ot-price-input"),
    stopPrice: readNumber("ot-stop"),
    quantity: byTotal ? null : readNumber("ot-qty"),
    quoteQty: byTotal ? readNumber("ot-total") : null,
  };
}

// recalcula a validação; qualquer mudança nos campos fecha a confirmação (ela vale para a ordem que mostrava)
function recompute() {
  closeConfirm();
  const ctx = ticket.ctx;
  renderSendButton();
  if (!ctx || !ticket.filters) {
    ticket.result = null;
    renderButtons();
    return;
  }
  const input = currentInput();
  const touched = input.quantity || input.quoteQty;
  const r = validateOrder(input, ticket.filters, {
    refPrice: ctx.price,
    bestBid: ctx.bestBid,
    bestAsk: ctx.bestAsk,
    baseFree: ctx.balances[ctx.baseAsset]?.free ?? 0,
    quoteFree: ctx.balances[ctx.quoteAsset]?.free ?? 0,
  });
  ticket.result = r;
  renderButtons();
  $("ot-summary").textContent = touched ? summaryText(input, r) : "";
  showMessages(
    touched
      ? [...r.errors.map((text) => ({ kind: "error", text })), ...r.warnings.map((text) => ({ kind: "warning", text }))]
      : []
  );
}

const TYPE_LABELS = { LIMIT: "limite", MARKET: "a mercado", STOP_LOSS_LIMIT: "stop-limite", LIMIT_MAKER: "limite (só maker)" };

function summaryText(input, r) {
  const ctx = ticket.ctx;
  const verb = input.side === "BUY" ? "Comprar" : "Vender";
  const o = r.order;
  const qty = o?.quantity ? `${formatQty(o.quantity)} ${ctx.baseAsset}` : o?.quoteOrderQty ? `${fmtUsdt(o.quoteOrderQty)} USDT em ${ctx.baseAsset}` : "--";
  const at = input.type === "MARKET" ? "a mercado" : `a ${formatPrice(o?.price ?? input.price)} USDT (${TYPE_LABELS[input.type]})`;
  const stop = o?.stopPrice ? `, disparo em ${formatPrice(o.stopPrice)}` : "";
  const total = r.notional > 0 ? ` ≈ ${fmtUsdt(r.notional)} USDT` : "";
  const quoteFree = ctx.balances[ctx.quoteAsset]?.free || 0;
  const share = input.side === "BUY" && quoteFree > 0 && r.notional > 0 ? ` (${((r.notional / quoteFree) * 100).toFixed(1).replace(".", ",")}% do saldo em USDT)` : "";
  return `${verb} ${qty} ${at}${stop}${total}${share}`;
}

// botões Validar/Enviar: só com ordem válida e nada em andamento (evita clique duplo)
function renderButtons() {
  const ok = Boolean(ticket.result?.order) && !ticket.sending;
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
    showResult([{ kind: "ok", text: `A Binance aceitou a ordem de teste (nada foi enviado ao livro).${fee}` }]);
  } catch (err) {
    showResult([{ kind: "error", text: err.message }]);
    if (err.status === 403) refreshTradingStatus();
  } finally {
    ticket.sending = false;
    renderButtons();
  }
}

// ---- Envio de verdade: confirmação → POST /trading/order ----

function openConfirm() {
  const r = ticket.result;
  if (!r?.order || !ticket.ctx || ticket.sending) return;
  const env = ENV_BADGES[tradingStatus().env] || tradingStatus().env;
  $("ot-confirm-title").textContent = `Confirmar no ambiente ${env}: ${summaryText(currentInput(), r)}?`;
  const ul = $("ot-confirm-warnings");
  ul.replaceChildren(...r.warnings.map((text) => li("warning", text)));
  $("ot-confirm-yes").textContent = ticket.side === "BUY" ? "Confirmar compra" : "Confirmar venda";
  ticket.pending = { symbol: ticket.ctx.symbol, ...r.order }; // a ordem exatamente como foi mostrada
  $("ot-confirm").hidden = false;
  $("ot-confirm-yes").focus();
}

function closeConfirm() {
  const box = $("ot-confirm");
  if (box) box.hidden = true;
  ticket.pending = null;
}

async function sendOrder() {
  const order = ticket.pending;
  if (!order || ticket.sending) return;
  ticket.sending = true;
  renderButtons();
  const clientOrderId = newClientOrderId(); // novo a cada confirmação
  showResult([{ kind: "info", text: "Enviando a ordem à Binance..." }]);
  try {
    const res = await postOrder({ ...order, clientOrderId }, tradingToken());
    closeConfirm();
    showResult(orderResultMessages(res));
    // a ordem foi feita: limpa quantidade/total (evita reenviar a mesma sem querer) e atualiza saldos
    $("ot-qty").value = "";
    $("ot-total").value = "";
    ticket.sending = false;
    await loadTicket({ silent: true });
  } catch (err) {
    closeConfirm();
    const items = [{ kind: "error", text: err.message }];
    if (err.kind === "unknown") {
      items.push({ kind: "warning", text: `Identificador da ordem: ${clientOrderId}. Não envie de novo antes de conferir as ordens abertas.` });
    }
    showResult(items);
    if (err.status === 403) refreshTradingStatus();
  } finally {
    ticket.sending = false;
    renderButtons();
  }
}

function orderResultMessages(res) {
  const o = res.order || {};
  const base = ticket.ctx?.baseAsset || "";
  const status = STATUS_LABELS[o.status] || o.status;
  const executed = Number(o.executedQty) || 0;
  const avg = executed > 0 ? Number(o.cummulativeQuoteQty) / executed : null;
  const verb = o.side === "SELL" ? "Venda" : "Compra";
  // ex.: "Compra aberta no livro: 0,002 BTC. ID 123." · "Venda executada: 0,0003 BTC a preço médio 46.579,51 USDT (13,97 USDT). ID 124."
  let text = `${verb} ${status}: ${formatQty(o.origQty)} ${base}`;
  if (executed > 0 && o.status !== "FILLED") text += `; executado ${formatQty(executed)} ${base}`;
  if (executed > 0) text += ` a preço médio ${formatPrice(avg)} USDT (${fmtUsdt(o.cummulativeQuoteQty)} USDT)`;
  const items = [{ kind: "ok", text: `${text}. ID ${o.orderId}.` }];
  if (res.reconciled) items.push({ kind: "warning", text: "A Binance não respondeu de primeira; a ordem foi encontrada na consulta seguinte." });
  return items;
}

function toggleCollapsed() {
  const root = $("order-ticket");
  const collapsed = root.classList.toggle("is-collapsed");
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
  $("ot-messages")?.replaceChildren(...items.map(({ kind, text }) => li(kind, text)));
}

// resultado do último teste/envio (fica até a próxima ação)
function showResult(items) {
  $("ot-result")?.replaceChildren(...items.map(({ kind, text }) => li(kind, text)));
}
