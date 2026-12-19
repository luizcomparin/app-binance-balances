// Janela de alteração de uma ordem aberta: aberta pela linha dela no gráfico (clique duplo, ou ao soltar o arraste).
// Preço, quantidade e total se atualizam entre si, com o valor original ao lado. Confirmar chama POST
// /trading/order/replace: o server relê a ordem, valida tudo de novo e troca uma pela outra. Nunca reenvia sozinha.
import { CHART_ASSET_CHANGED, emit, on, TRADING_ACCOUNT_EVENT, TRADING_MODE_CHANGED } from "../../core/events.js";
import { isTradingEnabled, refreshTradingStatus, tradingToken } from "../../core/trading.js";
import { fetchTradingTicket, replaceTradingOrder } from "../../api/binance.js";
import { attachDecimalField, formatDecimal, parseDecimal, trimZeros } from "../../core/decimalField.js";
import { decimalText, parseFilters, roundToStep, validateOrder } from "../order-ticket/orderFilters.js";
import { describeOrder, describeOrderResult, newClientOrderId, pairNotices, TYPE_LABELS, worsePrice } from "../order-ticket/ticketText.js";
import { editBlocked, freedByCancel, isUnchanged, linkEdit, stopReached } from "./orderEdit.js";

const PRICE_REFRESH_MS = 5000; // releitura do preço e das ofertas com a janela aberta
const CONFIRM_GUARD_MS = 500; // cliques logo depois de a janela abrir não confirmam (clique duplo na linha)

const $ = (id) => document.getElementById(id);
let edit = null; // { order, asset, ctx, filters, driver, wantedTotal, values, next, summary, alert, sticky, priceFailed, sending, done, openedAt, onReplaced, onClose }

// campos em pt-BR; por dentro, texto no formato da Binance (core/decimalField.js), como na boleta
const readText = (id) => parseDecimal($(id).value);
// valor da Binance, do gráfico ou de uma conta → texto do campo, sem zeros sobrando
const show = (v) => formatDecimal(trimZeros(decimalText(v) ?? ""));

export function initOrderEdit() {
  const dialog = $("order-edit");
  if (!dialog) return;
  for (const id of ["oe-price", "oe-qty", "oe-total"]) {
    attachDecimalField($(id), () => edit?.ctx && renderSticky("O texto inserido não é um número claro: digite o valor, com vírgula decimal."));
  }
  $("oe-price").addEventListener("input", () => onInput("price"));
  $("oe-qty").addEventListener("input", () => onInput("quantity"));
  $("oe-total").addEventListener("input", () => onInput("total"));
  // saiu do campo: ele passa a mostrar o valor no passo do par (o que será enviado)
  for (const id of ["oe-price", "oe-qty", "oe-total"]) $(id).addEventListener("change", normalizeFields);
  // Enter não envia: numa alteração de ordem, só o clique em Confirmar
  $("oe-form").addEventListener("submit", (e) => e.preventDefault());
  $("oe-form").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.target.tagName === "INPUT") normalizeFields();
  });
  $("oe-cancel").addEventListener("click", () => dialog.close());
  $("oe-confirm").addEventListener("click", confirmEdit);
  dialog.addEventListener("cancel", (e) => edit?.sending && e.preventDefault()); // Esc durante o envio
  dialog.addEventListener("close", () => {
    if (!edit) return;
    if (edit.sending) return dialog.showModal(); // o resultado precisa ser visto
    const { onClose } = edit;
    edit = null;
    onClose?.();
  });
  const closeIfIdle = () => edit && !edit.sending && !edit.done && dialog.close();
  on(TRADING_MODE_CHANGED, () => !isTradingEnabled() && closeIfIdle());
  on(CHART_ASSET_CHANGED, closeIfIdle);
}

/**
 * order: ordem no formato de /orders/:asset; price: preço em que a linha foi solta (null = o da ordem);
 * onReplaced(orderId antigo, ordem nova | null): a original saiu (null = e nenhuma entrou); onClose(): janela fechada.
 */
