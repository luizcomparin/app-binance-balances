// Livro de ordens da boleta: botão que abre a coluna entre o formulário e as ordens abertas. Uma conexão SSE própria
// (GET /order-book/:asset) só enquanto a coluna está aberta e visível. Clicar num preço o entrega à boleta (pick),
// que só preenche o campo: nada é enviado. Ver docs/funcionalidades/livro-de-ordens.md.
import { bookSteps, depthWidths, formatBookPrice, formatBookQty, formatBookTotal } from "./orderBookView.js";

const ROWS = 40; // o mesmo máximo por lado do server (services/orderBook.js)
const $ = (id) => document.getElementById(id);

const book = {
  open: false,
  collapsed: false, // boleta recolhida
  pair: null, // { asset, symbol, tickSize, stepSize, price }
  step: null,
  source: null,
  sourceKey: null, // "asset|step" da conexão aberta
  last: null,
};
const rows = { bids: [], asks: [] }; // linhas fixas no DOM, só o conteúdo muda
let onPick = () => {};
let pressed = null; // preço da linha no instante em que o botão do mouse desceu

export function initOrderBook({ pick }) {
  onPick = pick;
  for (const side of ["bids", "asks"]) {
    rows[side] = Array.from({ length: ROWS }, createRow);
    $(`ob-${side}`).replaceChildren(...rows[side].map((r) => r.el));
  }
  $("ot-book-toggle").addEventListener("click", () => {
    book.open = !book.open;
    renderToggle();
    reconcile();
  });
  document.querySelectorAll("#ot-book [data-book-mode]").forEach((btn) => btn.addEventListener("click", () => setMode(btn.dataset.bookMode)));
  $("ob-step").addEventListener("change", (e) => {
    book.step = e.target.value;
    reconcile();
  });
  // o livro se mexe entre apertar e soltar o botão: vale o preço que estava na linha ao apertar
  const panel = $("ot-book-panel");
  panel.addEventListener("pointerdown", (e) => {
    pressed = priceAt(e.target);
  });
  panel.addEventListener("click", (e) => {
    if (pressed !== null && priceAt(e.target) !== null && book.pair) onPick(book.pair.symbol, pressed);
    pressed = null;
  });
  document.addEventListener("visibilitychange", reconcile);
  renderToggle();
}

/** Par da boleta (null = sem par carregado). Chamado a cada recarga da boleta: só reabre se o par mudou. */
export function setOrderBookPair(pair) {
  if (pair?.symbol !== book.pair?.symbol || pair?.tickSize !== book.pair?.tickSize) {
    const steps = pair ? bookSteps(pair.tickSize, pair.price) : [];
    book.step = steps[0] ?? null;
    $("ob-step").replaceChildren(...steps.map((s) => new Option(s.replace(".", ","), s)));
    $("ob-qty-head").textContent = pair ? `Qtd. (${pair.asset})` : "Qtd.";
  }
  book.pair = pair;
  reconcile();
}

/** Boleta recolhida: o livro some e a conexão fecha. */
export function setOrderBookCollapsed(collapsed) {
  book.collapsed = collapsed;
  reconcile();
}

function priceAt(target) {
  const value = target.closest?.("[data-price]")?.dataset.price;
  return value ? Number(value) : null;
}

function renderToggle() {
  const btn = $("ot-book-toggle");
  const label = book.open ? "Fechar Livro de Ordens" : "Abrir Livro de Ordens";
  btn.title = label;
  btn.setAttribute("aria-label", label);
  btn.setAttribute("aria-expanded", String(book.open));
  $("ot-book").classList.toggle("is-open", book.open);
  $("ot-book-panel").hidden = !book.open;
}

function setMode(mode) {
  $("ot-book-panel").dataset.mode = mode;
  document.querySelectorAll("#ot-book [data-book-mode]").forEach((btn) => {
    btn.setAttribute("aria-pressed", String(btn.dataset.bookMode === mode));
  });
}

function reconcile() {
  const want = book.open && !book.collapsed && book.pair && book.step && document.visibilityState === "visible";
  const key = want ? `${book.pair.asset}|${book.step}` : null;
  if (key !== null && key === book.sourceKey) return;
  book.source?.close();
  book.source = null;
  book.sourceKey = key;
  clearRows(); // nunca mostrar ofertas de outro par ou de outro agrupamento
  if (key) connect();
  else setStatus(book.pair ? "" : "Aguardando os dados do par…");
}

function connect() {
  const { asset, symbol } = book.pair;
  const es = new EventSource(`/order-book/${encodeURIComponent(asset)}?step=${encodeURIComponent(book.step)}`);
  book.source = es;
  setStatus("Carregando o livro…");
  const listen = (name, fn) =>
    es.addEventListener(name, (e) => {
      if (book.source !== es) return;
      let data;
      try {
        data = JSON.parse(e.data);
      } catch {
        setStatus("Resposta ilegível do server.", true);
        return;
      }
      fn(data);
    });
  listen("book", (data) => data.symbol === symbol && render(data));
  listen("status", ({ status, message }) => {
    if (status === "live") setStatus("");
    else if (status === "error") setStatus(message || "Livro de ordens indisponível.", true);
    else setStatus(status === "reconnecting" ? "Reconectando: ofertas paradas…" : "Carregando o livro…");
  });
  es.onerror = () => {
    if (book.source !== es) return;
    // CLOSED = o server recusou (ex.: versão antiga, sem esta rota): o navegador não tenta de novo
    if (es.readyState === EventSource.CLOSED) setStatus("Livro de ordens indisponível: reinicie o server e recarregue a página.", true);
    else setStatus("Reconectando: ofertas paradas…");
  };
}

function setStatus(text, error = false) {
  const el = $("ob-status");
  el.textContent = text;
  el.hidden = !text;
  el.classList.toggle("is-error", error);
  $("ot-book-panel").classList.toggle("is-stale", Boolean(text));
}

function createRow() {
  const el = document.createElement("div");
  el.className = "ob-row";
  el.hidden = true;
  const cells = [0, 1, 2].map(() => document.createElement("span"));
  el.append(...cells);
  return { el, cells };
}

function clearRows() {
  for (const { el } of [...rows.bids, ...rows.asks]) {
    el.hidden = true;
    delete el.dataset.price;
  }
  book.last = null;
  renderLast(null);
}

function render({ bids, asks, last }) {
  renderSide(rows.bids, bids);
  renderSide(rows.asks, asks);
  renderLast(last);
}

function renderSide(els, data) {
  const widths = depthWidths(data);
  els.forEach(({ el, cells }, i) => {
    const row = data[i];
    el.hidden = !row;
    if (!row) {
      delete el.dataset.price;
      return;
    }
    el.dataset.price = row[0];
    cells[0].textContent = formatBookPrice(row[0], book.step);
    cells[1].textContent = formatBookQty(row[1], book.pair.stepSize);
    cells[2].textContent = formatBookTotal(row[2]);
    el.style.setProperty("--depth", `${widths[i].toFixed(1)}%`);
  });
}

// último preço negociado, com a seta do movimento (a última direção fica enquanto o preço não muda)
function renderLast(price) {
  const el = $("ob-last");
  if (!(price > 0)) {
    el.textContent = "--";
    el.className = "ob-last";
    delete el.dataset.price;
    return;
  }
  if (book.last !== null && price !== book.last) {
    el.classList.toggle("is-up", price > book.last);
    el.classList.toggle("is-down", price < book.last);
  }
  book.last = price;
  el.dataset.price = price;
  el.textContent = formatBookPrice(price, book.pair.tickSize);
}