export async function openOrderEdit({ order, price = null, onReplaced, onClose }) {
  if (edit) return;
  const asset = String(order.symbol).replace(/USDT$/, "");
  const mine = { order, asset, ctx: null, filters: null, driver: "quantity", wantedTotal: null, values: null, next: null, summary: null, alert: null, sticky: null, priceFailed: false, sending: false, done: false, openedAt: Date.now(), onReplaced, onClose };
  edit = mine;

  const sell = order.side === "SELL";
  const title = $("oe-title");
  title.textContent = `Alterar ordem de ${sell ? "venda" : "compra"} · ${asset}/USDT`;
  title.className = sell ? "is-sell" : "is-buy";
  const stop = Number(order.stopPrice) > 0 ? ` · disparo em ${show(order.stopPrice)} USDT (não muda)` : "";
  $("oe-info").textContent = `Ordem ${order.orderId} · ${TYPE_LABELS[order.type] || order.type}${stop}`;
  $("oe-qty-unit").textContent = asset;
  $("oe-price-original").textContent = `${show(order.price)} USDT`;
  $("oe-qty-original").textContent = `${show(order.origQty)} ${asset}`;
  $("oe-total-original").textContent = `${fmtTotal(order.price * order.origQty)} USDT`;
  $("oe-cancel").textContent = "Voltar";
  $("oe-confirm").hidden = false;

  const blocked = editBlocked(order);
  $("oe-fields").hidden = $("oe-note").hidden = !!blocked;
  setFields({ price: show(price ?? order.price), quantity: show(order.origQty), total: fmtTotal((price ?? order.price) * order.origQty) });
  render(blocked ? [["error", blocked]] : [["info", "Carregando as regras do par e o saldo..."]]);
  $("order-edit").showModal();
  $("oe-cancel").focus(); // nunca no Confirmar
  if (blocked) return;

  try {
    const ctx = await fetchTradingTicket(asset, tradingToken());
    if (edit !== mine) return;
    if (ctx?.symbol !== order.symbol) throw new Error("Resposta do server de outro par.");
    mine.filters = parseFilters(ctx.filters);
    mine.ctx = ctx;
    if (price !== null && document.activeElement !== $("oe-price")) $("oe-price").value = show(roundToStep(readText("oe-price"), mine.filters.tickSize));
    recompute();
    refreshPrice(mine);
  } catch (err) {
    if (edit !== mine) return;
    render([["error", `Não foi possível carregar o par: ${err.message}`]]);
    if (err.status === 403) refreshTradingStatus();
  }
}

// total com 2 casas; ordens pequenas demais para 2 casas mostram mais
const fmtTotal = (v) => (v === null ? "" : v > 0 && v < 1 ? show(v.toFixed(8)) : formatDecimal(v.toFixed(2)));

function setFields({ price, quantity, total }) {
  if (price !== undefined) $("oe-price").value = price;
  if (quantity !== undefined) $("oe-qty").value = quantity;
  if (total !== undefined) $("oe-total").value = total;
}

function onInput(field) {
  if (!edit) return;
  if (field !== "price") edit.driver = field;
  if (field === "total") edit.wantedTotal = Number(readText("oe-total"));
  recompute(field);
}

function normalizeFields() {
  if (!edit?.ctx || edit.sending || edit.done) return;
  const price = readText("oe-price");
  if (price > 0) $("oe-price").value = show(roundToStep(price, edit.filters.tickSize));
  recompute();
}

// Atualiza os outros campos e valida. typing = campo em que a pessoa está digitando (não é reescrito)
function recompute(typing = null) {
  if (!edit?.ctx || edit.sending || edit.done) return;
  const { filters, driver } = edit;
  const typed = readText("oe-price");
  const price = typed > 0 ? Number(roundToStep(typed, filters.tickSize)) : null;
  const linked = linkEdit({ price, quantity: readText("oe-qty"), total: edit.wantedTotal }, driver, filters.stepSize);
  if (typing !== "quantity") setFields({ quantity: linked.quantity && show(linked.quantity) });
  if (typing !== "total") setFields({ total: fmtTotal(linked.total) });
  edit.values = { price, quantity: linked.quantity || null };
  edit.sticky = null;
  validate();
}

// Valida os valores dos campos com o preço e o saldo que a janela tem agora (não mexe nos campos)
function validate() {
  const { order, asset, ctx, filters, values } = edit;
  const { price, quantity } = values;

  const freed = freedByCancel(order);
  const input = { side: order.side, type: order.type, price, stopPrice: order.stopPrice, quantity };
  const r = validateOrder(input, filters, {
    refPrice: ctx.price,
    bestBid: ctx.bestBid,
    bestAsk: ctx.bestAsk,
    baseFree: (ctx.balances[ctx.baseAsset]?.free || 0) + freed.base,
    quoteFree: (ctx.balances[ctx.quoteAsset]?.free || 0) + freed.quote,
    maxNotional: ctx.maxOrderUsdt,
  });
  const stopError = stopReached(order, ctx.price);
  const errors = [...pairNotices(ctx).map((n) => n.text), ...r.errors, ...(stopError ? [stopError] : [])];
  const unchanged = isUnchanged(order, values);
  edit.next = !errors.length && !unchanged && r.order ? { price: r.order.price, quantity: r.order.quantity } : null;
  // saldo do resumo = o livre mais o que a ordem original libera, como na validação
  const details = { notional: r.notional, base: asset, quoteFree: (ctx.balances[ctx.quoteAsset]?.free || 0) + freed.quote };
  edit.summary = edit.next && ["pt-BR", "en-US"].map((locale) => describeOrder(r.order, details, locale));

  mark("oe-price", price !== Number(order.price));
  mark("oe-qty", Number(quantity) !== Number(order.origQty));
  mark("oe-total", !unchanged);
  edit.alert = unchanged || !(price > 0) ? null : worsePrice(input, ctx);
  render(edit.sticky ?? (unchanged ? [["info", "Mude o preço, a quantidade ou o total para alterar a ordem."]] : errors.length ? errors.map((t) => ["error", t]) : r.warnings.map((t) => ["warning", t])));
}

// erro que a releitura do preço não apaga: fica até a próxima mudança nos campos
function renderSticky(text) {
  edit.sticky = [["error", text]];
  render(edit.sticky);
}

// Com a janela aberta, relê o preço e as ofertas: os avisos acompanham o mercado, e os campos não mudam
async function refreshPrice(mine) {
  const idle = () => edit === mine && !mine.sending && !mine.done;
  while (edit === mine && !mine.done) {
    await new Promise((resolve) => setTimeout(resolve, PRICE_REFRESH_MS));
    if (!idle()) continue;
    let fresh = null;
    try {
      fresh = await fetchTradingTicket(mine.asset, tradingToken());
      if (fresh.symbol !== mine.order.symbol || !(fresh.price > 0)) fresh = null;
    } catch {
      // sem resposta: avisa abaixo
    }
    if (!idle()) continue;
    mine.priceFailed = !fresh;
    if (fresh) Object.assign(mine.ctx, { price: fresh.price, bestBid: fresh.bestBid, bestAsk: fresh.bestAsk });
    validate();
  }
}

const mark = (id, changed) => $(id).closest(".oe-row").classList.toggle("is-changed", changed);

function item([kind, text]) {
  const li = document.createElement("li");
  li.className = `is-${kind}`;
  li.textContent = text; // o texto pode vir da Binance
  return li;
}

function render(messages) {
  $("oe-messages").replaceChildren(...messages.map(item));
  const alerts = edit.done ? [] : [edit.alert, edit.priceFailed && "Não foi possível atualizar o preço atual: a comparação pode estar velha."];
  $("oe-alert").replaceChildren(...alerts.filter(Boolean).map((text) => item(["error", text])));
  const locked = edit.sending || edit.done;
  const summary = edit.done ? null : edit.summary; // depois de enviada, quem fala é o resultado
  $("oe-summary-box").hidden = !summary;
  $("oe-summary").textContent = summary?.[0] ?? "";
  $("oe-summary-en").textContent = summary?.[1] ?? "";
  for (const id of ["oe-price", "oe-qty", "oe-total"]) $(id).disabled = locked;
  $("oe-cancel").disabled = edit.sending;
  $("oe-confirm").disabled = locked || !edit.next;
}

// Fim da tentativa: os campos travam e só resta fechar (a ordem original não existe mais, ou não se sabe)
function finish(messages) {
  edit.sending = false;
  edit.done = true;
  $("oe-confirm").hidden = true;
  $("oe-cancel").textContent = "Fechar";
  render(messages);
}

async function confirmEdit() {
  const { order, next, asset } = edit ?? {};
  if (!next || edit.sending || edit.done || Date.now() - edit.openedAt < CONFIRM_GUARD_MS) return;
  edit.sending = true;
  render([["info", "Enviando a alteração à Binance..."]]);
  let clientOrderId = null;
  try {
    clientOrderId = newClientOrderId(); // novo a cada confirmação
    const res = await replaceTradingOrder(
      { symbol: order.symbol, orderId: String(order.orderId), original: { price: String(order.price), quantity: String(order.origQty) }, ...next, clientOrderId },
      tradingToken()
    );
    const messages = describeOrderResult(res, asset);
    if (messages[0].kind === "error") return finish(messages.map((m) => [m.kind, m.text])); // resposta estranha: a pessoa confere
    edit.onReplaced?.(String(order.orderId), res.order);
    finish(messages.map((m) => [m.kind, m.text]));
    // ficou aberta no livro, como pedido: a linha no lugar novo já mostra; senão (executou, demorou), o resultado fica
    if (res.order.status === "NEW" && !res.reconciled) $("order-edit").close();
  } catch (err) {
    if (err.kind === "unknown") {
      finish([["error", err.message], ["warning", `Identificador da ordem nova: ${clientOrderId}. Confira as ordens abertas antes de tentar de novo.`]]);
    } else if (err.code === "-2021") {
      edit.onReplaced?.(String(order.orderId), null); // a original foi cancelada e a nova não entrou
      finish([["error", err.message]]);
    } else {
      // nada foi alterado: dá para corrigir e tentar de novo
      edit.sending = false;
      renderSticky(err.message);
    }
    if (err.status === 403) refreshTradingStatus();
  } finally {
    emit(TRADING_ACCOUNT_EVENT, { kind: "resync" }); // a boleta relê a lista, os saldos e o aviso de ordem travada
  }
}
